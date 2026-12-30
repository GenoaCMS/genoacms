#ifndef PACMAN_GAME_H
#define PACMAN_GAME_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "blame.h"
#include "composition.h"

#define MAZE_COLUMNS 19
#define MAZE_ROWS 11
#define TILE 8
#define GHOSTS 4

typedef enum {
    RIGHT,
    DOWN,
    LEFT,
    UP
} Direction;

typedef struct {
    Node *skin;
    int x;
    int y;
    Direction direction;
} Figure;

typedef struct {
    Figure player;
    Figure ghosts[GHOSTS];
    size_t ghost_count;
    bool dots[MAZE_ROWS][MAZE_COLUMNS];
    int dots_left;
    int score;
    int lives;
    uint32_t frame;
    uint32_t chance;
    Direction wanted;
} Game;

const char *game_check(const Node *root, Blame *blame);

void game_start(Game *game, const Node *root);

void game_steer(Game *game, Direction wanted);

void game_step(Game *game);

bool game_is_wall(int column, int row);

const char *game_status(const Game *game);

#endif
