/**
 * SmartDev Hub API Client
 * Connects to the Hub server from mobile device
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEYS = {
  SERVER_URL: 'smartdev_server_url',
  API_TOKEN: 'smartdev_api_token',
};

class SmartDevAPI {
  constructor() {
    this.baseUrl = '';
    this.token = '';
    this.ws = null;
    this.listeners = new Set();
    this.reconnectTimer = null;
  }

  async init() {
    this.baseUrl = (await AsyncStorage.getItem(STORAGE_KEYS.SERVER_URL)) || '';
    this.token = (await AsyncStorage.getItem(STORAGE_KEYS.API_TOKEN)) || '';
  }

  async configure(serverUrl, token) {
    this.baseUrl = serverUrl.replace(/\/$/, '');
    this.token = token;
    await AsyncStorage.setItem(STORAGE_KEYS.SERVER_URL, this.baseUrl);
    await AsyncStorage.setItem(STORAGE_KEYS.API_TOKEN, this.token);
  }

  isConfigured() {
    return !!this.baseUrl;
  }

  // --- HTTP ---

  async request(method, path, body = null) {
    const url = `${this.baseUrl}${path}`;
    const headers = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${this.token}`,
    };

    const opts = { method, headers };
    if (body) opts.body = JSON.stringify(body);

    const resp = await fetch(url, opts);
    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`${resp.status}: ${text}`);
    }
    return resp.json();
  }

  get(path) { return this.request('GET', path); }
  post(path, body) { return this.request('POST', path, body); }
  del(path) { return this.request('DELETE', path); }

  // --- Projects ---

  getProjects() { return this.get('/api/projects'); }
  getProject(name) { return this.get(`/api/projects/${name}`); }
  startProject(name) { return this.post(`/api/projects/${name}/start`); }
  stopProject(name) { return this.post(`/api/projects/${name}/stop`); }
  restartProject(name) { return this.post(`/api/projects/${name}/restart`); }
  deployProject(name) { return this.post(`/api/projects/${name}/deploy`); }
  syncProject(name) { return this.post(`/api/projects/${name}/sync`); }
  getProjectLogs(name, lines = 100) { return this.get(`/api/projects/${name}/logs?lines=${lines}`); }

  // --- Claude Code ---

  getClaudeStatus() { return this.get('/api/claude/status'); }
  getClaudeAuth() { return this.get('/api/claude/auth'); }
  runClaude(message, project = null, sessionId = null) {
    return this.post('/api/claude/run', { message, project, session_id: sessionId });
  }
  runClaudeMulti(message, projects) {
    return this.post('/api/claude/run-multi', { message, projects });
  }
  runClaudeAutoTask(task, project, steps = null) {
    return this.post('/api/claude/auto-task', { task, project, steps });
  }
  listClaudeSessions() { return this.get('/api/claude/sessions'); }

  // --- Sync ---

  syncAll() { return this.post('/api/sync/all'); }
  getSyncStatus() { return this.get('/api/sync/status'); }

  // --- System ---

  getSystemStatus() { return this.get('/api/system/status'); }
  reloadConfig() { return this.post('/api/system/reload'); }
  execCommand(command, project = null) {
    return this.post('/api/exec', { command, project });
  }

  // --- LLM ---

  getLLMStatus() { return this.get('/api/llm/status'); }
  getLLMHealth() { return this.get('/api/llm/health'); }
  addLLMProvider(config) { return this.post('/api/llm/providers', config); }
  removeLLMProvider(name) { return this.del(`/api/llm/providers/${name}`); }
  chatLLM(message) { return this.post('/api/llm/chat', { message }); }

  // --- WebSocket ---

  connectWS(onMessage) {
    if (!this.baseUrl) return;

    const wsUrl = this.baseUrl.replace(/^http/, 'ws') + `/ws?token=${this.token}`;

    try {
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => {
        this.notify({ type: 'connection', status: 'connected' });
        if (this.reconnectTimer) {
          clearInterval(this.reconnectTimer);
          this.reconnectTimer = null;
        }
      };

      this.ws.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          this.notify(data);
        } catch (err) {}
      };

      this.ws.onclose = () => {
        this.notify({ type: 'connection', status: 'disconnected' });
        if (!this.reconnectTimer) {
          this.reconnectTimer = setInterval(() => this.connectWS(), 5000);
        }
      };

      this.ws.onerror = () => {};
    } catch (err) {}
  }

  disconnectWS() {
    if (this.ws) { this.ws.close(); this.ws = null; }
    if (this.reconnectTimer) { clearInterval(this.reconnectTimer); this.reconnectTimer = null; }
  }

  wsSend(data) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(data));
    }
  }

  subscribe(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  notify(data) {
    this.listeners.forEach(cb => {
      try { cb(data); } catch (e) {}
    });
  }
}

export default new SmartDevAPI();
