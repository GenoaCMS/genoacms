#include "canonical.h"

#include <openssl/evp.h>
#include <openssl/sha.h>
#include <stdio.h>
#include <stdlib.h>

static void write_member(const Json *member, Buffer *canonical)
{
    buffer_append_text(canonical, member->name->written);
    buffer_append_byte(canonical, ':');
    canonical_write(member, canonical);
}

static void write_object(const Json *object, Buffer *canonical)
{
    buffer_append_byte(canonical, '{');
    for (size_t i = 0; i < object->count; i++) {
        if (i > 0) buffer_append_byte(canonical, ',');
        write_member(object->members[i], canonical);
    }
    buffer_append_byte(canonical, '}');
}

static void write_array(const Json *array, Buffer *canonical)
{
    buffer_append_byte(canonical, '[');
    for (const Json *item = array->first; item != NULL; item = item->next) {
        if (item != array->first) buffer_append_byte(canonical, ',');
        canonical_write(item, canonical);
    }
    buffer_append_byte(canonical, ']');
}

// SIGNING.ENVELOPE-2, WASM.CONSUMER-1
void canonical_write(const Json *node, Buffer *canonical)
{
    switch (node->kind) {
    case JSON_OBJECT: write_object(node, canonical); break;
    case JSON_ARRAY: write_array(node, canonical); break;
    default: buffer_append_text(canonical, node->written);
    }
}

void sha256_of(Text bytes, uint8_t digest[DIGEST_SIZE])
{
    if (SHA256((const unsigned char *)bytes.at, bytes.length, digest) == NULL) {
        fputs("sha256-unavailable\n", stderr);
        exit(EXIT_FAILURE);
    }
}

void sha256_hex(Text bytes, char hex[2 * DIGEST_SIZE + 1])
{
    uint8_t digest[DIGEST_SIZE];
    sha256_of(bytes, digest);
    for (size_t i = 0; i < DIGEST_SIZE; i++) snprintf(hex + 2 * i, 3, "%02x", digest[i]);
}
