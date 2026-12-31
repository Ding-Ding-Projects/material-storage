#!/bin/bash
# All of it on Linux: the made-up server on one side, the program as "nobody" on the other, in a network of its own that
# has nothing but a line to the server. What goes over that line is recorded, and has to be the VPN alone. Needs root.
# Usage: linux.sh <program>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; program="$(realpath "$1")"; work="$(mktemp -d)"; chmod 755 "$work"; ns="ms-app-$$"; node="$(command -v node)"
end() { kill $(jobs -p) 2>/dev/null || true; wait 2>/dev/null || true; ip netns del "$ns" 2>/dev/null || true; ip link del ms-a 2>/dev/null || true; }
trap end EXIT
ip netns add "$ns"; ip link add ms-a type veth peer name ms-b netns "$ns"
ip addr add 10.77.0.1/24 dev ms-a; ip link set ms-a up; ip -n "$ns" addr add 10.77.0.2/24 dev ms-b; ip -n "$ns" link set ms-b up; ip -n "$ns" link set lo up; ip -n "$ns" route add default via 10.77.0.1
"$node" "$here/server.mjs" "$work/s" 10.77.0.1 > "$work/server.txt" 2>&1 & server=$!
for i in $(seq 100); do grep -q ^ready "$work/server.txt" && break; kill -0 $server 2>/dev/null || { cat "$work/server.txt"; exit 1; }; sleep 0.2; done
mkdir "$work/t"; cp "$program" "$work/t/program"; cp "$here/test.mjs" "$work/t/"; cp "$work"/s/*.ovpn "$work/t/"; chmod -R a+rX "$work/t"
tcpdump -i ms-a -n -s 96 -w "$work/line.pcap" -Z root 'not (host 10.77.0.1 and (port 11940 or port 11941 or port 11942 or port 11949 or port 11950 or port 18081)) and not arp and not ip6 and not (icmp[icmptype] = icmp-unreach)' 2>"$work/dump.txt" & dump=$!
sleep 1; code=0
ip netns exec "$ns" setpriv --reuid=65534 --regid=65534 --clear-groups --inh-caps=-all --bounding-set=-all env -i PATH="$PATH" HOME=/ BIG_MB="${BIG_MB:-256}" ONLY="${ONLY:-}" TALK="${TALK:-}" "$node" "$work/t/test.mjs" "$work/t/program" "$work/t" 10.77.0.1 || code=$?
sleep 1; kill -INT $dump; wait $dump 2>/dev/null || true
n="$(tcpdump -n -r "$work/line.pcap" 2>/dev/null | wc -l)"
if [ "$n" = 0 ]; then echo "ok      nothing but the VPN went over the line"; else echo "NOT OK  $n packets went beside the VPN"; tcpdump -n -r "$work/line.pcap" 2>/dev/null | head -20; code=1; fi
exit $code
