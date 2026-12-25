#!/usr/bin/env bash
# Bootstraps an Oracle Cloud Always Free Ubuntu VM for Boite Mail.
# Safe to run more than once.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root (sudo)." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive

# 2 GB swap helps small Always Free instances (1 GB RAM) build and run comfortably.
if ! swapon --show | grep -q '/swapfile'; then
  if [ ! -f /swapfile ]; then
    fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
  fi
  swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

apt-get update -y
apt-get install -y ca-certificates curl gnupg ufw iptables-persistent netfilter-persistent cron tar gzip

# Docker Engine + Compose plugin (official convenience script).
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker

if ! docker compose version >/dev/null 2>&1; then
  apt-get install -y docker-compose-plugin || apt-get install -y docker-compose-v2
fi

# Application directories. /opt/boitemail/data is mounted into the container and
# holds every setting and secret (Gmail, AI, WhatsApp session, DB, attachments).
mkdir -p /opt/boitemail/app /opt/boitemail/data /opt/boitemail/backups
mkdir -p /opt/boitemail/caddy_data /opt/boitemail/caddy_config
chown -R 1000:1000 /opt/boitemail/data
chmod 700 /opt/boitemail/data

# Oracle Ubuntu images ship an INPUT chain that rejects non-SSH traffic.
# Open HTTP/HTTPS on the host too (the VCN Security List must also allow 80/443).
iptables -C INPUT -p tcp --dport 80 -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport 80 -j ACCEPT
iptables -C INPUT -p tcp --dport 443 -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport 443 -j ACCEPT
iptables -C INPUT -p udp --dport 443 -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p udp --dport 443 -j ACCEPT
if command -v ufw >/dev/null 2>&1; then
  ufw allow 22/tcp >/dev/null 2>&1 || true
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
  ufw allow 443/udp >/dev/null 2>&1 || true
fi
if command -v netfilter-persistent >/dev/null 2>&1; then
  netfilter-persistent save >/dev/null 2>&1 || true
fi

echo "Bootstrap complete."
