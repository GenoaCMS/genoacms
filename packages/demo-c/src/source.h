#ifndef PACMAN_SOURCE_H
#define PACMAN_SOURCE_H

#include <stdbool.h>

#include "blame.h"
#include "json.h"
#include "text.h"

#define DOCUMENT_LIMIT (16 * 1024 * 1024)
#define MANIFEST_PATH ".genoacms/keys/public.json"

typedef struct {
    Text from;
    bool remote;
} Source;

Source source_from(const char *from);

const char *source_document(const Source *source, Text path, const Json **document, Blame *blame);

bool source_is_segment(Text text);

bool source_composition_path(Text name, Text *path);

bool source_publication_path(Text uid, Text publication_id, Text *path);

bool source_key_file_path(Text key_id, Text *path);

#endif
