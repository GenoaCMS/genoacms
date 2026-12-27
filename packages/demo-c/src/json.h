#ifndef PACMAN_JSON_H
#define PACMAN_JSON_H

#include <stdbool.h>
#include <stddef.h>

#include "text.h"

#define JSON_LEVELS 512

typedef enum {
    JSON_NULL,
    JSON_BOOLEAN,
    JSON_NUMBER,
    JSON_STRING,
    JSON_ARRAY,
    JSON_OBJECT
} JsonKind;

typedef struct Json Json;

struct Json {
    JsonKind kind;
    Text written;
    Text text;
    double number;
    const Json *name;
    const Json *first;
    const Json *next;
    size_t count;
    const Json *const *members;
};

const Json *json_parse(Text document);

const Json *json_member(const Json *object, const char *name);

const Json *json_member_text(const Json *object, Text name);

bool json_is(const Json *node, JsonKind kind);

bool json_is_filled_string(const Json *node);

#endif
