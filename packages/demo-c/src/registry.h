#ifndef PACMAN_REGISTRY_H
#define PACMAN_REGISTRY_H

#include <stdbool.h>
#include <stdint.h>

#include "blame.h"
#include "envelope.h"
#include "json.h"
#include "source.h"

typedef struct {
    Text key_id;
    Text digest;
    bool revoked;
    Text public_key;
} Key;

typedef struct {
    const Source *source;
    Key *keys;
    size_t count;
} Registry;

const char *registry_load(Registry *registry, const Source *source, const uint8_t root_key[ROOT_KEY_SIZE],
                          uint64_t minimum_sequence, Blame *blame);

const char *registry_document(Registry *registry, Text path, const char *type, const Json **payload, Blame *blame);

#endif
