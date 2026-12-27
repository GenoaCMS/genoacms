#include <stdio.h>

#include "arena.h"
#include "buffer.h"
#include "canonical.h"
#include "json.h"
#include "source.h"

static bool read_length(FILE *input, size_t *length)
{
    uint8_t prefix[4];
    if (fread(prefix, 1, sizeof prefix, input) != sizeof prefix) return false;
    *length = read_u32(prefix);
    return *length <= DOCUMENT_LIMIT;
}

static bool read_text(FILE *input, Text *text)
{
    size_t length;
    if (!read_length(input, &length)) return false;
    char *bytes = arena_take(length + 1);
    if (fread(bytes, 1, length, input) != length) return false;
    *text = (Text){ bytes, length };
    return true;
}

static void print_digest(const Json *document)
{
    Buffer canonical = { 0 };
    char hex[2 * DIGEST_SIZE + 1];
    canonical_write(document, &canonical);
    sha256_hex(buffer_text(&canonical), hex);
    buffer_free(&canonical);
    puts(hex);
}

int main(void)
{
    Text text;
    while (read_text(stdin, &text)) {
        const Json *document = json_parse(text);
        if (document == NULL) puts("refused");
        else print_digest(document);
    }
    return 0;
}
