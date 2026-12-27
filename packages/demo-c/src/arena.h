#ifndef PACMAN_ARENA_H
#define PACMAN_ARENA_H

#include <stddef.h>
#include <stdnoreturn.h>

#include "text.h"

noreturn void die_out_of_memory(void);

void *arena_take(size_t size);

void *arena_take_array(size_t count, size_t size);

Text arena_copy(const void *bytes, size_t length);

const char *arena_format(const char *format, ...) __attribute__((format(printf, 1, 2), nonnull(1)));

#endif
