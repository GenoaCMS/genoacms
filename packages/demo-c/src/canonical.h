#ifndef PACMAN_CANONICAL_H
#define PACMAN_CANONICAL_H

#include <stdint.h>

#include "buffer.h"
#include "json.h"

#define DIGEST_SIZE 32

void canonical_write(const Json *node, Buffer *canonical);

void sha256_of(Text bytes, uint8_t digest[DIGEST_SIZE]);

void sha256_hex(Text bytes, char hex[2 * DIGEST_SIZE + 1]);

#endif
