/* SmartDev Hub - Windows Desktop App - Renderer */
(function() {
    'use strict';

    const api = window.electronAPI;
    let config = {};
    let serverUrl = 'http://192.168.68.103:8420';
    let token = '';
    let ws = null;
    let wsReconnectTimer = null;
    let statsTimer = null;
    let activePage = 'dashboard';
    let projects = [];
    let activities = [];
    let theme = 'dark';

    // ===== Init =====
    async function init() {
        try {
            config = await api.getConfig() || {};
            serverUrl = (config.serverUrl || 'http://192.168.68.103:8420').replace(/\/+$/, '');
            token = config.token || '';
            theme = config.theme || 'dark';
        } catch(e) {
            console.warn('Config load error:', e);
        }
        applyTheme(theme);
        setupNavigation();
        setupEventListeners();
        setupElectronListeners();
        navigateTo('dashboard');
        connectWebSocket();
        fetchSystemStats();
        fetchProjects();
        fetchActivities();
        statsTimer = setInterval(fetchSystemStats, 5000);
        updateVersion();
    }

    // ===== Theme =====
    function applyTheme(t) {
        theme = t;
        document.documentElement.setAttribute('data-theme', t);
        const icon = document.getElementById('themeIcon');
        if (icon) icon.innerHTML = t === 'dark'
            ? '<path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/>'
            : '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>';
    }

    function toggleTheme() {
        const t = theme === 'dark' ? 'light' : 'dark';
        applyTheme(t);
        api.saveConfig({ theme: t });
    }

    // ===== Navigation =====
    function setupNavigation() {
        document.querySelectorAll('.nav-item[data-page]').forEach(item => {
            item.addEventListener('click', () => navigateTo(item.dataset.page));
        });
    }

    function navigateTo(page) {
        activePage = page;
        document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
        const nav = document.querySelector(`.nav-item[data-page="${page}"]`);
        if (nav) nav.classList.add('active');
        document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
        const pageEl = document.getElementById('page-' + page);
        if (pageEl) pageEl.classList.add('active');
        if (page === 'projects') renderProjectsPage();
        if (page === 'github') fetchGithubData();
    }

    // ===== Electron IPC listeners =====
    function setupElectronListeners() {
        api.onNavigate((_, page) => navigateTo(page));
        api.onAction((_, action) => handleAction(action));
        api.onProjectAction((_, data) => handleProjectAction(data));
        api.onConfigLoaded((_, cfg) => {
            config = cfg;
            serverUrl = (cfg.serverUrl || serverUrl).replace(/\/+$/, '');
            token = cfg.token || token;
        });
    }

    function handleAction(action) {
        switch(action) {
            case 'sync-all': syncAllProjects(); break;
            case 'quick-sync': syncAllProjects(); break;
        }
    }

    async function handleProjectAction(data) {
        const { projectId, action } = data;
        try {
            await apiFetch(`/api/projects/${projectId}/${action}`, { method: 'POST' });
            showToast(`${action} thành công`, 'success');
            fetchProjects();
        } catch(e) {
            showToast(`Lỗi: ${e.message}`, 'error');
        }
    }

    // ===== Event Listeners =====
    function setupEventListeners() {
        // Theme toggle
        const themeBtn = document.getElementById('btnTheme');
        if (themeBtn) themeBtn.addEventListener('click', toggleTheme);

        // Quick actions
        document.querySelectorAll('.quick-action[data-action]').forEach(btn => {
            btn.addEventListener('click', () => {
                const action = btn.dataset.action;
                if (action === 'new-project') showAddProject();
                else if (action === 'sync-all') syncAllProjects();
                else if (action === 'ai-chat') navigateTo('chat');
                else if (action === 'claude-code') navigateTo('claude');
                else if (action === 'view-logs') navigateTo('logs');
                else if (action === 'github-sync') navigateTo('github');
            });
        });

        // Add project button
        const addBtn = document.getElementById('btnAddProject');
        if (addBtn) addBtn.addEventListener('click', showAddProject);

        // Terminal
        const termInput = document.getElementById('terminalInput');
        if (termInput) termInput.addEventListener('keydown', e => { if (e.key === 'Enter') sendTerminalCommand(); });

        // Chat
        const chatInput = document.getElementById('chatInput');
        if (chatInput) chatInput.addEventListener('keydown', e => { if (e.key === 'Enter') sendChatMessage(); });
        const chatSend = document.getElementById('btnChatSend');
        if (chatSend) chatSend.addEventListener('click', sendChatMessage);

        // Claude Code
        const claudeRun = document.getElementById('btnClaudeRun');
        if (claudeRun) claudeRun.addEventListener('click', runClaudeCode);

        // Settings save
        const settingsSave = document.getElementById('btnSaveSettings');
        if (settingsSave) settingsSave.addEventListener('click', saveSettings);

        // Filter tabs
        document.querySelectorAll('.filter-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                const group = tab.closest('.filter-tabs, .project-filter-tabs');
                if (group) group.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                const filter = tab.dataset.filter;
                if (filter !== undefined) filterProjects(filter);
            });
        });

        // Sub tabs
        document.querySelectorAll('.sub-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                const group = tab.closest('.sub-tabs');
                if (group) group.querySelectorAll('.sub-tab').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
            });
        });

        // Search
        const searchInput = document.getElementById('projectSearch');
        if (searchInput) searchInput.addEventListener('input', () => filterProjects());

        // Notification panel
        const notifBtn = document.getElementById('btnNotifications');
        if (notifBtn) notifBtn.addEventListener('click', toggleNotificationPanel);

        // Keyboard shortcuts
        document.addEventListener('keydown', e => {
            if (e.ctrlKey && !e.shiftKey && !e.altKey) {
                const pages = ['dashboard','projects','logs','chat','claude','github','settings'];
                const num = parseInt(e.key);
                if (num >= 1 && num <= 7) { e.preventDefault(); navigateTo(pages[num-1]); }
            }
        });
    }

    // ===== API Helper =====
    async function apiFetch(path, opts = {}) {
        const url = serverUrl + path;
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = 'Bearer ' + token;
        const res = await fetch(url, { ...opts, headers: { ...headers, ...opts.headers } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
    }

    // ===== WebSocket =====
    function connectWebSocket() {
        if (ws) { try { ws.close(); } catch(e){} }
        clearTimeout(wsReconnectTimer);
        const wsUrl = serverUrl.replace(/^http/, 'ws') + '/ws';
        try {
            ws = new WebSocket(wsUrl);
            ws.onopen = () => {
                updateConnectionStatus('connected');
                if (token) ws.send(JSON.stringify({ type: 'auth', token }));
            };
            ws.onmessage = (e) => {
                try {
                    const msg = JSON.parse(e.data);
                    handleWsMessage(msg);
                } catch(err) {}
            };
            ws.onclose = () => {
                updateConnectionStatus('disconnected');
                wsReconnectTimer = setTimeout(connectWebSocket, 5000);
            };
            ws.onerror = () => { updateConnectionStatus('error'); };
        } catch(e) {
            updateConnectionStatus('error');
            wsReconnectTimer = setTimeout(connectWebSocket, 5000);
        }
    }

    function handleWsMessage(msg) {
        switch(msg.type) {
            case 'system_stats': updateSystemStats(msg.data); break;
            case 'project_update': fetchProjects(); break;
            case 'activity': addActivity(msg.data); break;
            case 'notification': showToast(msg.data?.message || msg.message, msg.data?.level || 'info'); break;
            case 'log': appendLog(msg.data); break;
        }
    }

    function updateConnectionStatus(status) {
        // Server status
        const serverDot = document.getElementById('serverStatusDot');
        const serverText = document.getElementById('serverStatusText');
        if (serverDot && serverText) {
            if (status === 'connected') {
                serverDot.className = 'status-dot dot-green';
                serverText.textContent = 'Đã kết nối';
                serverText.className = 'status-text-green';
            } else {
                serverDot.className = 'status-dot dot-red';
                serverText.textContent = 'Mất kết nối';
                serverText.className = 'status-text-red';
            }
        }
        // WS status
        const wsDot = document.getElementById('wsStatusDot');
        const wsText = document.getElementById('wsStatusText');
        if (wsDot && wsText) {
            if (status === 'connected') {
                wsDot.className = 'status-dot dot-green';
                wsText.textContent = 'Đã kết nối';
                wsText.className = 'status-text-green';
            } else {
                wsDot.className = 'status-dot dot-red';
                wsText.textContent = 'Mất kết nối';
                wsText.className = 'status-text-red';
            }
        }
        // Sidebar status
        const sidebarDot = document.getElementById('sidebarStatusDot');
        const sidebarText = document.getElementById('sidebarStatusText');
        if (sidebarDot) sidebarDot.className = status === 'connected' ? 'status-dot dot-green' : 'status-dot dot-red';
        if (sidebarText) sidebarText.textContent = status === 'connected' ? 'Đã kết nối' : 'Mất kết nối';

        // WS stat value
        const wsVal = document.getElementById('wsStatusVal');
        if (wsVal) wsVal.textContent = status === 'connected' ? 'Kết nối' : 'Ngắt';

        // Notify main process
        api.updateConnectionStatus(status);
    }

    // ===== System Stats =====
    async function fetchSystemStats() {
        try {
            const data = await apiFetch('/api/system/stats');
            updateSystemStats(data);
        } catch(e) {}
    }

    function updateSystemStats(data) {
        if (!data) return;
        setText('cpuValue', (data.cpu_percent || 0) + '%');
        setText('ramValue', (data.memory_percent || 0) + '%');
        setText('diskValue', (data.disk_percent || 0) + '%');
        setText('uptimeValue', formatUptime(data.uptime || 0));
        setText('projectsValue', (data.project_count ?? projects.length) + '');

        setBar('cpuBar', data.cpu_percent || 0, getBarColor(data.cpu_percent));
        setBar('ramBar', data.memory_percent || 0, getBarColor(data.memory_percent));
        setBar('diskBar', data.disk_percent || 0, getBarColor(data.disk_percent));
    }

    function getBarColor(val) {
        if (val > 80) return 'bar-red';
        if (val > 50) return 'bar-yellow';
        return 'bar-green';
    }

    function setBar(id, pct, cls) {
        const el = document.getElementById(id);
        if (!el) return;
        el.style.width = Math.min(pct, 100) + '%';
        el.className = 'bar-fill ' + cls;
    }

    function setText(id, text) { const el = document.getElementById(id); if (el) el.textContent = text; }

    function formatUptime(seconds) {
        if (!seconds) return '0s';
        const d = Math.floor(seconds / 86400);
        const h = Math.floor((seconds % 86400) / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        if (d > 0) return d + 'n ' + h + 'h';
        if (h > 0) return h + 'h ' + m + 'p';
        return m + 'p';
    }

    // ===== Projects =====
    async function fetchProjects() {
        try {
            const data = await apiFetch('/api/projects');
            projects = Array.isArray(data) ? data : (data.projects || []);
            renderDashboardProjects();
            if (activePage === 'projects') renderProjectsPage();
            api.updateProjects(projects);
        } catch(e) {}
    }

    function renderDashboardProjects() {
        const grid = document.getElementById('dashboardProjectGrid');
        if (!grid) return;
        if (!projects.length) {
            grid.innerHTML = '<div class="empty-state">Chưa có dự án nào</div>';
            return;
        }
        grid.innerHTML = projects.slice(0, 6).map(p => projectCardHTML(p)).join('');
        attachProjectCardEvents(grid);
    }

    function renderProjectsPage() {
        const grid = document.getElementById('projectsGrid');
        if (!grid) return;
        const search = (document.getElementById('projectSearch')?.value || '').toLowerCase();
        let filtered = projects;
        if (search) filtered = filtered.filter(p => (p.name||'').toLowerCase().includes(search) || (p.path||'').toLowerCase().includes(search));
        if (!filtered.length) {
            grid.innerHTML = '<div class="empty-state">Không tìm thấy dự án</div>';
            return;
        }
        grid.innerHTML = filtered.map(p => projectCardHTML(p)).join('');
        attachProjectCardEvents(grid);
    }

    function filterProjects(status) {
        const grid = document.getElementById(activePage === 'dashboard' ? 'dashboardProjectGrid' : 'projectsGrid');
        if (!grid) return;
        const search = (document.getElementById('projectSearch')?.value || '').toLowerCase();
        let filtered = projects;
        if (status && status !== 'all') filtered = filtered.filter(p => (p.status||'').toLowerCase() === status);
        if (search) filtered = filtered.filter(p => (p.name||'').toLowerCase().includes(search) || (p.path||'').toLowerCase().includes(search));
        if (!filtered.length) {
            grid.innerHTML = '<div class="empty-state">Không tìm thấy dự án</div>';
            return;
        }
        grid.innerHTML = filtered.map(p => projectCardHTML(p)).join('');
        attachProjectCardEvents(grid);
    }

    function projectCardHTML(p) {
        const statusMap = {
            running: { cls: 'status-running', text: 'Đang chạy' },
            stopped: { cls: 'status-stopped', text: 'Dừng' },
            building: { cls: 'status-building', text: 'Đang build' },
            deploying: { cls: 'status-deploying', text: 'Deploy' },
        };
        const s = statusMap[(p.status||'stopped').toLowerCase()] || statusMap.stopped;
        const colors = ['blue','green','purple','cyan','yellow','red'];
        const color = colors[Math.abs(hashCode(p.name||'')) % colors.length];
        const icon = (p.name||'P')[0].toUpperCase();
        return `
        <div class="project-card" data-id="${p.id || p.name}">
            <div class="project-card-header">
                <div class="project-card-title">
                    <div class="project-icon project-icon-${color}">${icon}</div>
                    <div>
                        <div class="project-name">${esc(p.name)}</div>
                        <div class="project-desc">${esc(p.path || p.type || '')}</div>
                    </div>
                </div>
                <div class="project-card-right"><span class="project-status ${s.cls}">${s.text}</span></div>
            </div>
            <div class="project-meta">
                <div class="meta-item"><span class="meta-label">Port:</span><span class="meta-value">${p.port || '-'}</span></div>
                <div class="meta-item"><span class="meta-label">Type:</span><span class="meta-value">${esc(p.type || '-')}</span></div>
                <div class="meta-item"><span class="meta-label">Branch:</span><span class="meta-value">${esc(p.branch || 'main')}</span></div>
                <div class="meta-item"><span class="meta-label">Last:</span><span class="meta-value">${formatTime(p.updated_at || p.last_activity)}</span></div>
            </div>
            <div class="project-actions">
                ${p.status === 'running'
                    ? '<button class="btn btn-xs btn-danger" data-action="stop">Dừng</button><button class="btn btn-xs btn-warning" data-action="restart">Khởi động lại</button>'
                    : '<button class="btn btn-xs btn-success" data-action="start">Khởi động</button>'}
                <button class="btn btn-xs btn-outline" data-action="sync">Sync</button>
                <button class="btn btn-xs btn-outline" data-action="logs">Logs</button>
            </div>
        </div>`;
    }

    function attachProjectCardEvents(container) {
        container.querySelectorAll('.project-card .btn[data-action]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const card = btn.closest('.project-card');
                const id = card?.dataset.id;
                const action = btn.dataset.action;
                if (id && action) handleProjectAction({ projectId: id, action });
            });
        });
    }

    // ===== Activities =====
    async function fetchActivities() {
        try {
            const data = await apiFetch('/api/activities?limit=20');
            activities = Array.isArray(data) ? data : (data.activities || []);
            renderActivities();
        } catch(e) {}
    }

    function addActivity(item) {
        activities.unshift(item);
        if (activities.length > 50) activities.pop();
        renderActivities();
    }

    function renderActivities() {
        const list = document.getElementById('activityList');
        if (!list) return;
        if (!activities.length) {
            list.innerHTML = '<div class="activity-empty">Chưa có hoạt động</div>';
            return;
        }
        list.innerHTML = activities.slice(0, 15).map(a => `
        <div class="activity-item">
            <span class="activity-time">${formatTime(a.timestamp || a.time)}</span>
            <span class="activity-type type-${(a.type||'sync').toLowerCase()}">${esc(a.type||'')}</span>
            <span class="activity-project">${esc(a.project || a.project_name || '')}</span>
            <span class="activity-message">${esc(a.message || a.description || '')}</span>
        </div>`).join('');
    }

    // ===== Terminal =====
    async function sendTerminalCommand() {
        const input = document.getElementById('terminalInput');
        const output = document.getElementById('terminalOutput');
        if (!input || !output) return;
        const cmd = input.value.trim();
        if (!cmd) return;
        input.value = '';
        output.innerHTML += `<div class="cmd-line">$ ${esc(cmd)}</div>`;
        try {
            const data = await apiFetch('/api/terminal/execute', { method: 'POST', body: JSON.stringify({ command: cmd }) });
            output.innerHTML += `<div class="cmd-output">${esc(data.output || data.result || '')}</div>`;
            if (data.error) output.innerHTML += `<div class="cmd-error">${esc(data.error)}</div>`;
        } catch(e) {
            output.innerHTML += `<div class="cmd-error">Lỗi: ${esc(e.message)}</div>`;
        }
        output.scrollTop = output.scrollHeight;
    }

    function appendLog(data) {
        const output = document.getElementById('terminalOutput');
        if (!output) return;
        const cls = data.level === 'error' ? 'cmd-error' : 'cmd-output';
        output.innerHTML += `<div class="${cls}">[${esc(data.level||'info')}] ${esc(data.message||'')}</div>`;
        output.scrollTop = output.scrollHeight;
    }

    // ===== AI Chat =====
    async function sendChatMessage() {
        const input = document.getElementById('chatInput');
        const container = document.getElementById('chatMessages');
        if (!input || !container) return;
        const msg = input.value.trim();
        if (!msg) return;
        input.value = '';
        // Remove welcome
        const welcome = container.querySelector('.chat-welcome');
        if (welcome) welcome.remove();
        container.innerHTML += `<div class="chat-msg user">${esc(msg)}</div>`;
        container.scrollTop = container.scrollHeight;
        try {
            const data = await apiFetch('/api/ai/chat', { method: 'POST', body: JSON.stringify({ message: msg }) });
            container.innerHTML += `<div class="chat-msg assistant">${esc(data.response || data.message || 'Không có phản hồi')}</div>`;
        } catch(e) {
            container.innerHTML += `<div class="chat-msg assistant">Lỗi: ${esc(e.message)}</div>`;
        }
        container.scrollTop = container.scrollHeight;
    }

    // ===== Claude Code =====
    async function runClaudeCode() {
        const projectSel = document.getElementById('claudeProject');
        const cmdInput = document.getElementById('claudeCommand');
        const output = document.getElementById('claudeOutput');
        if (!cmdInput || !output) return;
        const cmd = cmdInput.value.trim();
        if (!cmd) return;
        const projectId = projectSel?.value || '';
        output.textContent = 'Đang thực thi...';
        try {
            const data = await apiFetch('/api/claude/execute', { method: 'POST', body: JSON.stringify({ project_id: projectId, command: cmd }) });
            output.textContent = data.output || data.result || 'Hoàn tất';
        } catch(e) {
            output.textContent = 'Lỗi: ' + e.message;
        }
    }

    // ===== GitHub Sync =====
    async function fetchGithubData() {
        try {
            const data = await apiFetch('/api/github/status');
            const tableBody = document.getElementById('githubTableBody');
            if (!tableBody) return;
            const repos = data.repositories || data.repos || [];
            if (!repos.length) {
                tableBody.innerHTML = '<tr><td colspan="5" class="empty-cell">Chưa có dữ liệu</td></tr>';
                return;
            }
            tableBody.innerHTML = repos.map(r => `
            <tr>
                <td><strong>${esc(r.name || r.repo)}</strong></td>
                <td>${esc(r.branch || 'main')}</td>
                <td><span class="badge badge-${r.synced ? 'success' : 'warning'}">${r.synced ? 'Đã sync' : 'Chờ sync'}</span></td>
                <td>${formatTime(r.last_sync || r.updated_at)}</td>
                <td><button class="btn btn-xs btn-primary" onclick="window.__syncRepo && window.__syncRepo('${esc(r.name || r.repo)}')">Sync</button></td>
            </tr>`).join('');
        } catch(e) {
            const tableBody = document.getElementById('githubTableBody');
            if (tableBody) tableBody.innerHTML = '<tr><td colspan="5" class="empty-cell">Không thể tải dữ liệu</td></tr>';
        }
    }

    window.__syncRepo = async function(repo) {
        try {
            await apiFetch('/api/github/sync', { method: 'POST', body: JSON.stringify({ repo }) });
            showToast('Sync ' + repo + ' thành công', 'success');
            fetchGithubData();
        } catch(e) {
            showToast('Lỗi sync: ' + e.message, 'error');
        }
    };

    async function syncAllProjects() {
        try {
            await apiFetch('/api/github/sync-all', { method: 'POST' });
            showToast('Đồng bộ tất cả thành công', 'success');
            fetchProjects();
        } catch(e) {
            showToast('Lỗi đồng bộ: ' + e.message, 'error');
        }
    }

    // ===== Settings =====
    async function saveSettings() {
        const urlInput = document.getElementById('settingsServerUrl');
        const tokenInput = document.getElementById('settingsToken');
        if (urlInput) serverUrl = urlInput.value.trim().replace(/\/+$/, '');
        if (tokenInput) token = tokenInput.value.trim();
        const cfg = { serverUrl, token, theme };
        try {
            await api.saveConfig(cfg);
            config = { ...config, ...cfg };
            connectWebSocket();
            showToast('Đã lưu cài đặt', 'success');
        } catch(e) {
            showToast('Lỗi lưu: ' + e.message, 'error');
        }
    }

    // ===== Settings theme buttons =====
    document.addEventListener('click', e => {
        if (e.target.closest('.theme-btn')) {
            const btn = e.target.closest('.theme-btn');
            const t = btn.dataset.theme;
            if (t) {
                document.querySelectorAll('.theme-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                applyTheme(t);
                api.saveConfig({ theme: t });
            }
        }
    });

    // ===== Notifications =====
    let notifPanelOpen = false;
    function toggleNotificationPanel() {
        const panel = document.getElementById('notificationPanel');
        if (!panel) return;
        notifPanelOpen = !notifPanelOpen;
        panel.style.display = notifPanelOpen ? 'block' : 'none';
    }

    function showToast(msg, type = 'info') {
        const container = document.getElementById('toastContainer');
        if (!container) return;
        const toast = document.createElement('div');
        toast.className = 'toast toast-' + type;
        toast.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="${type === 'success' ? 'M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4L12 14.01l-3-3' : type === 'error' ? 'M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01' : 'M12 2a10 10 0 100 20 10 10 0 000-20zM12 16v-4M12 8h.01'}"/></svg> ${esc(msg)}`;
        container.appendChild(toast);
        setTimeout(() => { toast.style.opacity = '0'; setTimeout(() => toast.remove(), 300); }, 4000);
        // Also native notification
        api.showNotification({ title: 'SmartDev Hub', body: msg });
    }

    function showAddProject() {
        // Simple prompt - in full app this would be a modal
        const name = prompt('Tên dự án:');
        if (!name) return;
        const path = prompt('Đường dẫn:');
        if (!path) return;
        apiFetch('/api/projects', { method: 'POST', body: JSON.stringify({ name, path, type: 'node' }) })
            .then(() => { showToast('Đã thêm dự án ' + name, 'success'); fetchProjects(); })
            .catch(e => showToast('Lỗi: ' + e.message, 'error'));
    }

    // ===== Version =====
    async function updateVersion() {
        try {
            const ver = await api.getVersion();
            const el = document.getElementById('appVersion');
            if (el) el.textContent = 'v' + ver;
            const settingsVer = document.getElementById('settingsAppVersion');
            if (settingsVer) settingsVer.textContent = ver;
        } catch(e) {}
    }

    // ===== Utilities =====
    function esc(s) { const d = document.createElement('div'); d.textContent = s || ''; return d.innerHTML; }
    function hashCode(s) { let h = 0; for (let i = 0; i < s.length; i++) { h = ((h << 5) - h) + s.charCodeAt(i); h |= 0; } return h; }
    function formatTime(ts) {
        if (!ts) return '-';
        try {
            const d = new Date(ts);
            const now = new Date();
            const diff = (now - d) / 1000;
            if (diff < 60) return 'Vừa xong';
            if (diff < 3600) return Math.floor(diff/60) + ' phút trước';
            if (diff < 86400) return Math.floor(diff/3600) + ' giờ trước';
            return d.toLocaleDateString('vi-VN');
        } catch(e) { return '-'; }
    }

    // Start
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
