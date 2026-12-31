/* lwIP as a small network of its own inside this program: IPv4, TCP and names, one thread, no listening. */
#ifndef MSV_LWIPOPTS_H
#define MSV_LWIPOPTS_H
#include <stdint.h>

#undef TCP_MSS
#define LWIP_DONT_PROVIDE_BYTEORDER_FUNCTIONS
#define NO_SYS 1
#define SYS_LIGHTWEIGHT_PROT 0
#define LWIP_SOCKET 0
#define LWIP_NETCONN 0
#define LWIP_NETIF_API 0
#define LWIP_STATS 0
#define LWIP_NO_CTYPE_H 0

/* Memory comes from the ordinary heap. */
#define MEM_LIBC_MALLOC 1
#define MEMP_MEM_MALLOC 1
#define MEM_ALIGNMENT 8

#define LWIP_IPV4 1
#define LWIP_IPV6 0
#define LWIP_ARP 0
#define LWIP_ETHERNET 0
#define LWIP_ICMP 0
#define LWIP_RAW 0
#define LWIP_DHCP 0
#define LWIP_AUTOIP 0
#define LWIP_IGMP 0
#define IP_FORWARD 0
#define IP_REASSEMBLY 1
#define IP_FRAG 1
#define LWIP_SINGLE_NETIF 1
#define LWIP_NETIF_LOOPBACK 0
#define LWIP_HAVE_LOOPIF 0
/* Nothing is answered on an address for everyone. */
#define IP_SOF_BROADCAST 1
#define IP_SOF_BROADCAST_RECV 1

/* TCP for lines that are far and fast: a window of 4 MB each way, and gaps told to the other side. */
#define LWIP_TCP 1
#define TCP_MSS 1460
#define TCP_CALCULATE_EFF_SEND_MSS 1
#define LWIP_WND_SCALE 1
#define TCP_RCV_SCALE 7
#define TCP_WND (4 * 1024 * 1024)
#define TCP_SND_BUF (4 * 1024 * 1024)
#define TCP_SND_QUEUELEN 16000
#define TCP_SNDLOWAT (48 * 1024)
#define TCP_SNDQUEUELOWAT 8000
#define MEMP_NUM_TCP_SEG 16000
#define TCP_QUEUE_OOSEQ 1
#define LWIP_TCP_SACK_OUT 1
#define LWIP_TCP_MAX_SACK_NUM 4
#define LWIP_TCP_TIMESTAMPS 0
/* From lwip.patch: gaps the other side tells of are filled one by one, and the window grows as everywhere else today. */
#define LWIP_TCP_SACK_IN 1
#define LWIP_TCP_SLOW_START_SEGS 16
#define LWIP_TCP_CALC_INITIAL_CWND(mss) ((tcpwnd_size_t)(10U * (mss)))
#define LWIP_TCP_KEEPALIVE 1
#define TCP_LISTEN_BACKLOG 0
#define TCP_MSL 5000UL
/* Looked after 20 times a second, so a lost packet is sent again after 0.3 seconds and not after 1.5. */
#define TCP_TMR_INTERVAL 50

#define LWIP_UDP 1
#define LWIP_RANDOMIZE_INITIAL_LOCAL_PORTS 1

#define LWIP_DNS 1
#define DNS_TABLE_SIZE 32
#define DNS_MAX_NAME_LENGTH 256
#define DNS_MAX_SERVERS 4
#define DNS_MAX_REQUESTS 32
#define DNS_MAX_RETRIES 5
#define LWIP_DNS_SUPPORT_MDNS_QUERIES 0

/* The first number of a connection can't be guessed. */
#define LWIP_HOOK_TCP_ISN(a, b, c, d) msv_random()
#endif
