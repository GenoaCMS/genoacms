#include "game.h"

#include <stdio.h>
#include <stdlib.h>

#define PLAYER_SPEED 2
#define GHOST_SPEED 1
#define LIVES 3
#define DOT_POINTS 10
#define CAUGHT_WITHIN 6

static const char *const MAZE[MAZE_ROWS] = {
    "###################",
    "#........#........#",
    "#.##.###.#.###.##.#",
    "#.................#",
    "#.##.#.#####.#.##.#",
    "#....#...#...#....#",
    "####.###.#.###.####",
    "#....#.......#....#",
    "#.##.#.#####.#.##.#",
    "#.................#",
    "###################"
};

static const struct { int column, row; } PLAYER_START = { 9, 9 };
static const struct { int column, row; Direction direction; } GHOST_STARTS[GHOSTS] = {
    { 1, 1, RIGHT }, { 17, 1, LEFT }, { 9, 3, RIGHT }, { 17, 7, UP }
};

static const int STEP_X[] = { 1, 0, -1, 0 };
static const int STEP_Y[] = { 0, 1, 0, -1 };

bool game_is_wall(int column, int row)
{
    if (column < 0 || column >= MAZE_COLUMNS || row < 0 || row >= MAZE_ROWS) return true;
    return MAZE[row][column] == '#';
}

static Direction opposite(Direction direction)
{
    return (Direction)((direction + 2) % 4);
}

static bool is_between_tiles(const Figure *figure)
{
    return figure->x % TILE != 0 || figure->y % TILE != 0;
}

static bool is_open(const Figure *figure, Direction direction)
{
    return !game_is_wall(figure->x / TILE + STEP_X[direction], figure->y / TILE + STEP_Y[direction]);
}

static void advance(Figure *figure, int speed)
{
    figure->x += STEP_X[figure->direction] * speed;
    figure->y += STEP_Y[figure->direction] * speed;
}

static bool holds_slot(const Node *root, const char *prop)
{
    const Value *value = composition_value(root, prop);
    return value != NULL && value->slot;
}

// WASM.CONSUMER-2, WASM.CONSUMER-3
const char *game_check(const Node *root, Blame *blame)
{
    bool is_the_game = !root->dynamic && text_is(root->name, "pacmanGame")
        && holds_slot(root, "player") && holds_slot(root, "ghosts");
    return is_the_game ? NULL : blame_for(blame, BLAME_REFUSED, root->name, "not-the-game");
}

static Figure figure_at(Node *skin, int column, int row, Direction direction)
{
    return (Figure){ skin, column * TILE, row * TILE, direction };
}

static void place_figures(Game *game)
{
    game->player = figure_at(game->player.skin, PLAYER_START.column, PLAYER_START.row, LEFT);
    for (size_t i = 0; i < game->ghost_count; i++) {
        game->ghosts[i] = figure_at(game->ghosts[i].skin, GHOST_STARTS[i].column, GHOST_STARTS[i].row,
                                    GHOST_STARTS[i].direction);
    }
    game->wanted = LEFT;
}

static void eat(Game *game)
{
    bool *dot = &game->dots[game->player.y / TILE][game->player.x / TILE];
    if (!*dot) return;
    *dot = false;
    game->dots_left--;
    game->score += DOT_POINTS;
}

static void lay_dots(Game *game)
{
    for (int row = 0; row < MAZE_ROWS; row++) {
        for (int column = 0; column < MAZE_COLUMNS; column++) {
            game->dots[row][column] = !game_is_wall(column, row);
            game->dots_left += game->dots[row][column];
        }
    }
}

// WASM.CONSUMER-2
static void take_skins(Game *game, const Node *root)
{
    const Value *player = composition_value(root, "player");
    const Value *ghosts = composition_value(root, "ghosts");
    game->player.skin = player->child_count > 0 ? player->children[0] : NULL;
    game->ghost_count = ghosts->child_count < GHOSTS ? ghosts->child_count : GHOSTS;
    for (size_t i = 0; i < game->ghost_count; i++) game->ghosts[i].skin = ghosts->children[i];
}

void game_start(Game *game, const Node *root)
{
    *game = (Game){ .lives = LIVES, .chance = 1 };
    take_skins(game, root);
    place_figures(game);
    lay_dots(game);
    eat(game);
}

void game_steer(Game *game, Direction wanted)
{
    game->wanted = wanted;
}

static void move_player(Game *game)
{
    Figure *player = &game->player;
    if (game->wanted == opposite(player->direction)) player->direction = game->wanted;
    if (!is_between_tiles(player)) {
        eat(game);
        if (is_open(player, game->wanted)) player->direction = game->wanted;
        if (!is_open(player, player->direction)) return;
    }
    advance(player, PLAYER_SPEED);
}

static uint32_t draw_lot(Game *game)
{
    game->chance = game->chance * 1103515245u + 12345u;
    return game->chance >> 16;
}

static int distance_after(const Figure *ghost, Direction direction, const Figure *target)
{
    int across = ghost->x + STEP_X[direction] * TILE - target->x;
    int down = ghost->y + STEP_Y[direction] * TILE - target->y;
    return across * across + down * down;
}

static size_t ways_on(const Figure *ghost, Direction ways[4])
{
    size_t count = 0;
    for (Direction way = RIGHT; way <= UP; way++) {
        if (way != opposite(ghost->direction) && is_open(ghost, way)) ways[count++] = way;
    }
    if (count == 0) ways[count++] = opposite(ghost->direction);
    return count;
}

static Direction chosen_way(Game *game, const Figure *ghost, size_t index)
{
    Direction ways[4];
    size_t count = ways_on(ghost, ways);
    if (draw_lot(game) % (GHOSTS + 1) <= index) return ways[draw_lot(game) % count];
    Direction best = ways[0];
    for (size_t i = 1; i < count; i++) {
        if (distance_after(ghost, ways[i], &game->player) < distance_after(ghost, best, &game->player)) best = ways[i];
    }
    return best;
}

static void move_ghosts(Game *game)
{
    for (size_t i = 0; i < game->ghost_count; i++) {
        Figure *ghost = &game->ghosts[i];
        if (!is_between_tiles(ghost)) ghost->direction = chosen_way(game, ghost, i);
        advance(ghost, GHOST_SPEED);
    }
}

static bool is_caught(const Game *game)
{
    for (size_t i = 0; i < game->ghost_count; i++) {
        if (abs(game->ghosts[i].x - game->player.x) < CAUGHT_WITHIN
            && abs(game->ghosts[i].y - game->player.y) < CAUGHT_WITHIN) return true;
    }
    return false;
}

static bool is_over(const Game *game)
{
    return game->lives == 0 || game->dots_left == 0;
}

void game_step(Game *game)
{
    game->frame++;
    if (is_over(game)) return;
    move_player(game);
    move_ghosts(game);
    if (!is_caught(game)) return;
    game->lives--;
    if (game->lives > 0) place_figures(game);
}

static const char *verdict_of(const Game *game)
{
    if (game->lives == 0) return "game over";
    return game->dots_left == 0 ? "you win" : "arrows steer";
}

const char *game_status(const Game *game)
{
    static char status[80];
    snprintf(status, sizeof status, "score %d   lives %d   %s, q quits", game->score, game->lives, verdict_of(game));
    return status;
}
