# SmartDev Hub - Feature List for UI Design

## Overview
SmartDev Hub là hệ thống quản lý và chạy nhiều dự án từ xa 24/7, cài trên server Ubuntu, điều khiển qua app điện thoại, web và desktop. Tích hợp AI (Claude, OpenAI, Ollama) để hỗ trợ phát triển tự động.

---

## 1. DASHBOARD (Trang chính)

### System Status Bar
- CPU usage (%) - realtime
- RAM usage (%) - realtime  
- Disk usage (%) 
- Uptime server
- Số project đang chạy / tổng số
- Trạng thái kết nối WebSocket (connected/disconnected)

### Project Cards Grid
Mỗi project hiển thị dạng card:
- Tên project + icon
- Trạng thái: Running (xanh) / Stopped (đỏ) / Building (vàng) / Deploying (xanh dương) / Error (đỏ đậm)
- Branch hiện tại (ví dụ: main, develop)
- Commit mới nhất (hash + message ngắn)
- Port đang chạy
- CPU/RAM usage của project
- Thời gian chạy (uptime)
- Nút: Start / Stop / Restart / Build / Deploy / Sync / Logs

---

## 2. PROJECT MANAGEMENT (Quản lý dự án)

### Project List View
- Danh sách tất cả projects dạng bảng hoặc grid
- Filter theo: trạng thái (running/stopped/all), tên
- Sort theo: tên, trạng thái, last sync
- Pull to refresh (mobile)

### Project Detail
- Thông tin chi tiết: repo URL, branch, auto_sync, auto_deploy
- Build command, deploy command, run command
- Port, environment variables
- Docker config (nếu dùng Docker)
- Health check URL
- Lịch sử deploy (thời gian, thành công/thất bại)
- Lịch sử sync (thời gian, commits pulled)

### Add/Edit/Remove Project
- Form thêm project mới:
  - Tên project
  - GitHub repo URL
  - Branch (default: main)
  - Run command (ví dụ: npm start, python main.py)
  - Build command
  - Deploy command
  - Port
  - Environment variables (key-value pairs)
  - Toggle: Auto sync, Auto deploy, Docker mode
- Edit inline hoặc modal
- Delete với confirmation

### Project Actions
- **Start**: Chạy project
- **Stop**: Dừng project
- **Restart**: Khởi động lại
- **Build**: Chạy build command
- **Deploy**: Chạy deploy pipeline
- **Sync**: Pull code mới từ GitHub
- **Sync All**: Đồng bộ tất cả projects cùng lúc

---

## 3. LOGS & TERMINAL

### Project Logs
- Realtime log streaming cho mỗi project
- Auto-scroll xuống dưới
- Nút: Clear, Pause/Resume, Download
- Filter theo level: INFO, WARN, ERROR
- Hiển thị dạng monospace font, dark background
- Mở trong modal hoặc fullscreen

### Terminal
- Terminal giả lập chạy lệnh trực tiếp trên server
- Input command + nút Execute
- Output hiển thị realtime
- Lịch sử lệnh (command history)
- Quick commands (preset buttons): htop, docker ps, df -h, free -h

---

## 4. AI CHAT (Trợ lý AI)

### Chat Interface  
- Giao diện chat giống messaging app
- Tin nhắn user (phải) / AI (trái) 
- Markdown rendering cho code blocks
- Code syntax highlighting
- Copy button cho code blocks
- Loading indicator khi AI đang trả lời

### AI Provider Selection
- Dropdown chọn provider: Claude / OpenAI / Ollama (local)
- Hiển thị trạng thái provider (connected/disconnected)
- Badge hiển thị model đang dùng

### Provider Management (Settings)
- Danh sách providers đã cấu hình
- Thêm/sửa/xóa provider:
  - Tên provider
  - Type: anthropic / openai / ollama
  - API Key (masked input)
  - Base URL (cho Ollama self-hosted)
  - Model name
  - Toggle: Active / Inactive
  - Priority order (failover)
- Test connection button
- Auto-failover indicator

---

## 5. CLAUDE CODE (Chạy Claude trên server)

### Single Command Mode
- Input: Chọn project + nhập lệnh cho Claude
- Project picker dropdown
- Text area cho prompt/command
- Nút: Run
- Output hiển thị realtime, monospace
- Thời gian thực thi

### Multi-Project Mode  
- Chọn nhiều projects (checkboxes)
- Nhập 1 lệnh chạy cho tất cả projects cùng lúc
- Kết quả hiển thị theo tabs hoặc split view, mỗi project 1 panel
- Trạng thái mỗi project: running/done/error

### Auto-Task Mode
- Nhập mô tả task phức tạp
- Chọn project target
- Max steps slider (1-20)
- Claude tự chia nhỏ task và thực hiện từng bước
- Progress indicator: Step 1/5, Step 2/5...
- Log chi tiết từng bước
- Nút: Stop (dừng giữa chừng)

### Session Management
- Danh sách Claude sessions đang active
- Mỗi session: ID, project, status, started time
- Max 5 sessions đồng thời
- Nút: View / Kill session

---

## 6. GITHUB SYNC

### Sync Status
- Mỗi project: last synced time, commits behind/ahead
- Auto-sync indicator (on/off)
- Manual sync button per project
- Sync All button

### Webhook Events
- Log các GitHub webhook events (push, PR, etc.)
- Auto-deploy trigger khi có push mới (nếu bật)

---

## 7. SETTINGS (Cài đặt)

### Server Configuration
- Server URL (cho app điện thoại/desktop kết nối)
- API Token (masked, copy button)
- Regenerate token button

### GitHub Settings
- GitHub token (masked)
- Default workspace directory
- Default branch

### Notification Settings  
- Telegram: Bot token + Chat ID + Toggle on/off
- Discord: Webhook URL + Toggle on/off
- Notify events: deploy success, deploy fail, sync complete, error

### Theme
- Dark mode / Light mode toggle
- Auto (follow system)

### About
- Version
- Server info (hostname, IP, OS)
- Uptime

---

## 8. MOBILE-SPECIFIC FEATURES (React Native)

### Setup Screen (First Launch)
- Server URL input
- API Token input  
- Connect button
- Scan QR code để auto-fill (tùy chọn)

### Navigation
- Bottom tab bar: Projects | Claude | Terminal | AI Chat | Settings
- Pull-to-refresh trên mọi tab

### Notifications
- Push notification khi deploy xong
- Push notification khi project crash
- Badge count cho unread events

### Offline Indicator
- Banner khi mất kết nối server
- Auto-reconnect

---

## 9. DESKTOP-SPECIFIC FEATURES (Electron)

### System Tray
- Icon trong system tray (macOS menu bar / Windows taskbar)
- Quick actions từ tray: Show/Hide window, Sync All, Quick Status
- Notification bubbles

### Window Management
- Minimize to tray
- Always on top (optional)
- Multiple windows support

### Auto-Start
- Option: Start with system boot
- Start minimized to tray

### Keyboard Shortcuts
- Ctrl/Cmd+1-5: Switch tabs
- Ctrl/Cmd+R: Refresh
- Ctrl/Cmd+Shift+S: Sync All

---

## 10. WEB PWA FEATURES

### Progressive Web App
- Install to home screen (Add to Home Screen)
- Offline fallback page
- App-like fullscreen mode
- Service worker for caching

---

## UI/UX Design Notes

### Color Scheme
- **Dark mode (default)**: Background #0d1117, Cards #161b22, Accent #58a6ff
- **Light mode**: Background #ffffff, Cards #f6f8fa, Accent #0969da
- Status colors: Running=#2ea043, Stopped=#da3633, Building=#d29922, Deploying=#1f6feb

### Typography
- Headings: Inter hoặc SF Pro (system font)
- Code/Logs: JetBrains Mono hoặc Fira Code (monospace)

### Layout
- **Mobile**: Single column, bottom tab navigation, cards full width
- **Tablet**: 2 columns grid cho project cards
- **Desktop**: Sidebar navigation + main content, 3-4 columns grid

### Animations
- Smooth transitions giữa tabs
- Pulse animation cho status indicators
- Slide-in cho modals
- Skeleton loading states

### Responsive Breakpoints
- Mobile: < 768px
- Tablet: 768px - 1024px  
- Desktop: > 1024px
