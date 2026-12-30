#ifndef PACMAN_TERMINAL_H
#define PACMAN_TERMINAL_H

#include <stdbool.h>

#include "game.h"
#include "picture.h"

#define TERMINAL_COLUMNS CANVAS_WIDTH
#define TERMINAL_ROWS (CANVAS_HEIGHT / 2 + 1)

typedef struct {
    bool quit;
    bool steered;
    Direction direction;
} Keys;

bool terminal_is_large_enough(void);

void terminal_open(void);

Keys terminal_read_keys(void);

void terminal_show(const Canvas *canvas, const char *status);

void terminal_wait_for_next_frame(void);

void terminal_close(void);

#endif
