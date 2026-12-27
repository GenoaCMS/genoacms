#ifndef PACMAN_BUFFER_H
#define PACMAN_BUFFER_H

#include <stddef.h>
#include <stdint.h>

#include "text.h"

typedef struct {
    uint8_t *bytes;
    size_t length;
    size_t capacity;
} Buffer;

void buffer_append(Buffer *buffer, const void *bytes, size_t length);

void buffer_append_text(Buffer *buffer, Text text);

void buffer_append_string(Buffer *buffer, const char *string);

void buffer_append_byte(Buffer *buffer, uint8_t byte);

void buffer_append_u32(Buffer *buffer, uint32_t value);

void buffer_append_f64(Buffer *buffer, double value);

Text buffer_text(const Buffer *buffer);

void buffer_clear(Buffer *buffer);

void buffer_free(Buffer *buffer);

uint32_t read_u32(const uint8_t *bytes);

#endif
