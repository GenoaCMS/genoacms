#include "text.h"

#include <string.h>

Text text_of(const char *string)
{
    return (Text){ string, strlen(string) };
}

bool text_equals(Text left, Text right)
{
    return left.length == right.length && (left.length == 0 || memcmp(left.at, right.at, left.length) == 0);
}

bool text_is(Text text, const char *string)
{
    return text_equals(text, text_of(string));
}

static bool continues(const char *at, const char *end, unsigned low, unsigned high)
{
    return at < end && (unsigned char)*at >= low && (unsigned char)*at <= high;
}

static size_t sequence_length(unsigned lead)
{
    if (lead < 0x80) return 1;
    if (lead >= 0xc2 && lead <= 0xdf) return 2;
    if (lead >= 0xe0 && lead <= 0xef) return 3;
    if (lead >= 0xf0 && lead <= 0xf4) return 4;
    return 0;
}

static unsigned lowest_second(unsigned lead)
{
    if (lead == 0xe0) return 0xa0;
    if (lead == 0xf0) return 0x90;
    return 0x80;
}

static unsigned highest_second(unsigned lead)
{
    if (lead == 0xed) return 0x9f;
    if (lead == 0xf4) return 0x8f;
    return 0xbf;
}

size_t utf8_read(const char *at, const char *end, uint32_t *code_point)
{
    if (at >= end) return 0;
    unsigned lead = (unsigned char)at[0];
    size_t length = sequence_length(lead);
    if (length == 0 || length > (size_t)(end - at)) return 0;
    uint32_t value = length == 1 ? lead : lead & (0x7fu >> length);
    for (size_t i = 1; i < length; i++) {
        bool second = i == 1;
        if (!continues(at + i, end, second ? lowest_second(lead) : 0x80, second ? highest_second(lead) : 0xbf)) return 0;
        value = (value << 6) | ((unsigned char)at[i] & 0x3f);
    }
    *code_point = value;
    return length;
}

static size_t utf8_size(uint32_t code_point)
{
    if (code_point < 0x80) return 1;
    if (code_point < 0x800) return 2;
    if (code_point < 0x10000) return 3;
    return 4;
}

size_t utf8_write(uint32_t code_point, char *out)
{
    static const unsigned char leads[] = { 0, 0, 0xc0, 0xe0, 0xf0 };
    size_t size = utf8_size(code_point);
    for (size_t i = size - 1; i > 0; i--) {
        out[i] = (char)(0x80 | (code_point & 0x3f));
        code_point >>= 6;
    }
    out[0] = (char)(leads[size] | code_point);
    return size;
}

static bool is_white_space(uint32_t code_point)
{
    static const uint32_t spaces[] = { 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0xa0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff };
    for (size_t i = 0; i < sizeof spaces / sizeof *spaces; i++) {
        if (spaces[i] == code_point) return true;
    }
    return code_point >= 0x2000 && code_point <= 0x200a;
}

Text text_trimmed(Text text)
{
    const char *end = text.at + text.length;
    const char *first = NULL;
    const char *after_last = text.at;
    uint32_t code_point;
    size_t size;
    for (const char *at = text.at; (size = utf8_read(at, end, &code_point)) > 0; at += size) {
        if (is_white_space(code_point)) continue;
        if (first == NULL) first = at;
        after_last = at + size;
    }
    if (first == NULL) return (Text){ text.at, 0 };
    return (Text){ first, (size_t)(after_last - first) };
}

static bool is_control(uint32_t code_point)
{
    return code_point < 0x20 || (code_point >= 0x7f && code_point <= 0x9f);
}

// WASM.CONSUMER-3
void text_print_safely(FILE *out, Text text)
{
    const char *end = text.at + text.length;
    for (const char *at = text.at; at < end;) {
        uint32_t code_point;
        size_t size = utf8_read(at, end, &code_point);
        if (size == 0 || is_control(code_point)) fputc('?', out);
        else fwrite(at, 1, size, out);
        at += size == 0 ? 1 : size;
    }
}
