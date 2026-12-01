#!/bin/bash
# First boot only (Terraform ignores later changes to this file). The deploy's install.sh does
# the rest and can run again; this file holds only what is awkward to change on a running server.
set -euo pipefail

timedatectl set-timezone Asia/Seoul
hostnamectl set-hostname mollu-prod

# Swap, so a memory spike slows the machine down instead of killing the JVM or PostgreSQL.
if [ ! -f /swapfile ]; then
  dd if=/dev/zero of=/swapfile bs=1M count=1024 status=none
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap defaults 0 0' >> /etc/fstab
fi
echo 'vm.swappiness = 10' > /etc/sysctl.d/90-mollu.conf
sysctl --system > /dev/null
