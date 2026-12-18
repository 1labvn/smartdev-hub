import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  RefreshControl, Alert, StatusBar, SafeAreaView, FlatList, Modal,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api from './src/services/api';

const COLORS = {
  bg: '#0f172a', card: '#1e293b', border: '#334155',
  text: '#f1f5f9', textSec: '#94a3b8', textMuted: '#64748b',
  accent: '#3b82f6', success: '#22c55e', warning: '#f59e0b', error: '#ef4444',
};

// --- Setup Screen ---
function SetupScreen({ onComplete }) {
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');

  const save = async () => {
    if (!url) { Alert.alert('Error', 'Enter server URL'); return; }
    await api.configure(url, token);
    onComplete();
  };

  return (
    <SafeAreaView style={s.container}>
      <View style={s.setup}>
        <Text style={s.setupTitle}>SmartDev Hub</Text>
        <Text style={s.setupSub}>Connect to your server</Text>
        <TextInput
          style={s.input} placeholder="http://your-server:8420"
          placeholderTextColor={COLORS.textMuted} value={url}
          onChangeText={setUrl} autoCapitalize="none" autoCorrect={false}
        />
        <TextInput
          style={s.input} placeholder="API Token (optional)"
          placeholderTextColor={COLORS.textMuted} value={token}
          onChangeText={setToken} secureTextEntry autoCapitalize="none"
        />
        <TouchableOpacity style={s.btnPrimary} onPress={save}>
          <Text style={s.btnText}>Connect</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

// --- Project Card ---
function ProjectCard({ name, data, onAction }) {
  const statusColor = {
    running: COLORS.success, stopped: COLORS.textMuted,
    error: COLORS.error, building: COLORS.accent,
    deploying: COLORS.accent, syncing: COLORS.accent,
  }[data.status] || COLORS.textMuted;

  const isRunning = data.status === 'running';

  return (
    <View style={s.card}>
      <View style={s.cardHeader}>
        <Text style={s.cardTitle}>{name}</Text>
        <View style={[s.statusBadge, { backgroundColor: statusColor + '22' }]}>
          <Text style={[s.statusText, { color: statusColor }]}>{data.status}</Text>
        </View>
      </View>
      <View style={s.cardInfo}>
        <Text style={s.infoText}>Repo: {data.repo || '--'}</Text>
        <Text style={s.infoText}>Branch: {data.branch} | Port: {data.port || '--'}</Text>
        {data.cpu_percent !== undefined && (
          <Text style={s.infoText}>CPU: {data.cpu_percent}% | RAM: {data.memory_mb}MB</Text>
        )}
        {data.error_msg && <Text style={s.errorText}>{data.error_msg}</Text>}
      </View>
      <View style={s.cardActions}>
        {isRunning ? (
          <>
            <TouchableOpacity style={[s.btn, s.btnDanger]} onPress={() => onAction('stop', name)}>
              <Text style={s.btnText}>Stop</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.btn, s.btnAccent]} onPress={() => onAction('restart', name)}>
              <Text style={s.btnText}>Restart</Text>
            </TouchableOpacity>
          </>
        ) : (
          <TouchableOpacity style={[s.btn, s.btnSuccess]} onPress={() => onAction('start', name)}>
            <Text style={s.btnText}>Start</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={s.btn} onPress={() => onAction('sync', name)}>
          <Text style={s.btnTextSec}>Sync</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.btn, s.btnAccent]} onPress={() => onAction('deploy', name)}>
          <Text style={s.btnText}>Deploy</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.btn} onPress={() => onAction('logs', name)}>
          <Text style={s.btnTextSec}>Logs</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

// --- Main App ---
export default function App() {
  const [ready, setReady] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [connected, setConnected] = useState(false);
  const [projects, setProjects] = useState({});
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState('projects');
  const [logs, setLogs] = useState({ name: '', lines: [] });
  const [showLogs, setShowLogs] = useState(false);
  const [termCmd, setTermCmd] = useState('');
  const [termOutput, setTermOutput] = useState([]);
  const [chatMsg, setChatMsg] = useState('');
  const [chatMsgs, setChatMsgs] = useState([{ role: 'system', text: 'AI Chat ready. Add an LLM provider in settings to start.' }]);
  const [sysStats, setSysStats] = useState(null);

  useEffect(() => {
    (async () => {
      await api.init();
      setConfigured(api.isConfigured());
      setReady(true);
      if (api.isConfigured()) {
        api.connectWS();
        api.subscribe(handleWS);
        fetchAll();
      }
    })();
    return () => api.disconnectWS();
  }, []);

  const handleWS = useCallback((data) => {
    if (data.type === 'connection') {
      setConnected(data.status === 'connected');
    } else if (data.type === 'init' || data.type === 'status') {
      if (data.projects) setProjects(data.projects);
    }
  }, []);

  const fetchAll = async () => {
    try {
      const [proj, sys] = await Promise.all([
        api.getProjects(),
        api.getSystemStatus(),
      ]);
      setProjects(proj);
      setSysStats(sys);
    } catch (e) {}
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchAll();
    setRefreshing(false);
  };

  const handleAction = async (action, name) => {
    try {
      let result;
      switch (action) {
        case 'start': result = await api.startProject(name); break;
        case 'stop': result = await api.stopProject(name); break;
        case 'restart': result = await api.restartProject(name); break;
        case 'deploy': result = await api.deployProject(name); break;
        case 'sync': result = await api.syncProject(name); break;
        case 'logs':
          const logsData = await api.getProjectLogs(name, 150);
          setLogs({ name, lines: logsData.logs || [] });
          setShowLogs(true);
          return;
      }
      if (result) Alert.alert(result.success ? 'Success' : 'Error', result.message);
      fetchAll();
    } catch (e) {
      Alert.alert('Error', e.message);
    }
  };

  const runCommand = async () => {
    if (!termCmd.trim()) return;
    setTermOutput(prev => [...prev, { type: 'cmd', text: `$ ${termCmd}` }]);
    const cmd = termCmd;
    setTermCmd('');
    try {
      const result = await api.execCommand(cmd);
      setTermOutput(prev => [...prev, {
        type: result.success ? 'output' : 'error',
        text: result.message,
      }]);
    } catch (e) {
      setTermOutput(prev => [...prev, { type: 'error', text: e.message }]);
    }
  };

  // Claude Code state
  const [claudeMsg, setClaudeMsg] = useState('');
  const [claudeOutput, setClaudeOutput] = useState([]);
  const [claudeProject, setClaudeProject] = useState('');

  const runClaude = async () => {
    if (!claudeMsg.trim()) return;
    const msg = claudeMsg;
    setClaudeMsg('');
    setClaudeOutput(prev => [...prev, { type: 'cmd', text: `🧠 ${msg}` }]);
    setClaudeOutput(prev => [...prev, { type: 'info', text: 'Running... (may take a minute)' }]);
    try {
      const result = await api.runClaude(msg, claudeProject || null);
      setClaudeOutput(prev => {
        const filtered = prev.filter(l => l.text !== 'Running... (may take a minute)');
        return [...filtered, {
          type: result.success ? 'output' : 'error',
          text: result.output || result.error || 'No output',
        }];
      });
    } catch (e) {
      setClaudeOutput(prev => {
        const filtered = prev.filter(l => l.text !== 'Running... (may take a minute)');
        return [...filtered, { type: 'error', text: e.message }];
      });
    }
  };

  const sendChat = async () => {
    if (!chatMsg.trim()) return;
    const msg = chatMsg;
    setChatMsg('');
    setChatMsgs(prev => [...prev, { role: 'user', text: msg }]);
    try {
      const result = await api.chatLLM(msg);
      setChatMsgs(prev => [...prev, { role: 'assistant', text: result.response }]);
    } catch (e) {
      setChatMsgs(prev => [...prev, { role: 'system', text: `Error: ${e.message}` }]);
    }
  };

  if (!ready) return null;
  if (!configured) return <SetupScreen onComplete={() => { setConfigured(true); api.connectWS(); api.subscribe(handleWS); fetchAll(); }} />;

  const projectNames = Object.keys(projects);

  return (
    <SafeAreaView style={s.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />

      {/* Header */}
      <View style={s.header}>
        <Text style={s.headerTitle}>SmartDev Hub</Text>
        <View style={[s.connDot, { backgroundColor: connected ? COLORS.success : COLORS.error }]} />
      </View>

      {/* Stats */}
      {sysStats && (
        <View style={s.statsBar}>
          <View style={s.stat}><Text style={s.statLabel}>CPU</Text><Text style={s.statVal}>{sysStats.cpu_percent}%</Text></View>
          <View style={s.stat}><Text style={s.statLabel}>RAM</Text><Text style={s.statVal}>{Math.round(sysStats.memory?.percent || 0)}%</Text></View>
          <View style={s.stat}><Text style={s.statLabel}>Disk</Text><Text style={s.statVal}>{Math.round(sysStats.disk?.percent || 0)}%</Text></View>
          <View style={s.stat}><Text style={s.statLabel}>Running</Text><Text style={s.statVal}>{sysStats.projects_running}/{sysStats.projects_total}</Text></View>
        </View>
      )}

      {/* Content */}
      {tab === 'projects' && (
        <ScrollView style={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.accent} />}>
          {projectNames.length === 0 ? (
            <Text style={s.emptyText}>No projects configured. Edit config/projects.yml on server.</Text>
          ) : (
            projectNames.map(name => (
              <ProjectCard key={name} name={name} data={projects[name]} onAction={handleAction} />
            ))
          )}
          <View style={{ height: 100 }} />
        </ScrollView>
      )}

      {tab === 'claude' && (
        <View style={s.termContainer}>
          {/* Project picker */}
          <View style={{ marginBottom: 8 }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ gap: 6 }}>
              <TouchableOpacity
                style={[s.btn, !claudeProject && s.btnAccent]}
                onPress={() => setClaudeProject('')}>
                <Text style={!claudeProject ? s.btnText : s.btnTextSec}>All</Text>
              </TouchableOpacity>
              {projectNames.map(n => (
                <TouchableOpacity key={n}
                  style={[s.btn, claudeProject === n && s.btnAccent, { marginLeft: 6 }]}
                  onPress={() => setClaudeProject(n)}>
                  <Text style={claudeProject === n ? s.btnText : s.btnTextSec}>{n}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
          <ScrollView style={s.termOutput}>
            {claudeOutput.map((line, i) => (
              <Text key={i} style={[s.termLine,
                line.type === 'cmd' ? s.termCmd :
                line.type === 'error' ? s.termError :
                line.type === 'info' ? { color: COLORS.accent } :
                s.termOut]}>
                {line.text}
              </Text>
            ))}
          </ScrollView>
          <View style={s.termInputRow}>
            <TextInput
              style={[s.termInput, { flex: 1 }]} value={claudeMsg} onChangeText={setClaudeMsg}
              placeholder="Tell Claude what to do..." placeholderTextColor={COLORS.textMuted}
              returnKeyType="send" onSubmitEditing={runClaude}
            />
            <TouchableOpacity style={s.btnAccent} onPress={runClaude}>
              <Text style={s.btnText}>Run</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {tab === 'terminal' && (
        <View style={s.termContainer}>
          <ScrollView style={s.termOutput}>
            {termOutput.map((line, i) => (
              <Text key={i} style={[s.termLine, line.type === 'cmd' ? s.termCmd : line.type === 'error' ? s.termError : s.termOut]}>
                {line.text}
              </Text>
            ))}
          </ScrollView>
          <View style={s.termInputRow}>
            <Text style={s.termPrompt}>$</Text>
            <TextInput
              style={s.termInput} value={termCmd} onChangeText={setTermCmd}
              placeholder="command..." placeholderTextColor={COLORS.textMuted}
              autoCapitalize="none" autoCorrect={false} returnKeyType="send"
              onSubmitEditing={runCommand}
            />
            <TouchableOpacity style={s.btnAccent} onPress={runCommand}>
              <Text style={s.btnText}>Run</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {tab === 'chat' && (
        <View style={s.chatContainer}>
          <ScrollView style={s.chatMessages}>
            {chatMsgs.map((m, i) => (
              <View key={i} style={[s.chatBubble, m.role === 'user' ? s.chatUser : m.role === 'assistant' ? s.chatAssistant : s.chatSystem]}>
                <Text style={[s.chatText, m.role === 'user' && { color: '#fff' }]}>{m.text}</Text>
              </View>
            ))}
          </ScrollView>
          <View style={s.chatInputRow}>
            <TextInput
              style={s.chatInput} value={chatMsg} onChangeText={setChatMsg}
              placeholder="Ask AI..." placeholderTextColor={COLORS.textMuted}
              returnKeyType="send" onSubmitEditing={sendChat}
            />
            <TouchableOpacity style={s.btnAccent} onPress={sendChat}>
              <Text style={s.btnText}>Send</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Log Modal */}
      <Modal visible={showLogs} animationType="slide" transparent>
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Logs: {logs.name}</Text>
              <TouchableOpacity onPress={() => setShowLogs(false)}>
                <Text style={{ color: COLORS.accent, fontSize: 16 }}>Close</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={s.logViewer}>
              <Text style={s.logText}>{logs.lines.join('')}</Text>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Bottom Tabs */}
      <View style={s.bottomTabs}>
        {[
          { key: 'projects', label: 'Projects', icon: '📦' },
          { key: 'claude', label: 'Claude', icon: '🧠' },
          { key: 'terminal', label: 'Terminal', icon: '💻' },
          { key: 'chat', label: 'AI Chat', icon: '🤖' },
        ].map(t => (
          <TouchableOpacity key={t.key} style={s.bottomTab} onPress={() => setTab(t.key)}>
            <Text style={s.tabIcon}>{t.icon}</Text>
            <Text style={[s.tabLabel, tab === t.key && { color: COLORS.accent }]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  // Header
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  headerTitle: { color: COLORS.text, fontSize: 20, fontWeight: '800' },
  connDot: { width: 10, height: 10, borderRadius: 5 },
  // Stats
  statsBar: { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  stat: { alignItems: 'center' },
  statLabel: { color: COLORS.textMuted, fontSize: 10, textTransform: 'uppercase' },
  statVal: { color: COLORS.text, fontSize: 16, fontWeight: '700' },
  // Content
  content: { flex: 1, padding: 12 },
  emptyText: { color: COLORS.textMuted, textAlign: 'center', marginTop: 60, fontSize: 15 },
  // Card
  card: { backgroundColor: COLORS.card, borderRadius: 12, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: COLORS.border },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  cardTitle: { color: COLORS.text, fontSize: 16, fontWeight: '700' },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 2, borderRadius: 20 },
  statusText: { fontSize: 11, fontWeight: '600' },
  cardInfo: { marginBottom: 12 },
  infoText: { color: COLORS.textSec, fontSize: 12, marginBottom: 2 },
  errorText: { color: COLORS.error, fontSize: 12, marginTop: 4 },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  // Buttons
  btn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.card },
  btnPrimary: { paddingVertical: 14, borderRadius: 10, backgroundColor: COLORS.accent, alignItems: 'center', marginTop: 12 },
  btnAccent: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: COLORS.accent },
  btnSuccess: { backgroundColor: COLORS.success, borderColor: COLORS.success },
  btnDanger: { backgroundColor: COLORS.error, borderColor: COLORS.error },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  btnTextSec: { color: COLORS.textSec, fontWeight: '500', fontSize: 13 },
  // Setup
  setup: { flex: 1, justifyContent: 'center', padding: 32 },
  setupTitle: { color: COLORS.text, fontSize: 32, fontWeight: '800', textAlign: 'center', marginBottom: 8 },
  setupSub: { color: COLORS.textSec, fontSize: 16, textAlign: 'center', marginBottom: 32 },
  input: { backgroundColor: COLORS.card, color: COLORS.text, padding: 14, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, fontSize: 15, marginBottom: 12 },
  // Terminal
  termContainer: { flex: 1, padding: 12 },
  termOutput: { flex: 1, backgroundColor: '#0a0a0a', borderRadius: 10, padding: 12, marginBottom: 8 },
  termLine: { fontFamily: 'monospace', fontSize: 12, lineHeight: 18 },
  termCmd: { color: COLORS.success },
  termOut: { color: '#cbd5e1' },
  termError: { color: COLORS.error },
  termInputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  termPrompt: { color: COLORS.success, fontWeight: '700', fontFamily: 'monospace' },
  termInput: { flex: 1, backgroundColor: COLORS.card, color: COLORS.text, padding: 10, borderRadius: 8, fontFamily: 'monospace', fontSize: 14, borderWidth: 1, borderColor: COLORS.border },
  // Chat
  chatContainer: { flex: 1, padding: 12 },
  chatMessages: { flex: 1 },
  chatBubble: { padding: 10, borderRadius: 10, marginBottom: 8, maxWidth: '85%' },
  chatUser: { backgroundColor: COLORS.accent, alignSelf: 'flex-end' },
  chatAssistant: { backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border, alignSelf: 'flex-start' },
  chatSystem: { backgroundColor: COLORS.accent + '15', alignSelf: 'center', maxWidth: '100%' },
  chatText: { color: COLORS.text, fontSize: 14, lineHeight: 20 },
  chatInputRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  chatInput: { flex: 1, backgroundColor: COLORS.card, color: COLORS.text, padding: 12, borderRadius: 10, fontSize: 14, borderWidth: 1, borderColor: COLORS.border },
  // Modal
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: COLORS.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '80%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  modalTitle: { color: COLORS.text, fontSize: 16, fontWeight: '700' },
  logViewer: { padding: 12, maxHeight: 400 },
  logText: { fontFamily: 'monospace', fontSize: 11, color: '#e2e8f0', lineHeight: 16 },
  // Bottom Tabs
  bottomTabs: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: COLORS.border, backgroundColor: COLORS.card, paddingBottom: 20 },
  bottomTab: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  tabIcon: { fontSize: 20 },
  tabLabel: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
});
