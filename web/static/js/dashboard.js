// SmartDev Hub Dashboard - Real-time project management with sidebar layout

const API_TOKEN = localStorage.getItem('smartdev_token') || '';
const WS_PROTO = location.protocol === 'https:' ? 'wss:' : 'ws:';
const WS_URL = `${WS_PROTO}//${location.host}/ws?token=${API_TOKEN}`;
let ws = null;
let reconnectTimer = null;
let projectData = {};
let activityLog = [];
let currentActivityFilter = 'all';
let serverUptime = null;
let currentProjectFilter = 'all';
let securityEvents = [];

// Icon colors for projects (cycling)
const ICON_COLORS = ['blue', 'green', 'purple', 'cyan', 'yellow', 'red'];
const ICON_SYMBOLS = {
    'node': '&#xe86f;', 'python': '&#x1f40d;', 'react': '&#x269b;',
    'api': '&lt;/&gt;', 'web': '&#x1f310;', 'default': '&#x1f4e6;'
};

// --- WebSocket ---

function connectWS() {
    if (ws && ws.readyState === WebSocket.OPEN) return;
    ws = new WebSocket(WS_URL);

    ws.onopen = () => {
        setConnectionStatus('connected');
        if (reconnectTimer) { clearInterval(reconnectTimer); reconnectTimer = null; }
    };

    ws.onmessage = (e) => {
        try { handleMessage(JSON.parse(e.data)); }
        catch (err) { console.error('WS parse error:', err); }
    };

    ws.onclose = () => {
        setConnectionStatus('disconnected');
        if (!reconnectTimer) reconnectTimer = setInterval(() => connectWS(), 3000);
    };

    ws.onerror = () => setConnectionStatus('disconnected');
}

function setConnectionStatus(status) {
    const sidebarDot = document.getElementById('sidebar-status-dot');
    const sidebarStatus = document.getElementById('sidebar-server-status');
    const wsBadge = document.getElementById('ws-badge');

    if (status === 'connected') {
        if (sidebarDot) sidebarDot.className = 'status-dot dot-green';
        if (sidebarStatus) sidebarStatus.textContent = 'Máy chủ đã kết nối';
        if (wsBadge) { wsBadge.textContent = 'Kết nối'; wsBadge.className = 'badge badge-success'; }
    } else {
        if (sidebarDot) sidebarDot.className = 'status-dot dot-red';
        if (sidebarStatus) sidebarStatus.textContent = 'Mất kết nối';
        if (wsBadge) { wsBadge.textContent = 'Mất kết nối'; wsBadge.className = 'badge badge-error'; }
    }
}

function wsSend(data) {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(data));
    } else {
        showToast('Chưa kết nối đến server', 'error');
    }
}

// --- Message Handler ---

function handleMessage(data) {
    switch (data.type) {
        case 'init':
        case 'status':
            if (data.projects) { projectData = data.projects; renderProjects(); updateProjectSelects(); }
            if (data.llm) updateLLMStatus(data.llm);
            if (data.claude) updateClaudeStatus(data.claude);
            if (data.security) updateSecurityBadge(data.security);
            if (data.system) updateSystemFromWS(data.system);
            break;
        case 'project_started':
        case 'project_stopped':
        case 'project_deployed':
        case 'project_synced':
        case 'project_built':
            const eventType = data.type.replace('project_', '');
            addActivity(eventType, data.project, data.message || `Project ${eventType}`);
            showToast(`${eventType.toUpperCase()}: ${data.project}`, 'success');
            break;
        default:
            if (data.action === 'logs' && data.logs) showLogs(data.project, data.logs);
            if (data.action === 'chat' && data.response) addChatMessage(data.response, 'assistant');
            if (data.success !== undefined && data.message) showToast(data.message, data.success ? 'success' : 'error');
    }
}

function updateSystemFromWS(sys) {
    if (sys.cpu !== undefined) updateStatValue('cpu-usage', `${sys.cpu}%`, 'cpu-bar', sys.cpu);
    if (sys.memory !== undefined) updateStatValue('ram-usage', `${sys.memory}%`, 'ram-bar', sys.memory);
    if (sys.disk !== undefined) updateStatValue('disk-usage', `${sys.disk}%`, 'disk-bar', sys.disk);
}

// --- Render Projects ---

function renderProjects() {
    const grids = [document.getElementById('project-list'), document.getElementById('project-list-full')];
    const names = Object.keys(projectData);

    if (names.length === 0) {
        const empty = '<div class="empty-state"><p>Chưa có dự án nào được cấu hình.</p><p>Nhấn nút <strong>+ Thêm dự án</strong> để tạo dự án mới.</p></div>';
        grids.forEach(g => { if (g) g.innerHTML = empty; });
        return;
    }

    const html = names.map((name, idx) => {
        const p = projectData[name];
        const statusClass = `status-${p.status}`;
        const statusLabel = capitalize(p.status);
        const isRunning = p.status === 'running';
        const uptime = p.uptime_start ? formatUptime(p.uptime_start) : '--';
        const lastSync = p.last_sync ? timeAgo(p.last_sync) : 'chưa bao giờ';
        const colorClass = ICON_COLORS[idx % ICON_COLORS.length];
        const iconSymbol = getProjectIcon(name, p);
        const commitShort = p.last_commit ? p.last_commit.substring(0, 7) : '';
        const commitMsg = p.last_commit_msg ? p.last_commit_msg.substring(0, 30) : '';
        const cpuStr = p.cpu_percent !== undefined ? `${p.cpu_percent}%` : '--';
        const ramStr = p.memory_mb !== undefined ? formatMemory(p.memory_mb) : '--';

        return `
        <div class="project-card">
            <div class="project-card-header">
                <div class="project-card-title">
                    <div class="project-icon project-icon-${colorClass}">${iconSymbol}</div>
                    <div>
                        <div class="project-name">${escapeHtml(name)}</div>
                        <div class="project-desc">${escapeHtml(p.description || p.type || 'Project')}</div>
                    </div>
                </div>
                <div class="project-card-right">
                    <span class="project-status ${statusClass}">${statusLabel}</span>
                    <button class="card-menu-btn" title="Thêm">&middot;&middot;&middot;</button>
                </div>
            </div>
            <div class="project-meta">
                <div class="meta-item">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 3v12"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 01-9 9"/></svg>
                    <span class="meta-value">${escapeHtml(p.branch || 'main')}</span>
                </div>
                <div class="meta-item">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
                    <span class="meta-label">CPU:</span> <span class="meta-value">${cpuStr}</span>
                </div>
                ${commitShort ? `<div class="meta-item">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><line x1="1.05" y1="12" x2="7" y2="12"/><line x1="17.01" y1="12" x2="22.96" y2="12"/></svg>
                    <span class="meta-value">${commitShort}</span> <span class="meta-label">${escapeHtml(commitMsg)}</span>
                </div>` : `<div class="meta-item"></div>`}
                <div class="meta-item">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="12" rx="2"/></svg>
                    <span class="meta-label">RAM:</span> <span class="meta-value">${ramStr}</span>
                </div>
                <div class="meta-item">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><line x1="6" y1="6" x2="6.01" y2="6"/></svg>
                    <span class="meta-label">Port:</span> <span class="meta-value">${p.port || '--'}</span>
                </div>
                <div class="meta-item">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                    <span class="meta-label">Uptime:</span> <span class="meta-value">${uptime}</span>
                </div>
            </div>
            <div class="project-actions">
                ${isRunning
                    ? `<button class="btn btn-xs btn-success" onclick="startProject('${name}')">Start</button>
                       <button class="btn btn-xs btn-danger" onclick="stopProject('${name}')">Stop</button>
                       <button class="btn btn-xs" onclick="restartProject('${name}')">Restart</button>`
                    : `<button class="btn btn-xs btn-success" onclick="startProject('${name}')">Start</button>
                       <button class="btn btn-xs" disabled>Stop</button>
                       <button class="btn btn-xs" onclick="restartProject('${name}')">Restart</button>`
                }
                <button class="btn btn-xs btn-warning" onclick="buildProject('${name}')">Build</button>
                <button class="btn btn-xs btn-primary" onclick="deployProject('${name}')">Deploy</button>
            </div>
            <div class="project-actions" style="border-top:none;padding-top:6px">
                <button class="btn btn-xs" onclick="syncProject('${name}')">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 11-2.12-9.36L23 10"/></svg>
                    Sync
                </button>
                <button class="btn btn-xs" onclick="viewLogs('${name}')">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                    Logs
                </button>
            </div>
        </div>`;
    }).join('');

    grids.forEach(g => { if (g) g.innerHTML = html; });

    // Update project count
    const running = names.filter(n => projectData[n].status === 'running').length;
    document.getElementById('projects-count').textContent = `${running} / ${names.length}`;
}

function getProjectIcon(name, p) {
    const n = (name + ' ' + (p.type || '')).toLowerCase();
    if (n.includes('api') || n.includes('backend')) return '&lt;/&gt;';
    if (n.includes('web') || n.includes('portal') || n.includes('site')) return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z"/></svg>';
    if (n.includes('photo') || n.includes('image')) return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';
    if (n.includes('flash') || n.includes('device') || n.includes('iot')) return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>';
    if (n.includes('ai') || n.includes('gateway') || n.includes('model')) return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a4 4 0 014 4v1h2a2 2 0 012 2v10a2 2 0 01-2 2H6a2 2 0 01-2-2V9a2 2 0 012-2h2V6a4 4 0 014-4z"/><circle cx="9" cy="13" r="1"/><circle cx="15" cy="13" r="1"/></svg>';
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/></svg>';
}

function formatMemory(mb) {
    if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
    return `${mb} MB`;
}

function updateProjectSelects() {
    const names = Object.keys(projectData);
    const selects = ['terminal-project', 'claude-project', 'log-project-select'];
    selects.forEach(id => {
        const sel = document.getElementById(id);
        if (!sel) return;
        const cur = sel.value;
        const defaultOpt = id === 'log-project-select' ? 'Nhật ký hệ thống' : (id === 'claude-project' ? 'Chọn dự án...' : 'Hệ thống (không có dự án)');
        sel.innerHTML = `<option value="">${defaultOpt}</option>` +
            names.map(n => `<option value="${n}" ${n === cur ? 'selected' : ''}>${n}</option>`).join('');
    });

    const multi = document.getElementById('claude-projects-multi');
    if (multi) multi.innerHTML = names.map(n => `<option value="${n}">${n}</option>`).join('');
}

// --- Project Actions ---

function startProject(name) { wsSend({ action: 'start', project: name }); addActivity('start', name, 'Dự án đã khởi động'); }
function stopProject(name) { wsSend({ action: 'stop', project: name }); addActivity('stop', name, 'Dự án đã dừng'); }
function restartProject(name) { wsSend({ action: 'restart', project: name }); }
function buildProject(name) { wsSend({ action: 'build', project: name }); addActivity('build', name, 'Bắt đầu build'); }
function deployProject(name) { wsSend({ action: 'deploy', project: name }); addActivity('deploy', name, 'Bắt đầu deploy'); }
function syncProject(name) { wsSend({ action: 'sync', project: name }); addActivity('sync', name, 'Bắt đầu đồng bộ'); }
function syncAll() { wsSend({ action: 'sync_all' }); showToast('Đang đồng bộ tất cả dự án...', 'info'); addActivity('sync', 'Tất cả dự án', 'Đồng bộ tất cả đã bắt đầu'); }

function viewLogs(name) {
    document.getElementById('log-modal-title').textContent = `Nhật ký: ${name}`;
    document.getElementById('log-content').textContent = 'Đang tải...';
    document.getElementById('log-modal').classList.add('open');
    wsSend({ action: 'logs', project: name, lines: 200 });
}

function showLogs(name, logs) {
    document.getElementById('log-content').textContent = logs.join('');
    const pre = document.getElementById('log-content');
    pre.scrollTop = pre.scrollHeight;
}

function closeLogModal() { document.getElementById('log-modal').classList.remove('open'); }

function loadProjectLogs() {
    const project = document.getElementById('log-project-select').value;
    if (project) wsSend({ action: 'logs', project, lines: 200 });
}

// --- Project CRUD ---

let deleteTargetProject = '';

function showProjectModal(editName) {
    document.getElementById('proj-name').value = '';
    document.getElementById('proj-repo').value = '';
    document.getElementById('proj-branch').value = 'main';
    document.getElementById('proj-port').value = '';
    document.getElementById('proj-type').value = '';
    document.getElementById('proj-desc').value = '';
    document.getElementById('proj-run-cmd').value = '';
    document.getElementById('proj-build-cmd').value = '';
    document.getElementById('proj-deploy-cmd').value = '';
    document.getElementById('proj-auto-sync').checked = true;
    document.getElementById('proj-auto-deploy').checked = false;
    document.getElementById('proj-edit-name').value = '';

    if (editName && projectData[editName]) {
        const p = projectData[editName];
        document.getElementById('project-modal-title').textContent = 'Chỉnh sửa dự án';
        document.getElementById('proj-name').value = editName;
        document.getElementById('proj-name').readOnly = true;
        document.getElementById('proj-repo').value = p.repo || '';
        document.getElementById('proj-branch').value = p.branch || 'main';
        document.getElementById('proj-port').value = p.port || '';
        document.getElementById('proj-type').value = p.type || '';
        document.getElementById('proj-desc').value = p.description || '';
        document.getElementById('proj-run-cmd').value = p.run_cmd || '';
        document.getElementById('proj-build-cmd').value = p.build_cmd || '';
        document.getElementById('proj-deploy-cmd').value = p.deploy_cmd || '';
        document.getElementById('proj-auto-sync').checked = p.auto_sync !== false;
        document.getElementById('proj-auto-deploy').checked = !!p.auto_deploy;
        document.getElementById('proj-edit-name').value = editName;
    } else {
        document.getElementById('project-modal-title').textContent = 'Thêm dự án mới';
        document.getElementById('proj-name').readOnly = false;
    }
    document.getElementById('project-modal').classList.add('open');
}

function closeProjectModal() { document.getElementById('project-modal').classList.remove('open'); }

function aiConfigProject() {
    const prompt = document.getElementById('proj-ai-prompt').value.trim();
    if (!prompt) { showToast('Vui lòng nhập mô tả dự án', 'error'); return; }
    const btn = document.getElementById('ai-config-btn');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Đang xử lý...';

    fetch('/api/projects/ai-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_TOKEN}` },
        body: JSON.stringify({ prompt }),
    })
    .then(r => r.json())
    .then(data => {
        btn.disabled = false;
        btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> Tạo';
        if (data.success && data.config) {
            const c = data.config;
            if (c.name) document.getElementById('proj-name').value = c.name;
            if (c.repo) document.getElementById('proj-repo').value = c.repo;
            if (c.branch) document.getElementById('proj-branch').value = c.branch;
            if (c.port) document.getElementById('proj-port').value = c.port;
            if (c.type) document.getElementById('proj-type').value = c.type;
            if (c.description) document.getElementById('proj-desc').value = c.description;
            if (c.run_cmd) document.getElementById('proj-run-cmd').value = c.run_cmd;
            if (c.build_cmd) document.getElementById('proj-build-cmd').value = c.build_cmd;
            if (c.deploy_cmd) document.getElementById('proj-deploy-cmd').value = c.deploy_cmd;
            if (c.auto_sync !== undefined) document.getElementById('proj-auto-sync').checked = c.auto_sync;
            if (c.auto_deploy !== undefined) document.getElementById('proj-auto-deploy').checked = c.auto_deploy;
            showToast(data.warning || 'AI đã tự động điền cấu hình. Kiểm tra và nhấn Lưu.', data.warning ? 'warning' : 'success');
        } else {
            showToast(data.message || 'Lỗi AI', 'error');
        }
    })
    .catch(err => {
        btn.disabled = false;
        btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> Tạo';
        showToast(err.message, 'error');
    });
}

function saveProject() {
    const editName = document.getElementById('proj-edit-name').value;
    const name = document.getElementById('proj-name').value.trim();
    if (!name) { showToast('Tên dự án không được để trống', 'error'); return; }

    const payload = {
        name,
        repo: document.getElementById('proj-repo').value.trim(),
        branch: document.getElementById('proj-branch').value.trim() || 'main',
        port: parseInt(document.getElementById('proj-port').value) || null,
        type: document.getElementById('proj-type').value,
        description: document.getElementById('proj-desc').value.trim(),
        run_cmd: document.getElementById('proj-run-cmd').value.trim(),
        build_cmd: document.getElementById('proj-build-cmd').value.trim(),
        deploy_cmd: document.getElementById('proj-deploy-cmd').value.trim(),
        auto_sync: document.getElementById('proj-auto-sync').checked,
        auto_deploy: document.getElementById('proj-auto-deploy').checked,
    };

    const isEdit = !!editName;
    const url = isEdit ? `/api/projects/${encodeURIComponent(editName)}` : '/api/projects';
    const method = isEdit ? 'PUT' : 'POST';

    fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_TOKEN}` },
        body: JSON.stringify(payload),
    })
    .then(r => r.json())
    .then(data => {
        if (data.success) {
            showToast(data.message, 'success');
            closeProjectModal();
            fetchProjects();
            addActivity(isEdit ? 'sync' : 'deploy', name, isEdit ? 'Đã cập nhật dự án' : 'Đã tạo dự án mới');
        } else {
            showToast(data.detail || data.message || 'Lỗi', 'error');
        }
    })
    .catch(err => showToast(err.message, 'error'));
}

function askDeleteProject(name) {
    deleteTargetProject = name;
    document.getElementById('delete-project-name').textContent = name;
    document.getElementById('delete-modal').classList.add('open');
}

function closeDeleteModal() { document.getElementById('delete-modal').classList.remove('open'); }

function confirmDeleteProject() {
    if (!deleteTargetProject) return;
    fetch(`/api/projects/${encodeURIComponent(deleteTargetProject)}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${API_TOKEN}` },
    })
    .then(r => r.json())
    .then(data => {
        if (data.success) {
            showToast(data.message, 'success');
            closeDeleteModal();
            fetchProjects();
            addActivity('stop', deleteTargetProject, 'Đã xóa dự án');
        } else {
            showToast(data.detail || 'Lỗi', 'error');
        }
    })
    .catch(err => showToast(err.message, 'error'));
}

function fetchProjects() {
    fetch('/api/projects', { headers: { 'Authorization': `Bearer ${API_TOKEN}` } })
    .then(r => r.json())
    .then(data => {
        if (!data.detail) { projectData = data; renderProjects(); filterProjects(); }
    })
    .catch(() => {});
}

// --- Activity Log ---

function addActivity(type, project, message) {
    const now = new Date();
    const timeStr = now.toISOString().replace('T', '  ').substring(0, 21);
    activityLog.unshift({ time: timeStr, type, project, message, status: 'done' });
    if (activityLog.length > 50) activityLog.pop();
    renderActivity();
}

function renderActivity() {
    const list = document.getElementById('activity-list');
    if (!list) return;

    const filtered = currentActivityFilter === 'all'
        ? activityLog
        : activityLog.filter(a => a.type === currentActivityFilter);

    if (filtered.length === 0) {
        list.innerHTML = '<div class="activity-empty">Chưa có hoạt động nào</div>';
        return;
    }

    list.innerHTML = filtered.map(a => `
        <div class="activity-item" data-type="${a.type}">
            <span class="activity-time">${a.time}</span>
            <span class="activity-type type-${a.type}">${capitalize(a.type)}</span>
            <span class="activity-project">${escapeHtml(a.project)}</span>
            <span class="activity-message">${escapeHtml(a.message)}</span>
            <span class="activity-status-icon ${a.status === 'pending' ? 'pending' : ''}">
                ${a.status === 'done'
                    ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>'
                    : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 11-6.219-8.56"/></svg>'
                }
            </span>
        </div>
    `).join('');
}

function filterActivity(type) {
    currentActivityFilter = type;
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    document.querySelector(`.filter-btn[onclick="filterActivity('${type}')"]`).classList.add('active');
    renderActivity();
}

// --- Terminal ---

function execCommand() {
    const input = document.getElementById('terminal-input');
    const output = document.getElementById('terminal-output');
    const project = document.getElementById('terminal-project').value;
    const cmd = input.value.trim();
    if (!cmd) return;

    output.innerHTML += `<div class="cmd-line">$ ${escapeHtml(cmd)}</div>`;
    input.value = '';

    fetch('/api/exec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_TOKEN}` },
        body: JSON.stringify({ command: cmd, project: project || null }),
    })
    .then(r => r.json())
    .then(data => {
        const cls = data.success ? 'cmd-output' : 'cmd-error';
        output.innerHTML += `<div class="${cls}">${escapeHtml(data.message || '')}</div>`;
        output.scrollTop = output.scrollHeight;
    })
    .catch(err => {
        output.innerHTML += `<div class="cmd-error">Error: ${err.message}</div>`;
    });
}

function clearTerminal() { document.getElementById('terminal-output').innerHTML = ''; }

// --- Claude Code ---

let claudeMode = 'single';

function setClaudeMode(mode) {
    claudeMode = mode;
    document.querySelectorAll('.claude-mode').forEach(b => b.classList.remove('active'));
    document.getElementById(`mode-${mode}`).classList.add('active');

    const multiSelect = document.getElementById('claude-multi-select');
    const stepsGroup = document.getElementById('claude-steps-group');

    if (multiSelect) multiSelect.style.display = mode === 'multi' ? 'block' : 'none';
    if (stepsGroup) stepsGroup.style.display = mode === 'auto' ? 'block' : 'none';
}

function clearClaudeOutput() { document.getElementById('claude-output').innerHTML = ''; }

function updateClaudeStatus(data) {
    const el = document.getElementById('claude-status');
    if (data && data.available) {
        el.className = 'claude-status online';
        el.innerHTML = `<span>Claude Code: <strong>Sẵn sàng</strong> (${data.active_sessions} sessions)</span>
            <button class="btn btn-sm" onclick="checkClaudeAuth()">Kiểm tra xác thực</button>`;
    } else {
        el.className = 'claude-status offline';
        el.innerHTML = `<span>Claude Code: <strong>Chưa cài đặt</strong></span>
            <span style="font-size:11px">Cài đặt: npm i -g @anthropic-ai/claude-code</span>`;
    }
}

function checkClaudeAuth() {
    fetch('/api/claude/auth', { headers: { 'Authorization': `Bearer ${API_TOKEN}` } })
    .then(r => r.json())
    .then(data => {
        if (data.authenticated) showToast(`Claude Code ${data.version} - Authenticated`, 'success');
        else showToast(`Chưa xác thực: ${data.error}. Chạy "claude login" trên server.`, 'error');
    });
}

function runClaude() {
    const input = document.getElementById('claude-input');
    const output = document.getElementById('claude-output');
    const message = input.value.trim();
    if (!message) return;

    output.innerHTML += `<div class="cmd-line">&#x1f9e0; ${escapeHtml(message)}</div>`;
    output.innerHTML += `<div style="color:var(--accent)">Đang chạy... (có thể mất vài phút)</div>`;
    output.scrollTop = output.scrollHeight;
    input.value = '';

    if (claudeMode === 'single') {
        const project = document.getElementById('claude-project').value;
        fetch('/api/claude/run', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_TOKEN}` },
            body: JSON.stringify({ message, project: project || null }),
        })
        .then(r => r.json())
        .then(data => {
            removeRunningMsg(output);
            const cls = data.success ? 'cmd-output' : 'cmd-error';
            output.innerHTML += `<div class="${cls}">${escapeHtml(data.output || data.error || '')}</div>`;
            output.scrollTop = output.scrollHeight;
        })
        .catch(err => { output.innerHTML += `<div class="cmd-error">Error: ${err.message}</div>`; });
    } else if (claudeMode === 'multi') {
        const select = document.getElementById('claude-projects-multi');
        const projects = Array.from(select.selectedOptions).map(o => o.value);
        if (projects.length === 0) { showToast('Chọn ít nhất một dự án', 'error'); return; }

        fetch('/api/claude/run-multi', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_TOKEN}` },
            body: JSON.stringify({ message, projects }),
        })
        .then(r => r.json())
        .then(data => {
            removeRunningMsg(output);
            for (const [proj, result] of Object.entries(data)) {
                const cls = result.success ? 'cmd-output' : 'cmd-error';
                output.innerHTML += `<div class="cmd-line">&#x1f4c1; ${proj}</div>`;
                output.innerHTML += `<div class="${cls}">${escapeHtml(result.output || result.error || '')}</div>`;
            }
            output.scrollTop = output.scrollHeight;
        });
    } else if (claudeMode === 'auto') {
        const project = document.getElementById('claude-project').value;
        const stepsText = document.getElementById('claude-steps').value.trim();
        const steps = stepsText ? stepsText.split('\n').filter(s => s.trim()) : null;

        fetch('/api/claude/auto-task', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_TOKEN}` },
            body: JSON.stringify({ task: message, project: project || '', steps }),
        })
        .then(r => r.json())
        .then(data => {
            removeRunningMsg(output);
            output.innerHTML += `<div style="color:var(--accent)">Auto-task completed: ${data.steps_completed} steps, ${data.all_succeeded ? 'all succeeded' : 'some failed'}</div>`;
            if (data.results) {
                data.results.forEach(r => {
                    const cls = r.success ? 'cmd-output' : 'cmd-error';
                    if (r.instruction) output.innerHTML += `<div class="cmd-line">Bước: ${escapeHtml(r.instruction)}</div>`;
                    output.innerHTML += `<div class="${cls}">${escapeHtml(r.output || r.error || '')}</div>`;
                });
            }
            output.scrollTop = output.scrollHeight;
        });
    }
}

function removeRunningMsg(output) {
    const last = output.querySelector('div:last-child');
    if (last && last.textContent.includes('Đang chạy...')) last.remove();
}

// --- AI Chat ---

function sendChat() {
    const input = document.getElementById('chat-input');
    const msg = input.value.trim();
    if (!msg) return;
    addChatMessage(msg, 'user');
    input.value = '';
    wsSend({ action: 'chat', message: msg });
}

function addChatMessage(text, role) {
    const container = document.getElementById('chat-messages');
    const div = document.createElement('div');
    div.className = `chat-msg ${role}`;
    div.textContent = text;
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
}

function updateLLMStatus(status) {
    const el = document.getElementById('ai-status');
    if (status.providers && status.providers.length > 0) {
        el.innerHTML = `<span>Active: <strong>${status.active_provider || 'none'}</strong> (${status.providers.length} provider${status.providers.length > 1 ? 's' : ''})</span>
            <button class="btn btn-sm" onclick="showProviderModal()">+ Thêm</button>`;
    }
}

// --- Provider Management ---

function showProviderModal() { document.getElementById('provider-modal').classList.add('open'); updateProviderForm(); }
function closeProviderModal() { document.getElementById('provider-modal').classList.remove('open'); }

function updateProviderForm() {
    const type = document.getElementById('provider-type').value;
    document.getElementById('provider-key-group').style.display = type === 'ollama' ? 'none' : 'block';
    const defaults = { anthropic: 'claude-sonnet-4-20250514', openai: 'gpt-4o', ollama: 'llama3.1' };
    document.getElementById('provider-model').placeholder = defaults[type] || '';
}

function addProvider() {
    const name = document.getElementById('provider-name').value.trim();
    const type = document.getElementById('provider-type').value;
    const apiKey = document.getElementById('provider-api-key').value.trim();
    const model = document.getElementById('provider-model').value.trim();
    if (!name) { showToast('Nhập tên nhà cung cấp', 'error'); return; }
    if (type !== 'ollama' && !apiKey) { showToast('Nhập API key', 'error'); return; }

    const payload = { name, type };
    if (apiKey) payload.api_key = apiKey;
    if (model) payload.model = model;

    fetch('/api/llm/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_TOKEN}` },
        body: JSON.stringify(payload),
    })
    .then(r => r.json())
    .then(data => {
        showToast(data.message, 'success');
        closeProviderModal();
        document.getElementById('provider-name').value = '';
        document.getElementById('provider-api-key').value = '';
        document.getElementById('provider-model').value = '';
    })
    .catch(err => showToast(err.message, 'error'));
}

// --- System Stats ---

function fetchSystemStats() {
    fetch('/api/public/dashboard')
    .then(r => r.json())
    .then(data => {
        if (data.detail) return;
        const cpu = data.cpu_percent ?? 0;
        updateStatValue('cpu-usage', `${cpu}%`, 'cpu-bar', cpu);
        const memPct = data.memory ? Math.round(data.memory.percent) : 0;
        updateStatValue('ram-usage', `${memPct}%`, 'ram-bar', memPct);
        const diskPct = data.disk ? Math.round(data.disk.percent) : 0;
        updateStatValue('disk-usage', `${diskPct}%`, 'disk-bar', diskPct);
        document.getElementById('projects-count').textContent = `${data.projects_running ?? 0} / ${data.projects_total ?? 0}`;

        if (data.uptime_seconds) {
            document.getElementById('uptime-value').textContent = formatUptimeSeconds(data.uptime_seconds);
        }

        if (data.hostname) document.getElementById('sidebar-os').textContent = data.hostname;
        if (data.ip) document.getElementById('sidebar-ip').textContent = `IP: ${data.ip}`;

        // Power consumption
        if (data.power && data.power.available) {
            updatePowerDisplay(data.power);
        }

        // HDD
        if (data.disks) {
            const hdd = data.disks.find(d => d.label === 'HDD');
            if (hdd) {
                const hddCard = document.getElementById('hdd-card');
                if (hddCard) hddCard.style.display = '';
                updateStatValue('hdd-usage', `${Math.round(hdd.percent)}%`, 'hdd-bar', hdd.percent);
            }
        }

        // Network
        if (data.network) {
            const speedEl = document.getElementById('net-speed');
            if (speedEl) speedEl.textContent = data.network.speed ? `${data.network.speed} Mbps` : data.network.interface || '--';
            const trafficEl = document.getElementById('net-traffic');
            if (trafficEl) trafficEl.textContent = `\u2191${formatBytes(data.network.bytes_sent)} \u2193${formatBytes(data.network.bytes_recv)}`;
        }

        // GPU
        if (data.gpu) {
            const gpuCard = document.getElementById('gpu-card');
            if (gpuCard) gpuCard.style.display = '';
            updateStatValue('gpu-usage', `${data.gpu.usage}%`, 'gpu-bar', data.gpu.usage);
            const gpuName = document.getElementById('gpu-name');
            if (gpuName) gpuName.textContent = `${data.gpu.name} ${data.gpu.temp}\u00b0C`;
        }

        // Security badge
        if (data.security) updateSecurityBadge(data.security);
    })
    .catch(() => {});
}

function formatBytes(bytes) {
    if (!bytes) return '0B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (bytes >= 1024 && i < units.length - 1) { bytes /= 1024; i++; }
    return `${bytes.toFixed(i > 1 ? 1 : 0)}${units[i]}`;
}

function updatePowerDisplay(power) {
    const el = document.getElementById('power-usage');
    if (el) el.textContent = `${power.current_watts}W`;
    const bar = document.getElementById('power-bar');
    if (bar) {
        const maxWatts = 150;
        const pct = Math.min((power.current_watts / maxWatts) * 100, 100);
        bar.style.width = `${pct}%`;
        if (pct > 80) bar.className = 'bar-fill bar-red';
        else if (pct > 60) bar.className = 'bar-fill bar-yellow';
    }
    const monthly = document.getElementById('power-monthly');
    if (monthly) monthly.textContent = `~${formatVND(power.monthly_cost_vnd)}/th`;
}

function formatVND(amount) {
    return new Intl.NumberFormat('vi-VN').format(amount) + 'đ';
}

function updateStatValue(valueId, text, barId, percent) {
    const valEl = document.getElementById(valueId);
    if (valEl) valEl.textContent = text;
    const barEl = document.getElementById(barId);
    if (barEl) {
        barEl.style.width = `${Math.min(percent, 100)}%`;
        if (percent > 80) barEl.className = 'bar-fill bar-red';
        else if (percent > 60) barEl.className = 'bar-fill bar-yellow';
    }
}

function reloadConfig() {
    fetch('/api/system/reload', { method: 'POST', headers: { 'Authorization': `Bearer ${API_TOKEN}` } })
    .then(r => r.json())
    .then(data => showToast(data.message, 'success'))
    .catch(err => showToast(err.message, 'error'));
}

// --- Page Navigation ---

function switchPage(pageName) {
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.querySelector(`.nav-item[data-page="${pageName}"]`).classList.add('active');
    document.getElementById(`page-${pageName}`).classList.add('active');
    closeSidebarMobile();
}

// --- Sidebar ---

function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    sidebar.classList.toggle('open');
    if (overlay) overlay.classList.toggle('show');
}

function closeSidebarMobile() {
    if (window.innerWidth <= 1024) {
        document.getElementById('sidebar').classList.remove('open');
        const overlay = document.getElementById('sidebar-overlay');
        if (overlay) overlay.classList.remove('show');
    }
}

// --- Theme ---

function toggleTheme() {
    const body = document.body;
    const current = body.getAttribute('data-theme');
    const next = current === 'light' ? '' : 'light';
    if (next) body.setAttribute('data-theme', next);
    else body.removeAttribute('data-theme');
    localStorage.setItem('smartdev_theme', next);
}

function loadTheme() {
    const theme = localStorage.getItem('smartdev_theme');
    if (theme) document.body.setAttribute('data-theme', theme);
}

// --- Utils ---

function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

function capitalize(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }

function formatUptime(start) {
    const diff = Date.now() - new Date(start).getTime();
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    if (days > 0) return `${days}d ${hours}h ${mins}m`;
    if (hours > 0) return `${hours}h ${mins}m`;
    return `${mins}m`;
}

function formatUptimeSeconds(seconds) {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    if (days > 0) return `${days}d ${hours}h ${mins}m`;
    if (hours > 0) return `${hours}h ${mins}m`;
    return `${mins}m`;
}

function timeAgo(dateStr) {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'vừa xong';
    if (mins < 60) return `${mins} phút trước`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} giờ trước`;
    return `${Math.floor(hours / 24)} ngày trước`;
}

function showToast(message, type = 'info') {
    let container = document.querySelector('.toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'toast-container';
        document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 4000);
}

// --- Sub-tab switching ---

function switchSubTab(pagePrefix, tabId) {
    const page = document.getElementById(`page-${pagePrefix}`);
    if (!page) return;

    // Find all sub-tab content in the same group
    if (pagePrefix === 'logs') {
        ['log-logs', 'log-terminal', 'log-system'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.style.display = id === tabId ? '' : 'none';
        });
    } else if (pagePrefix === 'settings') {
        ['settings-general', 'settings-ai', 'settings-security', 'settings-integrations', 'settings-system'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.style.display = id === tabId ? '' : 'none';
        });
    }

    // Update sub-tab buttons
    const container = page.querySelector('.sub-tabs');
    if (container) {
        container.querySelectorAll('.sub-tab').forEach((btn, idx) => {
            const targets = pagePrefix === 'logs'
                ? ['log-logs', 'log-terminal', 'log-system']
                : ['settings-general', 'settings-ai', 'settings-security', 'settings-integrations', 'settings-system'];
            if (idx < targets.length) {
                btn.classList.toggle('active', targets[idx] === tabId);
            }
        });
    }
}

function switchClaudeTab(tabId) {
    // For now just update active state on output tabs
    document.querySelectorAll('.claude-output-tabs .sub-tab').forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');
}

// --- Quick Commands ---

function quickCmd(cmd) {
    document.getElementById('terminal-input').value = cmd;
    execCommand();
}

// --- Project Filter/Search ---

function setProjectFilter(filter) {
    currentProjectFilter = filter;
    document.querySelectorAll('.filter-tab').forEach(btn => btn.classList.remove('active'));
    document.querySelector(`.filter-tab[data-filter="${filter}"]`).classList.add('active');
    filterProjects();
}

function filterProjects() {
    const search = (document.getElementById('project-search')?.value || '').toLowerCase();
    const grid = document.getElementById('project-list-full');
    if (!grid) return;

    const names = Object.keys(projectData);
    const filtered = names.filter(name => {
        const p = projectData[name];
        if (currentProjectFilter !== 'all' && p.status !== currentProjectFilter) return false;
        if (search) {
            const haystack = `${name} ${p.description || ''} ${p.type || ''} ${p.port || ''} ${p.branch || ''}`.toLowerCase();
            if (!haystack.includes(search)) return false;
        }
        return true;
    });

    // Update counts
    const counts = { all: names.length, running: 0, stopped: 0, building: 0 };
    names.forEach(n => { counts[projectData[n].status] = (counts[projectData[n].status] || 0) + 1; });
    ['all', 'running', 'stopped', 'building'].forEach(k => {
        const el = document.getElementById(`count-${k}`);
        if (el) el.textContent = counts[k] || 0;
    });

    // Re-render filtered
    if (filtered.length === 0) {
        grid.innerHTML = '<div class="empty-state"><p>Không có dự án nào phù hợp với bộ lọc.</p></div>';
        return;
    }

    grid.innerHTML = filtered.map((name, idx) => {
        const p = projectData[name];
        return buildProjectCard(name, p, idx);
    }).join('');
}

function buildProjectCard(name, p, idx) {
    const statusClass = `status-${p.status}`;
    const statusLabel = capitalize(p.status);
    const isRunning = p.status === 'running';
    const uptime = p.uptime_start ? formatUptime(p.uptime_start) : '--';
    const colorClass = ICON_COLORS[idx % ICON_COLORS.length];
    const iconSymbol = getProjectIcon(name, p);
    const cpuStr = p.cpu_percent !== undefined ? `${p.cpu_percent}%` : '--';
    const ramStr = p.memory_mb !== undefined ? formatMemory(p.memory_mb) : '--';

    return `
    <div class="project-card">
        <div class="project-card-header">
            <div class="project-card-title">
                <div class="project-icon project-icon-${colorClass}">${iconSymbol}</div>
                <div>
                    <div class="project-name">${escapeHtml(name)}</div>
                    <div class="project-desc">${escapeHtml(p.description || p.type || 'Project')}</div>
                </div>
            </div>
            <div class="project-card-right">
                <span class="project-status ${statusClass}">${statusLabel}</span>
            </div>
        </div>
        <div class="project-meta">
            <div class="meta-item">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 3v12"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/></svg>
                <span class="meta-value">${escapeHtml(p.branch || 'main')}</span>
            </div>
            <div class="meta-item">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/></svg>
                <span class="meta-label">CPU:</span> <span class="meta-value">${cpuStr}</span>
            </div>
            <div class="meta-item">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="12" rx="2"/></svg>
                <span class="meta-label">RAM:</span> <span class="meta-value">${ramStr}</span>
            </div>
            <div class="meta-item">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                <span class="meta-label">Uptime:</span> <span class="meta-value">${uptime}</span>
            </div>
        </div>
        <div class="project-actions">
            <button class="btn btn-xs btn-success" onclick="startProject('${name}')">Start</button>
            <button class="btn btn-xs btn-danger" onclick="stopProject('${name}')" ${isRunning ? '' : 'disabled'}>Stop</button>
            <button class="btn btn-xs" onclick="restartProject('${name}')">Restart</button>
            <button class="btn btn-xs" onclick="viewLogs('${name}')">Logs</button>
            <button class="btn btn-xs" onclick="showProjectModal('${name}')" title="Chỉnh sửa">&#9998;</button>
            <button class="btn btn-xs" onclick="askDeleteProject('${name}')" title="Xóa" style="color:var(--red,#ef4444)">&#128465;</button>
        </div>
    </div>`;
}

// --- Security Functions ---

function updateSecurityBadge(secData) {
    const badge = document.getElementById('security-badge');
    if (!badge) return;
    if (secData.unresolved_critical > 0) {
        badge.textContent = `${secData.unresolved_critical} Mối đe dọa`;
        badge.className = 'badge badge-error';
    } else {
        badge.textContent = 'An toàn';
        badge.className = 'badge badge-success';
    }

    const monitoring = document.getElementById('sec-monitoring');
    if (monitoring) monitoring.textContent = secData.monitoring ? 'Đang hoạt động' : 'Không hoạt động';

    const blocked = document.getElementById('sec-blocked');
    if (blocked) blocked.textContent = secData.blocked_ips || 0;

    const threats = document.getElementById('sec-threats');
    if (threats) threats.textContent = secData.unresolved_critical || 0;

    if (secData.last_scan) {
        const lastScan = document.getElementById('sec-last-scan');
        if (lastScan) lastScan.textContent = timeAgo(secData.last_scan);
    }
}

function fetchSecurityStatus() {
    fetch('/api/security/status', { headers: { 'Authorization': `Bearer ${API_TOKEN}` } })
    .then(r => r.json())
    .then(data => { if (!data.detail) updateSecurityBadge(data); })
    .catch(() => {});
}

function fetchSecurityEvents() {
    fetch('/api/security/events?limit=50', { headers: { 'Authorization': `Bearer ${API_TOKEN}` } })
    .then(r => r.json())
    .then(data => {
        if (data.detail) return;
        securityEvents = data;
        renderSecurityEvents();
    })
    .catch(() => {});
}

function renderSecurityEvents(filter = 'all') {
    const list = document.getElementById('security-events-list');
    if (!list) return;

    const filtered = filter === 'all' ? securityEvents : securityEvents.filter(e => e.threat_level === filter);

    if (filtered.length === 0) {
        list.innerHTML = '<div class="empty-small">Chưa ghi nhận sự kiện bảo mật nào</div>';
        return;
    }

    list.innerHTML = filtered.map(e => `
        <div class="event-item">
            <div class="event-dot ${e.threat_level}"></div>
            <div class="event-content">
                <div class="event-title">${escapeHtml(e.event_type.replace(/_/g, ' '))}</div>
                <div class="event-desc">${escapeHtml(e.description)}</div>
                ${e.action_taken ? `<div class="event-action">${escapeHtml(e.action_taken)}</div>` : ''}
            </div>
            <span class="event-time">${timeAgo(e.timestamp)}</span>
        </div>
    `).join('');
}

function filterSecEvents(level) {
    document.querySelectorAll('.event-filters .filter-btn').forEach(b => b.classList.remove('active'));
    event.target.classList.add('active');
    renderSecurityEvents(level);
}

function triggerSecurityScan() {
    showToast('Đang bắt đầu quét bảo mật...', 'info');
    fetch('/api/security/scan', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${API_TOKEN}` },
    })
    .then(r => r.json())
    .then(data => {
        if (data.detail) { showToast('Cần xác thực', 'error'); return; }
        showToast('Quét bảo mật hoàn tất!', 'success');
        renderScanResults(data);
        fetchSecurityEvents();
        fetchSecurityStatus();
    })
    .catch(err => showToast(`Quét thất bại: ${err.message}`, 'error'));
}

function fetchScanResults() {
    fetch('/api/security/scan', { headers: { 'Authorization': `Bearer ${API_TOKEN}` } })
    .then(r => r.json())
    .then(data => { if (!data.detail && data.summary) renderScanResults(data); })
    .catch(() => {});
}

function renderScanResults(data) {
    const summary = data.summary || {};
    const summaryEl = document.getElementById('scan-summary');
    if (summaryEl) {
        const counts = summaryEl.querySelectorAll('.scan-stat-count');
        if (counts[0]) counts[0].textContent = summary.critical || 0;
        if (counts[1]) counts[1].textContent = summary.high || 0;
        if (counts[2]) counts[2].textContent = summary.medium || 0;
        if (counts[3]) counts[3].textContent = summary.low || 0;
        if (counts[4]) counts[4].textContent = summary.info || 0;
    }

    const detailsEl = document.getElementById('scan-details');
    if (!detailsEl || !data.scans) return;

    let findings = [];
    for (const [scanName, scanData] of Object.entries(data.scans)) {
        if (scanData.findings) {
            scanData.findings.forEach(f => findings.push({ ...f, scan: scanName }));
        }
    }

    if (findings.length === 0) {
        detailsEl.innerHTML = '<p class="empty-small">Không tìm thấy vấn đề. Hệ thống an toàn.</p>';
        return;
    }

    findings.sort((a, b) => {
        const order = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
        return (order[a.level] || 4) - (order[b.level] || 4);
    });

    detailsEl.innerHTML = findings.map(f => `
        <div class="scan-finding">
            <span class="finding-level level-${f.level}">${f.level}</span>
            <span class="finding-message">${escapeHtml(f.message)}</span>
        </div>
    `).join('');
}

function fetchBlockedIPs() {
    fetch('/api/security/blocked', { headers: { 'Authorization': `Bearer ${API_TOKEN}` } })
    .then(r => r.json())
    .then(data => {
        if (data.detail) return;
        const list = document.getElementById('blocked-ips-list');
        if (!list) return;
        const ips = Object.entries(data);
        if (ips.length === 0) {
            list.innerHTML = '<p class="empty-small">Không có IP bị chặn</p>';
            return;
        }
        list.innerHTML = ips.map(([ip, info]) => `
            <div class="blocked-ip-item">
                <div class="blocked-ip-info">
                    <div class="blocked-ip-addr">${escapeHtml(ip)}</div>
                    <div class="blocked-ip-reason">${escapeHtml(info.reason || '')} - Hết hạn: ${timeAgo(info.expires)}</div>
                </div>
                <button class="btn btn-xs" onclick="unblockIP('${escapeHtml(ip)}')">Bỏ chặn</button>
            </div>
        `).join('');
    })
    .catch(() => {});
}

function unblockIP(ip) {
    fetch(`/api/security/unblock/${ip}`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${API_TOKEN}` },
    })
    .then(r => r.json())
    .then(data => {
        showToast(data.message, 'success');
        fetchBlockedIPs();
    })
    .catch(err => showToast(err.message, 'error'));
}

// --- Theme Mode ---

function setThemeMode(mode) {
    document.querySelectorAll('.theme-btn').forEach(b => b.classList.remove('active'));
    event.target.closest('.theme-btn').classList.add('active');

    if (mode === 'light') {
        document.body.setAttribute('data-theme', 'light');
        localStorage.setItem('smartdev_theme', 'light');
    } else if (mode === 'dark') {
        document.body.removeAttribute('data-theme');
        localStorage.setItem('smartdev_theme', '');
    } else {
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        if (prefersDark) document.body.removeAttribute('data-theme');
        else document.body.setAttribute('data-theme', 'light');
        localStorage.setItem('smartdev_theme', 'auto');
    }
}

// --- Log helpers ---

function clearLogs() { document.getElementById('logs-output').innerHTML = ''; }
function downloadLogs() {
    const content = document.getElementById('logs-output').textContent;
    const blob = new Blob([content], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'smartdev-logs.txt';
    a.click();
}
function loadSystemLogs() {
    document.getElementById('system-logs-output').innerHTML = 'Đang tải...';
    fetch('/api/exec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_TOKEN}` },
        body: JSON.stringify({ command: 'tail -100 /app/logs/hub.log 2>/dev/null || echo "Không có nhật ký hệ thống"' }),
    })
    .then(r => r.json())
    .then(data => { document.getElementById('system-logs-output').textContent = data.message || 'Không có nhật ký'; })
    .catch(() => { document.getElementById('system-logs-output').textContent = 'Tải thất bại'; });
}

// --- Claude input char counter ---

document.addEventListener('DOMContentLoaded', () => {
    const claudeInput = document.getElementById('claude-input');
    if (claudeInput) {
        claudeInput.addEventListener('input', () => {
            const counter = document.getElementById('claude-char-count');
            if (counter) counter.textContent = `${claudeInput.value.length} / 4000`;
        });
    }
});

// --- GitHub sync rendering ---

function renderGitHubSync() {
    const tbody = document.getElementById('github-sync-tbody');
    if (!tbody) return;

    const names = Object.keys(projectData);
    if (names.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Chưa có dự án nào được cấu hình</td></tr>';
        return;
    }

    const totalEl = document.getElementById('gh-total');
    if (totalEl) totalEl.textContent = names.length;

    tbody.innerHTML = names.map((name, idx) => {
        const p = projectData[name];
        const lastSync = p.last_sync ? timeAgo(p.last_sync) : 'Chưa đồng bộ';
        return `
            <tr>
                <td>${idx + 1}</td>
                <td>
                    <div style="display:flex;align-items:center;gap:8px">
                        <div class="project-icon project-icon-${ICON_COLORS[idx % ICON_COLORS.length]}" style="width:28px;height:28px;font-size:12px">${getProjectIcon(name, p)}</div>
                        <div>
                            <strong>${escapeHtml(name)}</strong>
                            <div style="font-size:11px;color:var(--text-muted)">${escapeHtml(p.repo || '')}</div>
                        </div>
                    </div>
                </td>
                <td><span class="badge badge-info">${escapeHtml(p.branch || 'main')}</span></td>
                <td>${lastSync}</td>
                <td><span class="badge ${p.status === 'running' ? 'badge-success' : 'badge-warning'}">${capitalize(p.status)}</span></td>
                <td>
                    <button class="btn btn-xs btn-primary" onclick="syncProject('${name}')">Sync</button>
                </td>
            </tr>
        `;
    }).join('');
}

// --- Init ---

loadTheme();
connectWS();
fetchSystemStats();
fetchSecurityStatus();
setInterval(fetchSystemStats, 10000);
setInterval(fetchSecurityStatus, 30000);

// Load security data when security page is visited
const origSwitchPage = switchPage;
switchPage = function(pageName) {
    origSwitchPage(pageName);
    if (pageName === 'security') {
        fetchSecurityEvents();
        fetchScanResults();
        fetchBlockedIPs();
    } else if (pageName === 'github') {
        renderGitHubSync();
    } else if (pageName === 'projects') {
        filterProjects();
    } else if (pageName === 'files') {
        fetchDisks();
        browseFiles('/data');
    }
};

// --- File Manager ---

let currentBrowsePath = '/data';
let lastNetBytes = { sent: 0, recv: 0, ts: 0 };

function fetchDisks() {
    fetch('/api/files/disks', { headers: { 'Authorization': `Bearer ${API_TOKEN}` } })
    .then(r => r.json())
    .then(disks => {
        const container = document.getElementById('disk-cards');
        if (!container) return;
        container.innerHTML = disks.map(d => {
            const usedGB = (d.used / (1024**3)).toFixed(1);
            const totalGB = (d.total / (1024**3)).toFixed(1);
            const freeGB = (d.free / (1024**3)).toFixed(1);
            const barColor = d.percent > 80 ? 'bar-red' : d.percent > 60 ? 'bar-yellow' : 'bar-blue';
            return `<div class="disk-card" onclick="browseFiles('${d.mount}')">
                <div class="disk-card-header">
                    <span class="disk-card-name">${d.device} (${d.mount})</span>
                    <span class="disk-card-type">${d.fstype}</span>
                </div>
                <div class="disk-card-bar"><div class="bar-fill ${barColor}" style="width:${d.percent}%"></div></div>
                <div class="disk-card-info">
                    <span>\u0110\u00e3 d\u00f9ng: ${usedGB} GB (${d.percent}%)</span>
                    <span>Tr\u1ed1ng: ${freeGB} GB / ${totalGB} GB</span>
                </div>
            </div>`;
        }).join('');
    }).catch(() => {});
}

function browseFiles(path) {
    currentBrowsePath = path;
    fetch(`/api/files/browse?path=${encodeURIComponent(path)}`, { headers: { 'Authorization': `Bearer ${API_TOKEN}` } })
    .then(r => r.json())
    .then(data => {
        if (data.detail) { showToast(data.detail, 'error'); return; }
        renderBreadcrumb(data.path);
        renderFileTable(data);
    }).catch(err => showToast(err.message, 'error'));
}

function renderBreadcrumb(path) {
    const bc = document.getElementById('file-breadcrumb');
    if (!bc) return;
    const parts = path.split('/').filter(Boolean);
    let html = '<a onclick="browseFiles(\'/\')">/</a>';
    let cur = '';
    parts.forEach((p, i) => {
        cur += '/' + p;
        const isLast = i === parts.length - 1;
        html += `<span class="sep">/</span>${isLast ? `<strong>${p}</strong>` : `<a onclick="browseFiles('${cur}')">${p}</a>`}`;
    });
    bc.innerHTML = html;
}

function renderFileTable(data) {
    const tbody = document.getElementById('file-table-body');
    if (!tbody) return;
    let rows = '';
    if (data.parent !== null) {
        rows += `<tr class="file-row" ondblclick="browseFiles('${data.parent}')">
            <td class="file-icon dir-icon">\u{1F4C1}</td>
            <td class="file-name">..</td><td></td><td></td><td></td><td></td></tr>`;
    }
    data.items.forEach(item => {
        const icon = item.is_dir ? '\u{1F4C1}' : getFileIcon(item.name);
        const iconClass = item.is_dir ? 'file-icon dir-icon' : 'file-icon';
        const size = item.is_dir ? '--' : formatBytes(item.size);
        const date = item.modified ? new Date(item.modified).toLocaleString('vi-VN') : '--';
        const click = item.is_dir ? `ondblclick="browseFiles('${item.path}')"` : '';
        rows += `<tr class="file-row" ${click}>
            <td class="${iconClass}">${icon}</td>
            <td class="file-name">${escapeHtml(item.name)}</td>
            <td class="file-size">${size}</td>
            <td class="file-date">${date}</td>
            <td class="file-perm">${item.permissions || ''}</td>
            <td class="file-action-btns">
                <button class="btn btn-xs" onclick="event.stopPropagation();showRenameModal('${item.path}','${escapeHtml(item.name)}')" title="\u0110\u1ed5i t\u00ean">\u270e</button>
                <button class="btn btn-xs" onclick="event.stopPropagation();deleteFileItem('${item.path}','${escapeHtml(item.name)}')" title="X\u00f3a" style="color:var(--red,#ef4444)">\u2716</button>
            </td></tr>`;
    });
    if (!rows) rows = '<tr><td colspan="6" class="empty-cell">Th\u01b0 m\u1ee5c tr\u1ed1ng</td></tr>';
    tbody.innerHTML = rows;
}

function getFileIcon(name) {
    const ext = name.split('.').pop().toLowerCase();
    const icons = { js: '\u{1F4DC}', py: '\u{1F40D}', html: '\u{1F310}', css: '\u{1F3A8}', json: '\u{1F4CB}', yml: '\u2699', yaml: '\u2699', md: '\u{1F4D6}', zip: '\u{1F4E6}', gz: '\u{1F4E6}', tar: '\u{1F4E6}', png: '\u{1F5BC}', jpg: '\u{1F5BC}', jpeg: '\u{1F5BC}', svg: '\u{1F5BC}', sh: '\u{1F4DF}', sql: '\u{1F5C3}', log: '\u{1F4DD}' };
    return icons[ext] || '\u{1F4C4}';
}

function showMkdirModal() {
    document.getElementById('mkdir-parent').value = currentBrowsePath;
    document.getElementById('mkdir-name').value = '';
    document.getElementById('mkdir-modal').classList.add('open');
}
function closeMkdirModal() { document.getElementById('mkdir-modal').classList.remove('open'); }

function createDirectory() {
    const parent = document.getElementById('mkdir-parent').value;
    const name = document.getElementById('mkdir-name').value.trim();
    if (!name) { showToast('T\u00ean th\u01b0 m\u1ee5c kh\u00f4ng \u0111\u01b0\u1ee3c tr\u1ed1ng', 'error'); return; }
    fetch('/api/files/mkdir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_TOKEN}` },
        body: JSON.stringify({ path: parent + '/' + name }),
    })
    .then(r => r.json())
    .then(data => {
        showToast(data.message, data.success ? 'success' : 'error');
        if (data.success) { closeMkdirModal(); browseFiles(currentBrowsePath); }
    }).catch(err => showToast(err.message, 'error'));
}

function showRenameModal(path, name) {
    document.getElementById('rename-old-path').value = path;
    document.getElementById('rename-new-name').value = name;
    document.getElementById('rename-modal').classList.add('open');
}
function closeRenameModal() { document.getElementById('rename-modal').classList.remove('open'); }

function renameItem() {
    const oldPath = document.getElementById('rename-old-path').value;
    const newName = document.getElementById('rename-new-name').value.trim();
    if (!newName) { showToast('T\u00ean kh\u00f4ng \u0111\u01b0\u1ee3c tr\u1ed1ng', 'error'); return; }
    fetch('/api/files/rename', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_TOKEN}` },
        body: JSON.stringify({ old_path: oldPath, new_name: newName }),
    })
    .then(r => r.json())
    .then(data => {
        showToast(data.message, data.success ? 'success' : 'error');
        if (data.success) { closeRenameModal(); browseFiles(currentBrowsePath); }
    }).catch(err => showToast(err.message, 'error'));
}

function deleteFileItem(path, name) {
    if (!confirm(`X\u00e1c nh\u1eadn x\u00f3a "${name}"?`)) return;
    fetch('/api/files/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_TOKEN}` },
        body: JSON.stringify({ path }),
    })
    .then(r => r.json())
    .then(data => {
        showToast(data.message, data.success ? 'success' : 'error');
        if (data.success) browseFiles(currentBrowsePath);
    }).catch(err => showToast(err.message, 'error'));
}

// ===== Workspace =====
let wsSessions = [];
let wsCurrentSession = 'default';
let wsMessages = {};

function wsInit() {
    wsLoadProjects();
    wsLoadSessions();
    wsSelectSession(wsCurrentSession);
}

function wsLoadProjects() {
    fetch('/api/public/projects')
        .then(r => r.json())
        .then(data => {
            const sel = document.getElementById('ws-active-project');
            const filter = document.getElementById('ws-project-filter');
            if (!sel) return;
            const projects = data.projects || data;
            sel.innerHTML = '<option value="">Chọn dự án...</option>';
            filter.innerHTML = '<option value="all">Tất cả dự án</option>';
            Object.keys(projects).forEach(name => {
                sel.innerHTML += `<option value="${name}">${name}</option>`;
                filter.innerHTML += `<option value="${name}">${name}</option>`;
            });
        }).catch(() => {});
}

function wsLoadSessions() {
    fetch('/api/workspace/sessions')
        .then(r => r.json())
        .then(data => {
            if (data.sessions) {
                wsSessions = data.sessions;
                wsRenderSessions();
            }
        }).catch(() => {});
}

function wsRenderSessions() {
    const list = document.getElementById('ws-sessions-list');
    if (!list) return;
    list.innerHTML = '';
    const sessions = wsSessions.length ? wsSessions : [{ id: 'default', name: 'Phiên chung', preview: 'Chào mừng đến Workspace', status: 'active', time: 'Mới' }];
    sessions.forEach(s => {
        const active = s.id === wsCurrentSession ? 'active' : '';
        const dotColor = s.status === 'active' ? 'dot-green' : s.status === 'working' ? 'dot-yellow' : 'dot-gray';
        list.innerHTML += `
            <div class="ws-session-item ${active}" data-session="${s.id}" onclick="wsSelectSession('${s.id}')">
                <div class="ws-session-dot ${dotColor}"></div>
                <div class="ws-session-info">
                    <div class="ws-session-name">${s.name || s.project || 'Phiên ' + s.id.slice(0,6)}</div>
                    <div class="ws-session-preview">${s.preview || s.last_message || ''}</div>
                </div>
                <span class="ws-session-time">${s.time || ''}</span>
            </div>`;
    });
}

function wsSelectSession(id) {
    wsCurrentSession = id;
    wsRenderSessions();
    const session = wsSessions.find(s => s.id === id);
    if (session && session.project) {
        document.getElementById('ws-active-project').value = session.project;
    }
    fetch(`/api/workspace/history/${id}`)
        .then(r => r.json())
        .then(data => {
            if (data.messages && data.messages.length) {
                wsMessages[id] = data.messages.map(m => ({
                    role: m.role === 'user' ? 'user' : 'ai',
                    content: m.content
                }));
            }
            wsRenderMessages();
        })
        .catch(() => wsRenderMessages());
}

function wsNewSession() {
    const project = document.getElementById('ws-active-project').value;
    const id = 'ws_' + Date.now().toString(36);
    const session = { id, name: project || 'Phiên mới', project, status: 'active', preview: '', time: 'Mới' };
    wsSessions.unshift(session);
    wsMessages[id] = [];
    wsCurrentSession = id;
    wsRenderSessions();
    wsRenderMessages();
    fetch('/api/workspace/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(session),
    }).catch(() => {});
}

function wsRenderMessages() {
    const container = document.getElementById('ws-chat-messages');
    if (!container) return;
    const msgs = wsMessages[wsCurrentSession] || [];
    if (!msgs.length) {
        container.innerHTML = `
            <div class="ws-welcome">
                <div class="ws-welcome-logo">1LAB</div>
                <h2>SmartDev Hub Workspace</h2>
                <p>Chọn dự án và bắt đầu làm việc. Tôi sẽ giúp bạn viết code, gỡ lỗi, triển khai và quản lý dự án ngay trên server.</p>
                <div class="ws-quick-actions">
                    <button class="ws-quick-btn" onclick="wsQuickAction('status')">📊 Trạng thái server</button>
                    <button class="ws-quick-btn" onclick="wsQuickAction('projects')">📁 Danh sách dự án</button>
                    <button class="ws-quick-btn" onclick="wsQuickAction('deploy')">🚀 Triển khai</button>
                    <button class="ws-quick-btn" onclick="wsQuickAction('git')">🔄 Git status</button>
                </div>
            </div>`;
        return;
    }
    container.innerHTML = msgs.map(m => `
        <div class="ws-msg ws-${m.role}">
            <div class="ws-msg-avatar">${m.role === 'ai' ? 'AI' : 'K'}</div>
            <div class="ws-msg-content">${formatWsMessage(m.content)}</div>
        </div>`).join('');
    container.scrollTop = container.scrollHeight;
}

function formatWsMessage(text) {
    return text
        .replace(/```(\w*)\n([\s\S]*?)```/g, '<pre><code class="lang-$1">$2</code></pre>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\n/g, '<br>');
}

function wsSendMessage() {
    const input = document.getElementById('ws-chat-input');
    const text = input.value.trim();
    if (!text) return;
    if (!wsMessages[wsCurrentSession]) wsMessages[wsCurrentSession] = [];
    wsMessages[wsCurrentSession].push({ role: 'user', content: text });
    input.value = '';
    wsAutoResize(input);
    wsRenderMessages();
    document.getElementById('ws-status-text').textContent = 'Đang xử lý...';
    document.getElementById('ws-send-btn').disabled = true;

    const project = document.getElementById('ws-active-project').value;
    const provider = document.getElementById('ws-provider-select')?.value || 'wokushop';
    fetch('/api/workspace/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, session_id: wsCurrentSession, project, model: document.getElementById('ws-model-select').value, provider }),
    })
    .then(r => r.json())
    .then(data => {
        if (data.response) {
            wsMessages[wsCurrentSession].push({ role: 'ai', content: data.response });
            wsRenderMessages();
        }
        if (data.terminal_output) {
            const term = document.getElementById('ws-terminal-output');
            if (term) term.innerHTML = `<pre>${data.terminal_output}</pre>`;
            document.getElementById('ws-terminal-panel').style.display = 'block';
        }
        const idx = wsSessions.findIndex(s => s.id === wsCurrentSession);
        if (idx >= 0) {
            wsSessions[idx].preview = text.slice(0, 50);
            wsSessions[idx].time = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
            wsRenderSessions();
        }
    })
    .catch(err => {
        wsMessages[wsCurrentSession].push({ role: 'ai', content: 'Lỗi kết nối: ' + err.message });
        wsRenderMessages();
    })
    .finally(() => {
        document.getElementById('ws-status-text').textContent = 'Sẵn sàng';
        document.getElementById('ws-send-btn').disabled = false;
    });
}

function wsHandleKey(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); wsSendMessage(); }
}

function wsAutoResize(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 120) + 'px';
}

function wsToggleTerminal() {
    const panel = document.getElementById('ws-terminal-panel');
    panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
}

function wsQuickAction(action) {
    const prompts = {
        status: 'Hiển thị trạng thái server hiện tại',
        projects: 'Liệt kê tất cả dự án đang quản lý',
        deploy: 'Hướng dẫn triển khai dự án',
        git: 'Kiểm tra git status cho dự án đang chọn',
    };
    document.getElementById('ws-chat-input').value = prompts[action] || '';
    wsSendMessage();
}

function wsAttachFile() {
    showToast('Tính năng đính kèm file sẽ có trong phiên bản tiếp theo', 'info');
}

function wsChangeProject() {
    const project = document.getElementById('ws-active-project').value;
    if (project) {
        document.getElementById('ws-chat-title').textContent = project;
    } else {
        document.getElementById('ws-chat-title').textContent = 'Workspace';
    }
}

function wsChangeProvider() {
    const provider = document.getElementById('ws-provider-select').value;
    const modelSelect = document.getElementById('ws-model-select');
    const wokuModels = [
        { value: 'deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash' },
        { value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
        { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
        { value: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
        { value: 'claude-opus-4-6', label: 'Claude Opus 4.6' },
        { value: 'claude-fable-5-2', label: 'Claude Fable 5.2' },
        { value: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
        { value: 'gpt-6.2-sol', label: 'GPT 6.2 Sol' },
        { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
        { value: 'grok-4', label: 'Grok 4' },
    ];
    const claudeMaxModels = [
        { value: 'sonnet', label: 'Claude Sonnet (Max)' },
        { value: 'opus', label: 'Claude Opus (Max)' },
        { value: 'haiku', label: 'Claude Haiku (Max)' },
    ];
    const anthropicModels = [
        { value: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4' },
        { value: 'claude-opus-4-20250514', label: 'Claude Opus 4' },
        { value: 'claude-haiku-4-20250414', label: 'Claude Haiku 4' },
    ];
    const models = provider === 'wokushop' ? wokuModels : provider === 'claude-max' ? claudeMaxModels : anthropicModels;
    modelSelect.innerHTML = models.map(m => `<option value="${m.value}">${m.label}</option>`).join('');
}

function wsFilterSessions() {
    const filter = document.getElementById('ws-project-filter').value;
    const items = document.querySelectorAll('.ws-session-item');
    items.forEach(item => {
        if (filter === 'all') { item.style.display = 'flex'; return; }
        const session = wsSessions.find(s => s.id === item.dataset.session);
        item.style.display = (session && session.project === filter) ? 'flex' : 'none';
    });
}

// Init workspace when page loads
if (document.getElementById('page-workspace')) wsInit();
