#include "terminal.h"

#include <errno.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>

#define FRAMES_PER_SECOND 15
#define NANOSECONDS_PER_SECOND 1000000000L
#define ESCAPE 27

static volatile sig_atomic_t asked_to_stop;
static struct termios before;
static struct timespec next_frame;
static bool is_raw;
static Buffer screen;

bool terminal_is_large_enough(void)
{
    struct winsize size;
    if (!isatty(STDIN_FILENO) || !isatty(STDOUT_FILENO) || ioctl(STDOUT_FILENO, TIOCGWINSZ, &size) != 0) return false;
    return size.ws_col >= TERMINAL_COLUMNS && size.ws_row >= TERMINAL_ROWS;
}

static void stop(int number)
{
    (void)number;
    asked_to_stop = 1;
}

static void catch_signals(void)
{
    struct sigaction action;
    memset(&action, 0, sizeof action);
    action.sa_handler = stop;
    sigemptyset(&action.sa_mask);
    sigaction(SIGINT, &action, NULL);
    sigaction(SIGTERM, &action, NULL);
    sigaction(SIGHUP, &action, NULL);
}

static void read_keys_as_they_come(void)
{
    struct termios raw = before;
    raw.c_lflag &= ~(tcflag_t)(ICANON | ECHO);
    raw.c_cc[VMIN] = 0;
    raw.c_cc[VTIME] = 0;
    tcsetattr(STDIN_FILENO, TCSANOW, &raw);
}

static bool write_out(const char *bytes, size_t length)
{
    while (length > 0) {
        ssize_t written = write(STDOUT_FILENO, bytes, length);
        if (written < 0 && errno != EINTR) return false;
        if (written < 0) continue;
        bytes += written;
        length -= (size_t)written;
    }
    return true;
}

static void write_string(const char *string)
{
    write_out(string, strlen(string));
}

// WASM.CONSUMER-3
void terminal_open(void)
{
    catch_signals();
    tcgetattr(STDIN_FILENO, &before);
    is_raw = true;
    atexit(terminal_close);
    read_keys_as_they_come();
    write_string("\x1b[?1049h\x1b[?25l\x1b[2J");
    clock_gettime(CLOCK_MONOTONIC, &next_frame);
}

void terminal_close(void)
{
    if (!is_raw) return;
    is_raw = false;
    write_string("\x1b[0m\x1b[?25h\x1b[?1049l");
    tcsetattr(STDIN_FILENO, TCSANOW, &before);
    buffer_free(&screen);
}

static void take_arrow(char key, Keys *keys)
{
    static const char arrows[] = "CBDA";
    const char *arrow = key == '\0' ? NULL : strchr(arrows, key);
    if (arrow == NULL) return;
    keys->steered = true;
    keys->direction = (Direction)(arrow - arrows);
}

static void take_key(char key, Keys *keys)
{
    static enum { PLAIN_KEY, AFTER_ESCAPE, IN_SEQUENCE } state;
    if (state == IN_SEQUENCE) take_arrow(key, keys);
    if (state == AFTER_ESCAPE && (key == '[' || key == 'O')) state = IN_SEQUENCE;
    else if (key == ESCAPE) state = AFTER_ESCAPE;
    else {
        if (state == PLAIN_KEY && key == 'q') keys->quit = true;
        state = PLAIN_KEY;
    }
}

Keys terminal_read_keys(void)
{
    Keys keys = { 0 };
    char typed[64];
    ssize_t count = read(STDIN_FILENO, typed, sizeof typed);
    for (ssize_t i = 0; i < count; i++) take_key(typed[i], &keys);
    if (asked_to_stop) keys.quit = true;
    return keys;
}

static const uint8_t *append_color_change(const char *introducer, const uint8_t *color, const uint8_t *shown)
{
    if (shown != NULL && memcmp(color, shown, 3) == 0) return shown;
    char sequence[32];
    snprintf(sequence, sizeof sequence, "\x1b[%s;2;%d;%d;%dm", introducer, color[0], color[1], color[2]);
    buffer_append_string(&screen, sequence);
    return color;
}

// WASM.CONSUMER-2
static void append_row(const Canvas *canvas, int top)
{
    const uint8_t *foreground = NULL;
    const uint8_t *background = NULL;
    for (int x = 0; x < CANVAS_WIDTH; x++) {
        foreground = append_color_change("38", canvas->pixels[top][x], foreground);
        background = append_color_change("48", canvas->pixels[top + 1][x], background);
        buffer_append_string(&screen, "▀");
    }
    buffer_append_string(&screen, "\x1b[0m\r\n");
}

void terminal_show(const Canvas *canvas, const char *status)
{
    buffer_clear(&screen);
    buffer_append_string(&screen, "\x1b[H");
    for (int top = 0; top < CANVAS_HEIGHT; top += 2) append_row(canvas, top);
    buffer_append_string(&screen, status);
    buffer_append_string(&screen, "\x1b[K");
    if (!write_out((const char *)screen.bytes, screen.length)) asked_to_stop = 1;
}

void terminal_wait_for_next_frame(void)
{
    next_frame.tv_nsec += NANOSECONDS_PER_SECOND / FRAMES_PER_SECOND;
    if (next_frame.tv_nsec >= NANOSECONDS_PER_SECOND) {
        next_frame.tv_nsec -= NANOSECONDS_PER_SECOND;
        next_frame.tv_sec++;
    }
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    bool is_late = now.tv_sec > next_frame.tv_sec || (now.tv_sec == next_frame.tv_sec && now.tv_nsec > next_frame.tv_nsec);
    if (is_late) next_frame = now;
    clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &next_frame, NULL);
}
