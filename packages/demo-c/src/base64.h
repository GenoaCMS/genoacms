#ifndef PACMAN_BASE64_H
#define PACMAN_BASE64_H

#include <stdbool.h>

#include "buffer.h"
#include "text.h"

bool base64_decode(Text encoded, Buffer *decoded);

#endif
