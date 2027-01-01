/* The whole web server of the little restaurant: it reads /index.html once and gives it to everyone who asks, on port 8080.
   It needs no library, writes nothing, asks nobody anything and keeps no note of who came. Built by build.mjs for two kinds
   of processor: clang -nostdlib -static. */
typedef unsigned long u; typedef long i;
#if defined(__x86_64__)
enum { READ = 0, SEND = 44, OPEN = 257, CLOSE = 3, POLL = 271, SOCKET = 41, ACCEPT = 288, BIND = 49, LISTEN = 50, OPT = 54, EXIT = 231, SHUT = 48 };
static i sys(i n, i a, i b, i c, i d, i e) { i r; register i r10 __asm__("r10") = d; register i r8 __asm__("r8") = e; __asm__ volatile("syscall" : "=a"(r) : "a"(n), "D"(a), "S"(b), "d"(c), "r"(r10), "r"(r8) : "rcx", "r11", "memory"); return r; }
__asm__(".globl _start\n_start: xor %rbp,%rbp\n and $-16,%rsp\n call go\n");
#else
enum { READ = 63, SEND = 206, OPEN = 56, CLOSE = 57, POLL = 73, SOCKET = 198, ACCEPT = 242, BIND = 200, LISTEN = 201, OPT = 208, EXIT = 94, SHUT = 210 };
static i sys(i n, i a, i b, i c, i d, i e) { register i x8 __asm__("x8") = n; register i x0 __asm__("x0") = a; register i x1 __asm__("x1") = b; register i x2 __asm__("x2") = c; register i x3 __asm__("x3") = d; register i x4 __asm__("x4") = e; __asm__ volatile("svc 0" : "+r"(x0) : "r"(x8), "r"(x1), "r"(x2), "r"(x3), "r"(x4) : "memory"); return x0; }
__asm__(".globl _start\n_start: mov x29,#0\n bl go\n");
#endif
#define PAGE (512 * 1024)
#define MAX 64
struct pf { int fd; short want, got; }; struct one { const char *at; i left; int age; };
static char page[PAGE], top[512], in[1024], sink[1024]; static i size, topLen; static struct pf p[MAX + 1]; static struct one o[MAX + 1];
static const char none[] = "HTTP/1.1 404 Not Found\r\ncontent-type: text/plain\r\ncontent-length: 17\r\nconnection: close\r\n\r\nNot on the menu.\n";
static i put(char *to, const char *s) { i n = 0; while (s[n]) { to[n] = s[n]; n++; } return n; }
static i num(char *to, u v) { char b[24]; i n = 0, k = 0; do b[n++] = '0' + v % 10; while (v /= 10); while (n) to[k++] = b[--n]; return k; }
static int is(const char *a, const char *b) { while (*b) if (*a++ != *b++) return 0; return 1; }
/* 1: the top is going out, 2: the page is going out */
static char step[MAX + 1], body[MAX + 1];
static void gone(int n) { sys(CLOSE, p[n].fd, 0, 0, 0, 0); p[n].fd = -1; }
__attribute__((used)) void go(void) {
  i f = sys(OPEN, -100, (i) "/index.html", 0, 0, 0), r; if (f < 0) sys(EXIT, 1, 0, 0, 0, 0); while (size < PAGE && (r = sys(READ, f, (i)(page + size), PAGE - size, 0, 0)) > 0) size += r;
  topLen = put(top, "HTTP/1.1 200 OK\r\ncontent-type: text/html; charset=utf-8\r\ncache-control: no-cache\r\nx-content-type-options: nosniff\r\nreferrer-policy: no-referrer\r\ncontent-security-policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\nconnection: close\r\ncontent-length: ");
  topLen += num(top + topLen, size); topLen += put(top + topLen, "\r\n\r\n");
  int s = sys(SOCKET, 10, 1 | 02000000 | 04000, 0, 0, 0), yes = 1, no = 0, v4 = 0; if (s < 0) { s = sys(SOCKET, 2, 1 | 02000000 | 04000, 0, 0, 0); v4 = 1; } sys(OPT, s, 1, 2, (i)&yes, 4); if (!v4) sys(OPT, s, 41, 26, (i)&no, 4);
  unsigned char a[28]; for (int k = 0; k < 28; k++) a[k] = 0; a[0] = v4 ? 2 : 10; a[2] = 8080 >> 8; a[3] = 8080 & 255; if (sys(BIND, s, (i)a, v4 ? 16 : 28, 0, 0) < 0 || sys(LISTEN, s, 1024, 0, 0, 0) < 0) sys(EXIT, 2, 0, 0, 0, 0);
  for (int k = 1; k <= MAX; k++) p[k].fd = -1; p[0].fd = s; p[0].want = 1; struct { i a, b; } wait = { 1, 0 }; int full = 0;
  for (;;) {
    r = sys(POLL, (i)p, MAX + 1, (i)&wait, 0, 8); wait.a = 1; wait.b = 0;
    for (int k = 1; k <= MAX; k++) {
      if (p[k].fd < 0) continue; if (++o[k].age > 20000 || (!r && o[k].age > 15)) { gone(k); continue; } if (!p[k].got) continue;
      if (!step[k]) { i n = sys(READ, p[k].fd, (i)in, sizeof in - 1, 0, 0); if (n <= 0) { gone(k); continue; } in[n] = 0; int head = is(in, "HEAD "), at = head ? 5 : 4, ok = (head || is(in, "GET ")) && in[at] == '/' && (in[at + 1] == ' ' || in[at + 1] == '?' || is(in + at, "/index.html")); o[k].at = ok ? top : none; o[k].left = ok ? topLen : sizeof none - 1; step[k] = 1; body[k] = ok && !head; p[k].want = 4; continue; }
      if (step[k] == 3) { if (sys(READ, p[k].fd, (i)sink, sizeof sink, 0, 0) <= 0) gone(k); continue; }
      i n = sys(SEND, p[k].fd, (i)o[k].at, o[k].left, 0x4000, 0); if (n < 0) { if (n != -11) gone(k); continue; } o[k].at += n; o[k].left -= n; o[k].age = 0; if (o[k].left) continue;
      if (step[k] == 1 && body[k]) { step[k] = 2; o[k].at = page; o[k].left = size; } else { sys(SHUT, p[k].fd, 1, 0, 0, 0); step[k] = 3; p[k].want = 1; }
    }
    /* Whoever finds no free table waits at the door, which the system keeps, until somebody leaves. */
    for (int k = 1;; ) { while (k <= MAX && p[k].fd >= 0) k++; p[0].want = k <= MAX; if (k > MAX || !(p[0].got || full)) { full = k > MAX; break; } int c = sys(ACCEPT, s, 0, 0, 04000 | 02000000, 0); if (c < 0) { full = 0; break; } p[k].fd = c; p[k].want = 1; p[k].got = 0; step[k] = 0; o[k].age = 0; }
  }
}
