#ifndef PACMAN_COMPOSITION_H
#define PACMAN_COMPOSITION_H

#include <stdbool.h>

#include "blame.h"
#include "buffer.h"
#include "json.h"
#include "registry.h"
#include "text.h"

typedef struct Node Node;

typedef struct {
    Text key;
    Text prop;
    const Json *written;
    bool slot;
    Node **children;
    size_t child_count;
} Value;

struct Module;

struct Node {
    Text component;
    Text name;
    bool dynamic;
    Value *values;
    size_t value_count;
    Text code;
    double max_fuel;
    double max_depth;
    struct Module *module;
    const char *skipped;
    Buffer result;
};

const char *composition_read(Registry *registry, Text name, Node **root, Blame *blame);

const Value *composition_value(const Node *node, const char *prop);

#endif
