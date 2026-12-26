/* listen_host.c -- plays one effect outside the pedal, for the effect library's "Try it".
 *
 * The same C as the pedal build, fed the way the firmware feeds it: 8 frames at a time, left then right,
 * knobs as value * 0.01 in params[5..], a 705 KB memory of its own. build/make_listen.py compiles it with
 * each effect to WebAssembly (tools/listen/), and once more for this computer (LISTEN_MAIN) to compare.
 * An effect that follows the tempo gets 120 BPM (zoom_time_sync.h without a pedal).
 * Effects keep pointers in 32-bit words, which is what WebAssembly's are.
 *
 *   listen_memory()  room for one stretch of sound: MAX_FRAMES left, then MAX_FRAMES right
 *   listen_params()  floats: [0] on/off, [5 + k] knob k as value * 0.01
 *   listen_start()   a freshly loaded effect
 *   listen_run(n)    n frames in place, n a multiple of 8
 */
#include <stdint.h>

#define ARENA 705536u
#define MAX_FRAMES 1024u
#ifdef LISTEN_MAIN
#define EXPORT(name)
#else
#define EXPORT(name) __attribute__((export_name(#name)))
#endif

void AUDIO(uint32_t *ctx);
unsigned int INFO[64] = { 0, 0, 0, 128, 64 };

static float sound[2 * MAX_FRAMES], params[64], dry[16], buf[16], out[16];
static uint32_t ctx[64], desc[4], magic[4];
static uint64_t arena[ARENA / 8u];
#define W(p) ((uint32_t)(uintptr_t)(p))

EXPORT(listen_memory) float *listen_memory(void) { return sound; }
EXPORT(listen_params) float *listen_params(void) { return params; }

EXPORT(listen_start) void listen_start(void)
{
    unsigned i;
    for (i = 0; i < ARENA / 8u; i++) arena[i] = 0;
    for (i = 0; i < 64u; i++) ctx[i] = 0;
    desc[0] = W(arena); desc[1] = W(arena) + ARENA; desc[2] = ARENA;
    magic[0] = 0x1234u; magic[1] = 0; magic[2] = W(&magic[1]);
    ctx[1] = W(params); ctx[3] = W(desc); ctx[4] = W(dry); ctx[5] = W(buf); ctx[6] = W(out);
    ctx[11] = W(&magic[2]); ctx[12] = W(&magic[0]);
    params[0] = 1.0f;
}

EXPORT(listen_run) void listen_run(uint32_t n)
{
    uint32_t i, f;
    for (i = 0; i + 8u <= n && n <= MAX_FRAMES; i += 8u) {
        for (f = 0; f < 8u; f++) {
            dry[f] = buf[f] = sound[i + f];
            dry[f + 8u] = buf[f + 8u] = sound[MAX_FRAMES + i + f];
        }
        for (f = 0; f < 16u; f++) out[f] = 0.0f;
        AUDIO(ctx);
        for (f = 0; f < 8u; f++) {
            sound[i + f] = buf[f];
            sound[MAX_FRAMES + i + f] = buf[f + 8u];
        }
    }
}

#ifdef LISTEN_MAIN
#include <stdio.h>
#include <stdlib.h>
/* stdin: 32-bit float frames, left then right for every 1024; stdout: the same, played. argv: the knobs, value * 0.01 */
int main(int argc, char **argv)
{
    int k;
    listen_start();
    for (k = 1; k < argc; k++) params[4 + k] = (float)atof(argv[k]);
    while (fread(sound, sizeof sound, 1, stdin) == 1) { listen_run(MAX_FRAMES); fwrite(sound, sizeof sound, 1, stdout); }
    return 0;
}
#else
void *memset(void *d, int c, __SIZE_TYPE__ n) { return __builtin_memset(d, c, n); }
void *memcpy(void *d, const void *s, __SIZE_TYPE__ n) { return __builtin_memcpy(d, s, n); }
void *memmove(void *d, const void *s, __SIZE_TYPE__ n) { return __builtin_memmove(d, s, n); }
#endif
