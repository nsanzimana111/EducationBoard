import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Stage, Layer, Line, Rect, Circle, Arrow, Text, RegularPolygon, Group } from 'react-konva';
import { io } from 'socket.io-client';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import 'mathlive';
import JXG from 'jsxgraph';
import {
  Brush,
  Circle as CircleIcon,
  Eraser,
  FileDown,
  Hand,
  Highlighter,
  Image,
  Layers,
  Lock,
  Mic,
  MousePointer2,
  PenLine,
  Play,
  Redo2,
  Save,
  ShieldCheck,
  Shapes,
  Sparkles,
  Square,
  Triangle,
  Type,
  Undo2,
  Unlock,
  Users,
  Volume2,
  Wand2,
  ZoomIn,
  ZoomOut,
  UserPlus
} from 'lucide-react';
import './styles.css';

const BOARD_ID = new URLSearchParams(window.location.search).get('board') || 'classroom-demo';
const AUTH_KEY = 'education-board-auth';
const configuredApiBase = window.EDBOARD_API_URL || import.meta.env.VITE_API_BASE_URL || '';
const API_BASE = (configuredApiBase || (window.location.port === '5173' ? '' : 'http://localhost:4000')).replace(/\/$/, '');

function apiUrl(path) {
  return `${API_BASE}${path}`;
}

function apiFetch(path, options) {
  return fetch(apiUrl(path), options);
}

const roleProfiles = {
  admin: {
    label: 'Admin',
    canDraw: true,
    canManageBoard: true,
    canManageUsers: true,
    canUseTeachingTools: true,
    canUseAI: true,
    canExport: true
  },
  teacher: {
    label: 'Teacher',
    canDraw: true,
    canManageBoard: true,
    canManageUsers: false,
    canUseTeachingTools: true,
    canUseAI: true,
    canExport: true
  },
  student: {
    label: 'Student',
    canDraw: true,
    canManageBoard: false,
    canManageUsers: false,
    canUseTeachingTools: false,
    canUseAI: true,
    canExport: false
  }
};
const editableRoles = Object.keys(roleProfiles);

const basePage = { id: 'page-1', title: 'Page 1', background: '#f8fafc' };
const baseLayers = [
  { id: 'layer-teacher', name: 'Teacher Layer', visible: true, locked: false },
  { id: 'layer-students', name: 'Students Layer', visible: true, locked: false },
  { id: 'layer-math', name: 'Math & Science', visible: true, locked: false }
];

const tools = [
  ['select', MousePointer2, 'Select'],
  ['pencil', PenLine, 'Pencil'],
  ['brush', Brush, 'Brush'],
  ['marker', Brush, 'Marker'],
  ['highlighter', Highlighter, 'Highlighter'],
  ['eraser', Eraser, 'Eraser'],
  ['line', PenLine, 'Line'],
  ['arrow', PenLine, 'Arrow'],
  ['rectangle', Square, 'Rectangle'],
  ['circle', CircleIcon, 'Circle'],
  ['triangle', Triangle, 'Triangle'],
  ['polygon', Shapes, 'Polygon'],
  ['text', Type, 'Text'],
  ['laser', Sparkles, 'Laser pointer']
];

function makeBoard() {
  return {
    id: BOARD_ID,
    title: 'Advanced Classroom Whiteboard',
    activePageId: 'page-1',
    permissions: { locked: false, readOnly: false, studentsCanDraw: true, studentsCanUpload: true },
    pages: [basePage],
    layers: baseLayers,
    elements: [],
    history: [],
    recordings: []
  };
}

function uid(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function LoginScreen({ onLogin }) {
  const [username, setUsername] = useState('teacher');
  const [password, setPassword] = useState('Teacher@123');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const response = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Login failed');
      localStorage.setItem(AUTH_KEY, JSON.stringify(data));
      onLogin(data);
    } catch (loginError) {
      setError(loginError.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="loginShell">
      <form className="loginPanel" onSubmit={submit}>
        <div>
          <strong>Education Board</strong>
          <span>Sign in to join the classroom whiteboard</span>
        </div>
        <label>
          Username
          <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" />
        </label>
        {error && <p className="loginError">{error}</p>}
        <button className="wide" type="submit" disabled={loading}>{loading ? 'Signing in...' : 'Sign in'}</button>
        <p className="hint">Demo accounts: admin/Admin@123, teacher/Teacher@123, student/Student@123</p>
      </form>
    </main>
  );
}

function formatDate(value) {
  if (!value) return 'Never';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function DashboardPanel({ authHeaders }) {
  const [dashboard, setDashboard] = useState(null);
  const [status, setStatus] = useState('');

  useEffect(() => {
    async function loadDashboard() {
      try {
        const response = await apiFetch('/api/dashboard', { headers: authHeaders() });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Dashboard unavailable');
        setDashboard(data);
      } catch (error) {
        setStatus(error.message);
      }
    }
    loadDashboard();
  }, []);

  if (status) return <div className="panelBody"><p className="adminStatus">{status}</p></div>;
  if (!dashboard) return <div className="panelBody"><p className="hint">Loading dashboard...</p></div>;

  return (
    <div className="adminPanel">
      <div className="sectionTitle">
        <strong>{dashboard.dashboard.title}</strong>
        <span>{dashboard.permissions.length} active permissions</span>
      </div>
      <div className="roleMatrix">
        {dashboard.dashboard.quickActions.map((action) => (
          <button className="roleCard" key={action}>{action}</button>
        ))}
      </div>
      <div className="adminSection">
        <div className="sectionTitle">
          <strong>Role Menu</strong>
          <span>Only available modules for this role</span>
        </div>
        <div className="dashboardMenu">
          {dashboard.dashboard.menu.map((item) => <span key={item}>{item}</span>)}
        </div>
      </div>
      <div className="adminSection">
        <div className="sectionTitle">
          <strong>Recent Activity</strong>
          <span>Security and classroom actions</span>
        </div>
        {dashboard.recentActivity.length ? dashboard.recentActivity.map((item) => (
          <div className="boardRow" key={item.id}>
            <strong>{item.action}</strong>
            <span>{item.actor?.username || 'system'} · {formatDate(item.at)}</span>
          </div>
        )) : <p className="hint">No recent activity yet.</p>}
      </div>
    </div>
  );
}

function AdminPanel({ board, user, canManageUsers, canManageBoard, authHeaders, onResetBoard, onSaveBoard }) {
  const [users, setUsers] = useState([]);
  const [summary, setSummary] = useState(null);
  const [status, setStatus] = useState('');
  const [newUser, setNewUser] = useState({
    username: '',
    name: '',
    password: '',
    role: 'student',
    color: '#2563eb'
  });

  async function api(path, options = {}) {
    const response = await apiFetch(path, {
      ...options,
      headers: authHeaders({ 'Content-Type': 'application/json', ...(options.headers || {}) })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Request failed');
    return data;
  }

  async function refresh() {
    setStatus('');
    try {
      const [usersData, summaryData] = await Promise.all([
        api('/api/users'),
        api('/api/admin/summary')
      ]);
      setUsers(usersData.users);
      setSummary(summaryData);
    } catch (error) {
      setStatus(error.message);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function createUser(event) {
    event.preventDefault();
    if (!canManageUsers) return;
    setStatus('Creating user...');
    try {
      const data = await api('/api/users', {
        method: 'POST',
        body: JSON.stringify(newUser)
      });
      setUsers((current) => [...current, data.user]);
      setNewUser({ username: '', name: '', password: '', role: 'student', color: '#2563eb' });
      setStatus('User created');
      refresh();
    } catch (error) {
      setStatus(error.message);
    }
  }

  async function updateUser(id, patch) {
    if (!canManageUsers) return;
    setStatus('Updating user...');
    try {
      const data = await api(`/api/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch)
      });
      setUsers((current) => current.map((item) => (item.id === id ? data.user : item)));
      setStatus('User updated');
      refresh();
    } catch (error) {
      setStatus(error.message);
    }
  }

  async function deleteUser(id) {
    if (!canManageUsers || id === user.id || !window.confirm('Delete this user permanently?')) return;
    setStatus('Deleting user...');
    try {
      await api(`/api/users/${id}`, { method: 'DELETE' });
      setUsers((current) => current.filter((item) => item.id !== id));
      setStatus('User deleted');
      refresh();
    } catch (error) {
      setStatus(error.message);
    }
  }

  const roleCounts = summary?.usersByRole || {};

  return (
    <div className="adminPanel">
      <div className="metricGrid">
        <div className="metric"><span>Online</span><strong>{summary?.sockets ?? '-'}</strong></div>
        <div className="metric"><span>Boards</span><strong>{summary?.activeBoards ?? '-'}</strong></div>
        <div className="metric"><span>Users</span><strong>{users.length || '-'}</strong></div>
      </div>

      <div className="adminSection">
        <div className="sectionTitle">
          <strong>Current Board</strong>
          <span>{board.pages.length} pages · {board.elements.length} elements</span>
        </div>
        <div className="adminActions">
          <button className="wide" onClick={onSaveBoard} disabled={!canManageBoard}>Save board</button>
          <button className="wide dangerButton" onClick={onResetBoard} disabled={!canManageBoard}>Reset board</button>
        </div>
      </div>

      <div className="roleMatrix">
        {editableRoles.map((role) => (
          <div className="roleCard" key={role}>
            <strong>{roleProfiles[role].label}</strong>
            <span>{roleCounts[role] || 0} users</span>
          </div>
        ))}
      </div>

      {canManageUsers && (
        <form className="adminSection userCreate" onSubmit={createUser}>
          <div className="sectionTitle">
            <strong>Create User</strong>
            <span>Role-based access applies immediately</span>
          </div>
          <input value={newUser.username} onChange={(event) => setNewUser({ ...newUser, username: event.target.value })} placeholder="username" />
          <input value={newUser.name} onChange={(event) => setNewUser({ ...newUser, name: event.target.value })} placeholder="full name" />
          <input type="password" value={newUser.password} onChange={(event) => setNewUser({ ...newUser, password: event.target.value })} placeholder="password" />
          <div className="inlineControls">
            <select value={newUser.role} onChange={(event) => setNewUser({ ...newUser, role: event.target.value })}>
              {editableRoles.map((role) => <option key={role} value={role}>{roleProfiles[role].label}</option>)}
            </select>
            <input type="color" value={newUser.color} onChange={(event) => setNewUser({ ...newUser, color: event.target.value })} />
          </div>
          <button className="wide" type="submit"><UserPlus /> Add user</button>
        </form>
      )}

      <div className="userList">
        {users.map((account) => (
          <div className={account.isActive ? 'userRow' : 'userRow mutedUser'} key={account.id}>
            <span className="avatarDot" style={{ background: account.color }} />
            <div>
              <strong>{account.name}</strong>
              <span>@{account.username} · {formatDate(account.lastLoginAt)}</span>
            </div>
            <select value={account.role} onChange={(event) => updateUser(account.id, { role: event.target.value })} disabled={!canManageUsers}>
              {editableRoles.map((role) => <option key={role} value={role}>{roleProfiles[role].label}</option>)}
            </select>
            <button onClick={() => updateUser(account.id, { isActive: !account.isActive })} disabled={!canManageUsers || account.id === user.id}>
              {account.isActive ? 'Active' : 'Off'}
            </button>
            <button className="dangerButton" onClick={() => deleteUser(account.id)} disabled={!canManageUsers || account.id === user.id}>Delete</button>
          </div>
        ))}
      </div>

      {summary?.boards?.length > 0 && (
        <div className="adminSection">
          <div className="sectionTitle">
            <strong>Recent Boards</strong>
            <span>Persisted in MySQL</span>
          </div>
          {summary.boards.map((item) => (
            <div className="boardRow" key={item.id}>
              <strong>{item.title}</strong>
              <span>{item.id} · {formatDate(item.updatedAt)}</span>
            </div>
          ))}
        </div>
      )}

      {status && <p className="adminStatus">{status}</p>}
    </div>
  );
}

function App() {
  const [session, setSession] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(AUTH_KEY));
    } catch {
      return null;
    }
  });
  const [board, setBoard] = useState(makeBoard);
  const [tool, setTool] = useState('pencil');
  const [stroke, setStroke] = useState('#111827');
  const [fill, setFill] = useState('transparent');
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [fontSize, setFontSize] = useState(28);
  const [activeLayerId, setActiveLayerId] = useState('layer-teacher');
  const [scale, setScale] = useState(1);
  const [stagePos, setStagePos] = useState({ x: 0, y: 0 });
  const [isDrawing, setIsDrawing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [cursors, setCursors] = useState({});
  const [chat, setChat] = useState([]);
  const [sidePanel, setSidePanel] = useState('dashboard');
  const [mathInput, setMathInput] = useState('\\int_0^1 x^2\\,dx');
  const [graphInput, setGraphInput] = useState('sin(x)');
  const [voiceText, setVoiceText] = useState('');
  const [recording, setRecording] = useState(false);
  const socketRef = useRef(null);
  const stageRef = useRef(null);
  const historyRef = useRef([]);
  const redoRef = useRef([]);
  const boardRef = useRef(board);
  const user = session?.user;
  const role = user?.role || 'student';
  const capabilities = roleProfiles[role] || roleProfiles.student;

  useEffect(() => {
    boardRef.current = board;
  }, [board]);

  useEffect(() => {
    if (!session?.token) return undefined;
    const socket = io(API_BASE || '/', { transports: ['websocket', 'polling'], auth: { token: session.token } });
    socketRef.current = socket;
    socket.emit('board:join', { boardId: BOARD_ID });
    socket.on('connect_error', () => {
      localStorage.removeItem(AUTH_KEY);
      setSession(null);
    });
    socket.on('board:snapshot', (snapshot) => {
      setBoard({ ...makeBoard(), ...snapshot });
      historyRef.current = [snapshot];
    });
    socket.on('board:event', (event) => applyRemoteEvent(event));
    socket.on('cursor:move', (payload) => {
      setCursors((current) => ({ ...current, [payload.socketId]: payload }));
    });
    socket.on('presence:left', ({ socketId }) => {
      setCursors((current) => {
        const next = { ...current };
        delete next[socketId];
        return next;
      });
    });
    socket.on('chat:message', (message) => setChat((current) => [...current.slice(-20), message]));
    socket.on('hand:raise', (message) => setChat((current) => [...current.slice(-20), { ...message, text: `${message.user?.name} raised a hand` }]));
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [session?.token]);

  useEffect(() => {
    if (sidePanel !== 'graph') return;
    const box = document.getElementById('jsxgraph-box');
    if (!box) return;
    box.innerHTML = '';
    const graph = JXG.JSXGraph.initBoard('jsxgraph-box', {
      boundingbox: [-6, 6, 6, -6],
      axis: true,
      showCopyright: false,
      showNavigation: false
    });
    try {
      graph.create('functiongraph', [new Function('x', `return ${graphInput.replaceAll('^', '**')};`)]);
    } catch {
      graph.create('text', [-5, 5, 'Invalid function']);
    }
    return () => JXG.JSXGraph.freeBoard(graph);
  }, [sidePanel, graphInput]);

  const activePage = board.pages.find((page) => page.id === board.activePageId) || basePage;
  const activeLayer = board.layers.find((layer) => layer.id === activeLayerId) || board.layers[0];
  const canEdit = user && capabilities.canDraw && (
    capabilities.canManageBoard ||
    (!board.permissions.locked && !board.permissions.readOnly && board.permissions.studentsCanDraw)
  );
  const visibleLayerIds = new Set(board.layers.filter((layer) => layer.visible).map((layer) => layer.id));
  const pageElements = board.elements.filter((item) => item.pageId === board.activePageId && visibleLayerIds.has(item.layerId));
  const tabs = useMemo(() => {
    const visibleTabs = [['dashboard', ShieldCheck, 'Dashboard'], ['layers', Layers, 'Layers']];
    if (capabilities.canUseTeachingTools || canEdit) {
      visibleTabs.push(['math', null, 'Math'], ['graph', null, 'Graph']);
    }
    visibleTabs.push(['class', Users, 'Class']);
    if (capabilities.canUseAI) visibleTabs.push(['ai', Wand2, 'AI']);
    if (role === 'admin') visibleTabs.push(['admin', ShieldCheck, 'Admin']);
    return visibleTabs;
  }, [capabilities, canEdit, role]);

  useEffect(() => {
    if (tabs.some(([id]) => id === sidePanel)) return;
    setSidePanel('class');
  }, [tabs, sidePanel]);

  function emitSocket(event, payload) {
    socketRef.current?.emit(event, payload);
  }

  function authHeaders(extra = {}) {
    return { ...extra, Authorization: `Bearer ${session?.token}` };
  }

  function logout() {
    apiFetch('/api/auth/logout', { method: 'POST', headers: authHeaders() }).catch(() => {});
    localStorage.removeItem(AUTH_KEY);
    socketRef.current?.disconnect();
    setSession(null);
  }

  function commit(nextBoard, eventType = 'board:replace', payload = nextBoard) {
    setBoard(nextBoard);
    historyRef.current = [...historyRef.current.slice(-49), nextBoard];
    redoRef.current = [];
    emitSocket('board:event', { boardId: BOARD_ID, type: eventType, payload, user });
  }

  function applyRemoteEvent(event) {
    if (event.type === 'board:replace') {
      setBoard(event.payload);
      return;
    }
    if (event.type === 'permission:update') {
      setBoard((current) => ({ ...current, permissions: { ...current.permissions, ...event.payload } }));
    }
  }

  function stagePoint() {
    const stage = stageRef.current;
    const pointer = stage.getPointerPosition();
    return {
      x: (pointer.x - stage.x()) / stage.scaleX(),
      y: (pointer.y - stage.y()) / stage.scaleY()
    };
  }

  function beginDraw() {
    if (!canEdit || activeLayer?.locked) return;
    const point = stagePoint();
    setIsDrawing(true);
    if (['pencil', 'brush', 'marker', 'highlighter', 'eraser', 'laser'].includes(tool)) {
      setDraft({
        id: uid(tool),
        type: tool === 'laser' ? 'laser' : 'path',
        points: [point.x, point.y],
        stroke: tool === 'eraser' ? activePage.background : stroke,
        strokeWidth: tool === 'brush' ? strokeWidth + 6 : tool === 'marker' ? strokeWidth + 2 : tool === 'highlighter' ? 18 : strokeWidth,
        opacity: tool === 'highlighter' ? 0.35 : tool === 'laser' ? 0.75 : 1,
        pageId: board.activePageId,
        layerId: activeLayerId,
        author: user
      });
    } else if (tool !== 'select') {
      setDraft({
        id: uid(tool),
        type: tool,
        x: point.x,
        y: point.y,
        width: 1,
        height: 1,
        stroke,
        fill,
        strokeWidth,
        pageId: board.activePageId,
        layerId: activeLayerId,
        author: user
      });
    }
  }

  function moveDraw() {
    const point = stagePoint();
    emitSocket('cursor:move', { boardId: BOARD_ID, user, x: point.x, y: point.y });
    if (!isDrawing || !draft) return;

    if (draft.type === 'path' || draft.type === 'laser') {
      setDraft((current) => ({ ...current, points: [...current.points, point.x, point.y] }));
      return;
    }
    setDraft((current) => ({ ...current, width: point.x - current.x, height: point.y - current.y }));
  }

  function endDraw() {
    if (!isDrawing || !draft) return;
    setIsDrawing(false);
    const keep = draft.type !== 'laser';
    if (keep) {
      commit({ ...board, elements: [...board.elements, draft] });
    }
    setDraft(null);
  }

  function addText() {
    if (!canEdit) return;
    const text = window.prompt('Text');
    if (!text) return;
    const element = {
      id: uid('text'),
      type: 'text',
      text,
      x: 160,
      y: 140,
      fontSize,
      fontFamily: 'Inter, Arial',
      fontStyle: 'normal',
      textDecoration: '',
      align: 'left',
      stroke,
      pageId: board.activePageId,
      layerId: activeLayerId,
      author: user
    };
    commit({ ...board, elements: [...board.elements, element] });
  }

  function addFormula() {
    if (!canEdit || !capabilities.canUseTeachingTools) return;
    const html = katex.renderToString(mathInput, { throwOnError: false });
    const element = {
      id: uid('formula'),
      type: 'formula',
      text: mathInput,
      html,
      x: 180,
      y: 190,
      fontSize,
      stroke,
      pageId: board.activePageId,
      layerId: 'layer-math',
      author: user
    };
    commit({ ...board, elements: [...board.elements, element] });
  }

  function addGraph() {
    if (!canEdit || !capabilities.canUseTeachingTools) return;
    const element = {
      id: uid('graph'),
      type: 'graph',
      text: `y = ${graphInput}`,
      x: 220,
      y: 220,
      width: 360,
      height: 240,
      stroke,
      pageId: board.activePageId,
      layerId: 'layer-math',
      author: user
    };
    commit({ ...board, elements: [...board.elements, element] });
  }

  function updateElement(id, patch) {
    if (!canEdit) return;
    commit({
      ...board,
      elements: board.elements.map((item) => (item.id === id ? { ...item, ...patch } : item))
    });
  }

  function undo() {
    if (!canEdit) return;
    if (historyRef.current.length < 2) return;
    const current = historyRef.current.pop();
    redoRef.current.push(current);
    const previous = historyRef.current[historyRef.current.length - 1];
    setBoard(previous);
    emitSocket('board:event', { boardId: BOARD_ID, type: 'board:replace', payload: previous, user });
  }

  function redo() {
    if (!canEdit) return;
    const next = redoRef.current.pop();
    if (!next) return;
    historyRef.current.push(next);
    setBoard(next);
    emitSocket('board:event', { boardId: BOARD_ID, type: 'board:replace', payload: next, user });
  }

  function togglePermission(key) {
    if (!capabilities.canManageBoard) return;
    const permissions = { ...board.permissions, [key]: !board.permissions[key] };
    commit({ ...board, permissions }, 'permission:update', { [key]: permissions[key] });
  }

  function exportImage(type = 'png') {
    if (!capabilities.canExport) return;
    const uri = stageRef.current.toDataURL({ pixelRatio: 2, mimeType: `image/${type}` });
    const link = document.createElement('a');
    link.download = `${board.title}.${type}`;
    link.href = uri;
    link.click();
  }

  function saveSnapshot() {
    if (!capabilities.canManageBoard) return;
    apiFetch(`/api/whiteboards/${BOARD_ID}/snapshot`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(board)
    });
  }

  async function resetBoard() {
    if (!capabilities.canManageBoard || !window.confirm('Reset this board to a blank classroom?')) return;
    const response = await apiFetch(`/api/whiteboards/${BOARD_ID}/reset`, {
      method: 'POST',
      headers: authHeaders()
    });
    if (response.ok) {
      const data = await response.json();
      setBoard(data.board);
    }
  }

  function addPage() {
    if (!capabilities.canManageBoard) return;
    const page = { id: uid('page'), title: `Page ${board.pages.length + 1}`, background: '#f8fafc' };
    commit({ ...board, pages: [...board.pages, page], activePageId: page.id });
  }

  function toggleLayer(id, key) {
    if (!capabilities.canManageBoard && key === 'locked') return;
    commit({
      ...board,
      layers: board.layers.map((layer) => (layer.id === id ? { ...layer, [key]: !layer[key] } : layer))
    });
  }

  function startVoice() {
    if (!capabilities.canUseTeachingTools) return;
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      setVoiceText('Speech recognition is not supported in this browser.');
      return;
    }
    const recognition = new Recognition();
    recognition.lang = 'en-US';
    recognition.onresult = (event) => {
      const text = event.results[0][0].transcript;
      setVoiceText(text);
      if (/circle/i.test(text)) setTool('circle');
      if (/triangle/i.test(text)) setTool('triangle');
      if (/plot/i.test(text)) {
        setGraphInput(text.replace(/.*plot/i, '').replace(/y\s*=/i, '').trim() || 'x*x');
        setSidePanel('graph');
      }
      if (/write/i.test(text)) addSpeechText(text.replace(/.*write/i, '').trim());
    };
    recognition.start();
  }

  function addSpeechText(text) {
    if (!canEdit) return;
    if (!text) return;
    const element = {
      id: uid('voice-text'),
      type: 'text',
      text,
      x: 140,
      y: 120,
      fontSize,
      stroke,
      pageId: board.activePageId,
      layerId: activeLayerId,
      author: user
    };
    commit({ ...boardRef.current, elements: [...boardRef.current.elements, element] });
  }

  function speakNotes() {
    const text = pageElements.filter((item) => ['text', 'formula', 'graph'].includes(item.type)).map((item) => item.text).join('. ');
    speechSynthesis.speak(new SpeechSynthesisUtterance(text || 'The whiteboard is ready for teaching.'));
  }

  function renderElement(item) {
    const common = {
      key: item.id,
      draggable: canEdit && !board.layers.find((layer) => layer.id === item.layerId)?.locked,
      onDragEnd: (event) => updateElement(item.id, { x: event.target.x(), y: event.target.y() })
    };
    if (item.type === 'path') {
      return <Line {...common} points={item.points} stroke={item.stroke} strokeWidth={item.strokeWidth} tension={0.45} lineCap="round" lineJoin="round" opacity={item.opacity} globalCompositeOperation="source-over" />;
    }
    if (item.type === 'rectangle') return <Rect {...common} x={item.x} y={item.y} width={item.width} height={item.height} stroke={item.stroke} fill={item.fill} strokeWidth={item.strokeWidth} />;
    if (item.type === 'circle') return <Circle {...common} x={item.x + item.width / 2} y={item.y + item.height / 2} radius={Math.max(Math.abs(item.width), Math.abs(item.height)) / 2} stroke={item.stroke} fill={item.fill} strokeWidth={item.strokeWidth} />;
    if (item.type === 'triangle') return <RegularPolygon {...common} x={item.x + item.width / 2} y={item.y + item.height / 2} sides={3} radius={Math.max(Math.abs(item.width), Math.abs(item.height)) / 2} stroke={item.stroke} fill={item.fill} strokeWidth={item.strokeWidth} />;
    if (item.type === 'polygon') return <RegularPolygon {...common} x={item.x + item.width / 2} y={item.y + item.height / 2} sides={6} radius={Math.max(Math.abs(item.width), Math.abs(item.height)) / 2} stroke={item.stroke} fill={item.fill} strokeWidth={item.strokeWidth} />;
    if (item.type === 'line') return <Line {...common} points={[item.x, item.y, item.x + item.width, item.y + item.height]} stroke={item.stroke} strokeWidth={item.strokeWidth} />;
    if (item.type === 'arrow') return <Arrow {...common} points={[item.x, item.y, item.x + item.width, item.y + item.height]} stroke={item.stroke} fill={item.stroke} strokeWidth={item.strokeWidth} />;
    if (item.type === 'text') return <Text {...common} x={item.x} y={item.y} text={item.text} fontSize={item.fontSize} fontFamily={item.fontFamily} fill={item.stroke} width={420} />;
    if (item.type === 'formula') return <Text {...common} x={item.x} y={item.y} text={item.text} fontSize={item.fontSize} fontFamily="Times New Roman" fill={item.stroke} width={520} />;
    if (item.type === 'graph') {
      return (
        <Group {...common} x={item.x} y={item.y}>
          <Rect width={item.width} height={item.height} fill="#ffffff" stroke={item.stroke} cornerRadius={6} />
          <Line points={[0, item.height / 2, item.width, item.height / 2]} stroke="#94a3b8" />
          <Line points={[item.width / 2, 0, item.width / 2, item.height]} stroke="#94a3b8" />
          <Text x={12} y={12} text={item.text} fontSize={18} fill={item.stroke} />
        </Group>
      );
    }
    return null;
  }

  const draftElement = draft ? renderElement(draft) : null;

  if (!session?.token || !user) {
    return <LoginScreen onLogin={setSession} />;
  }

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <strong>{board.title}</strong>
          <span>{user.name} · {capabilities.label}</span>
        </div>
        <nav>
          <button onClick={undo} title="Undo" disabled={!canEdit}><Undo2 /></button>
          <button onClick={redo} title="Redo" disabled={!canEdit}><Redo2 /></button>
          <button onClick={() => setScale((value) => Math.max(0.35, value - 0.1))} title="Zoom out"><ZoomOut /></button>
          <button onClick={() => setScale((value) => Math.min(2.5, value + 0.1))} title="Zoom in"><ZoomIn /></button>
          <button onClick={() => exportImage('png')} title="Export PNG" disabled={!capabilities.canExport}><FileDown /></button>
          <button onClick={saveSnapshot} title="Cloud save" disabled={!capabilities.canManageBoard}><Save /></button>
          <button onClick={logout} title="Sign out">Exit</button>
        </nav>
      </header>

      <aside className="toolbar">
        {tools.map(([id, Icon, label]) => (
          <button key={id} className={tool === id ? 'active' : ''} onClick={() => (id === 'text' ? addText() : setTool(id))} title={label} disabled={!canEdit && id !== 'select'}>
            <Icon />
          </button>
        ))}
      </aside>

      <main className="canvasShell">
        <Stage
          ref={stageRef}
          width={window.innerWidth}
          height={window.innerHeight}
          scaleX={scale}
          scaleY={scale}
          x={stagePos.x}
          y={stagePos.y}
          draggable={tool === 'select'}
          onDragEnd={(event) => setStagePos({ x: event.target.x(), y: event.target.y() })}
          onMouseDown={beginDraw}
          onTouchStart={beginDraw}
          onMouseMove={moveDraw}
          onTouchMove={moveDraw}
          onMouseUp={endDraw}
          onTouchEnd={endDraw}
        >
          <Layer>
            <Rect x={-4000} y={-4000} width={8000} height={8000} fill={activePage.background} />
            {pageElements.map(renderElement)}
            {draftElement}
            {Object.entries(cursors).map(([id, cursor]) => (
              <Group key={id} x={cursor.x} y={cursor.y}>
                <Line points={[0, 0, 16, 26, 7, 23, 0, 38]} closed fill={cursor.user.color} />
                <Text x={12} y={20} text={cursor.user.name} fontSize={13} fill={cursor.user.color} />
              </Group>
            ))}
          </Layer>
        </Stage>
      </main>

      <section className="properties">
        <input type="color" value={stroke} onChange={(event) => setStroke(event.target.value)} title="Stroke color" disabled={!canEdit} />
        <input type="color" value={fill === 'transparent' ? '#ffffff' : fill} onChange={(event) => setFill(event.target.value)} title="Fill color" disabled={!canEdit} />
        <input type="range" min="1" max="30" value={strokeWidth} onChange={(event) => setStrokeWidth(Number(event.target.value))} title="Stroke width" disabled={!canEdit} />
        <input type="number" min="10" max="96" value={fontSize} onChange={(event) => setFontSize(Number(event.target.value))} title="Font size" disabled={!canEdit} />
      </section>

      <aside className="sidePanel">
        <div className="tabs">
          <button className={sidePanel === 'dashboard' ? 'active' : ''} onClick={() => setSidePanel('dashboard')}><ShieldCheck /> Dashboard</button>
          <button className={sidePanel === 'layers' ? 'active' : ''} onClick={() => setSidePanel('layers')}><Layers /> Layers</button>
          <button className={sidePanel === 'math' ? 'active' : ''} onClick={() => setSidePanel('math')}>∑ Math</button>
          <button className={sidePanel === 'graph' ? 'active' : ''} onClick={() => setSidePanel('graph')}>ƒ Graph</button>
          <button className={sidePanel === 'class' ? 'active' : ''} onClick={() => setSidePanel('class')}><Users /> Class</button>
          <button className={sidePanel === 'ai' ? 'active' : ''} onClick={() => setSidePanel('ai')}><Wand2 /> AI</button>
          {role === 'admin' && (
            <button className={sidePanel === 'admin' ? 'active' : ''} onClick={() => setSidePanel('admin')}><ShieldCheck /> Admin</button>
          )}
        </div>

        {sidePanel === 'dashboard' && <DashboardPanel authHeaders={authHeaders} />}

        {sidePanel === 'layers' && (
          <div className="panelBody">
            {board.layers.map((layer) => (
              <div className="layerRow" key={layer.id}>
                <button className={activeLayerId === layer.id ? 'active textButton' : 'textButton'} onClick={() => setActiveLayerId(layer.id)}>{layer.name}</button>
                <button onClick={() => toggleLayer(layer.id, 'visible')}>{layer.visible ? 'Show' : 'Hide'}</button>
                <button onClick={() => toggleLayer(layer.id, 'locked')} disabled={!capabilities.canManageBoard}>{layer.locked ? <Lock /> : <Unlock />}</button>
              </div>
            ))}
            <button className="wide" onClick={addPage} disabled={!capabilities.canManageBoard}>Add page / slide</button>
            <div className="pages">{board.pages.map((page) => <button key={page.id} className={page.id === board.activePageId ? 'active' : ''} onClick={() => commit({ ...board, activePageId: page.id })}>{page.title}</button>)}</div>
          </div>
        )}

        {sidePanel === 'math' && (
          <div className="panelBody">
            <math-field value={mathInput} onInput={(event) => setMathInput(event.target.value)} />
            <button className="wide" onClick={addFormula} disabled={!canEdit || !capabilities.canUseTeachingTools}>Place equation</button>
            <p className="hint">Fractions, integrals, derivatives, matrices, trigonometry, physics and chemistry notation are supported through MathLive/KaTeX metadata.</p>
          </div>
        )}

        {sidePanel === 'graph' && (
          <div className="panelBody">
            <input value={graphInput} onChange={(event) => setGraphInput(event.target.value)} placeholder="sin(x), x*x, Math.cos(x)" />
            <div id="jsxgraph-box" />
            <button className="wide" onClick={addGraph} disabled={!canEdit || !capabilities.canUseTeachingTools}>Add realtime graph card</button>
          </div>
        )}

        {sidePanel === 'class' && (
          <div className="panelBody">
            <div className="roleNotice">
              <strong>{capabilities.label}</strong>
              <span>{canEdit ? 'You can edit this board.' : 'You can view and participate without editing.'}</span>
            </div>
            <button className="wide" onClick={() => togglePermission('locked')} disabled={!capabilities.canManageBoard}>{board.permissions.locked ? 'Unlock whiteboard' : 'Lock whiteboard'}</button>
            <button className="wide" onClick={() => togglePermission('readOnly')} disabled={!capabilities.canManageBoard}>{board.permissions.readOnly ? 'Disable read only' : 'Enable read only'}</button>
            <button className="wide" onClick={() => togglePermission('studentsCanDraw')} disabled={!capabilities.canManageBoard}>{board.permissions.studentsCanDraw ? 'Disable student writing' : 'Enable student writing'}</button>
            <button className="wide" onClick={() => emitSocket('hand:raise', { boardId: BOARD_ID, user })}><Hand /> Raise hand</button>
            <button className="wide" onClick={() => setRecording((value) => !value)} disabled={!capabilities.canManageBoard}><Play /> {recording ? 'Stop recording' : 'Record session'}</button>
            <div className="chat">{chat.map((message) => <p key={message.id || message.at}><strong>{message.user?.name}</strong> {message.text}</p>)}</div>
          </div>
        )}

        {sidePanel === 'ai' && (
          <div className="panelBody">
            <button className="wide" onClick={() => addSpeechText('AI notes: summarize the lesson from the visible equations, diagrams, and text.') } disabled={!canEdit || !capabilities.canUseTeachingTools}><Sparkles /> Smart notes</button>
            <button className="wide" onClick={() => addGraph()} disabled={!canEdit || !capabilities.canUseTeachingTools}><Wand2 /> AI graph from equation</button>
            <button className="wide" onClick={startVoice} disabled={!capabilities.canUseTeachingTools}><Mic /> Voice command</button>
            <button className="wide" onClick={speakNotes}><Volume2 /> Narrate board</button>
            <button className="wide"><Image /> Import image / PDF / SVG</button>
            <p className="hint">{voiceText || 'Say commands like "draw a circle", "plot y = x^2", or "write Newton second law".'}</p>
          </div>
        )}

        {sidePanel === 'admin' && (
          <AdminPanel
            board={board}
            user={user}
            canManageUsers={capabilities.canManageUsers}
            canManageBoard={capabilities.canManageBoard}
            authHeaders={authHeaders}
            onResetBoard={resetBoard}
            onSaveBoard={saveSnapshot}
          />
        )}
      </aside>

      <div className="minimap">
        <span>{Math.round(scale * 100)}%</span>
        <span>{pageElements.length} elements</span>
        <span>{recording ? 'REC' : 'LIVE'}</span>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
