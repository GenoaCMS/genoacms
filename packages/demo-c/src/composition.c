#include "composition.h"

#include <math.h>

#include "arena.h"
#include "source.h"

#define TREE_TYPE "genoacms.compositionTree.v1"
#define PUBLICATION_TYPE "genoacms.componentPublication.v1"
#define PLATFORM "wasm"

typedef struct {
    const char *member;
    bool (*holds)(const Json *value);
    const char *reason;
} Rule;

typedef struct Publication {
    Text uid;
    Text publication_id;
    Text path;
    const Json *payload;
    struct Publication *next;
} Publication;

typedef struct {
    Registry *registry;
    Text tree_path;
    Publication *publications;
    Blame *blame;
} Composing;

static bool is_string(const Json *value)
{
    return json_is(value, JSON_STRING);
}

static bool is_number(const Json *value)
{
    return json_is(value, JSON_NUMBER);
}

static bool is_boolean(const Json *value)
{
    return json_is(value, JSON_BOOLEAN);
}

static bool is_object(const Json *value)
{
    return json_is(value, JSON_OBJECT);
}

static bool is_text(const Json *value, const char *text)
{
    return is_string(value) && text_is(value->text, text);
}

static bool is_component_type(const Json *value)
{
    return is_text(value, "prebuilt") || is_text(value, "dynamic");
}

static bool is_encoding(const Json *value)
{
    return is_text(value, "text") || is_text(value, "base64");
}

static bool is_string_list(const Json *value)
{
    if (!json_is(value, JSON_ARRAY)) return false;
    for (const Json *item = value->first; item != NULL; item = item->next) {
        if (!is_string(item)) return false;
    }
    return true;
}

static bool is_ceiling(const Json *value)
{
    return is_number(value) && isfinite(value->number) && floor(value->number) == value->number && value->number > 0;
}

static bool are_ceilings(const Json *value)
{
    return is_ceiling(json_member(value, "maxFuel")) && is_ceiling(json_member(value, "maxDepth"))
        && is_ceiling(json_member(value, "maxAllocation"));
}

// SDK.READ-3
static bool is_reference(const Json *value)
{
    return is_object(value) && value->count == 2 && json_is_filled_string(json_member(value, "collection"))
        && json_is_filled_string(json_member(value, "id"));
}

static bool is_reference_list(const Json *value)
{
    if (!json_is(value, JSON_ARRAY) || value->count == 0) return false;
    for (const Json *item = value->first; item != NULL; item = item->next) {
        if (!is_reference(item)) return false;
    }
    return true;
}

// SDK.READ-2, SDK.READ-3
static bool is_node_list(const Json *value)
{
    return json_is(value, JSON_ARRAY) && !is_string_list(value) && !is_reference_list(value);
}

static const char *check_tree(const Json *node);

static const char *check_value(const Json *value)
{
    if (is_boolean(value) || is_number(value) || is_string(value)) return NULL;
    if (!json_is(value, JSON_ARRAY)) return "node-attribute-not-a-value";
    if (!is_node_list(value)) return NULL;
    for (const Json *child = value->first; child != NULL; child = child->next) {
        const char *reason = check_tree(child);
        if (reason != NULL) return reason;
    }
    return NULL;
}

// SDK.READ-2
static const char *check_node(const Json *node)
{
    const Json *uid = json_member(node, "uid");
    const Json *publication_id = json_member(node, "publicationId");
    if (!is_object(node)) return "node-not-an-object";
    if (!json_is_filled_string(json_member(node, "component"))) return "node-missing-component";
    if (!is_component_type(json_member(node, "type"))) return "node-unknown-type";
    if (publication_id != NULL && !is_string(publication_id)) return "node-publication-id-not-a-string";
    if (uid != NULL && !is_string(uid)) return "node-uid-not-a-string";
    if ((uid == NULL) != (publication_id == NULL)) return "node-half-pinned";
    if (json_member(node, "nodeUid") != NULL) return "node-uid-unexpected";
    if (!is_object(json_member(node, "data"))) return "node-missing-data";
    return NULL;
}

static const char *check_tree(const Json *node)
{
    const char *reason = check_node(node);
    if (reason != NULL) return reason;
    const Json *data = json_member(node, "data");
    for (const Json *value = data->first; value != NULL; value = value->next) {
        reason = check_value(value);
        if (reason != NULL) return reason;
    }
    return NULL;
}

static const char *first_broken(const Json *object, const Rule *rules, size_t count)
{
    for (size_t i = 0; i < count; i++) {
        if (!rules[i].holds(json_member(object, rules[i].member))) return rules[i].reason;
    }
    return NULL;
}

// SDK.PUBLICATION-1
static const char *check_executable(const Json *executable)
{
    static const Rule rules[] = {
        { "platform", json_is_filled_string, "executable-missing-platform" },
        { "compiledAt", is_number, "executable-missing-compiled-at" },
        { "executableCode", json_is_filled_string, "executable-missing-code" },
        { "ceilings", are_ceilings, "executable-missing-ceilings" },
        { "encoding", is_encoding, "executable-unknown-encoding" },
        { "platformBound", is_boolean, "executable-missing-platform-bound" }
    };
    if (!is_object(executable)) return "executable-not-an-object";
    return first_broken(executable, rules, sizeof rules / sizeof *rules);
}

static bool claims_a_platform_of_an_earlier_one(const Json *executables, const Json *executable)
{
    Text platform = json_member(executable, "platform")->text;
    for (const Json *earlier = executables->first; earlier != executable; earlier = earlier->next) {
        if (text_equals(json_member(earlier, "platform")->text, platform)) return true;
    }
    return false;
}

static const char *check_executables(const Json *payload)
{
    const Json *executables = json_member(payload, "executables");
    if (is_text(json_member(payload, "type"), "prebuilt")) {
        return executables == NULL ? NULL : "publication-unexpected-executables";
    }
    if (!json_is(executables, JSON_ARRAY) || executables->count == 0) return "publication-missing-executables";
    for (const Json *executable = executables->first; executable != NULL; executable = executable->next) {
        const char *reason = check_executable(executable);
        if (reason != NULL) return reason;
    }
    for (const Json *executable = executables->first; executable != NULL; executable = executable->next) {
        if (claims_a_platform_of_an_earlier_one(executables, executable)) return "publication-duplicate-platforms";
    }
    return NULL;
}

// SDK.PUBLICATION-1
static const char *check_publication(const Json *payload)
{
    static const Rule rules[] = {
        { "uid", json_is_filled_string, "publication-missing-uid" },
        { "publicationId", json_is_filled_string, "publication-missing-publication-id" },
        { "publisherId", json_is_filled_string, "publication-missing-publisher-id" },
        { "publishedAt", is_number, "publication-missing-published-at" },
        { "note", is_string, "publication-missing-note" },
        { "type", is_component_type, "publication-unknown-type" },
        { "name", json_is_filled_string, "publication-missing-name" },
        { "attributes", is_object, "publication-missing-attributes" },
        { "attributeOrder", is_string_list, "publication-missing-attribute-order" }
    };
    if (!is_object(payload)) return "publication-not-an-object";
    const char *reason = first_broken(payload, rules, sizeof rules / sizeof *rules);
    return reason != NULL ? reason : check_executables(payload);
}

static Publication *known_publication(const Composing *composing, Text uid, Text publication_id)
{
    for (Publication *known = composing->publications; known != NULL; known = known->next) {
        if (text_equals(known->uid, uid) && text_equals(known->publication_id, publication_id)) return known;
    }
    return NULL;
}

static const char *refuse_tree(const Composing *composing, const char *reason)
{
    return blame_for(composing->blame, BLAME_REFUSED, composing->tree_path, reason);
}

static const char *fetch_publication(Composing *composing, Publication *publication)
{
    const char *reason = registry_document(composing->registry, publication->path, PUBLICATION_TYPE,
                                           &publication->payload, composing->blame);
    if (reason != NULL) return reason;
    reason = check_publication(publication->payload);
    if (reason != NULL) return blame_for(composing->blame, BLAME_REFUSED, publication->path, reason);
    publication->next = composing->publications;
    composing->publications = publication;
    return NULL;
}

// SDK.RESOLVE-1, DEMOS.ARTIFACT-1
static const char *publication_of(Composing *composing, const Json *node, const Publication **publication)
{
    const Json *uid = json_member(node, "uid");
    const Json *publication_id = json_member(node, "publicationId");
    if (uid == NULL) return refuse_tree(composing, "node-unpublished");
    Publication *wanted = known_publication(composing, uid->text, publication_id->text);
    if (wanted == NULL) {
        wanted = arena_take(sizeof *wanted);
        *wanted = (Publication){ .uid = uid->text, .publication_id = publication_id->text };
        if (!source_publication_path(uid->text, publication_id->text, &wanted->path)) {
            return refuse_tree(composing, "node-pin-not-a-segment");
        }
        const char *reason = fetch_publication(composing, wanted);
        if (reason != NULL) return reason;
    }
    *publication = wanted;
    return NULL;
}

// SDK.PUBLICATION-1
static const char *check_pin(const Publication *publication, const Json *node)
{
    const Json *payload = publication->payload;
    if (!text_equals(json_member(payload, "uid")->text, publication->uid)) return "publication-wrong-component";
    if (!text_equals(json_member(payload, "publicationId")->text, publication->publication_id)) {
        return "publication-wrong-publication";
    }
    if (!text_equals(json_member(payload, "type")->text, json_member(node, "type")->text)) return "publication-wrong-type";
    return NULL;
}

// SDK.RESOLVE-5, WASM.CONSUMER-1
static const Json *build_for_this_program(const Json *payload)
{
    const Json *executables = json_member(payload, "executables");
    for (const Json *executable = executables->first; executable != NULL; executable = executable->next) {
        if (is_text(json_member(executable, "platform"), PLATFORM)) return executable;
    }
    return NULL;
}

static void take_build(Node *node, const Json *executable)
{
    const Json *ceilings = json_member(executable, "ceilings");
    node->code = json_member(executable, "executableCode")->text;
    node->max_fuel = json_member(ceilings, "maxFuel")->number;
    node->max_depth = json_member(ceilings, "maxDepth")->number;
}

static const char *node_of(Composing *composing, const Publication *publication, const Json *tree_node, Node **made)
{
    Node *node = arena_take(sizeof *node);
    node->component = json_member(tree_node, "component")->text;
    node->name = json_member(publication->payload, "name")->text;
    node->dynamic = is_text(json_member(publication->payload, "type"), "dynamic");
    if (node->dynamic) {
        const Json *executable = build_for_this_program(publication->payload);
        if (executable == NULL) {
            return blame_for(composing->blame, BLAME_REFUSED, node->name, "publication-unsupported-platform");
        }
        take_build(node, executable);
    }
    *made = node;
    return NULL;
}

static bool is_duplicate_title(const Value *values, size_t index)
{
    Text title = text_trimmed(values[index].key);
    for (size_t i = 0; i < index; i++) {
        if (text_equals(text_trimmed(values[i].key), title)) return true;
    }
    return false;
}

static bool is_prop_name(Text name)
{
    for (size_t i = 0; i < name.length; i++) {
        char character = name.at[i];
        bool letter = (character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z');
        bool later = i > 0 && ((character >= '0' && character <= '9') || character == '_');
        if (!letter && !later) return false;
    }
    return name.length > 0;
}

static bool is_reserved_prop_name(Text name)
{
    static const char *const reserved[] = {
        "key", "ref", "is", "passthrough", "constructor", "hasOwnProperty", "isPrototypeOf",
        "propertyIsEnumerable", "toLocaleString", "toString", "valueOf"
    };
    for (size_t i = 0; i < sizeof reserved / sizeof *reserved; i++) {
        if (text_is(name, reserved[i])) return true;
    }
    return false;
}

static bool is_taken_prop_name(const Value *values, size_t index)
{
    for (size_t i = 0; i < index; i++) {
        if (text_equals(values[i].prop, values[index].prop)) return true;
    }
    return false;
}

static const char *read_prop_name(Value *values, size_t index, const Json *attribute)
{
    const Json *name = json_member(attribute, "name");
    if (!json_is_filled_string(name)) return "publication-attribute-missing-prop-name";
    if (!is_prop_name(name->text)) return "publication-attribute-invalid-prop-name";
    if (is_reserved_prop_name(name->text)) return "publication-attribute-reserved-prop-name";
    values[index].prop = name->text;
    return is_taken_prop_name(values, index) ? "publication-duplicate-prop-name" : NULL;
}

// SDK.PUBLICATION-2
static const char *read_parameter(Value *values, size_t index, const Json *attribute, bool prebuilt)
{
    if (!is_object(attribute)) return "publication-unknown-attribute";
    const Json *schema = json_member(attribute, "schema");
    if (!is_object(schema)) return "publication-attribute-missing-schema";
    const Json *title = json_member(schema, "title");
    if (!is_string(title)) return "publication-attribute-unnamed";
    values[index].key = title->text;
    if (is_duplicate_title(values, index)) return "publication-duplicate-attribute-name";
    return prebuilt ? read_prop_name(values, index, attribute) : NULL;
}

static const char *read_parameters(Composing *composing, const Publication *publication, Node *node)
{
    const Json *attributes = json_member(publication->payload, "attributes");
    const Json *order = json_member(publication->payload, "attributeOrder");
    node->values = arena_take_array(order->count, sizeof *node->values);
    for (const Json *reference = order->first; reference != NULL; reference = reference->next) {
        const Json *attribute = json_member_text(attributes, reference->text);
        const char *reason = read_parameter(node->values, node->value_count, attribute, !node->dynamic);
        if (reason != NULL) return blame_for(composing->blame, BLAME_REFUSED, publication->path, reason);
        node->value_count++;
    }
    return NULL;
}

static const char *join(Composing *composing, const Json *tree_node, Node **joined);

static const char *join_children(Composing *composing, Value *value)
{
    value->children = arena_take_array(value->written->count, sizeof *value->children);
    for (const Json *child = value->written->first; child != NULL; child = child->next) {
        const char *reason = join(composing, child, &value->children[value->child_count]);
        if (reason != NULL) return reason;
        value->child_count++;
    }
    return NULL;
}

// SDK.RESOLVE-1
static const char *bind_values(Composing *composing, const Json *tree_node, Node *node)
{
    const Json *data = json_member(tree_node, "data");
    for (size_t i = 0; i < node->value_count; i++) {
        Value *value = &node->values[i];
        value->written = json_member_text(data, value->key);
        if (value->written == NULL) return refuse_tree(composing, "node-missing-attribute");
        value->slot = json_is(value->written, JSON_ARRAY) && (value->written->count == 0 || is_node_list(value->written));
        if (!is_node_list(value->written)) continue;
        const char *reason = join_children(composing, value);
        if (reason != NULL) return reason;
    }
    return NULL;
}

static const char *join(Composing *composing, const Json *tree_node, Node **joined)
{
    const Publication *publication;
    const char *reason = publication_of(composing, tree_node, &publication);
    if (reason != NULL) return reason;
    reason = check_pin(publication, tree_node);
    if (reason != NULL) return blame_for(composing->blame, BLAME_REFUSED, publication->path, reason);
    reason = node_of(composing, publication, tree_node, joined);
    if (reason != NULL) return reason;
    reason = read_parameters(composing, publication, *joined);
    if (reason != NULL) return reason;
    return bind_values(composing, tree_node, *joined);
}

// WASM.CONSUMER-1
static const char *verify_every_pin(Composing *composing, const Json *tree_node)
{
    const Publication *publication;
    if (json_member(tree_node, "uid") != NULL) {
        const char *reason = publication_of(composing, tree_node, &publication);
        if (reason != NULL) return reason;
    }
    const Json *data = json_member(tree_node, "data");
    for (const Json *value = data->first; value != NULL; value = value->next) {
        if (!is_node_list(value)) continue;
        for (const Json *child = value->first; child != NULL; child = child->next) {
            const char *reason = verify_every_pin(composing, child);
            if (reason != NULL) return reason;
        }
    }
    return NULL;
}

const char *composition_read(Registry *registry, Text name, Node **root, Blame *blame)
{
    Composing composing = { .registry = registry, .blame = blame };
    if (!source_composition_path(name, &composing.tree_path)) {
        return blame_for(blame, BLAME_REFUSED, name, "composition-name-not-a-segment");
    }
    const Json *tree;
    const char *reason = registry_document(registry, composing.tree_path, TREE_TYPE, &tree, blame);
    if (reason != NULL) return reason;
    reason = check_tree(tree);
    if (reason != NULL) return refuse_tree(&composing, reason);
    reason = join(&composing, tree, root);
    if (reason != NULL) return reason;
    return verify_every_pin(&composing, tree);
}

const Value *composition_value(const Node *node, const char *prop)
{
    for (size_t i = 0; i < node->value_count; i++) {
        if (text_is(node->values[i].prop, prop)) return &node->values[i];
    }
    return NULL;
}
