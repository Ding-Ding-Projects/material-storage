#!/bin/bash
# Writes the full texts of the licences of everything inside the program. Usage: licences.sh <file>
set -euo pipefail
d="$(cd "$(dirname "$0")" && pwd)/deps"
{ echo "The licences of what is inside material-storage-vpn. The source of each part, unchanged but for vpn/lwip.patch, is at the commit named in vpn/deps.sh."
  for x in "OpenVPN 3 Core Library, https://github.com/OpenVPN/openvpn3|openvpn3/LICENSES/MPL-2.0.txt" "OpenSSL, https://github.com/openssl/openssl|openssl/LICENSE.txt" "lwIP, https://github.com/lwip-tcpip/lwip|lwip/COPYING" "Asio, https://github.com/chriskohlhoff/asio|asio/LICENSE_1_0.txt" "JSON for Modern C++, https://github.com/nlohmann/json|json/LICENSE.MIT"; do printf '\n\n==== %s ====\n\n' "${x%%|*}"; cat "$d/${x##*|}"; done; } > "$1"
