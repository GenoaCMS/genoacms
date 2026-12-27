#ifndef PACMAN_RUN_H
#define PACMAN_RUN_H

#include <stdbool.h>
#include <stdio.h>

#include "blame.h"
#include "buffer.h"
#include "composition.h"

typedef struct {
    const char *name;
    const char *(*run)(const Node *node, Buffer *result);
} Registration;

const char *run_check_supplied(const Node *root, const Registration *registered, Blame *blame);

bool run_node(Node *node, Text passthrough, const Registration *registered);

void run_leave_out(Node *node, const char *reason);

void run_print_left_out(FILE *out);

#endif
