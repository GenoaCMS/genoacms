#include "envelope.h"

#include <openssl/evp.h>
#include <openssl/opensslv.h>

#include "base64.h"
#include "canonical.h"

#if OPENSSL_VERSION_NUMBER < 0x30500000L
#error "pacman needs OpenSSL 3.5 or later, which knows ML-DSA and SLH-DSA"
#endif

static bool names_an_algorithm(const Json *value)
{
    return json_is(value, JSON_STRING) && (text_is(value->text, ROOT_ALGORITHM) || text_is(value->text, SUBORDINATE_ALGORITHM));
}

// SIGNING.ENVELOPE-1
const char *envelope_read(const Json *document, Envelope *envelope)
{
    if (!json_is(document, JSON_OBJECT)) return "envelope-not-an-object";
    *envelope = (Envelope){
        .algorithm = json_member(document, "alg"),
        .key_id = json_member(document, "keyId"),
        .type = json_member(document, "type"),
        .payload = json_member(document, "payload"),
        .signature = json_member(document, "signature")
    };
    if (!names_an_algorithm(envelope->algorithm)) return "envelope-unknown-algorithm";
    if (!json_is_filled_string(envelope->key_id)) return "envelope-missing-key-id";
    if (!json_is_filled_string(envelope->type)) return "envelope-missing-type";
    if (!json_is(envelope->signature, JSON_STRING)) return "envelope-missing-signature";
    if (envelope->payload == NULL) return "envelope-missing-payload";
    return NULL;
}

// SIGNING.ENVELOPE-5, SIGNING.ENVELOPE-6
const char *envelope_check_header(const Envelope *envelope, const char *type, const char *algorithm)
{
    if (!text_is(envelope->type->text, type)) return "envelope-wrong-type";
    if (!text_is(envelope->algorithm->text, algorithm)) return "envelope-algorithm-mismatch";
    return NULL;
}

static void append_member(Buffer *canonical, const char *opening, const Json *value)
{
    buffer_append_string(canonical, opening);
    canonical_write(value, canonical);
}

// SIGNING.ENVELOPE-2
static void signed_digest(const Envelope *envelope, uint8_t digest[DIGEST_SIZE])
{
    Buffer canonical = { 0 };
    append_member(&canonical, "{\"alg\":", envelope->algorithm);
    append_member(&canonical, ",\"keyId\":", envelope->key_id);
    append_member(&canonical, ",\"payload\":", envelope->payload);
    append_member(&canonical, ",\"type\":", envelope->type);
    buffer_append_byte(&canonical, '}');
    sha256_of(buffer_text(&canonical), digest);
    buffer_free(&canonical);
}

// SIGNING.ENVELOPE-3
static bool signature_verifies(const char *algorithm, Text public_key, Text signature, const uint8_t digest[DIGEST_SIZE])
{
    EVP_PKEY *key = EVP_PKEY_new_raw_public_key_ex(NULL, algorithm, NULL, (const unsigned char *)public_key.at, public_key.length);
    EVP_MD_CTX *context = EVP_MD_CTX_new();
    bool verified = key != NULL && context != NULL
        && EVP_DigestVerifyInit_ex(context, NULL, NULL, NULL, NULL, key, NULL) == 1
        && EVP_DigestVerify(context, (const unsigned char *)signature.at, signature.length, digest, DIGEST_SIZE) == 1;
    EVP_MD_CTX_free(context);
    EVP_PKEY_free(key);
    return verified;
}

// SIGNING.ENVELOPE-5
const char *envelope_check_signature(const Envelope *envelope, Text public_key)
{
    Buffer signature = { 0 };
    if (!base64_decode(envelope->signature->text, &signature)) {
        buffer_free(&signature);
        return "envelope-signature-not-base64";
    }
    uint8_t digest[DIGEST_SIZE];
    signed_digest(envelope, digest);
    const char *algorithm = text_is(envelope->algorithm->text, ROOT_ALGORITHM) ? ROOT_ALGORITHM : SUBORDINATE_ALGORITHM;
    bool verified = signature_verifies(algorithm, public_key, buffer_text(&signature), digest);
    buffer_free(&signature);
    return verified ? NULL : "envelope-signature-invalid";
}
