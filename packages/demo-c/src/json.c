#include "json.h"

#include <math.h>
#include <stdlib.h>
#include <string.h>

#include "arena.h"

typedef struct {
    const char *at;
    const char *end;
    int levels;
} Parser;

static Json *parse_value(Parser *parser);

static bool is_next(const Parser *parser, char character)
{
    return parser->at < parser->end && *parser->at == character;
}

static bool take(Parser *parser, char character)
{
    if (!is_next(parser, character)) return false;
    parser->at++;
    return true;
}

static void skip_space(Parser *parser)
{
    while (take(parser, ' ') || take(parser, '\t') || take(parser, '\n') || take(parser, '\r')) {
    }
}

static Json *node_of(JsonKind kind, const char *start, const char *end)
{
    Json *node = arena_take(sizeof *node);
    node->kind = kind;
    node->written = (Text){ start, (size_t)(end - start) };
    return node;
}

static Json *parse_word(Parser *parser, const char *word, JsonKind kind)
{
    size_t length = strlen(word);
    if ((size_t)(parser->end - parser->at) < length || memcmp(parser->at, word, length) != 0) return NULL;
    Json *node = node_of(kind, parser->at, parser->at + length);
    parser->at += length;
    return node;
}

static size_t take_digits(Parser *parser)
{
    size_t digits = 0;
    while (parser->at < parser->end && *parser->at >= '0' && *parser->at <= '9') {
        parser->at++;
        digits++;
    }
    return digits;
}

static bool take_integer_part(Parser *parser)
{
    return take(parser, '0') || take_digits(parser) > 0;
}

static bool take_fraction(Parser *parser)
{
    return !take(parser, '.') || take_digits(parser) > 0;
}

static bool take_exponent(Parser *parser)
{
    if (!take(parser, 'e') && !take(parser, 'E')) return true;
    if (!take(parser, '+')) take(parser, '-');
    return take_digits(parser) > 0;
}

static Json *parse_number(Parser *parser)
{
    const char *start = parser->at;
    take(parser, '-');
    if (!take_integer_part(parser) || !take_fraction(parser) || !take_exponent(parser)) return NULL;
    Json *node = node_of(JSON_NUMBER, start, parser->at);
    node->number = strtod(arena_copy(node->written.at, node->written.length).at, NULL);
    return isfinite(node->number) ? node : NULL;
}

static int hex_digit(char character)
{
    if (character >= '0' && character <= '9') return character - '0';
    if (character >= 'a' && character <= 'f') return character - 'a' + 10;
    if (character >= 'A' && character <= 'F') return character - 'A' + 10;
    return -1;
}

static bool read_unit(Parser *parser, uint32_t *unit)
{
    if (parser->end - parser->at < 4) return false;
    *unit = 0;
    for (int i = 0; i < 4; i++) {
        int digit = hex_digit(parser->at[i]);
        if (digit < 0) return false;
        *unit = *unit << 4 | (uint32_t)digit;
    }
    parser->at += 4;
    return true;
}

static bool read_low_surrogate(Parser *parser, uint32_t *code_point)
{
    uint32_t low;
    if (!take(parser, '\\') || !take(parser, 'u') || !read_unit(parser, &low)) return false;
    if (low < 0xdc00 || low > 0xdfff) return false;
    *code_point = 0x10000 + ((*code_point - 0xd800) << 10) + (low - 0xdc00);
    return true;
}

static bool read_unicode_escape(Parser *parser, uint32_t *code_point)
{
    if (!read_unit(parser, code_point)) return false;
    if (*code_point >= 0xdc00 && *code_point <= 0xdfff) return false;
    if (*code_point >= 0xd800 && *code_point <= 0xdbff) return read_low_surrogate(parser, code_point);
    return true;
}

static bool read_escape(Parser *parser, uint32_t *code_point)
{
    static const char written[] = "\"\\/bfnrt";
    static const char meant[] = "\"\\/\b\f\n\r\t";
    if (take(parser, 'u')) return read_unicode_escape(parser, code_point);
    if (parser->at >= parser->end || *parser->at == '\0') return false;
    const char *found = strchr(written, *parser->at);
    if (found == NULL) return false;
    parser->at++;
    *code_point = (unsigned char)meant[found - written];
    return true;
}

static bool read_character(Parser *parser, uint32_t *code_point)
{
    if (take(parser, '\\')) return read_escape(parser, code_point);
    size_t size = utf8_read(parser->at, parser->end, code_point);
    if (size == 0 || *code_point < 0x20) return false;
    parser->at += size;
    return true;
}

static const char *closing_quote(Parser parser, bool *escaped)
{
    *escaped = false;
    while (parser.at < parser.end) {
        if (*parser.at == '"') return parser.at;
        if (*parser.at == '\\') {
            *escaped = true;
            parser.at++;
        }
        if (parser.at < parser.end) parser.at++;
    }
    return NULL;
}

static bool decode_characters(Parser *parser, const char *closing, char *decoded, size_t *length)
{
    *length = 0;
    while (parser->at < closing) {
        uint32_t code_point;
        if (!read_character(parser, &code_point)) return false;
        if (decoded != NULL) *length += utf8_write(code_point, decoded + *length);
    }
    return parser->at == closing;
}

static Json *parse_string(Parser *parser)
{
    const char *start = parser->at;
    if (!take(parser, '"')) return NULL;
    bool escaped;
    const char *closing = closing_quote(*parser, &escaped);
    if (closing == NULL) return NULL;
    const char *first = parser->at;
    char *decoded = escaped ? arena_take((size_t)(closing - first)) : NULL;
    size_t length;
    if (!decode_characters(parser, closing, decoded, &length)) return NULL;
    parser->at++;
    Json *node = node_of(JSON_STRING, start, parser->at);
    node->text = escaped ? (Text){ decoded, length } : (Text){ first, (size_t)(closing - first) };
    return node;
}

static uint32_t utf16_rank(uint32_t code_point)
{
    bool above_the_surrogates = code_point >= 0xe000 && code_point <= 0xffff;
    return above_the_surrogates ? code_point + 0x110000 : code_point;
}

// SIGNING.ENVELOPE-2
static int compare_by_utf16(Text left, Text right)
{
    size_t at = 0;
    while (at < left.length && at < right.length) {
        uint32_t first, second;
        size_t size = utf8_read(left.at + at, left.at + left.length, &first);
        utf8_read(right.at + at, right.at + right.length, &second);
        if (first != second) return utf16_rank(first) < utf16_rank(second) ? -1 : 1;
        at += size;
    }
    return (left.length > right.length) - (left.length < right.length);
}

static int compare_members(const void *left, const void *right)
{
    const Json *first = *(const Json *const *)left;
    const Json *second = *(const Json *const *)right;
    return compare_by_utf16(first->name->text, second->name->text);
}

static bool order_members(Json *object)
{
    const Json **members = arena_take_array(object->count, sizeof *members);
    size_t index = 0;
    for (const Json *member = object->first; member != NULL; member = member->next) members[index++] = member;
    qsort(members, object->count, sizeof *members, compare_members);
    for (size_t i = 1; i < object->count; i++) {
        if (text_equals(members[i - 1]->name->text, members[i]->name->text)) return false;
    }
    object->members = members;
    return true;
}

static Json *parse_member(Parser *parser)
{
    skip_space(parser);
    const Json *name = parse_string(parser);
    if (name == NULL) return NULL;
    skip_space(parser);
    if (!take(parser, ':')) return NULL;
    Json *value = parse_value(parser);
    if (value != NULL) value->name = name;
    return value;
}

static bool parse_children(Parser *parser, Json *container, Json *(*parse_child)(Parser *), char closing)
{
    skip_space(parser);
    if (take(parser, closing)) return true;
    Json *last = NULL;
    do {
        Json *child = parse_child(parser);
        if (child == NULL) return false;
        if (last == NULL) container->first = child;
        else last->next = child;
        last = child;
        container->count++;
        skip_space(parser);
    } while (take(parser, ','));
    return take(parser, closing);
}

static Json *parse_container(Parser *parser, JsonKind kind)
{
    if (parser->levels == JSON_LEVELS) return NULL;
    parser->levels++;
    parser->at++;
    bool object = kind == JSON_OBJECT;
    Json *container = node_of(kind, parser->at, parser->at);
    if (!parse_children(parser, container, object ? parse_member : parse_value, object ? '}' : ']')) return NULL;
    if (object && !order_members(container)) return NULL;
    parser->levels--;
    return container;
}

static Json *parse_value(Parser *parser)
{
    skip_space(parser);
    if (parser->at >= parser->end) return NULL;
    switch (*parser->at) {
    case '{': return parse_container(parser, JSON_OBJECT);
    case '[': return parse_container(parser, JSON_ARRAY);
    case '"': return parse_string(parser);
    case 't': return parse_word(parser, "true", JSON_BOOLEAN);
    case 'f': return parse_word(parser, "false", JSON_BOOLEAN);
    case 'n': return parse_word(parser, "null", JSON_NULL);
    default: return parse_number(parser);
    }
}

// WASM.CONSUMER-1
const Json *json_parse(Text document)
{
    Parser parser = { document.at, document.at + document.length, 0 };
    const Json *value = parse_value(&parser);
    skip_space(&parser);
    return value != NULL && parser.at == parser.end ? value : NULL;
}

static int compare_name_to_member(const void *name, const void *member)
{
    return compare_by_utf16(*(const Text *)name, (*(const Json *const *)member)->name->text);
}

const Json *json_member_text(const Json *object, Text name)
{
    if (!json_is(object, JSON_OBJECT) || object->count == 0) return NULL;
    const Json *const *found = bsearch(&name, object->members, object->count, sizeof *object->members, compare_name_to_member);
    return found == NULL ? NULL : *found;
}

const Json *json_member(const Json *object, const char *name)
{
    return json_member_text(object, text_of(name));
}

bool json_is(const Json *node, JsonKind kind)
{
    return node != NULL && node->kind == kind;
}

bool json_is_filled_string(const Json *node)
{
    return json_is(node, JSON_STRING) && node->text.length > 0;
}
