# SmartDev Hub - Setup Guide

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                    YOUR DEVICES                              │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐   │
│  │  Phone   │  │  Tablet  │  │  macOS   │  │ Windows  │   │
│  │(React    │  │  (Web    │  │(Electron │  │(Electron │   │
│  │ Native)  │  │  PWA)    │  │  App)    │  │  App)    │   │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────┬─────┘   │
│       │              │              │              │         │
│       └──────────────┴──────────────┴──────────────┘         │
│                          │                                   │
│                    HTTPS / WSS                               │
│                          │                                   │
│  ┌───────────────────────┴──────────────────────────────┐   │
│  │              UBUNTU SERVER (24/7)                     │   │
│  │  ┌─────────────────────────────────────────────────┐ │   │
│  │  │  SmartDev Hub API (FastAPI + WebSocket)         │ │   │
│  │  │  - Project Management (start/stop/deploy)       │ │   │
│  │  │  - GitHub Sync (webhooks + polling)             │ │   │
│  │  │  - LLM Bridge (Claude/GPT/Ollama failover)     │ │   │
│  │  │  - Terminal (remote shell execution)            │ │   │
│  │  │  - Notifications (Telegram/Discord)             │ │   │
│  │  └─────────────────────────────────────────────────┘ │   │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────┐             │   │
│  │  │Project 1 │ │Project 2 │ │Project N │  ...        │   │
│  │  │(running) │ │(running) │ │(running) │             │   │
│  │  └──────────┘ └──────────┘ └──────────┘             │   │
│  └──────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

## Step 1: Install on Ubuntu Server

### Quick Install (Recommended)

Upload the `smartdev-hub` folder to your server, then:

```bash
# Upload to server
scp -r smartdev-hub/ user@your-server:/tmp/

# SSH into server
ssh user@your-server

# Run installer
cd /tmp/smartdev-hub
sudo bash scripts/install.sh
```

The installer will:
- Install all system dependencies (Python, Git, Docker, Node.js, Nginx)
- Create a `smartdev` system user
- Set up Python virtual environment
- Generate secure API tokens
- Configure Nginx reverse proxy
- Set up systemd service (auto-start on boot)
- Configure firewall

**SAVE YOUR API TOKEN** - it's printed at the end of installation.

### Manual Install

```bash
# 1. Install dependencies
sudo apt update
sudo apt install python3 python3-pip python3-venv git nginx

# 2. Create directories
sudo mkdir -p /opt/smartdev/{hub,projects,logs,venv}

# 3. Copy files
sudo cp -r smartdev-hub/* /opt/smartdev/hub/

# 4. Setup Python
sudo python3 -m venv /opt/smartdev/venv
sudo /opt/smartdev/venv/bin/pip install -r /opt/smartdev/hub/requirements.txt

# 5. Configure
sudo nano /opt/smartdev/hub/config/hub.yml     # Set tokens
sudo nano /opt/smartdev/hub/config/projects.yml # Add projects

# 6. Start
sudo cp smartdev-hub/systemd/smartdev-hub.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now smartdev-hub
```

## Step 2: Add Your Projects

Edit `/opt/smartdev/hub/config/projects.yml`:

```yaml
projects:
  my-webapp:
    repo: "youruser/my-webapp"
    branch: "main"
    auto_sync: true
    auto_deploy: true
    run_cmd: "npm start"
    build_cmd: "npm ci && npm run build"
    deploy_cmd: "pm2 restart my-webapp"
    port: 3000
    env:
      NODE_ENV: "production"
    health_url: "http://localhost:3000/health"

  my-api:
    repo: "youruser/my-api"
    branch: "main"
    auto_sync: true
    auto_deploy: true
    run_cmd: "python -m uvicorn main:app --port 8000"
    build_cmd: "pip install -r requirements.txt"
    port: 8000
```

## Step 3: Set GitHub Token

Edit `/opt/smartdev/hub/config/hub.yml`:

```yaml
github:
  token: "ghp_your_github_token_here"
  username: "your-github-username"
```

Create a GitHub Personal Access Token at:
https://github.com/settings/tokens

Required permissions: `repo` (full access)

## Step 4: Set Up HTTPS (Recommended)

```bash
# Point your domain to your server IP first, then:
sudo certbot --nginx -d hub.yourdomain.com
```

## Step 5: Set Up GitHub Webhooks (Optional)

For instant sync on push (instead of 5-min polling):

1. Go to each repo → Settings → Webhooks
2. Payload URL: `https://hub.yourdomain.com/api/webhook/github`
3. Content type: `application/json`
4. Secret: (same as `webhook_secret` in hub.yml)
5. Events: "Just the push event"

## Step 6: Connect Your Devices

### Web Browser (Any Device)
Open `http://your-server-ip` or `https://hub.yourdomain.com`

### Phone (iOS / Android)
```bash
cd smartdev-hub/mobile
npm install
npx expo start
```
Scan QR code with Expo Go app. Enter your server URL and API token.

**For production build:**
```bash
npx expo build:android   # APK
npx expo build:ios       # IPA (needs Apple Developer account)
```

### Desktop (macOS / Windows / Linux)
```bash
cd smartdev-hub/desktop
npm install

npm run start          # Development
npm run build:mac      # macOS .dmg
npm run build:win      # Windows .exe installer
npm run build:linux    # Linux AppImage
```

### PWA (Add to Home Screen)
Open the web dashboard in mobile Safari/Chrome → "Add to Home Screen".
Works offline and behaves like a native app.

## Step 7: Add AI Provider (Optional)

For autonomous operation when Claude tokens run out:

### Via Dashboard
Settings tab → Add Provider → Enter API key

### Via API
```bash
# Anthropic Claude
curl -X POST http://your-server:8420/api/llm/providers \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name": "claude", "type": "anthropic", "api_key": "sk-ant-..."}'

# OpenAI GPT
curl -X POST http://your-server:8420/api/llm/providers \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name": "gpt4", "type": "openai", "api_key": "sk-..."}'

# Ollama (local, free)
curl -X POST http://your-server:8420/api/llm/providers \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name": "local", "type": "ollama", "model": "llama3.1"}'
```

The LLM Bridge automatically fails over to the next provider if one is down.

## Step 8: Set Up Notifications (Optional)

### Telegram
1. Create a bot with @BotFather
2. Get your chat ID with @userinfobot
3. Edit hub.yml:
```yaml
notifications:
  telegram_bot_token: "123456:ABC..."
  telegram_chat_id: "your_chat_id"
```

### Discord
1. Server Settings → Integrations → Webhooks → New Webhook
2. Copy URL to hub.yml:
```yaml
notifications:
  discord_webhook_url: "https://discord.com/api/webhooks/..."
```

## API Reference

All endpoints require `Authorization: Bearer YOUR_TOKEN` header.

### Projects
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/projects` | List all projects |
| GET | `/api/projects/{name}` | Get project status |
| POST | `/api/projects/{name}/start` | Start project |
| POST | `/api/projects/{name}/stop` | Stop project |
| POST | `/api/projects/{name}/restart` | Restart project |
| POST | `/api/projects/{name}/deploy` | Build & deploy |
| POST | `/api/projects/{name}/sync` | Git pull |
| GET | `/api/projects/{name}/logs` | Get logs |

### System
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/system/status` | CPU, RAM, disk |
| POST | `/api/system/reload` | Reload config |
| POST | `/api/exec` | Execute shell command |
| POST | `/api/sync/all` | Sync all repos |

### LLM
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/llm/providers` | Add AI provider |
| POST | `/api/llm/chat` | Chat with AI |
| GET | `/api/llm/health` | Check providers |

### WebSocket
Connect to `ws://server:8420/ws?token=YOUR_TOKEN` for real-time updates.

## Troubleshooting

```bash
# Check service status
sudo systemctl status smartdev-hub

# View logs
sudo journalctl -u smartdev-hub -f

# Restart
sudo systemctl restart smartdev-hub

# Check port
sudo ss -tlnp | grep 8420

# Test API
curl -H "Authorization: Bearer YOUR_TOKEN" http://localhost:8420/api/system/status
```
