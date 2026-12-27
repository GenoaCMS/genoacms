#ifndef PACMAN_BLAME_H
#define PACMAN_BLAME_H

#include "text.h"

typedef enum {
    BLAME_ABSENT,
    BLAME_REFUSED,
    BLAME_UNREACHABLE
} Verdict;

typedef struct {
    Verdict verdict;
    Text subject;
} Blame;

static inline const char *blame_for(Blame *blame, Verdict verdict, Text subject, const char *reason)
{
    *blame = (Blame){ verdict, subject };
    return reason;
}

#endif
