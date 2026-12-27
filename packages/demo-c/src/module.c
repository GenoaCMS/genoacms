#include "module.h"

#include <string.h>

#include <wasm3.h>

#include "arena.h"
#include "base64.h"

#define RUNTIME_STACK_SIZE (1024 * 1024)
#define IMPORT_SECTION 2
#define EXPORT_SECTION 7
#define FUNCTION_EXPORT 0
#define MEMORY_EXPORT 2
#define GLOBAL_EXPORT 3

struct Module {
    IM3Runtime runtime;
    IM3Module module;
    IM3Function input;
    IM3Function run;
    IM3Function output;
    IM3Global exhausted;
    uint32_t memory;
    Module *next;
};

typedef struct {
    const uint8_t *at;
    const uint8_t *end;
} Cursor;

static IM3Environment environment;
static Module *instances;

static const char *evaluation_failed(const char *error)
{
    return arena_format("module-evaluation-failed: %s", error);
}

static const char *component_threw(const char *error)
{
    return arena_format("component-threw: %s", error);
}

static bool read_leb(Cursor *cursor, uint32_t *value)
{
    uint64_t read = 0;
    for (int shift = 0; shift < 35; shift += 7) {
        if (cursor->at >= cursor->end) return false;
        uint8_t byte = *cursor->at++;
        read |= (uint64_t)(byte & 0x7f) << shift;
        if ((byte & 0x80) == 0) {
            *value = (uint32_t)read;
            return read <= UINT32_MAX;
        }
    }
    return false;
}

static bool take_bytes(Cursor *cursor, uint32_t length, Cursor *taken)
{
    if (length > (size_t)(cursor->end - cursor->at)) return false;
    *taken = (Cursor){ cursor->at, cursor->at + length };
    cursor->at += length;
    return true;
}

static bool find_section(Text code, uint8_t wanted, Cursor *section)
{
    Cursor cursor = { (const uint8_t *)code.at, (const uint8_t *)code.at + code.length };
    Cursor header;
    if (!take_bytes(&cursor, 8, &header)) return false;
    while (cursor.at < cursor.end) {
        uint8_t id = *cursor.at++;
        uint32_t length;
        if (!read_leb(&cursor, &length) || !take_bytes(&cursor, length, section)) return false;
        if (id == wanted) return true;
    }
    return false;
}

static bool imports_anything(Text code)
{
    Cursor section;
    uint32_t count;
    return find_section(code, IMPORT_SECTION, &section) && (!read_leb(&section, &count) || count > 0);
}

static bool exports_one(Text code, const char *name, uint8_t kind)
{
    Cursor section;
    uint32_t count;
    if (!find_section(code, EXPORT_SECTION, &section) || !read_leb(&section, &count)) return false;
    for (uint32_t i = 0; i < count; i++) {
        uint32_t length, index;
        Cursor exported;
        if (!read_leb(&section, &length) || !take_bytes(&section, length, &exported) || section.at >= section.end) return false;
        uint8_t exported_kind = *section.at++;
        if (!read_leb(&section, &index)) return false;
        if (exported_kind == kind && text_equals((Text){ (const char *)exported.at, length }, text_of(name))) return true;
    }
    return false;
}

// WASM.MODULE-1, WASM.MODULE-4
static const char *check_interface(Text code)
{
    static const struct { const char *name; uint8_t kind; } required[] = {
        { "memory", MEMORY_EXPORT }, { "input", FUNCTION_EXPORT }, { "run", FUNCTION_EXPORT },
        { "output", FUNCTION_EXPORT }, { "exhausted", GLOBAL_EXPORT }
    };
    if (imports_anything(code)) return evaluation_failed("the module imports something");
    for (size_t i = 0; i < sizeof required / sizeof *required; i++) {
        if (!exports_one(code, required[i].name, required[i].kind)) {
            return evaluation_failed(arena_format("the module exports no '%s'", required[i].name));
        }
    }
    return NULL;
}

static bool is_function_of(IM3Function function, uint32_t arguments)
{
    if (m3_GetArgCount(function) != arguments || m3_GetRetCount(function) != 1) return false;
    if (arguments == 1 && m3_GetArgType(function, 0) != c_m3Type_i32) return false;
    return m3_GetRetType(function, 0) == c_m3Type_i32;
}

static const char *find_function(Module *instance, const char *name, uint32_t arguments, IM3Function *function)
{
    M3Result fault = m3_FindFunctionIn(function, instance->module, name);
    if (fault != m3Err_none) return evaluation_failed(fault);
    if (!is_function_of(*function, arguments)) return evaluation_failed(arena_format("'%s' is of another type", name));
    return NULL;
}

// WASM.MODULE-1
static const char *find_exports(Module *instance)
{
    const char *reason = find_function(instance, "input", 1, &instance->input);
    if (reason == NULL) reason = find_function(instance, "run", 0, &instance->run);
    if (reason == NULL) reason = find_function(instance, "output", 0, &instance->output);
    if (reason != NULL) return reason;
    instance->exhausted = m3_FindGlobal(instance->module, "exhausted");
    if (instance->exhausted == NULL || m3_GetGlobalType(instance->exhausted) != c_m3Type_i32) {
        return evaluation_failed("'exhausted' is of another type");
    }
    if (m3_FindExportedMemory(instance->module, "memory", &instance->memory) != m3Err_none) {
        return evaluation_failed("'memory' is of another type");
    }
    return NULL;
}

static const char *parse(Text code, IM3Module *module)
{
    if (environment == NULL) environment = m3_NewEnvironment();
    if (environment == NULL) die_out_of_memory();
    if (code.length > UINT32_MAX) return evaluation_failed("the module is too long");
    M3Result fault = m3_ParseModule(environment, module, (const uint8_t *)code.at, (uint32_t)code.length);
    return fault == m3Err_none ? NULL : evaluation_failed(fault);
}

static Module *instance_of(IM3Module module)
{
    Module *instance = arena_take(sizeof *instance);
    instance->runtime = m3_NewRuntime(environment, RUNTIME_STACK_SIZE, NULL);
    if (instance->runtime == NULL) die_out_of_memory();
    instance->module = module;
    instance->next = instances;
    instances = instance;
    return instance;
}

static const char *start(Module *instance)
{
    M3Result fault = m3_LoadModule(instance->runtime, instance->module);
    if (fault != m3Err_none) return component_threw(fault);
    fault = m3_CompileModule(instance->module);
    if (fault != m3Err_none) return evaluation_failed(fault);
    const char *reason = find_exports(instance);
    if (reason != NULL) return reason;
    fault = m3_RunStart(instance->module);
    return fault == m3Err_none ? NULL : component_threw(fault);
}

static const char *decode(Text code, Text *bytes)
{
    Buffer decoded = { 0 };
    bool is_base64 = base64_decode(code, &decoded);
    *bytes = arena_copy(decoded.bytes, decoded.length);
    buffer_free(&decoded);
    return is_base64 ? NULL : evaluation_failed("the build is not base64");
}

// SDK.RENDER-5, WASM.MODULE-1
const char *module_instantiate(Text code, Module **instance)
{
    Text bytes;
    IM3Module module;
    const char *reason = decode(code, &bytes);
    if (reason == NULL) reason = parse(bytes, &module);
    if (reason != NULL) return reason;
    reason = check_interface(bytes);
    if (reason != NULL) {
        m3_FreeModule(module);
        return reason;
    }
    *instance = instance_of(module);
    return start(*instance);
}

static M3Result call(IM3Function function, const uint32_t *argument, uint32_t *answer)
{
    const void *arguments[] = { argument };
    const void *answers[] = { answer };
    M3Result fault = m3_Call(function, argument == NULL ? 0 : 1, arguments);
    return fault != m3Err_none ? fault : m3_GetResults(function, 1, answers);
}

// WASM.MODULE-1
static uint8_t *region_of(const Module *instance, uint32_t address, uint32_t length)
{
    size_t size = 0;
    uint8_t *memory = m3_GetMemory(instance->module, &size, instance->memory);
    if (memory == NULL || (uint64_t)address + (uint64_t)length > (uint64_t)size) return NULL;
    return memory + address;
}

// WASM.MODULE-3, SDK.RENDER-5
static const char *stop_reason(const Module *instance, M3Result fault, double max_fuel, double max_depth)
{
    M3TaggedValue exhausted;
    if (m3_GetGlobal(instance->exhausted, &exhausted) == m3Err_none) {
        if (exhausted.value.i32 == 1) return arena_format("guard-exhausted: fuel (limit %.0f)", max_fuel);
        if (exhausted.value.i32 == 2) return arena_format("guard-exhausted: depth (limit %.0f)", max_depth);
    }
    return component_threw(fault);
}

static const char *give_values(const Module *instance, Text values, double max_fuel, double max_depth)
{
    uint32_t length = (uint32_t)values.length;
    uint32_t address;
    M3Result fault = call(instance->input, &length, &address);
    if (fault != m3Err_none) return stop_reason(instance, fault, max_fuel, max_depth);
    uint8_t *room = region_of(instance, address, length);
    if (room == NULL) return component_threw("the room for the values is outside the memory");
    if (length > 0) memcpy(room, values.at, length);
    return NULL;
}

static const char *take_result(const Module *instance, Buffer *result, double max_fuel, double max_depth)
{
    uint32_t length, address;
    M3Result fault = call(instance->run, NULL, &length);
    if (fault != m3Err_none) return stop_reason(instance, fault, max_fuel, max_depth);
    buffer_clear(result);
    if (length == 0) return NULL;
    fault = call(instance->output, NULL, &address);
    if (fault != m3Err_none) return stop_reason(instance, fault, max_fuel, max_depth);
    const uint8_t *bytes = region_of(instance, address, length);
    if (bytes == NULL) return component_threw("the result is outside the memory");
    buffer_append(result, bytes, length);
    return NULL;
}

const char *module_call(Module *instance, Text values, Buffer *result, double max_fuel, double max_depth)
{
    const char *reason = give_values(instance, values, max_fuel, max_depth);
    return reason != NULL ? reason : take_result(instance, result, max_fuel, max_depth);
}

void module_release_all(void)
{
    for (Module *instance = instances; instance != NULL; instance = instance->next) m3_FreeRuntime(instance->runtime);
    instances = NULL;
    if (environment != NULL) m3_FreeEnvironment(environment);
    environment = NULL;
}
