#include "run.h"

#include "arena.h"
#include "module.h"
#include "values.h"

typedef struct LeftOut {
    const Node *node;
    struct LeftOut *next;
} LeftOut;

static LeftOut *first_left_out;
static LeftOut *last_left_out;

static const Registration *registration_of(const Node *node, const Registration *registered)
{
    for (; registered->name != NULL; registered++) {
        if (text_is(node->name, registered->name)) return registered;
    }
    return NULL;
}

// WASM.CONSUMER-1
const char *run_check_supplied(const Node *root, const Registration *registered, Blame *blame)
{
    for (size_t i = 0; i < root->value_count; i++) {
        for (size_t j = 0; j < root->values[i].child_count; j++) {
            const Node *child = root->values[i].children[j];
            if (!child->dynamic && registration_of(child, registered) == NULL) {
                return blame_for(blame, BLAME_REFUSED, child->name, "component-not-supplied");
            }
            const char *reason = run_check_supplied(child, registered, blame);
            if (reason != NULL) return reason;
        }
    }
    return NULL;
}

static void run_children(Node *node, Text passthrough, const Registration *registered)
{
    for (size_t i = 0; i < node->value_count; i++) {
        for (size_t j = 0; j < node->values[i].child_count; j++) {
            run_node(node->values[i].children[j], passthrough, registered);
        }
    }
}

// WASM.MODULE-1
static const char *run_module(Node *node, Text passthrough)
{
    const char *reason = node->module == NULL ? module_instantiate(node->code, &node->module) : NULL;
    if (reason != NULL) return reason;
    Buffer values = { 0 };
    reason = values_write(node, passthrough, &values);
    if (reason == NULL) {
        reason = module_call(node->module, buffer_text(&values), &node->result, node->max_fuel, node->max_depth);
    }
    buffer_free(&values);
    return reason;
}

static const char *run_registered(Node *node, const Registration *registered)
{
    buffer_clear(&node->result);
    const char *error = registration_of(node, registered)->run(node, &node->result);
    return error == NULL ? NULL : arena_format("component-threw: %s", error);
}

// WASM.CONSUMER-2, WASM.CONSUMER-3
void run_leave_out(Node *node, const char *reason)
{
    node->skipped = reason;
    LeftOut *left_out = arena_take(sizeof *left_out);
    left_out->node = node;
    if (first_left_out == NULL) first_left_out = left_out;
    else last_left_out->next = left_out;
    last_left_out = left_out;
}

// WASM.CONSUMER-1
bool run_node(Node *node, Text passthrough, const Registration *registered)
{
    if (node->skipped != NULL) return false;
    run_children(node, passthrough, registered);
    const char *reason = node->dynamic ? run_module(node, passthrough) : run_registered(node, registered);
    if (reason != NULL) run_leave_out(node, reason);
    return reason == NULL;
}

// WASM.CONSUMER-3
void run_print_left_out(FILE *out)
{
    for (const LeftOut *left_out = first_left_out; left_out != NULL; left_out = left_out->next) {
        fputs("skipped: ", out);
        text_print_safely(out, left_out->node->component);
        fputs(": ", out);
        text_print_safely(out, text_of(left_out->node->skipped));
        fputc('\n', out);
    }
}
