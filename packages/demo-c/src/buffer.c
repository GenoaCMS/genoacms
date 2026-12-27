#include "buffer.h"

#include <stdlib.h>
#include <string.h>

#include "arena.h"

static void reserve(Buffer *buffer, size_t more)
{
    if (more > SIZE_MAX / 2 - buffer->length) die_out_of_memory();
    size_t needed = buffer->length + more;
    if (needed <= buffer->capacity) return;
    size_t capacity = buffer->capacity == 0 ? 256 : buffer->capacity;
    while (capacity < needed) capacity *= 2;
    uint8_t *bytes = realloc(buffer->bytes, capacity);
    if (bytes == NULL) die_out_of_memory();
    buffer->bytes = bytes;
    buffer->capacity = capacity;
}

void buffer_append(Buffer *buffer, const void *bytes, size_t length)
{
    if (length == 0) return;
    reserve(buffer, length);
    memcpy(buffer->bytes + buffer->length, bytes, length);
    buffer->length += length;
}

void buffer_append_text(Buffer *buffer, Text text)
{
    buffer_append(buffer, text.at, text.length);
}

void buffer_append_string(Buffer *buffer, const char *string)
{
    buffer_append_text(buffer, text_of(string));
}

void buffer_append_byte(Buffer *buffer, uint8_t byte)
{
    buffer_append(buffer, &byte, 1);
}

static void append_little_endian(Buffer *buffer, uint64_t value, size_t size)
{
    for (size_t i = 0; i < size; i++) buffer_append_byte(buffer, (uint8_t)(value >> (8 * i)));
}

void buffer_append_u32(Buffer *buffer, uint32_t value)
{
    append_little_endian(buffer, value, 4);
}

void buffer_append_f64(Buffer *buffer, double value)
{
    uint64_t bits;
    memcpy(&bits, &value, sizeof bits);
    append_little_endian(buffer, bits, 8);
}

Text buffer_text(const Buffer *buffer)
{
    if (buffer->length == 0) return (Text){ "", 0 };
    return (Text){ (const char *)buffer->bytes, buffer->length };
}

void buffer_clear(Buffer *buffer)
{
    buffer->length = 0;
}

void buffer_free(Buffer *buffer)
{
    free(buffer->bytes);
    *buffer = (Buffer){ 0 };
}

uint32_t read_u32(const uint8_t *bytes)
{
    return (uint32_t)bytes[0] | (uint32_t)bytes[1] << 8 | (uint32_t)bytes[2] << 16 | (uint32_t)bytes[3] << 24;
}
