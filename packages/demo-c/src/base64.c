#include "base64.h"

static int sextet_of(char character)
{
    if (character >= 'A' && character <= 'Z') return character - 'A';
    if (character >= 'a' && character <= 'z') return character - 'a' + 26;
    if (character >= '0' && character <= '9') return character - '0' + 52;
    if (character == '+') return 62;
    if (character == '/') return 63;
    return -1;
}

static size_t padding_of(Text encoded)
{
    size_t padding = 0;
    while (padding < 2 && padding < encoded.length && encoded.at[encoded.length - 1 - padding] == '=') padding++;
    return padding;
}

// SIGNING.ENVELOPE-1
static bool decode_group(const char *group, size_t characters, Buffer *decoded)
{
    uint32_t bits = 0;
    for (size_t i = 0; i < 4; i++) {
        int sextet = i < characters ? sextet_of(group[i]) : 0;
        if (sextet < 0) return false;
        bits = bits << 6 | (uint32_t)sextet;
    }
    size_t bytes = characters - 1;
    if ((bits & (0xffffffu >> (8 * bytes))) != 0) return false;
    for (size_t i = 0; i < bytes; i++) buffer_append_byte(decoded, (uint8_t)(bits >> (16 - 8 * i)));
    return true;
}

bool base64_decode(Text encoded, Buffer *decoded)
{
    if (encoded.length % 4 != 0) return false;
    size_t characters = encoded.length - padding_of(encoded);
    for (size_t at = 0; at < characters; at += 4) {
        size_t here = characters - at < 4 ? characters - at : 4;
        if (!decode_group(encoded.at + at, here, decoded)) return false;
    }
    return true;
}
