#!/usr/bin/env bash
set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo -e "${YELLOW}This will remove SmartDev Hub from your system.${NC}"
echo -e "${YELLOW}Your projects in /opt/smartdev/projects will be KEPT.${NC}"
echo ""
read -p "Continue? (y/N): " confirm
if [ "$confirm" != "y" ] && [ "$confirm" != "Y" ]; then
    echo "Cancelled."
    exit 0
fi

echo -e "${GREEN}[SmartDev]${NC} Stopping services..."
systemctl stop smartdev-hub 2>/dev/null || true
systemctl disable smartdev-hub 2>/dev/null || true
rm -f /etc/systemd/system/smartdev-hub.service
systemctl daemon-reload

echo -e "${GREEN}[SmartDev]${NC} Removing Nginx config..."
rm -f /etc/nginx/sites-enabled/smartdev-hub
rm -f /etc/nginx/sites-available/smartdev-hub
systemctl reload nginx 2>/dev/null || true

echo -e "${GREEN}[SmartDev]${NC} Removing hub files (keeping projects)..."
rm -rf /opt/smartdev/hub
rm -rf /opt/smartdev/venv
rm -rf /opt/smartdev/logs

echo ""
echo -e "${GREEN}SmartDev Hub removed.${NC}"
echo -e "Projects kept at: /opt/smartdev/projects"
echo -e "To fully remove: sudo rm -rf /opt/smartdev && sudo userdel smartdev"
