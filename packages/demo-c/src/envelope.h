#ifndef PACMAN_ENVELOPE_H
#define PACMAN_ENVELOPE_H

#include "json.h"
#include "text.h"

#define ROOT_ALGORITHM "SLH-DSA-SHA2-128s"
#define SUBORDINATE_ALGORITHM "ML-DSA-65"
#define ROOT_KEY_SIZE 32
#define SUBORDINATE_KEY_SIZE 1952

typedef struct {
    const Json *algorithm;
    const Json *key_id;
    const Json *type;
    const Json *payload;
    const Json *signature;
} Envelope;

const char *envelope_read(const Json *document, Envelope *envelope);

const char *envelope_check_header(const Envelope *envelope, const char *type, const char *algorithm);

const char *envelope_check_signature(const Envelope *envelope, Text public_key);

#endif
