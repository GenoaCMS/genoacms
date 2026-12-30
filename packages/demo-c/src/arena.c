#include "arena.h"

#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHUNK_SIZE (1024 * 1024)

typedef struct Chunk {
    struct Chunk *next;
    size_t used;
    size_t size;
    max_align_t bytes[];
} Chunk;

static Chunk *chunks;

noreturn void die_out_of_memory(void)
{
    fputs("out-of-memory\n", stderr);
    exit(EXIT_FAILURE);
}

static Chunk *chunk_of(size_t size)
{
    if (size > SIZE_MAX - sizeof(Chunk)) die_out_of_memory();
    Chunk *chunk = calloc(1, sizeof(Chunk) + size);
    if (chunk == NULL) die_out_of_memory();
    chunk->size = size;
    chunk->next = chunks;
    chunks = chunk;
    return chunk;
}

static size_t aligned(size_t size)
{
    size_t unit = sizeof(max_align_t);
    if (size > SIZE_MAX - unit) die_out_of_memory();
    return (size + unit - 1) / unit * unit;
}

void *arena_take(size_t size)
{
    size_t wanted = aligned(size);
    Chunk *chunk = chunks;
    if (chunk == NULL || chunk->size - chunk->used < wanted) {
        chunk = chunk_of(wanted > CHUNK_SIZE ? wanted : CHUNK_SIZE);
    }
    void *taken = (char *)chunk->bytes + chunk->used;
    chunk->used += wanted;
    return taken;
}

void *arena_take_array(size_t count, size_t size)
{
    if (size != 0 && count > SIZE_MAX / size) die_out_of_memory();
    return arena_take(count * size);
}

Text arena_copy(const void *bytes, size_t length)
{
    if (length == SIZE_MAX) die_out_of_memory();
    char *copy = arena_take(length + 1);
    if (length > 0) memcpy(copy, bytes, length);
    return (Text){ copy, length };
}

const char *arena_format(const char *format, ...)
{
    va_list arguments;
    va_start(arguments, format);
    int length = vsnprintf(NULL, 0, format, arguments);
    va_end(arguments);
    if (length < 0) die_out_of_memory();
    char *formatted = arena_take((size_t)length + 1);
    va_start(arguments, format);
    vsnprintf(formatted, (size_t)length + 1, format, arguments);
    va_end(arguments);
    return formatted;
}
