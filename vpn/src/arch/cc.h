/* What lwIP needs to know about this computer. */
#ifndef MSV_ARCH_CC_H
#define MSV_ARCH_CC_H
#include <stdint.h>
#include <stdlib.h>
#ifdef __cplusplus
extern "C" {
#endif
uint32_t msv_random(void);
void msv_broken(const char *what, const char *file, int line);
#ifdef __cplusplus
}
#endif
#ifndef BYTE_ORDER
#define BYTE_ORDER LITTLE_ENDIAN
#endif
#define LWIP_RAND() msv_random()
#define LWIP_PLATFORM_DIAG(x) do { } while (0)
#define LWIP_PLATFORM_ASSERT(x) msv_broken(x, __FILE__, __LINE__)
#endif
