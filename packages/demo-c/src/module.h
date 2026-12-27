#ifndef PACMAN_MODULE_H
#define PACMAN_MODULE_H

#include "buffer.h"
#include "text.h"

typedef struct Module Module;

const char *module_instantiate(Text code, Module **instance);

const char *module_call(Module *instance, Text values, Buffer *result, double max_fuel, double max_depth);

void module_release_all(void);

#endif
