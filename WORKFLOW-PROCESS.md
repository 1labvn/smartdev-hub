# SmartDev Hub - Quy Trình Phát Triển & Release Chuyên Nghiệp

## Mục lục
1. [Quy trình giao việc (Task Management)](#1-quy-trình-giao-việc)
2. [Quy trình Testing & QA](#2-quy-trình-testing--qa)
3. [Quy trình Deploy & CI/CD](#3-quy-trình-deploy--cicd)
4. [Quy trình Release Notes & Store Submission](#4-quy-trình-release-notes--store-submission)
5. [Templates & Checklists](#5-templates--checklists)

---

## 1. Quy Trình Giao Việc

### 1.1 Task Lifecycle (Vòng đời công việc)

```
Backlog → To Do → In Progress → Code Review → QA Testing → UAT → Done → Released
```

### 1.2 Task Board (Kanban)

| Column | Mô tả | Người phụ trách |
|--------|--------|-----------------|
| **Backlog** | Ý tưởng, yêu cầu chưa xác nhận | Product Owner |
| **To Do** | Đã xác nhận, sẵn sàng làm | Product Owner |
| **In Progress** | Đang phát triển | Developer |
| **Code Review** | Đang review code (PR) | Senior Dev / Tech Lead |
| **QA Testing** | Tester đang kiểm tra | QA Tester |
| **UAT** | User Acceptance Testing | Product Owner / Client |
| **Done** | Hoàn thành, chờ release | - |
| **Released** | Đã release lên production | - |

### 1.3 Task Template

```markdown
## [TASK-001] Tên tính năng

**Type:** Feature / Bug / Improvement / Hotfix
**Priority:** Critical / High / Medium / Low
**Sprint:** Sprint 12 (16/12 - 30/12/2026)
**Assignee:** @developer
**Reviewer:** @senior-dev
**Tester:** @qa-tester
**Story Points:** 5
**Deadline:** 2026-12-25

### Mô tả
Mô tả chi tiết yêu cầu...

### Acceptance Criteria (Tiêu chí chấp nhận)
- [ ] Người dùng có thể...
- [ ] Hệ thống phải...
- [ ] Performance: response < 2s
- [ ] Không có lỗi console

### Technical Notes
- Files cần sửa: ...
- API endpoints: ...
- Database changes: ...

### Design / Mockup
Link Figma: ...

### Test Cases
Xem: QA-TASK-001

### Dependencies
- Phụ thuộc: TASK-000
- Blocked by: Không
```

### 1.4 Sprint Planning

| Hoạt động | Thời gian | Người tham gia |
|-----------|-----------|----------------|
| **Sprint Planning** | Thứ 2 đầu sprint (2 tiếng) | Cả team |
| **Daily Standup** | Hàng ngày 9:00 (15 phút) | Cả team |
| **Code Review** | Liên tục trong sprint | Dev team |
| **Sprint Review** | Thứ 6 cuối sprint (1 tiếng) | Cả team + Stakeholders |
| **Retrospective** | Thứ 6 cuối sprint (30 phút) | Cả team |

### 1.5 Git Branch Strategy

```
main (production)
├── develop (staging)
│   ├── feature/TASK-001-ten-tinh-nang
│   ├── feature/TASK-002-ten-tinh-nang
│   ├── bugfix/TASK-003-mo-ta-bug
│   └── improvement/TASK-004-mo-ta
├── release/v1.2.0 (pre-release)
└── hotfix/TASK-005-critical-fix
```

**Quy tắc:**
- `main` = production, luôn stable
- `develop` = staging, merge features vào đây
- `feature/*` = tính năng mới, tạo từ develop
- `release/*` = chuẩn bị release, freeze features
- `hotfix/*` = fix critical trên production

### 1.6 Pull Request Template

```markdown
## Mô tả
Mô tả ngắn gọn thay đổi...

## Loại thay đổi
- [ ] Feature mới
- [ ] Bug fix
- [ ] Improvement
- [ ] Breaking change
- [ ] Documentation

## Task liên quan
- TASK-001: Link task

## Checklist trước khi merge
- [ ] Code tuân thủ coding standards
- [ ] Tự test trên local
- [ ] Viết unit tests (coverage > 80%)
- [ ] Không có console.log / print debug
- [ ] Không có hardcoded values
- [ ] API documentation cập nhật
- [ ] No security vulnerabilities
- [ ] Screenshots (nếu UI change)

## Screenshots / Videos
Trước | Sau

## Test Instructions
Bước test cho reviewer...
```

---

## 2. Quy Trình Testing & QA

### 2.1 Testing Levels

```
Unit Test → Integration Test → System Test → UAT → Regression → Release
```

| Level | Tool | Coverage | Ai chạy |
|-------|------|----------|---------|
| **Unit Test** | Jest (JS), Pytest (Python) | > 80% | Developer |
| **Integration Test** | Supertest, Pytest | API + DB | Developer |
| **E2E Test** | Detox (Mobile), Cypress (Web) | Critical flows | QA |
| **Manual Test** | Test cases sheet | Toàn bộ features | QA Tester |
| **UAT** | Checklist | Business requirements | Product Owner |
| **Performance** | k6, Lighthouse | Load + Speed | DevOps |
| **Security** | OWASP ZAP, Snyk | Vulnerabilities | Security |

### 2.2 QA Test Case Template

```markdown
## QA-TASK-001: Tên tính năng

**Tester:** @qa-tester
**Ngày test:** 2026-12-20
**Build:** v1.2.0-beta.3
**Device/Platform:** iPhone 15 Pro (iOS 18) / Samsung S24 (Android 15)

### Preconditions
- Đã đăng nhập
- Server đang chạy
- Có ít nhất 1 project

### Test Cases

| # | Mô tả | Steps | Expected | Actual | Status |
|---|-------|-------|----------|--------|--------|
| 1 | Xem danh sách projects | 1. Mở app → Tab Projects | Hiện danh sách projects với status | | ⬜ |
| 2 | Start project | 1. Nhấn nút Start trên project card | Project chuyển sang Running (xanh) | | ⬜ |
| 3 | Stop project | 1. Nhấn nút Stop | Project chuyển sang Stopped (đỏ) | | ⬜ |
| 4 | Xem logs | 1. Nhấn nút Logs | Modal hiện logs realtime | | ⬜ |
| 5 | Pull to refresh | 1. Kéo xuống refresh | Danh sách cập nhật | | ⬜ |
| 6 | Mất kết nối | 1. Tắt WiFi | Hiện banner "Disconnected" | | ⬜ |
| 7 | Kết nối lại | 1. Bật WiFi | Auto reconnect, data refresh | | ⬜ |

### Status Legend
- ✅ PASS
- ❌ FAIL  
- ⬜ NOT TESTED
- ⏭️ SKIPPED
- 🔄 RETEST

### Bug Found
| # | Mô tả bug | Severity | Screenshot | Task ID |
|---|-----------|----------|------------|---------|
| 1 | | | | |
```

### 2.3 Bug Report Template

```markdown
## [BUG-001] Tiêu đề bug

**Severity:** Critical / Major / Minor / Trivial
**Priority:** P0 / P1 / P2 / P3
**Reporter:** @qa-tester
**Assignee:** @developer
**Found in:** v1.2.0-beta.3
**Platform:** iOS / Android / Web / Desktop
**Device:** iPhone 15 Pro, iOS 18.1

### Steps to Reproduce
1. Mở app
2. Vào tab Projects  
3. Nhấn nút Start
4. ...

### Expected Result
Project chuyển sang trạng thái Running

### Actual Result  
App crash / hiện lỗi / không phản hồi

### Frequency
Luôn xảy ra / 50% / Hiếm khi

### Screenshots / Video
[Đính kèm]

### Logs
```
Error log here...
```

### Environment
- App version: 1.2.0-beta.3
- OS: iOS 18.1
- Device: iPhone 15 Pro
- Network: WiFi
- Server: v1.2.0
```

### 2.4 Severity Matrix

| Severity | Mô tả | Response Time | Fix Time |
|----------|--------|---------------|----------|
| **Critical (P0)** | App crash, mất data, security | Ngay lập tức | < 4 giờ |
| **Major (P1)** | Feature chính không hoạt động | < 4 giờ | < 1 ngày |
| **Minor (P2)** | Feature phụ lỗi, có workaround | < 1 ngày | Sprint hiện tại |
| **Trivial (P3)** | UI/UX nhỏ, typo | < 3 ngày | Sprint tiếp theo |

---

## 3. Quy Trình Deploy & CI/CD

### 3.1 Environments

| Environment | Branch | URL | Mục đích |
|-------------|--------|-----|----------|
| **Development** | develop | dev.smartdev.local | Dev tự test |
| **Staging** | release/* | staging.smartdev.app | QA testing |
| **UAT** | release/* | uat.smartdev.app | Client review |
| **Production** | main | agents.1lab.vn | Live users |

### 3.2 CI/CD Pipeline (GitHub Actions)

```yaml
# .github/workflows/ci-cd.yml

name: SmartDev Hub CI/CD

on:
  push:
    branches: [develop, main, 'release/*']
  pull_request:
    branches: [develop, main]

jobs:
  # ========== STEP 1: Lint & Format ==========
  lint:
    runs-on: ubuntu-latest
    steps:
      - Checkout code
      - Setup Node.js / Python
      - Run ESLint (JS/TS)
      - Run Flake8 / Black (Python)
      - Run Prettier check

  # ========== STEP 2: Unit Tests ==========
  test:
    needs: lint
    runs-on: ubuntu-latest
    steps:
      - Run Jest tests (frontend)
      - Run Pytest tests (backend)
      - Upload coverage report
      - Fail if coverage < 80%

  # ========== STEP 3: Build ==========
  build:
    needs: test
    runs-on: ubuntu-latest
    steps:
      - Build Docker image
      - Build mobile app (EAS Build)
      - Build desktop app (electron-builder)
      - Upload artifacts

  # ========== STEP 4: Deploy Staging ==========
  deploy-staging:
    needs: build
    if: github.ref == 'refs/heads/develop'
    steps:
      - Deploy to staging server
      - Run smoke tests
      - Notify team (Telegram/Discord)

  # ========== STEP 5: Deploy Production ==========
  deploy-production:
    needs: build
    if: github.ref == 'refs/heads/main'
    steps:
      - Deploy to production server
      - Run health checks
      - Notify team
      - Create GitHub Release
```

### 3.3 Mobile Build & Deploy Pipeline

```
Code Merge → EAS Build → Internal Testing → TestFlight/Play Console → Review → Release
```

#### iOS (TestFlight)
```
1. Code merge vào release/* branch
2. EAS Build: eas build --platform ios --profile preview
3. Submit to TestFlight: eas submit --platform ios
4. TestFlight Internal Testing (team dev, 25 người)
5. TestFlight External Testing (beta testers, lên đến 10,000)
6. Apple Review (1-3 ngày)
7. Release to App Store
```

#### Android (Google Play)
```
1. Code merge vào release/* branch
2. EAS Build: eas build --platform android --profile preview
3. Upload to Play Console → Internal Testing track
4. Promote to Closed Testing (alpha/beta testers)
5. Promote to Open Testing (public beta)
6. Google Review (vài giờ - 7 ngày)
7. Release to Production (staged rollout: 10% → 50% → 100%)
```

### 3.4 Server Deploy Checklist

```markdown
## Deploy Checklist - v1.2.0

### Pre-Deploy
- [ ] All tests pass (CI green)
- [ ] Code reviewed and approved
- [ ] QA sign-off received
- [ ] UAT sign-off received
- [ ] Database migration tested
- [ ] Release notes written
- [ ] Rollback plan documented
- [ ] Team notified of deploy window

### Deploy Steps
- [ ] Create database backup
- [ ] Enable maintenance mode (optional)
- [ ] Pull latest code / Docker image
- [ ] Run database migrations
- [ ] Restart services
- [ ] Run health checks
- [ ] Verify critical flows
- [ ] Disable maintenance mode

### Post-Deploy
- [ ] Monitor error rates (15 min)
- [ ] Monitor performance metrics
- [ ] Check logs for anomalies
- [ ] Notify team: deploy complete
- [ ] Update task board: mark as Released
- [ ] Close related issues/tickets

### Rollback (nếu cần)
- [ ] Revert to previous Docker image
- [ ] Rollback database migration
- [ ] Restart services
- [ ] Verify rollback successful
- [ ] Notify team
- [ ] Create postmortem ticket
```

---

## 4. Quy Trình Release Notes & Store Submission

### 4.1 Versioning (Semantic Versioning)

```
MAJOR.MINOR.PATCH (ví dụ: 1.2.3)

MAJOR = Thay đổi lớn, breaking changes
MINOR = Tính năng mới, backward compatible
PATCH = Bug fixes, improvements nhỏ

Build number: auto-increment (1, 2, 3...)
```

**Ví dụ:**
- v1.0.0 → First release
- v1.1.0 → Thêm tính năng AI Chat
- v1.1.1 → Fix bug crash trên Android
- v2.0.0 → Redesign toàn bộ UI

### 4.2 Release Notes Template (Internal)

```markdown
# Release Notes - SmartDev Hub v1.2.0
**Release Date:** 2026-12-25
**Build:** 42 (iOS) / 42 (Android)

## ✨ New Features
- **Claude Code Integration**: Chạy Claude trực tiếp trên server, hỗ trợ 3 chế độ: Single, Multi-project, và Auto-task
- **Multi-Project Runner**: Quản lý và chạy nhiều projects cùng lúc từ 1 dashboard
- **Real-time Logs**: Xem logs realtime qua WebSocket, hỗ trợ filter theo level

## 🐛 Bug Fixes
- Fix: App crash khi mất kết nối WiFi (#BUG-023)
- Fix: Project status không cập nhật realtime (#BUG-025)
- Fix: Memory leak trong WebSocket connection (#BUG-027)

## ⚡ Improvements
- Cải thiện tốc độ load dashboard 40%
- Giảm battery usage trên mobile 25%
- UI/UX improvements cho dark mode

## 🔧 Technical Changes
- Upgrade FastAPI 0.115 → 0.120
- Upgrade React Native 0.76 → 0.77
- Thêm Docker support cho deployment

## ⚠️ Known Issues
- Keyboard đôi khi che input trên Android tablet
- Auto-reconnect chậm hơn 5s trên mạng yếu

## 📋 Migration Notes
- Cần chạy: `docker compose pull && docker compose up -d`
- Config mới: thêm `claude_bridge` section vào hub.yml
```

### 4.3 App Store Release Notes (Public - cho users)

#### TestFlight / App Store (Tiếng Việt)

```
Có gì mới trong v1.2.0:

🚀 Tính năng mới
• Tích hợp Claude AI - ra lệnh cho AI viết code trực tiếp trên server
• Chạy nhiều dự án cùng lúc từ điện thoại
• Xem logs realtime của từng project

🛠️ Cải thiện
• Tốc độ mở app nhanh hơn 40%
• Tiết kiệm pin hơn 25%
• Giao diện dark mode đẹp hơn

🐛 Sửa lỗi
• Khắc phục lỗi crash khi mất mạng
• Fix lỗi không cập nhật trạng thái project
• Sửa lỗi rò rỉ bộ nhớ

Phản hồi & góp ý: support@rytaz.com
```

#### Google Play Store (Tiếng Việt)

```
Phiên bản 1.2.0 - Cập nhật tháng 12/2026

Mới:
- Tích hợp Claude AI để hỗ trợ phát triển tự động
- Quản lý nhiều dự án cùng lúc
- Logs realtime

Cải tiến:
- Hiệu suất tốt hơn 40%
- Tiết kiệm pin 25%

Sửa lỗi:
- Khắc phục crash khi mất mạng
- Sửa lỗi đồng bộ trạng thái
```

### 4.4 TestFlight Submission Checklist

```markdown
## TestFlight Submission - v1.2.0

### Prerequisites
- [ ] Apple Developer Account active ($99/year)
- [ ] App ID registered in Apple Developer Portal
- [ ] Certificates & Provisioning Profiles valid
- [ ] App icons: 1024x1024 (App Store) + all sizes
- [ ] Screenshots: 6.7" (iPhone 15 Pro Max), 6.5" (iPhone 14 Plus), 5.5" (iPhone 8 Plus), 12.9" (iPad Pro)

### Build
- [ ] Update version: 1.2.0
- [ ] Update build number: increment
- [ ] Build with EAS: `eas build --platform ios --profile production`
- [ ] Or Xcode: Product → Archive → Distribute to App Store Connect

### App Store Connect
- [ ] Upload build (via EAS Submit hoặc Xcode)
- [ ] Wait for processing (10-30 phút)
- [ ] Add build to TestFlight
- [ ] Fill "What to Test" description
- [ ] Add internal testers (dev team)
- [ ] Add external testers (beta group)
- [ ] Submit for Beta App Review (external only)

### Testing Info for Reviewers
- [ ] Demo account credentials (nếu cần login)
- [ ] Test server URL
- [ ] Special instructions

### After Approval
- [ ] Notify beta testers
- [ ] Monitor crash reports (Crashlytics)
- [ ] Collect feedback
- [ ] Fix critical bugs → new build
```

### 4.5 Google Play Submission Checklist

```markdown
## Google Play Submission - v1.2.0

### Prerequisites
- [ ] Google Play Developer Account active ($25 one-time)
- [ ] App registered in Play Console
- [ ] Signing key setup (Play App Signing recommended)
- [ ] App icons: 512x512 (Store listing)
- [ ] Feature graphic: 1024x500
- [ ] Screenshots: Phone (min 2), Tablet (min 1), 7" and 10"

### Build
- [ ] Update version: 1.2.0
- [ ] Update versionCode: increment
- [ ] Build AAB: `eas build --platform android --profile production`
- [ ] Generate: .aab file (Android App Bundle)

### Play Console
- [ ] Upload .aab to Internal Testing track
- [ ] Fill release notes (Tiếng Việt + English)
- [ ] Data Safety form complete
- [ ] Content rating questionnaire done
- [ ] Target audience declared

### Testing Tracks (Progressive)
1. **Internal Testing** → Invite team (100 max)
   - [ ] Upload build
   - [ ] Add testers via email
   - [ ] Share opt-in link
   
2. **Closed Testing (Alpha)** → Invite beta testers
   - [ ] Promote from Internal
   - [ ] Add tester groups
   - [ ] Min 20 testers for 14 days (nếu app mới)
   
3. **Open Testing (Beta)** → Public beta
   - [ ] Promote from Closed
   - [ ] Anyone can join
   
4. **Production** → Live release
   - [ ] Staged rollout: 10% → 25% → 50% → 100%
   - [ ] Monitor crash-free rate (target: > 99%)
   - [ ] Monitor ANR rate (target: < 0.5%)
   - [ ] Full rollout when metrics stable

### After Release
- [ ] Monitor Play Console vitals
- [ ] Respond to user reviews
- [ ] Track install/uninstall metrics
- [ ] Plan next release
```

---

## 5. Templates & Checklists

### 5.1 Sprint Checklist

```markdown
## Sprint [X] - [Start Date] to [End Date]

### Sprint Planning
- [ ] Review backlog
- [ ] Estimate story points
- [ ] Assign tasks
- [ ] Set sprint goal
- [ ] Team commitment

### During Sprint  
- [ ] Daily standups conducted
- [ ] Blockers resolved within 24h
- [ ] PR reviews completed within 4h
- [ ] CI/CD pipeline green
- [ ] QA testing on track

### Sprint Review
- [ ] Demo prepared
- [ ] All tasks demo'd or explained
- [ ] Stakeholder feedback collected
- [ ] Action items documented

### Sprint Retrospective
- [ ] What went well?
- [ ] What needs improvement?
- [ ] Action items for next sprint
```

### 5.2 Definition of Done (DoD)

Một task chỉ được coi là **DONE** khi:

- [ ] Code reviewed và approved (≥ 1 reviewer)
- [ ] Unit tests written và pass (coverage ≥ 80%)
- [ ] Integration tests pass
- [ ] No lint errors
- [ ] No security vulnerabilities (Snyk clean)
- [ ] QA tested và sign-off
- [ ] Acceptance criteria met
- [ ] Documentation updated (nếu cần)
- [ ] Merge to develop branch
- [ ] Deploy to staging thành công
- [ ] No regression bugs

### 5.3 Hotfix Process

```
1. BUG DETECTED on Production
   ↓
2. Create HOTFIX task (Priority: P0/P1)
   ↓
3. Create branch: hotfix/TASK-XXX from main
   ↓
4. Fix & Unit test (< 4 hours for P0)
   ↓
5. Code Review (expedited - 1 reviewer)
   ↓
6. QA Quick Test (critical path only)
   ↓
7. Merge to main + develop
   ↓
8. Deploy to production
   ↓
9. Verify fix on production
   ↓
10. Notify team + Update status
   ↓
11. Postmortem (within 48h for P0)
```

### 5.4 Communication Channels

| Channel | Mục đích | Tool |
|---------|----------|------|
| **#dev-general** | Thảo luận chung | Slack/Discord |
| **#dev-pr-reviews** | PR notifications | Slack/Discord + GitHub |
| **#dev-deployments** | Deploy notifications | Slack/Discord (bot) |
| **#dev-incidents** | Production issues | Slack/Discord |
| **Daily Standup** | Sync hàng ngày | Google Meet / Zoom |
| **Sprint Meeting** | Planning/Review | Google Meet / Zoom |
| **Task Board** | Track progress | GitHub Projects / Linear |
| **Bug Tracking** | Report & track bugs | GitHub Issues / Linear |
| **Documentation** | Docs & guides | Notion / Confluence |

### 5.5 KPI & Metrics

| Metric | Target | Measure |
|--------|--------|---------|
| Sprint Velocity | Stable (±10%) | Story points per sprint |
| Bug Escape Rate | < 5% | Bugs found in production / total bugs |
| Code Coverage | > 80% | Jest/Pytest coverage report |
| PR Review Time | < 4 hours | Time from open to first review |
| Deploy Frequency | ≥ 1/week | Deploys to production per week |
| MTTR | < 4 hours | Mean Time To Recovery |
| Crash-free Rate | > 99.5% | Firebase Crashlytics |
| App Store Rating | > 4.5 ⭐ | App Store / Google Play |
| NPS Score | > 50 | User surveys |
