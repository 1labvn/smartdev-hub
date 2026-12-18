#!/usr/bin/env bash
set -euo pipefail

# ============================================================
#  SmartDev Hub - One-click installer for Ubuntu
#  Installs and configures the entire system
# ============================================================

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log()  { echo -e "${GREEN}[SmartDev]${NC} $1"; }
warn() { echo -e "${YELLOW}[Warning]${NC} $1"; }
err()  { echo -e "${RED}[Error]${NC} $1"; exit 1; }

INSTALL_DIR="/opt/smartdev"
HUB_DIR="$INSTALL_DIR/hub"
VENV_DIR="$INSTALL_DIR/venv"

echo ""
echo -e "${BLUE}╔══════════════════════════════════════════════╗${NC}"
echo -e "${BLUE}║         SmartDev Hub Installer v1.0          ║${NC}"
echo -e "${BLUE}║   Multi-Project Management System            ║${NC}"
echo -e "${BLUE}╚══════════════════════════════════════════════╝${NC}"
echo ""

# Check root
if [ "$EUID" -ne 0 ]; then
    err "Please run as root: sudo bash install.sh"
fi

# ---- 1. System packages ----
log "Installing system dependencies..."
apt-get update -qq
apt-get install -y -qq \
    python3 python3-pip python3-venv \
    git curl wget nginx certbot python3-certbot-nginx \
    build-essential libffi-dev libssl-dev \
    htop tmux jq unzip

# Install Docker (optional but recommended)
if ! command -v docker &>/dev/null; then
    log "Installing Docker..."
    curl -fsSL https://get.docker.com | bash
    systemctl enable docker
    systemctl start docker
fi

# Install Node.js (for building projects that need it)
if ! command -v node &>/dev/null; then
    log "Installing Node.js 22 LTS..."
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt-get install -y -qq nodejs
fi

# Install Claude Code CLI
if ! command -v claude &>/dev/null; then
    log "Installing Claude Code CLI..."
    npm install -g @anthropic-ai/claude-code
    log "Claude Code installed. Run 'claude login' as the smartdev user to authenticate."
else
    log "Claude Code already installed: $(claude --version 2>/dev/null || echo 'unknown version')"
fi

# ---- 2. Create user and directories ----
log "Setting up SmartDev user and directories..."
if ! id "smartdev" &>/dev/null; then
    useradd -r -m -s /bin/bash -d /home/smartdev smartdev
fi

mkdir -p "$INSTALL_DIR"/{hub,projects,logs,deploys,backups}
mkdir -p "$HUB_DIR"

# ---- 3. Copy files ----
log "Installing SmartDev Hub..."
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cp -r "$SCRIPT_DIR"/services "$HUB_DIR/"
cp -r "$SCRIPT_DIR"/web "$HUB_DIR/"
cp -r "$SCRIPT_DIR"/config "$HUB_DIR/"
cp "$SCRIPT_DIR"/main.py "$HUB_DIR/"
cp "$SCRIPT_DIR"/requirements.txt "$HUB_DIR/"

# ---- 4. Python venv ----
log "Setting up Python virtual environment..."
python3 -m venv "$VENV_DIR"
"$VENV_DIR/bin/pip" install --quiet --upgrade pip
"$VENV_DIR/bin/pip" install --quiet -r "$HUB_DIR/requirements.txt"

# ---- 5. Generate secrets ----
log "Generating security tokens..."
CONFIG_FILE="$HUB_DIR/config/hub.yml"

SECRET_KEY=$(openssl rand -hex 32)
API_TOKEN=$(openssl rand -hex 24)

# Update config with generated secrets
sed -i "s/CHANGE-ME-TO-RANDOM-SECRET/$SECRET_KEY/" "$CONFIG_FILE"
sed -i "s/CHANGE-ME-TO-RANDOM-TOKEN/$API_TOKEN/" "$CONFIG_FILE"

# ---- 6. Set permissions ----
chown -R smartdev:smartdev "$INSTALL_DIR"
chmod 700 "$HUB_DIR/config"

# ---- 7. Install systemd service ----
log "Installing systemd service..."
cp "$SCRIPT_DIR/systemd/smartdev-hub.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable smartdev-hub
systemctl start smartdev-hub

# ---- 8. Configure Nginx reverse proxy ----
log "Configuring Nginx..."
cat > /etc/nginx/sites-available/smartdev-hub <<'NGINX'
server {
    listen 80;
    server_name _;

    client_max_body_size 50M;

    location / {
        proxy_pass http://127.0.0.1:8420;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 86400;
    }
}
NGINX

ln -sf /etc/nginx/sites-available/smartdev-hub /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

# ---- 9. Configure firewall ----
log "Configuring firewall..."
if command -v ufw &>/dev/null; then
    ufw allow 22/tcp    # SSH
    ufw allow 80/tcp    # HTTP
    ufw allow 443/tcp   # HTTPS
    ufw --force enable
fi

# ---- 10. Add docker group ----
usermod -aG docker smartdev 2>/dev/null || true

# ---- Done! ----
echo ""
echo -e "${GREEN}╔══════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}║       SmartDev Hub installed!                ║${NC}"
echo -e "${GREEN}╚══════════════════════════════════════════════╝${NC}"
echo ""
log "Dashboard:  http://$(hostname -I | awk '{print $1}'):80"
log "API Token:  $API_TOKEN"
echo ""
log "Save your API token! You'll need it to connect from:"
log "  - Phone app (React Native)"
log "  - Desktop app (Electron)"
log "  - Web browser"
echo ""
log "Next steps:"
log "  1. Login Claude Code:  sudo -u smartdev claude login"
log "  2. Edit $HUB_DIR/config/projects.yml to add your projects"
log "  3. Set your GitHub token in $HUB_DIR/config/hub.yml"
log "  4. (Optional) Set up HTTPS: sudo certbot --nginx -d your-domain.com"
log "  5. (Optional) Set up Telegram/Discord notifications"
echo ""
log "Commands:"
log "  sudo systemctl status smartdev-hub    # Check status"
log "  sudo systemctl restart smartdev-hub   # Restart"
log "  sudo journalctl -u smartdev-hub -f    # View logs"
echo ""
