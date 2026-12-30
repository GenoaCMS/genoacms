#include "values.h"

static void write_sized(Buffer *values, Text bytes)
{
    buffer_append_u32(values, (uint32_t)bytes.length);
    buffer_append_text(values, bytes);
}

static uint32_t count_of_results(const Value *slot)
{
    uint32_t count = 0;
    for (size_t i = 0; i < slot->child_count; i++) {
        if (slot->children[i]->skipped == NULL) count++;
    }
    return count;
}

static void write_slot(Buffer *values, const Value *slot)
{
    buffer_append_u32(values, count_of_results(slot));
    for (size_t i = 0; i < slot->child_count; i++) {
        const Node *child = slot->children[i];
        if (child->skipped == NULL) write_sized(values, buffer_text(&child->result));
    }
}

static void write_item(Buffer *values, const Json *item)
{
    if (json_is(item, JSON_STRING)) {
        write_sized(values, item->text);
        return;
    }
    write_sized(values, json_member(item, "collection")->text);
    write_sized(values, json_member(item, "id")->text);
}

static void write_list(Buffer *values, const Json *list)
{
    buffer_append_u32(values, (uint32_t)list->count);
    for (const Json *item = list->first; item != NULL; item = item->next) write_item(values, item);
}

// WASM.MODULE-2
static void write_value(Buffer *values, const Value *value)
{
    const Json *written = value->written;
    if (value->slot) write_slot(values, value);
    else if (written->kind == JSON_BOOLEAN) buffer_append_byte(values, text_is(written->written, "true"));
    else if (written->kind == JSON_NUMBER) buffer_append_f64(values, written->number);
    else if (written->kind == JSON_STRING) write_sized(values, written->text);
    else write_list(values, written);
}

// WASM.MODULE-2
const char *values_write(const Node *node, Text passthrough, Buffer *values)
{
    for (size_t i = 0; i < node->value_count; i++) {
        write_value(values, &node->values[i]);
        if (values->length > INT32_MAX) return "component-threw: the values are too long";
    }
    write_sized(values, passthrough);
    return NULL;
}
