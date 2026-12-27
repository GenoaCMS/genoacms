CC ?= cc
BUILD := build
RUNTIME := vendor/wasm3

CFLAGS_OWN := -std=c11 -O2 -g -Wall -Wextra -Werror -D_POSIX_C_SOURCE=200809L -isystem $(RUNTIME) -Isrc -MMD -MP
CFLAGS_RUNTIME := -std=gnu11 -O2 -MMD -MP
LDLIBS := -lcrypto -lm

ifeq ($(SANITIZE),1)
CFLAGS_OWN += -fsanitize=address,undefined
LDFLAGS += -fsanitize=address,undefined
endif

FLAGS = $(CC) $(CFLAGS_OWN) $(CFLAGS_RUNTIME) $(CFLAGS) $(LDFLAGS)

SOURCES := $(filter-out src/main.c,$(wildcard src/*.c))
OBJECTS := $(SOURCES:src/%.c=$(BUILD)/src/%.o)
RUNTIME_OBJECTS := $(patsubst $(RUNTIME)/%.c,$(BUILD)/wasm3/%.o,$(wildcard $(RUNTIME)/*.c))
DIGEST_OBJECTS := $(addprefix $(BUILD)/src/,arena.o buffer.o canonical.o json.o text.o)

.PHONY: all clean FORCE

all: $(BUILD)/pacman $(BUILD)/digest

$(BUILD)/pacman: $(BUILD)/src/main.o $(OBJECTS) $(RUNTIME_OBJECTS)
	$(CC) $(LDFLAGS) -o $@ $^ $(LDLIBS)

$(BUILD)/digest: $(BUILD)/test/digest.o $(DIGEST_OBJECTS)
	$(CC) $(LDFLAGS) -o $@ $^ $(LDLIBS)

$(BUILD)/src/%.o: src/%.c $(BUILD)/flags
	@mkdir -p $(@D)
	$(CC) $(CFLAGS_OWN) $(CFLAGS) -c -o $@ $<

$(BUILD)/test/%.o: test/%.c $(BUILD)/flags
	@mkdir -p $(@D)
	$(CC) $(CFLAGS_OWN) $(CFLAGS) -c -o $@ $<

$(BUILD)/wasm3/%.o: $(RUNTIME)/%.c $(BUILD)/flags
	@mkdir -p $(@D)
	$(CC) $(CFLAGS_RUNTIME) $(CFLAGS) -c -o $@ $<

$(BUILD)/flags: FORCE
	@mkdir -p $(@D)
	@test "$$(cat $@ 2>/dev/null)" = '$(FLAGS)' || echo '$(FLAGS)' > $@

clean:
	rm -rf $(BUILD)

-include $(wildcard $(BUILD)/*/*.d)
