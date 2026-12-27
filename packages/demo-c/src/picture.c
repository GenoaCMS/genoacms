#include "picture.h"

#include <string.h>

#define LARGEST_SIDE 16
#define HEADER_SIZE 8
#define PIXEL_SIZE 4
#define CROWN_WIDTH 8
#define CROWN_HEIGHT 4
#define DOT 2

typedef struct {
    uint8_t red, green, blue;
} Color;

static const Color BACKGROUND = { 0x00, 0x00, 0x00 };
static const Color WALL = { 0x1d, 0x2f, 0x8f };
static const Color CRUMB = { 0xf4, 0xe3, 0xc1 };
static const Color PLAIN = { 0x80, 0x80, 0x80 };

static int hex_value(char character)
{
    static const char digits[] = "0123456789abcdef";
    char lower = character >= 'A' && character <= 'F' ? (char)(character - 'A' + 'a') : character;
    const char *found = lower == '\0' ? NULL : strchr(digits, lower);
    return found == NULL ? -1 : (int)(found - digits);
}

static bool read_color(Text written, Color *color)
{
    if (written.length != 7 || written.at[0] != '#') return false;
    uint8_t parts[3];
    for (size_t i = 0; i < 3; i++) {
        int high = hex_value(written.at[1 + 2 * i]);
        int low = hex_value(written.at[2 + 2 * i]);
        if (high < 0 || low < 0) return false;
        parts[i] = (uint8_t)(high * 16 + low);
    }
    *color = (Color){ parts[0], parts[1], parts[2] };
    return true;
}

static void append_pixel(Buffer *picture, Color color, uint8_t alpha)
{
    uint8_t pixel[PIXEL_SIZE] = { color.red, color.green, color.blue, alpha };
    buffer_append(picture, pixel, sizeof pixel);
}

// DEMOS.CONTENT-3, WASM.CONSUMER-2
static const char *draw_crown(const Node *node, Buffer *result)
{
    static const char *const shape[CROWN_HEIGHT] = { "#..##..#", "##.##.##", "########", "########" };
    const Value *written = composition_value(node, "color");
    Color color;
    if (written == NULL || written->written->kind != JSON_STRING || !read_color(written->written->text, &color)) {
        return "the color is not #rrggbb";
    }
    buffer_append_u32(result, CROWN_WIDTH);
    buffer_append_u32(result, CROWN_HEIGHT);
    for (int y = 0; y < CROWN_HEIGHT; y++) {
        for (int x = 0; x < CROWN_WIDTH; x++) append_pixel(result, color, shape[y][x] == '#' ? 0xff : 0);
    }
    return NULL;
}

const Registration picture_components[] = {
    { "pacmanCrown", draw_crown },
    { NULL, NULL }
};

static uint8_t blended(uint8_t over, uint8_t under, uint8_t alpha)
{
    return (uint8_t)((over * alpha + under * (255 - alpha) + 127) / 255);
}

static void paint(Canvas *canvas, int x, int y, Color color, uint8_t alpha)
{
    if (x < 0 || x >= CANVAS_WIDTH || y < 0 || y >= CANVAS_HEIGHT) return;
    uint8_t *pixel = canvas->pixels[y][x];
    pixel[0] = blended(color.red, pixel[0], alpha);
    pixel[1] = blended(color.green, pixel[1], alpha);
    pixel[2] = blended(color.blue, pixel[2], alpha);
}

static void fill(Canvas *canvas, int left, int top, int size, Color color)
{
    for (int y = top; y < top + size; y++) {
        for (int x = left; x < left + size; x++) paint(canvas, x, y, color, 0xff);
    }
}

static void draw_tile(Canvas *canvas, const Game *game, int column, int row)
{
    int left = column * TILE;
    int top = row * TILE;
    fill(canvas, left, top, TILE, game_is_wall(column, row) ? WALL : BACKGROUND);
    if (game->dots[row][column]) fill(canvas, left + (TILE - DOT) / 2, top + (TILE - DOT) / 2, DOT, CRUMB);
}

static void draw_maze(Canvas *canvas, const Game *game)
{
    for (int row = 0; row < MAZE_ROWS; row++) {
        for (int column = 0; column < MAZE_COLUMNS; column++) draw_tile(canvas, game, column, row);
    }
}

// WASM.CONSUMER-2
static bool is_picture(Text bytes)
{
    if (bytes.length < HEADER_SIZE) return false;
    uint32_t width = read_u32((const uint8_t *)bytes.at);
    uint32_t height = read_u32((const uint8_t *)bytes.at + 4);
    return width >= 1 && width <= LARGEST_SIDE && height >= 1 && height <= LARGEST_SIDE
        && bytes.length == HEADER_SIZE + (size_t)width * height * PIXEL_SIZE;
}

// WASM.CONSUMER-2
static void draw_picture(Canvas *canvas, Text picture, int center_x, int center_y)
{
    const uint8_t *bytes = (const uint8_t *)picture.at;
    int width = (int)read_u32(bytes);
    int height = (int)read_u32(bytes + 4);
    const uint8_t *pixel = bytes + HEADER_SIZE;
    for (int y = 0; y < height; y++) {
        for (int x = 0; x < width; x++, pixel += PIXEL_SIZE) {
            Color color = { pixel[0], pixel[1], pixel[2] };
            paint(canvas, center_x - width / 2 + x, center_y - height / 2 + y, color, pixel[3]);
        }
    }
}

// WASM.CONSUMER-2
static bool wear_skin(const Figure *figure, uint32_t frame, Text *picture)
{
    if (figure->skin == NULL) return false;
    Buffer passthrough = { 0 };
    buffer_append_u32(&passthrough, frame);
    buffer_append_u32(&passthrough, (uint32_t)figure->direction);
    bool ran = run_node(figure->skin, buffer_text(&passthrough), picture_components);
    buffer_free(&passthrough);
    if (!ran) return false;
    *picture = buffer_text(&figure->skin->result);
    if (is_picture(*picture)) return true;
    run_leave_out(figure->skin, "not-a-picture");
    return false;
}

static void draw_figure(Canvas *canvas, const Figure *figure, uint32_t frame)
{
    Text picture;
    if (wear_skin(figure, frame, &picture)) draw_picture(canvas, picture, figure->x + TILE / 2, figure->y + TILE / 2);
    else fill(canvas, figure->x, figure->y, TILE, PLAIN);
}

void picture_draw(Game *game, Canvas *canvas)
{
    draw_maze(canvas, game);
    for (size_t i = 0; i < game->ghost_count; i++) draw_figure(canvas, &game->ghosts[i], game->frame);
    draw_figure(canvas, &game->player, game->frame);
}

void picture_write_ppm(const Canvas *canvas, FILE *out)
{
    fprintf(out, "P6\n%d %d\n255\n", CANVAS_WIDTH, CANVAS_HEIGHT);
    fwrite(canvas->pixels, 1, sizeof canvas->pixels, out);
}
