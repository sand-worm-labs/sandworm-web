#!/bin/sh
# Only SSH (keys), 80 and 443 are reachable from the internet. The apps' ports
# are for the proxy, and remote desktop for SSH tunnels:
#   ssh -L 33389:localhost:3389 root@<server>
# Runs at boot (sandworm-ports.service). Undo: systemctl disable --now sandworm-ports
PORTS=3000,3389,4321,6789,8000,8003,8005
IF=$(ip route show default | awk '{print $5; exit}')
rules() {
  for t in iptables ip6tables; do
    $t "$1" INPUT -i "$IF" -p tcp -m multiport --dports $PORTS -j DROP
    # Published by Docker (the ai service): matched on the port dialled, before its NAT
    $t "$1" DOCKER-USER -i "$IF" -p tcp -m conntrack --ctorigdstport 8000 --ctdir ORIGINAL -j DROP
  done
}
rules -D 2>/dev/null
[ "${1:-}" = stop ] || rules -I
