#ifndef PACMAN_VALUES_H
#define PACMAN_VALUES_H

#include "buffer.h"
#include "composition.h"
#include "text.h"

const char *values_write(const Node *node, Text passthrough, Buffer *values);

#endif
