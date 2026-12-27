#ifndef PACMAN_PICTURE_H
#define PACMAN_PICTURE_H

#include <stdio.h>

#include "game.h"
#include "run.h"

#define CANVAS_WIDTH (MAZE_COLUMNS * TILE)
#define CANVAS_HEIGHT (MAZE_ROWS * TILE)

typedef struct {
    uint8_t pixels[CANVAS_HEIGHT][CANVAS_WIDTH][3];
} Canvas;

extern const Registration picture_components[];

void picture_draw(Game *game, Canvas *canvas);

void picture_write_ppm(const Canvas *canvas, FILE *out);

#endif
