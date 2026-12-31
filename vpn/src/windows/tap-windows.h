/* OpenVPN's core names this file on Windows for the driver of a network device. This program never opens such a device,
   so the names are here for the compiler alone, and lead nowhere. */
#pragma once
#include <guiddef.h>
#define TAP_WIN_SUFFIX ".none"
#define USERMODEDEVICEDIR "\\\\.\\none\\"
#define ADAPTER_KEY "none"
#define NETWORK_CONNECTIONS_KEY "none"
#define TAP_WIN_IOCTL_GET_VERSION 0
#define TAP_WIN_IOCTL_SET_MEDIA_STATUS 0
#define TAP_WIN_IOCTL_CONFIG_TUN 0
#define TAP_WIN_IOCTL_CONFIG_POINT_TO_POINT 0
#define TAP_WIN_IOCTL_GET_LOG_LINE 0
#define TAP_WIN_IOCTL_CONFIG_DHCP_MASQ 0
#define TAP_WIN_IOCTL_CONFIG_DHCP_SET_OPT 0
#define TAP_WIN_MIN_MAJOR 9
#define TAP_WIN_MIN_MINOR 9
