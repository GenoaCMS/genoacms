#include "registry.h"

#include <math.h>
#include <string.h>

#include "arena.h"
#include "base64.h"
#include "canonical.h"

#define MANIFEST_TYPE "genoacms.keyRegistry.v2"

static const char *const MANIFEST_MEMBERS[] = { "sequence", "current", "keys", NULL };
static const char *const ENTRY_MEMBERS[] = { "keyId", "alg", "digest", "createdAt", "supersededAt", "revokedAt", NULL };
static const char *const ENTRY_MOMENTS[] = { "createdAt", "supersededAt", "revokedAt", NULL };

static bool is_listed(Text name, const char *const *allowed)
{
    for (; *allowed != NULL; allowed++) {
        if (text_is(name, *allowed)) return true;
    }
    return false;
}

static bool has_only(const Json *object, const char *const *allowed)
{
    for (const Json *member = object->first; member != NULL; member = member->next) {
        if (!is_listed(member->name->text, allowed)) return false;
    }
    return true;
}

static bool is_integer_from(const Json *value, double lowest)
{
    return json_is(value, JSON_NUMBER) && isfinite(value->number) && floor(value->number) == value->number
        && value->number >= lowest;
}

static bool is_digest(const Json *value)
{
    if (!json_is(value, JSON_STRING) || value->text.length != 2 * DIGEST_SIZE) return false;
    for (size_t i = 0; i < value->text.length; i++) {
        if (value->text.at[i] == '\0' || strchr("0123456789abcdef", value->text.at[i]) == NULL) return false;
    }
    return true;
}

static bool begins_with(Text text, Text beginning)
{
    return beginning.length <= text.length && memcmp(text.at, beginning.at, beginning.length) == 0;
}

static const char *check_moments(const Json *entry)
{
    if (json_member(entry, "createdAt") == NULL) return "registry-entry-missing-created-at";
    for (const char *const *member = ENTRY_MOMENTS; *member != NULL; member++) {
        const Json *moment = json_member(entry, *member);
        if (moment != NULL && !is_integer_from(moment, 0)) return "registry-entry-moment-invalid";
    }
    return NULL;
}

// SIGNING.REGISTRY-1
static const char *check_entry(const Json *entry)
{
    if (!json_is(entry, JSON_OBJECT)) return "registry-entry-not-an-object";
    const Json *key_id = json_member(entry, "keyId");
    const Json *algorithm = json_member(entry, "alg");
    const Json *digest = json_member(entry, "digest");
    if (!json_is_filled_string(key_id)) return "registry-entry-missing-key-id";
    if (!has_only(entry, ENTRY_MEMBERS)) return "registry-entry-unexpected-member";
    if (!json_is(algorithm, JSON_STRING) || !text_is(algorithm->text, SUBORDINATE_ALGORITHM)) return "registry-entry-wrong-algorithm";
    if (!is_digest(digest)) return "registry-entry-digest-malformed";
    if (!begins_with(digest->text, key_id->text)) return "registry-entry-digest-mismatch";
    return check_moments(entry);
}

static Key *listed_key(const Registry *registry, Text key_id)
{
    for (size_t i = 0; i < registry->count; i++) {
        if (text_equals(registry->keys[i].key_id, key_id)) return &registry->keys[i];
    }
    return NULL;
}

static const char *read_keys(Registry *registry, const Json *entries)
{
    registry->keys = arena_take_array(entries->count, sizeof *registry->keys);
    for (const Json *entry = entries->first; entry != NULL; entry = entry->next) {
        const char *reason = check_entry(entry);
        if (reason != NULL) return reason;
        Text key_id = json_member(entry, "keyId")->text;
        if (listed_key(registry, key_id) != NULL) return "registry-duplicate-key-id";
        registry->keys[registry->count++] = (Key){
            .key_id = key_id,
            .digest = json_member(entry, "digest")->text,
            .revoked = json_member(entry, "revokedAt") != NULL
        };
    }
    return NULL;
}

static const char *check_manifest(const Json *manifest)
{
    if (!json_is(manifest, JSON_OBJECT)) return "registry-not-an-object";
    if (!has_only(manifest, MANIFEST_MEMBERS)) return "registry-unexpected-member";
    const Json *keys = json_member(manifest, "keys");
    if (!is_integer_from(json_member(manifest, "sequence"), 1)) return "registry-sequence-not-a-positive-integer";
    if (!json_is_filled_string(json_member(manifest, "current"))) return "registry-missing-current";
    if (!json_is(keys, JSON_ARRAY)) return "registry-keys-not-an-array";
    if (keys->count == 0) return "registry-keys-empty";
    return NULL;
}

static const char *check_current(const Json *entries, Text current)
{
    for (const Json *entry = entries->first; entry != NULL; entry = entry->next) {
        if (!text_equals(json_member(entry, "keyId")->text, current)) continue;
        if (json_member(entry, "revokedAt") != NULL) return "registry-current-revoked";
        if (json_member(entry, "supersededAt") != NULL) return "registry-current-superseded";
        return NULL;
    }
    return "registry-current-not-listed";
}

// SIGNING.VERIFY-3, SIGNING.REGISTRY-1
static const char *read_manifest(Registry *registry, const Json *manifest, uint64_t minimum_sequence)
{
    const char *reason = check_manifest(manifest);
    if (reason != NULL) return reason;
    const Json *keys = json_member(manifest, "keys");
    reason = read_keys(registry, keys);
    if (reason != NULL) return reason;
    reason = check_current(keys, json_member(manifest, "current")->text);
    if (reason != NULL) return reason;
    // SIGNING.VERIFY-2
    if (json_member(manifest, "sequence")->number < (double)minimum_sequence) return "registry-rollback";
    return NULL;
}

static const char *verify_manifest(const Json *document, const uint8_t root_key[ROOT_KEY_SIZE], const Json **payload)
{
    Envelope envelope;
    const char *reason = envelope_read(document, &envelope);
    if (reason != NULL) return reason;
    reason = envelope_check_header(&envelope, MANIFEST_TYPE, ROOT_ALGORITHM);
    if (reason != NULL) return reason;
    *payload = envelope.payload;
    return envelope_check_signature(&envelope, (Text){ (const char *)root_key, ROOT_KEY_SIZE });
}

const char *registry_load(Registry *registry, const Source *source, const uint8_t root_key[ROOT_KEY_SIZE],
                          uint64_t minimum_sequence, Blame *blame)
{
    *registry = (Registry){ .source = source };
    Text path = text_of(MANIFEST_PATH);
    const Json *document, *manifest;
    const char *reason = source_document(source, path, &document, blame);
    if (reason != NULL) return reason;
    reason = verify_manifest(document, root_key, &manifest);
    if (reason == NULL) reason = read_manifest(registry, manifest, minimum_sequence);
    return reason == NULL ? NULL : blame_for(blame, BLAME_REFUSED, path, reason);
}

static bool holds_exactly_the_members_of_a_key_file(const Json *file)
{
    return json_is(file, JSON_OBJECT) && file->count == 3 && json_member(file, "keyId") != NULL
        && json_member(file, "alg") != NULL && json_member(file, "publicKey") != NULL;
}

static bool public_key_matching(const Json *encoded, Text digest, Text *public_key)
{
    Buffer decoded = { 0 };
    bool matching = json_is(encoded, JSON_STRING) && base64_decode(encoded->text, &decoded)
        && decoded.length == SUBORDINATE_KEY_SIZE;
    if (matching) {
        char hex[2 * DIGEST_SIZE + 1];
        sha256_hex(buffer_text(&decoded), hex);
        matching = text_is(digest, hex);
        *public_key = arena_copy(decoded.bytes, decoded.length);
    }
    buffer_free(&decoded);
    return matching;
}

// SIGNING.REGISTRY-2
static const char *read_key_file(const Json *file, Key *key)
{
    if (!holds_exactly_the_members_of_a_key_file(file)) return "key-file-mismatch";
    const Json *key_id = json_member(file, "keyId");
    const Json *algorithm = json_member(file, "alg");
    Text public_key;
    if (!json_is(key_id, JSON_STRING) || !text_equals(key_id->text, key->key_id)) return "key-file-mismatch";
    if (!json_is(algorithm, JSON_STRING) || !text_is(algorithm->text, SUBORDINATE_ALGORITHM)) return "key-file-mismatch";
    if (!public_key_matching(json_member(file, "publicKey"), key->digest, &public_key)) return "key-file-mismatch";
    key->public_key = public_key;
    return NULL;
}

static const char *fetch_key(const Source *source, Key *key, Blame *blame)
{
    if (key->public_key.length > 0) return NULL;
    Text path;
    if (!source_key_file_path(key->key_id, &path)) {
        return blame_for(blame, BLAME_REFUSED, text_of(MANIFEST_PATH), "key-unresolvable");
    }
    const Json *file;
    const char *reason = source_document(source, path, &file, blame);
    if (reason != NULL) return reason;
    reason = read_key_file(file, key);
    return reason == NULL ? NULL : blame_for(blame, BLAME_REFUSED, path, reason);
}

// SIGNING.VERIFY-1
static const char *find_key(const Registry *registry, const Json *document, const char *type, Envelope *envelope, Key **key)
{
    if (envelope_read(document, envelope) != NULL) return "not-an-envelope";
    if (!text_is(envelope->type->text, type)) return "envelope-wrong-type";
    *key = listed_key(registry, envelope->key_id->text);
    if (*key == NULL || (*key)->revoked) return "key-unresolvable";
    return envelope_check_header(envelope, type, SUBORDINATE_ALGORITHM);
}

// SIGNING.VERIFY-1
const char *registry_document(Registry *registry, Text path, const char *type, const Json **payload, Blame *blame)
{
    const Json *document;
    const char *reason = source_document(registry->source, path, &document, blame);
    if (reason != NULL) return reason;
    Envelope envelope;
    Key *key;
    reason = find_key(registry, document, type, &envelope, &key);
    if (reason != NULL) return blame_for(blame, BLAME_REFUSED, path, reason);
    reason = fetch_key(registry->source, key, blame);
    if (reason != NULL) return reason;
    reason = envelope_check_signature(&envelope, key->public_key);
    if (reason != NULL) return blame_for(blame, BLAME_REFUSED, path, reason);
    *payload = envelope.payload;
    return NULL;
}
