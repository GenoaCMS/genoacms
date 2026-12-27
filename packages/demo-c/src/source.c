#include "source.h"

#include <errno.h>
#include <poll.h>
#include <signal.h>
#include <spawn.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

#include "arena.h"
#include "buffer.h"

#define MESSAGE_LIMIT (64 * 1024)
#define KEY_ID_LENGTH 16

extern char **environ;

static const char *const ABSENT = "absent";
static const char *const TOO_LONG = "longer than 16 MiB";

typedef struct {
    pid_t process;
    int document;
    int messages;
} Download;

static bool starts_with(const char *string, const char *prefix)
{
    return strncmp(string, prefix, strlen(prefix)) == 0;
}

Source source_from(const char *from)
{
    size_t length = strlen(from);
    while (length > 1 && from[length - 1] == '/') length--;
    bool remote = starts_with(from, "http://") || starts_with(from, "https://");
    return (Source){ { from, length }, remote };
}

static bool is_letter_or_digit(char character)
{
    return (character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z')
        || (character >= '0' && character <= '9');
}

// DEMOS.ARTIFACT-1
bool source_is_segment(Text text)
{
    if (text.length == 0 || !is_letter_or_digit(text.at[0])) return false;
    for (size_t i = 1; i < text.length; i++) {
        char character = text.at[i];
        if (!is_letter_or_digit(character) && character != '.' && character != '_' && character != '-') return false;
    }
    return true;
}

static Text path_of(const char *folder, Text segment, const char *suffix)
{
    return text_of(arena_format("%s%.*s%s", folder, (int)segment.length, segment.at, suffix));
}

bool source_composition_path(Text name, Text *path)
{
    if (!source_is_segment(name)) return false;
    *path = path_of(".genoacms/compositions/readables/", name, "");
    return true;
}

bool source_publication_path(Text uid, Text publication_id, Text *path)
{
    if (!source_is_segment(uid) || !source_is_segment(publication_id)) return false;
    Text folder = path_of(".genoacms/components/public/", uid, "/");
    *path = path_of(folder.at, publication_id, ".json");
    return true;
}

static bool is_key_id(Text text)
{
    for (size_t i = 0; i < text.length; i++) {
        char character = text.at[i];
        if (!(character >= '0' && character <= '9') && !(character >= 'a' && character <= 'f')) return false;
    }
    return text.length == KEY_ID_LENGTH;
}

// DEMOS.ARTIFACT-1
bool source_key_file_path(Text key_id, Text *path)
{
    if (!is_key_id(key_id)) return false;
    *path = path_of(".genoacms/keys/public/", key_id, ".json");
    return true;
}

static const char *location_of(const Source *source, Text path)
{
    return arena_format("%.*s/%.*s", (int)source->from.length, source->from.at, (int)path.length, path.at);
}

static const char *failure_of(int error)
{
    return arena_format("%s", strerror(error));
}

static const char *read_stream(FILE *file, Buffer *document)
{
    char chunk[64 * 1024];
    size_t read;
    while ((read = fread(chunk, 1, sizeof chunk, file)) > 0) {
        buffer_append(document, chunk, read);
        if (document->length > DOCUMENT_LIMIT) return TOO_LONG;
    }
    return ferror(file) ? failure_of(errno) : NULL;
}

static const char *read_file(const char *name, Buffer *document)
{
    FILE *file = fopen(name, "rb");
    if (file == NULL) return errno == ENOENT || errno == ENOTDIR ? ABSENT : failure_of(errno);
    const char *reason = read_stream(file, document);
    fclose(file);
    return reason;
}

static void close_both(int ends[2])
{
    close(ends[0]);
    close(ends[1]);
}

static int spawn_curl(const char *address, int document[2], int messages[2], pid_t *process)
{
    char *arguments[] = {
        "curl", "-q", "-g", "-sS", "--proto", "=https,http", "--max-time", "20",
        "--write-out", "%{stderr}%{http_code}", "--", (char *)address, NULL
    };
    posix_spawn_file_actions_t actions;
    if (posix_spawn_file_actions_init(&actions) != 0) die_out_of_memory();
    posix_spawn_file_actions_adddup2(&actions, document[1], STDOUT_FILENO);
    posix_spawn_file_actions_adddup2(&actions, messages[1], STDERR_FILENO);
    posix_spawn_file_actions_addclose(&actions, document[0]);
    posix_spawn_file_actions_addclose(&actions, document[1]);
    posix_spawn_file_actions_addclose(&actions, messages[0]);
    posix_spawn_file_actions_addclose(&actions, messages[1]);
    int error = posix_spawnp(process, "curl", &actions, NULL, arguments, environ);
    posix_spawn_file_actions_destroy(&actions);
    return error;
}

static const char *start_download(const char *address, Download *download)
{
    int document[2], messages[2];
    if (pipe(document) != 0) return failure_of(errno);
    if (pipe(messages) != 0) {
        close_both(document);
        return failure_of(errno);
    }
    int error = spawn_curl(address, document, messages, &download->process);
    if (error != 0) {
        close_both(document);
        close_both(messages);
        return arena_format("curl cannot be run: %s", strerror(error));
    }
    close(document[1]);
    close(messages[1]);
    download->document = document[0];
    download->messages = messages[0];
    return NULL;
}

static bool drain(struct pollfd *end, Buffer *into, size_t limit)
{
    char chunk[64 * 1024];
    ssize_t received = read(end->fd, chunk, sizeof chunk);
    if (received < 0 && errno == EINTR) return true;
    if (received <= 0) return false;
    if (into->length <= limit) buffer_append(into, chunk, (size_t)received);
    return true;
}

static const char *receive(const Download *download, Buffer *document, Buffer *messages)
{
    struct pollfd ends[] = { { download->document, POLLIN, 0 }, { download->messages, POLLIN, 0 } };
    Buffer *into[] = { document, messages };
    const size_t limits[] = { DOCUMENT_LIMIT, MESSAGE_LIMIT };
    while (ends[0].fd >= 0 || ends[1].fd >= 0) {
        if (poll(ends, 2, -1) < 0) {
            if (errno == EINTR) continue;
            return failure_of(errno);
        }
        for (int i = 0; i < 2; i++) {
            if (ends[i].revents != 0 && !drain(&ends[i], into[i], limits[i])) ends[i].fd = -1;
        }
        if (document->length > DOCUMENT_LIMIT) return TOO_LONG;
    }
    return NULL;
}

static bool wait_for(pid_t process, int *status)
{
    while (waitpid(process, status, 0) < 0) {
        if (errno != EINTR) return false;
    }
    return true;
}

static const char *first_line(const Buffer *messages)
{
    Text text = buffer_text(messages);
    const char *end = memchr(text.at, '\n', text.length);
    size_t length = end == NULL ? text.length : (size_t)(end - text.at);
    if (length == 0) return "curl failed";
    return arena_copy(text.at, length).at;
}

// WASM.CONSUMER-3
static const char *answer_of(const Buffer *messages)
{
    if (messages->length < 3) return "curl reported no status";
    const char *status = arena_copy(messages->bytes + messages->length - 3, 3).at;
    if (strcmp(status, "200") == 0) return NULL;
    if (strcmp(status, "404") == 0) return ABSENT;
    return arena_format("HTTP %s", status);
}

static const char *finish_download(const Download *download, const char *reason, const Buffer *messages)
{
    close(download->document);
    close(download->messages);
    if (reason != NULL) kill(download->process, SIGKILL);
    int status;
    if (!wait_for(download->process, &status)) return failure_of(errno);
    if (reason != NULL) return reason;
    if (!WIFEXITED(status) || WEXITSTATUS(status) != 0) return first_line(messages);
    return answer_of(messages);
}

static const char *read_address(const char *address, Buffer *document)
{
    Download download;
    const char *reason = start_download(address, &download);
    if (reason != NULL) return reason;
    Buffer messages = { 0 };
    reason = receive(&download, document, &messages);
    reason = finish_download(&download, reason, &messages);
    buffer_free(&messages);
    return reason;
}

static const char *read_text(const Source *source, Text path, Text *text)
{
    const char *location = location_of(source, path);
    Buffer read = { 0 };
    const char *reason = source->remote ? read_address(location, &read) : read_file(location, &read);
    if (reason == NULL) *text = arena_copy(read.bytes, read.length);
    buffer_free(&read);
    return reason;
}

// WASM.CONSUMER-1, WASM.CONSUMER-3
const char *source_document(const Source *source, Text path, const Json **document, Blame *blame)
{
    Text text;
    const char *reason = read_text(source, path, &text);
    if (reason == ABSENT) return blame_for(blame, BLAME_ABSENT, path, reason);
    if (reason != NULL) return blame_for(blame, BLAME_UNREACHABLE, path, reason);
    *document = json_parse(text);
    if (*document == NULL) return blame_for(blame, BLAME_REFUSED, path, "not-json");
    return NULL;
}
