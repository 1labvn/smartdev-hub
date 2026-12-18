/* 1LAB SmartDev Hub - macOS Desktop App JavaScript */

(function() {
    'use strict';

    let config = {};
    let projects = [];
    let activities = [];
    let ws = null;
    let wsReconnectTimer = null;
    let statsTimer = null;
    let serverConnected = false;

    async function init() {
        config = await window.smartdev.getConfig();
        const version = await window.smartdev.getVersion();
        document.querySelector('.brand-version').textContent = `v${version.app}`;
        const elPlatform = document.getElementById('info-platform');
        if (elPlatform) elPlatform.textContent = `macOS (${version.arch})`;
        const elElectron = document.getElementById('info-electron');
        if (elElectron) elElectron.textContent = version.electron;

        const urlInput = document.getElementById('settings-server-url');
        if (urlInput) urlInput.value = config.serverUrl || '';
        const tokenInput = document.getElementById('settings-api-token');
        if (tokenInput) tokenInput.value = config.apiToken || '';

        registerIPCListeners();
        connectWebSocket();
        fetchSystemStats();
        fetchProjects();
        fetchActivity();
        statsTimer = setInterval(fetchSystemStats, 10000);
    }

    function registerIPCListeners() {
        window.smartdev.onNavigate(page => switchPage(page));
        window.smartdev.onSyncAll(() => syncAll());
        window.smartdev.onRefresh(() => {
            fetchSystemStats();
            fetchProjects();
            fetchActivity();
        });
        window.smartdev.onAddProject(() => showProjectModal());
        window.smartdev.onProjectAction(data => {
            if (data.action === 'start') projectAction(data.name, 'start');
            else if (data.action === 'stop') projectAction(data.name, 'stop');
            else if (data.action === 'restart') projectAction(data.name, 'restart');
        });
        window.smartdev.onViewLogs(project => {
            switchPage('logs');
            if (project) appendTerminal(`tail -f /var/log/${project}.log`);
        });
    }

    function apiUrl(path) {
        const base = (config.serverUrl || 'http://192.168.68.103:8420').replace(/\/+$/, '');
        return `${base}${path}`;
    }

    function apiHeaders() {
        const h = { 'Content-Type': 'application/json' };
        if (config.apiToken) h['Authorization'] = `Bearer ${config.apiToken}`;
        return h;
    }

    async function apiFetch(path, opts = {}) {
        try {
            const resp = await fetch(apiUrl(path), { headers: apiHeaders(), ...opts });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            return await resp.json();
        } catch (e) {
            console.error('API error:', path, e);
            return null;
        }
    }

    // WebSocket
    function connectWebSocket() {
        if (ws) { try { ws.close(); } catch(_){} }
        const base = (config.serverUrl || 'http://192.168.68.103:8420').replace(/^http/, 'ws');
        const wsUrl = `${base}/ws`;
        try {
            ws = new WebSocket(wsUrl);
            ws.onopen = () => {
                setWSStatus(true);
                showToast('WebSocket đã kết nối', 'success');
            };
            ws.onmessage = (e) => {
                try {
                    const msg = JSON.parse(e.data);
                    handleWSMessage(msg);
                } catch(_){}
            };
            ws.onclose = () => {
                setWSStatus(false);
                wsReconnectTimer = setTimeout(connectWebSocket, 5000);
            };
            ws.onerror = () => setWSStatus(false);
        } catch(e) {
            setWSStatus(false);
            wsReconnectTimer = setTimeout(connectWebSocket, 5000);
        }
    }

    function handleWSMessage(msg) {
        if (msg.type === 'stats') updateSystemStats(msg.data);
        else if (msg.type === 'project_update') fetchProjects();
        else if (msg.type === 'activity') {
            activities.unshift(msg.data);
            renderActivity();
        } else if (msg.type === 'notification') {
            window.smartdev.showNotification(msg.data.title || 'SmartDev Hub', msg.data.body || '', msg.data.level || 'info');
            addNotification(msg.data);
        } else if (msg.type === 'log') {
            appendTerminal(msg.data.message, msg.data.level === 'error' ? 'error' : 'output');
        }
    }

    function setWSStatus(connected) {
        const wsBadge = document.getElementById('ws-badge');
        const topWs = document.querySelector('#topbar-ws-status span:last-child');
        if (connected) {
            if (wsBadge) { wsBadge.textContent = 'Kết nối'; wsBadge.className = 'badge badge-success'; }
            if (topWs) { topWs.textContent = 'Kết nối'; topWs.className = 'status-text-green'; }
        } else {
            if (wsBadge) { wsBadge.textContent = 'Mất kết nối'; wsBadge.className = 'badge badge-error'; }
            if (topWs) { topWs.textContent = 'Mất kết nối'; topWs.className = 'status-text-red'; }
        }
    }

    function setServerStatus(connected) {
        serverConnected = connected;
        window.smartdev.updateServerStatus(connected);
        const dot = document.getElementById('sidebar-status-dot');
        const text = document.getElementById('sidebar-server-status');
        const topStatus = document.querySelector('#topbar-server-status span:last-child');
        if (connected) {
            if (dot) dot.className = 'status-dot dot-green';
            if (text) text.textContent = 'Máy chủ đã kết nối';
            if (topStatus) { topStatus.textContent = 'Kết nối'; topStatus.className = 'status-text-green'; }
        } else {
            if (dot) dot.className = 'status-dot dot-red';
            if (text) text.textContent = 'Mất kết nối';
            if (topStatus) { topStatus.textContent = 'Mất kết nối'; topStatus.className = 'status-text-red'; }
        }
    }

    // System Stats
    async function fetchSystemStats() {
        const data = await apiFetch('/api/system/stats');
        if (data) {
            setServerStatus(true);
            updateSystemStats(data);
        } else {
            setServerStatus(false);
        }
    }

    function updateSystemStats(d) {
        const cpu = d.cpu_percent || d.cpu || 0;
        const ram = d.memory_percent || d.memory || d.ram || 0;
        const disk = d.disk_percent || d.disk || 0;
        const uptime = d.uptime || '--';
        setText('cpu-usage', `${Math.round(cpu)}%`);
        setText('ram-usage', `${Math.round(ram)}%`);
        setText('disk-usage', `${Math.round(disk)}%`);
        setText('uptime-value', typeof uptime === 'number' ? formatUptime(uptime) : uptime);
        setText('sidebar-uptime', typeof uptime === 'number' ? formatUptime(uptime) : uptime);
        setBar('cpu-bar', cpu, cpu > 80 ? 'bar-red' : cpu > 50 ? 'bar-yellow' : 'bar-green');
        setBar('ram-bar', ram, ram > 80 ? 'bar-red' : 'bar-blue');
        setBar('disk-bar', disk, disk > 80 ? 'bar-red' : 'bar-blue');

        if (d.hostname) setText('sidebar-os', d.hostname);
        if (d.ip) setText('sidebar-ip', d.ip);
    }

    function formatUptime(secs) {
        const d = Math.floor(secs / 86400);
        const h = Math.floor((secs % 86400) / 3600);
        const m = Math.floor((secs % 3600) / 60);
        return d > 0 ? `${d}d ${h}h ${m}m` : h > 0 ? `${h}h ${m}m` : `${m}m`;
    }

    function setText(id, val) { const el = document.getElementById(id); if (el) el.textContent = val; }
    function setBar(id, pct, cls) {
        const el = document.getElementById(id);
        if (el) { el.style.width = `${Math.min(100, Math.round(pct))}%`; el.className = `bar-fill ${cls}`; }
    }

    // Projects
    async function fetchProjects() {
        const data = await apiFetch('/api/projects');
        if (data && Array.isArray(data.projects || data)) {
            projects = data.projects || data;
            renderProjects();
            renderDashboardProjects();
            updateClaudeProjectSelect();
            window.smartdev.updateProjects(projects.map(p => ({ name: p.name, status: p.status })));
            const running = projects.filter(p => p.status === 'running').length;
            setText('projects-count', `${running} / ${projects.length}`);
        }
    }

    function renderProjects(filter) {
        const list = document.getElementById('project-list-full');
        if (!list) return;
        const filtered = filter ? projects.filter(p => p.status === filter) : projects;
        if (!filtered.length) {
            list.innerHTML = '<div class="empty-state"><p>Chưa có dự án nào</p></div>';
            return;
        }
        list.innerHTML = filtered.map(p => projectCardHTML(p)).join('');
    }

    function renderDashboardProjects(filter) {
        const list = document.getElementById('project-list');
        if (!list) return;
        const filtered = filter && filter !== 'all' ? projects.filter(p => p.status === filter) : projects;
        if (!filtered.length) {
            list.innerHTML = '<div class="empty-state"><p>Không có dự án phù hợp</p></div>';
            return;
        }
        list.innerHTML = filtered.map(p => projectCardHTML(p)).join('');
        updateDashboardCounts();
    }

    function updateDashboardCounts() {
        setText('dash-count-all', projects.length);
        setText('dash-count-running', projects.filter(p => p.status === 'running').length);
        setText('dash-count-stopped', projects.filter(p => p.status === 'stopped').length);
        setText('dash-count-building', projects.filter(p => p.status === 'building').length);
    }

    const iconColors = ['blue','green','purple','cyan','yellow','red'];
    const icons = ['📦','🚀','⚡','🔧','🌐','🎯'];

    function projectCardHTML(p) {
        const idx = Math.abs(hashCode(p.name)) % iconColors.length;
        const color = iconColors[idx];
        const icon = p.icon || icons[idx];
        return `
        <div class="project-card" data-status="${p.status}">
            <div class="project-card-header">
                <div class="project-card-title">
                    <div class="project-icon project-icon-${color}">${icon}</div>
                    <div>
                        <div class="project-name">${esc(p.name)}</div>
                        <div class="project-desc">${esc(p.description || p.path || '')}</div>
                    </div>
                </div>
                <div class="project-card-right">
                    <span class="project-status status-${p.status}">${statusLabel(p.status)}</span>
                </div>
            </div>
            <div class="project-meta">
                ${p.port ? `<div class="meta-item"><span class="meta-label">Port:</span> <span class="meta-value">${p.port}</span></div>` : ''}
                ${p.path ? `<div class="meta-item"><span class="meta-label">Path:</span> <span class="meta-value">${esc(p.path)}</span></div>` : ''}
                ${p.language ? `<div class="meta-item"><span class="meta-label">Ngôn ngữ:</span> <span class="meta-value">${esc(p.language)}</span></div>` : ''}
                ${p.last_deploy ? `<div class="meta-item"><span class="meta-label">Deploy:</span> <span class="meta-value">${timeAgo(p.last_deploy)}</span></div>` : ''}
            </div>
            <div class="project-actions">
                ${p.status === 'running' ? `
                    <button class="btn btn-xs btn-danger" onclick="projectAction('${esc(p.name)}','stop')">Dừng</button>
                    <button class="btn btn-xs btn-warning" onclick="projectAction('${esc(p.name)}','restart')">Khởi động lại</button>
                ` : `
                    <button class="btn btn-xs btn-success" onclick="projectAction('${esc(p.name)}','start')">Chạy</button>
                `}
                <button class="btn btn-xs" onclick="projectAction('${esc(p.name)}','deploy')">Deploy</button>
                <button class="btn btn-xs" onclick="projectAction('${esc(p.name)}','logs')">Logs</button>
            </div>
        </div>`;
    }

    function statusLabel(s) {
        const map = { running: 'Đang chạy', stopped: 'Đã dừng', building: 'Đang build', deploying: 'Đang deploy', error: 'Lỗi' };
        return map[s] || s;
    }

    async function projectAction(name, action) {
        if (action === 'logs') {
            switchPage('logs');
            appendTerminal(`$ tail -f /var/log/${name}.log`, 'cmd');
            const data = await apiFetch(`/api/projects/${encodeURIComponent(name)}/logs`);
            if (data && data.logs) appendTerminal(data.logs, 'output');
            return;
        }
        showToast(`${action} ${name}...`, 'info');
        const data = await apiFetch(`/api/projects/${encodeURIComponent(name)}/${action}`, { method: 'POST' });
        if (data) {
            showToast(`${name}: ${action} thành công`, 'success');
            fetchProjects();
        } else {
            showToast(`${name}: ${action} thất bại`, 'error');
        }
    }

    // Activity
    async function fetchActivity() {
        const data = await apiFetch('/api/activity');
        if (data && Array.isArray(data.activities || data)) {
            activities = data.activities || data;
            renderActivity();
        }
    }

    function renderActivity() {
        const list = document.getElementById('activity-list');
        if (!list) return;
        if (!activities.length) {
            list.innerHTML = '<div class="activity-empty">Chưa có hoạt động nào</div>';
            return;
        }
        list.innerHTML = activities.slice(0, 15).map(a => `
            <div class="activity-item">
                <span class="activity-time">${timeAgo(a.timestamp || a.time)}</span>
                <span class="activity-type type-${a.type || 'deploy'}">${a.type || 'event'}</span>
                <span class="activity-project">${esc(a.project || '')}</span>
                <span class="activity-message">${esc(a.message || '')}</span>
                <span class="activity-status-icon">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
                </span>
            </div>
        `).join('');
        window.smartdev.updateActivity(activities.slice(0, 10));
    }

    // Chat
    function sendChat() {
        const input = document.getElementById('chat-input');
        const msg = input.value.trim();
        if (!msg) return;
        input.value = '';
        appendChat(msg, 'user');
        apiFetch('/api/ai/chat', { method: 'POST', body: JSON.stringify({ message: msg }) })
            .then(data => {
                if (data && data.response) appendChat(data.response, 'assistant');
                else appendChat('Không thể kết nối AI.', 'assistant');
            });
    }

    function appendChat(text, role) {
        const container = document.getElementById('chat-messages');
        const welcome = container.querySelector('.chat-welcome');
        if (welcome) welcome.remove();
        const div = document.createElement('div');
        div.className = `chat-msg ${role}`;
        div.textContent = text;
        container.appendChild(div);
        container.scrollTop = container.scrollHeight;
    }

    // Claude Code
    function runClaude() {
        const project = document.getElementById('claude-project').value;
        const input = document.getElementById('claude-input').value.trim();
        if (!project || !input) { showToast('Vui lòng chọn dự án và nhập lệnh', 'error'); return; }
        const output = document.getElementById('claude-output');
        output.textContent = `$ claude-code --project "${project}"\n> ${input}\n\nĐang chạy...\n`;
        apiFetch('/api/claude/run', { method: 'POST', body: JSON.stringify({ project, command: input }) })
            .then(data => {
                if (data && data.output) output.textContent += data.output;
                else output.textContent += '\nKhông nhận được phản hồi.';
            });
    }

    function updateClaudeProjectSelect() {
        const sel = document.getElementById('claude-project');
        if (!sel) return;
        const current = sel.value;
        sel.innerHTML = '<option value="">Chọn dự án...</option>' +
            projects.map(p => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('');
        if (current) sel.value = current;
    }

    // Terminal
    function execCommand() {
        const input = document.getElementById('terminal-input');
        const cmd = input.value.trim();
        if (!cmd) return;
        input.value = '';
        appendTerminal(`$ ${cmd}`, 'cmd');
        apiFetch('/api/terminal/exec', { method: 'POST', body: JSON.stringify({ command: cmd }) })
            .then(data => {
                if (data && data.output) appendTerminal(data.output, 'output');
                if (data && data.error) appendTerminal(data.error, 'error');
            });
    }

    function appendTerminal(text, type = 'output') {
        const output = document.getElementById('logs-output');
        if (!output) return;
        const span = document.createElement('span');
        span.className = type === 'cmd' ? 'cmd-line' : type === 'error' ? 'cmd-error' : 'cmd-output';
        span.textContent = text + '\n';
        output.appendChild(span);
        output.scrollTop = output.scrollHeight;
    }

    // Sync
    async function syncAll() {
        showToast('Đang đồng bộ tất cả dự án...', 'info');
        const data = await apiFetch('/api/github/sync-all', { method: 'POST' });
        if (data) {
            showToast('Đồng bộ hoàn tất', 'success');
            fetchProjects();
            fetchActivity();
            fetchGithubSync();
        } else {
            showToast('Đồng bộ thất bại', 'error');
        }
    }

    // GitHub Sync
    async function fetchGithubSync() {
        const data = await apiFetch('/api/github/status');
        const tbody = document.getElementById('github-sync-tbody');
        if (!tbody) return;
        if (data && Array.isArray(data.repos || data)) {
            const repos = data.repos || data;
            if (!repos.length) {
                tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Chưa có repository nào</td></tr>';
                return;
            }
            tbody.innerHTML = repos.map((r, i) => `
                <tr>
                    <td>${i + 1}</td>
                    <td><strong>${esc(r.name || r.project)}</strong></td>
                    <td>${esc(r.branch || 'main')}</td>
                    <td>${r.last_sync ? timeAgo(r.last_sync) : '--'}</td>
                    <td><span class="badge ${r.status === 'synced' ? 'badge-success' : 'badge-warning'}">${esc(r.status || 'unknown')}</span></td>
                    <td><button class="btn btn-xs btn-primary" onclick="syncProject('${esc(r.name || r.project)}')">Đồng bộ</button></td>
                </tr>
            `).join('');
        }
    }

    async function syncProject(name) {
        showToast(`Đang đồng bộ ${name}...`, 'info');
        const data = await apiFetch(`/api/github/sync/${encodeURIComponent(name)}`, { method: 'POST' });
        if (data) showToast(`${name}: đồng bộ xong`, 'success');
        fetchGithubSync();
    }

    // Settings
    async function saveServerSettings() {
        const url = document.getElementById('settings-server-url').value.trim();
        const token = document.getElementById('settings-api-token').value.trim();
        config.serverUrl = url;
        config.apiToken = token;
        await window.smartdev.saveConfig({ serverUrl: url, apiToken: token });
        showToast('Đã lưu cài đặt', 'success');
        connectWebSocket();
        fetchSystemStats();
        fetchProjects();
    }

    // Notifications
    let notifications = [];
    function addNotification(n) {
        notifications.unshift(n);
        updateNotifBadge();
        renderNotifications();
    }

    function updateNotifBadge() {
        const badge = document.getElementById('notif-badge');
        if (badge) {
            badge.textContent = notifications.length;
            badge.dataset.count = notifications.length;
        }
    }

    function renderNotifications() {
        const list = document.getElementById('notif-list');
        if (!list) return;
        if (!notifications.length) {
            list.innerHTML = '<div class="empty-small">Chưa có thông báo</div>';
            return;
        }
        list.innerHTML = notifications.map(n =>
            `<div class="activity-item"><span class="activity-time">${timeAgo(n.time)}</span><span>${esc(n.title || '')}: ${esc(n.body || '')}</span></div>`
        ).join('');
    }

    function toggleNotifPanel() {
        document.getElementById('notification-panel').classList.toggle('open');
    }

    // Page Navigation
    function switchPage(page) {
        document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
        document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
        const pageEl = document.getElementById(`page-${page}`);
        if (pageEl) pageEl.classList.add('active');
        const navEl = document.querySelector(`.nav-item[data-page="${page}"]`);
        if (navEl) navEl.classList.add('active');
        if (page === 'github') fetchGithubSync();
        if (page === 'projects') fetchProjects();
    }

    // Filter Dashboard Projects
    function filterDashboardProjects(filter) {
        document.querySelectorAll('.section-tabs .filter-btn').forEach(b => b.classList.remove('active'));
        event.target.classList.add('active');
        renderDashboardProjects(filter);
    }

    // Theme
    function toggleTheme() {
        const current = document.documentElement.getAttribute('data-theme') || 'dark';
        const next = current === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        window.smartdev.saveConfig({ theme: next });
    }

    // Toast
    function showToast(msg, type = 'info') {
        const container = document.querySelector('.toast-container');
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.textContent = msg;
        container.appendChild(toast);
        setTimeout(() => toast.remove(), 3500);
    }

    // Project Modal placeholder
    function showProjectModal() {
        showToast('Thêm dự án mới - Nhập từ menu Tệp > Thêm dự án mới hoặc ⌘N', 'info');
    }

    // Utilities
    function esc(s) {
        const div = document.createElement('div');
        div.textContent = s || '';
        return div.innerHTML;
    }

    function hashCode(s) {
        let h = 0;
        for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
        return h;
    }

    function timeAgo(ts) {
        if (!ts) return '--';
        const now = Date.now();
        const t = typeof ts === 'number' ? (ts < 1e12 ? ts * 1000 : ts) : new Date(ts).getTime();
        const diff = Math.floor((now - t) / 1000);
        if (diff < 60) return 'Vừa xong';
        if (diff < 3600) return `${Math.floor(diff/60)} phút trước`;
        if (diff < 86400) return `${Math.floor(diff/3600)} giờ trước`;
        return `${Math.floor(diff/86400)} ngày trước`;
    }

    // Expose globals needed by HTML onclick handlers
    window.switchPage = switchPage;
    window.syncAll = syncAll;
    window.fetchSystemStats = fetchSystemStats;
    window.fetchProjects = fetchProjects;
    window.showProjectModal = showProjectModal;
    window.projectAction = projectAction;
    window.filterDashboardProjects = filterDashboardProjects;
    window.toggleTheme = toggleTheme;
    window.sendChat = sendChat;
    window.runClaude = runClaude;
    window.execCommand = execCommand;
    window.saveServerSettings = saveServerSettings;
    window.toggleNotifPanel = toggleNotifPanel;
    window.syncProject = syncProject;

    // Notification button
    document.addEventListener('DOMContentLoaded', () => {
        const notifBtn = document.getElementById('notification-btn');
        if (notifBtn) notifBtn.addEventListener('click', toggleNotifPanel);
    });

    // Start
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
