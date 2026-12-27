#include <stdlib.h>
#include <string.h>

#include "base64.h"
#include "composition.h"
#include "game.h"
#include "module.h"
#include "picture.h"
#include "registry.h"
#include "run.h"
#include "source.h"
#include "terminal.h"

#define LARGEST_SEQUENCE 9007199254740991ull

#define EXIT_REFUSED 1
#define EXIT_UNUSABLE 2
#define EXIT_UNREACHABLE 3

typedef struct {
    const char *from;
    const char *composition;
    uint8_t root_key[ROOT_KEY_SIZE];
    bool has_root_key;
    uint64_t minimum_sequence;
    bool writes_frame;
    uint32_t frame;
} Options;

static const char USAGE[] =
    "usage: pacman --from <directory or URL> --root-key <base64> [--composition <name>]"
    " [--minimum-sequence <n>] [--frame <n>]\n";

static bool read_number(const char *written, uint64_t largest, uint64_t *number)
{
    *number = 0;
    for (const char *at = written; *at != '\0'; at++) {
        if (*at < '0' || *at > '9') return false;
        uint64_t digit = (uint64_t)(*at - '0');
        if (*number > (largest - digit) / 10) return false;
        *number = *number * 10 + digit;
    }
    return written[0] != '\0';
}

static bool read_root_key(const char *written, Options *options)
{
    Buffer key = { 0 };
    bool is_a_key = base64_decode(text_of(written), &key) && key.length == ROOT_KEY_SIZE;
    if (is_a_key) memcpy(options->root_key, key.bytes, ROOT_KEY_SIZE);
    buffer_free(&key);
    options->has_root_key = is_a_key;
    return is_a_key;
}

static bool read_from(const char *written, Options *options)
{
    options->from = written;
    return written[0] != '\0';
}

static bool read_composition(const char *written, Options *options)
{
    options->composition = written;
    return source_is_segment(text_of(written));
}

static bool read_frame(const char *written, Options *options)
{
    uint64_t frame;
    if (!read_number(written, UINT32_MAX, &frame)) return false;
    options->frame = (uint32_t)frame;
    options->writes_frame = true;
    return true;
}

static bool read_option(const char *name, const char *value, Options *options)
{
    if (strcmp(name, "--from") == 0) return read_from(value, options);
    if (strcmp(name, "--root-key") == 0) return read_root_key(value, options);
    if (strcmp(name, "--composition") == 0) return read_composition(value, options);
    if (strcmp(name, "--minimum-sequence") == 0) return read_number(value, LARGEST_SEQUENCE, &options->minimum_sequence);
    if (strcmp(name, "--frame") == 0) return read_frame(value, options);
    return false;
}

// WASM.CONSUMER-3
static bool read_options(int count, char **arguments, Options *options)
{
    *options = (Options){ .composition = "pacman" };
    for (int i = 1; i < count; i += 2) {
        if (i + 1 == count || !read_option(arguments[i], arguments[i + 1], options)) return false;
    }
    return options->from != NULL && options->has_root_key;
}

// WASM.CONSUMER-1
static const char *load(const Options *options, Node **root, Blame *blame)
{
    static Source source;
    static Registry registry;
    source = source_from(options->from);
    const char *reason = registry_load(&registry, &source, options->root_key, options->minimum_sequence, blame);
    if (reason == NULL) reason = composition_read(&registry, text_of(options->composition), root, blame);
    if (reason == NULL) reason = game_check(*root, blame);
    if (reason == NULL) reason = run_check_supplied(*root, picture_components, blame);
    return reason;
}

// WASM.CONSUMER-3
static int report(const Blame *blame, const char *reason)
{
    static const char *const verdicts[] = { "absent", "refused", "unreachable" };
    fprintf(stderr, "%s: ", verdicts[blame->verdict]);
    text_print_safely(stderr, blame->subject);
    if (blame->verdict != BLAME_ABSENT) {
        fputs(": ", stderr);
        text_print_safely(stderr, text_of(reason));
    }
    fputc('\n', stderr);
    return blame->verdict == BLAME_UNREACHABLE ? EXIT_UNREACHABLE : EXIT_REFUSED;
}

static int write_frame(Game *game, uint32_t frame)
{
    Canvas canvas;
    picture_draw(game, &canvas);
    for (uint32_t drawn = 0; drawn < frame; drawn++) {
        game_step(game);
        picture_draw(game, &canvas);
    }
    picture_write_ppm(&canvas, stdout);
    return fflush(stdout) == 0 && !ferror(stdout) ? EXIT_SUCCESS : EXIT_FAILURE;
}

static int play(Game *game)
{
    Canvas canvas;
    terminal_open();
    for (Keys keys = terminal_read_keys(); !keys.quit; keys = terminal_read_keys()) {
        if (keys.steered) game_steer(game, keys.direction);
        picture_draw(game, &canvas);
        terminal_show(&canvas, game_status(game));
        terminal_wait_for_next_frame();
        game_step(game);
    }
    terminal_close();
    return EXIT_SUCCESS;
}

static int show(const Options *options, const Node *root)
{
    Game game;
    game_start(&game, root);
    int status = options->writes_frame ? write_frame(&game, options->frame) : play(&game);
    run_print_left_out(stderr);
    module_release_all();
    return status;
}

int main(int argc, char **argv)
{
    Options options;
    if (!read_options(argc, argv, &options)) {
        fputs(USAGE, stderr);
        return EXIT_UNUSABLE;
    }
    if (!options.writes_frame && !terminal_is_large_enough()) {
        fprintf(stderr, "terminal-too-small: %d columns and %d rows are needed\n", TERMINAL_COLUMNS, TERMINAL_ROWS);
        return EXIT_UNUSABLE;
    }
    Node *root;
    Blame blame = { 0 };
    const char *reason = load(&options, &root, &blame);
    return reason == NULL ? show(&options, root) : report(&blame, reason);
}
