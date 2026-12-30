#ifndef PACMAN_TEXT_H
#define PACMAN_TEXT_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

typedef struct {
    const char *at;
    size_t length;
} Text;

Text text_of(const char *string);

bool text_equals(Text left, Text right);

bool text_is(Text text, const char *string);

Text text_trimmed(Text text);

void text_print_safely(FILE *out, Text text);

size_t utf8_read(const char *at, const char *end, uint32_t *code_point);

size_t utf8_write(uint32_t code_point, char *out);

#endif
