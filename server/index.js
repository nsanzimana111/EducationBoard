import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import mysql from 'mysql2/promise';
import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';

const PORT = Number(process.env.PORT || 4000);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173,http://localhost,http://127.0.0.1,http://127.0.0.1:5173';
const allowedOrigins = CLIENT_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean);
const corsOptions = {
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error(`Origin ${origin} is not allowed by CORS`));
  },
  methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
};

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: corsOptions,
  maxHttpBufferSize: 20 * 1024 * 1024
});

app.use(cors(corsOptions));
app.use(express.json({ limit: '25mb' }));

const boards = new Map();
const revokedTokens = new Set();
const activityLog = [];
let pool = null;
const JWT_SECRET = process.env.JWT_SECRET || 'edboard-local-development-secret-change-me';

const seededUsers = [
  { username: 'admin', password: 'Admin@123', fullName: 'System Admin', role: 'admin' },
  { username: 'teacher', password: 'Teacher@123', fullName: 'Demo Teacher', role: 'teacher' },
  { username: 'student', password: 'Student@123', fullName: 'Demo Student', role: 'student' }
];

const allowedRoles = new Set(['admin', 'teacher', 'student']);
const rolePermissions = {
  admin: new Set([
    'users.manage', 'users.view', 'academics.manage', 'timetable.manage', 'results.manage',
    'attendance.view', 'whiteboard.manage', 'whiteboard.draw', 'communications.broadcast',
    'system.manage', 'activity.view'
  ]),
  teacher: new Set([
    'classes.view', 'materials.manage', 'assignments.manage', 'attendance.manage',
    'whiteboard.manage', 'whiteboard.draw', 'communications.classroom', 'ai.teacher'
  ]),
  student: new Set([
    'learning.view', 'assignments.submit', 'results.own', 'attendance.own',
    'whiteboard.join', 'whiteboard.draw_when_allowed', 'communications.classroom', 'ai.student'
  ])
};

function writeActivity(actor, action, details = {}) {
  activityLog.unshift({
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: actor ? { id: actor.id, username: actor.username, role: actor.role } : null,
    action,
    details
  });
  activityLog.splice(200);
}

function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  const [salt, hash] = String(storedHash || '').split(':');
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

function base64Url(input) {
  return Buffer.from(input).toString('base64url');
}

function signJwt(payload, expiresInSeconds = 8 * 60 * 60) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const body = { ...payload, iat: now, exp: now + expiresInSeconds, jti: randomUUID() };
  const unsigned = `${base64Url(JSON.stringify(header))}.${base64Url(JSON.stringify(body))}`;
  const signature = createHmac('sha256', JWT_SECRET).update(unsigned).digest('base64url');
  return `${unsigned}.${signature}`;
}

function verifyJwt(token) {
  const [header, payload, signature] = String(token || '').split('.');
  if (!header || !payload || !signature || revokedTokens.has(token)) return null;
  const expected = createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (signatureBuffer.length !== expectedBuffer.length || !timingSafeEqual(signatureBuffer, expectedBuffer)) return null;
  try {
    const body = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!body.exp || body.exp < Math.floor(Date.now() / 1000)) return null;
    return body;
  } catch {
    return null;
  }
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    name: user.full_name,
    role: user.role,
    color: user.color
  };
}

async function ensureAuthSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(80) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      full_name VARCHAR(160) NOT NULL,
      role ENUM('admin','teacher','student') NOT NULL DEFAULT 'student',
      color VARCHAR(32) NOT NULL DEFAULT '#0f766e',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      last_login_at TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_users_role (role)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS whiteboards (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      uuid CHAR(36) NOT NULL UNIQUE,
      classroom_id BIGINT UNSIGNED NOT NULL,
      title VARCHAR(255) NOT NULL,
      created_by BIGINT UNSIGNED NOT NULL,
      status ENUM('active','archived','locked') NOT NULL DEFAULT 'active',
      settings JSON NULL,
      current_snapshot JSON NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_whiteboards_classroom (classroom_id),
      INDEX idx_whiteboards_creator (created_by)
    )
  `);

  const colors = {
    admin: '#c2410c',
    teacher: '#0f766e',
    student: '#2563eb'
  };

  await pool.query("DELETE FROM users WHERE username IN ('assistant', 'viewer') OR role NOT IN ('admin', 'teacher', 'student')");
  await pool.query("ALTER TABLE users MODIFY role ENUM('admin','teacher','student') NOT NULL DEFAULT 'student'");

  for (const user of seededUsers) {
    await pool.query(
      `INSERT INTO users (username, password_hash, full_name, role, color, is_active)
       VALUES (?, ?, ?, ?, ?, TRUE)
       ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash),
       full_name = VALUES(full_name), role = VALUES(role), color = VALUES(color), is_active = TRUE`,
      [user.username, hashPassword(user.password), user.fullName, user.role, colors[user.username] || '#0f766e']
    );
  }
}

async function connectDb() {
  try {
    pool = mysql.createPool({
      host: process.env.DB_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'education_board',
      waitForConnections: true,
      connectionLimit: 10
    });
    await pool.query('SELECT 1');
    await ensureAuthSchema();
    console.log('MySQL persistence enabled');
  } catch (error) {
    pool = null;
    console.warn('MySQL unavailable; realtime whiteboards will use memory only.');
  }
}

async function authenticateToken(token) {
  const payload = verifyJwt(token);
  if (!payload?.sub) return null;
  const [rows] = await pool.query(
    'SELECT id, username, full_name, role, color, is_active FROM users WHERE id = ? AND is_active = TRUE LIMIT 1',
    [payload.sub]
  );
  if (!rows.length || !allowedRoles.has(rows[0].role)) return null;
  return publicUser(rows[0]);
}

async function requireAuth(req, res, next) {
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  const user = await authenticateToken(token);
  if (!user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ error: 'Admin role required' });
    return;
  }
  next();
}

function requireRoles(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user?.role)) {
      res.status(403).json({ error: 'Insufficient role access' });
      return;
    }
    next();
  };
}

function requirePermission(permission) {
  return (req, res, next) => {
    if (!rolePermissions[req.user?.role]?.has(permission)) {
      res.status(403).json({ error: 'Permission denied' });
      return;
    }
    next();
  };
}

function defaultBoard(boardId = 'classroom-demo') {
  return {
    id: boardId,
    classroomId: 'demo-classroom',
    title: 'Advanced Classroom Whiteboard',
    activePageId: 'page-1',
    permissions: {
      locked: false,
      readOnly: false,
      studentsCanDraw: true,
      studentsCanUpload: true
    },
    pages: [{ id: 'page-1', title: 'Page 1', background: '#f8fafc' }],
    layers: [
      { id: 'layer-teacher', name: 'Teacher Layer', visible: true, locked: false },
      { id: 'layer-students', name: 'Students Layer', visible: true, locked: false },
      { id: 'layer-math', name: 'Math & Science', visible: true, locked: false }
    ],
    elements: [],
    history: [],
    recordings: [],
    updatedAt: new Date().toISOString()
  };
}

async function loadBoard(boardId) {
  if (boards.has(boardId)) return boards.get(boardId);

  if (pool) {
    const [rows] = await pool.query('SELECT current_snapshot FROM whiteboards WHERE uuid = ? LIMIT 1', [boardId]);
    if (rows.length && rows[0].current_snapshot) {
      const snapshot = typeof rows[0].current_snapshot === 'string'
        ? JSON.parse(rows[0].current_snapshot)
        : rows[0].current_snapshot;
      boards.set(boardId, snapshot);
      return snapshot;
    }
  }

  const board = defaultBoard(boardId);
  boards.set(boardId, board);
  await persistBoard(board);
  return board;
}

async function persistBoard(board) {
  board.updatedAt = new Date().toISOString();
  if (!pool) return;
  await pool.query(
    `INSERT INTO whiteboards (uuid, classroom_id, title, created_by, settings, current_snapshot)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE title = VALUES(title), settings = VALUES(settings),
     current_snapshot = VALUES(current_snapshot), updated_at = CURRENT_TIMESTAMP`,
    [
      board.id,
      Number(board.classroomId) || 0,
      board.title,
      0,
      JSON.stringify({ permissions: board.permissions }),
      JSON.stringify(board)
    ]
  );
}

function recordHistory(board, event) {
  const entry = {
    id: randomUUID(),
    at: new Date().toISOString(),
    actor: event.user?.id || event.user?.name || 'anonymous',
    action: event.type,
    payload: event.payload
  };
  board.history = [...board.history.slice(-199), entry];
}

function canCollaborateOnBoard(user, board) {
  if (['admin', 'teacher'].includes(user.role)) return true;
  return user.role === 'student' && !board.permissions.locked && !board.permissions.readOnly && board.permissions.studentsCanDraw;
}

function preservesTeacherContent(currentBoard, nextBoard) {
  const protectedElements = currentBoard.elements.filter((item) => ['admin', 'teacher'].includes(item.author?.role));
  return protectedElements.every((item) => {
    const next = nextBoard.elements.find((candidate) => candidate.id === item.id);
    return next && JSON.stringify(next) === JSON.stringify(item);
  });
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, database: Boolean(pool), sockets: io.engine.clientsCount });
});

app.post('/api/auth/login', async (req, res) => {
  if (!pool) {
    res.status(503).json({ error: 'Database is required for login. Start MySQL and import the schema.' });
    return;
  }

  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const [rows] = await pool.query(
    'SELECT id, username, password_hash, full_name, role, color, is_active FROM users WHERE username = ? LIMIT 1',
    [username]
  );

  const account = rows[0];
  if (!account || !account.is_active || !verifyPassword(password, account.password_hash)) {
    res.status(401).json({ error: 'Invalid username or password' });
    return;
  }

  await pool.query('UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?', [account.id]);
  const user = publicUser(account);
  const token = signJwt({ sub: user.id, username: user.username, role: user.role });
  writeActivity(user, 'auth.login');
  res.json({ token, user });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  revokedTokens.add(token);
  writeActivity(req.user, 'auth.logout');
  res.json({ ok: true });
});

app.get('/api/users', requireAuth, requirePermission('users.view'), async (req, res) => {
  const [rows] = await pool.query(
    'SELECT id, username, full_name, role, color, is_active, last_login_at, created_at FROM users ORDER BY FIELD(role, "admin", "teacher", "student"), username'
  );
  res.json({
    users: rows.map((row) => ({
      ...publicUser(row),
      isActive: Boolean(row.is_active),
      lastLoginAt: row.last_login_at,
      createdAt: row.created_at
    }))
  });
});

app.post('/api/users', requireAuth, requirePermission('users.manage'), async (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const fullName = String(req.body?.name || '').trim();
  const password = String(req.body?.password || '');
  const role = String(req.body?.role || 'student');
  const color = String(req.body?.color || '#0f766e');

  if (!/^[a-z0-9._-]{3,80}$/.test(username)) {
    res.status(400).json({ error: 'Username must be 3-80 letters, numbers, dots, dashes, or underscores' });
    return;
  }
  if (!fullName || password.length < 6 || !allowedRoles.has(role)) {
    res.status(400).json({ error: 'Name, 6+ character password, and valid role are required' });
    return;
  }

  try {
    const [result] = await pool.query(
      'INSERT INTO users (username, password_hash, full_name, role, color, is_active) VALUES (?, ?, ?, ?, ?, TRUE)',
      [username, hashPassword(password), fullName, role, color]
    );
    writeActivity(req.user, 'users.create', { username, role });
    res.status(201).json({ user: { id: result.insertId, username, name: fullName, role, color, isActive: true } });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      res.status(409).json({ error: 'Username already exists' });
      return;
    }
    throw error;
  }
});

app.patch('/api/users/:id', requireAuth, requirePermission('users.manage'), async (req, res) => {
  const userId = Number(req.params.id);
  const fields = [];
  const values = [];

  if (req.body?.name !== undefined) {
    fields.push('full_name = ?');
    values.push(String(req.body.name).trim());
  }
  if (req.body?.role !== undefined) {
    const role = String(req.body.role);
    if (!allowedRoles.has(role)) {
      res.status(400).json({ error: 'Invalid role' });
      return;
    }
    fields.push('role = ?');
    values.push(role);
  }
  if (req.body?.color !== undefined) {
    fields.push('color = ?');
    values.push(String(req.body.color));
  }
  if (req.body?.isActive !== undefined) {
    fields.push('is_active = ?');
    values.push(Boolean(req.body.isActive));
  }
  if (req.body?.password) {
    const password = String(req.body.password);
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters' });
      return;
    }
    fields.push('password_hash = ?');
    values.push(hashPassword(password));
  }

  if (!fields.length) {
    res.status(400).json({ error: 'No user changes supplied' });
    return;
  }
  if (userId === req.user.id && req.body?.isActive === false) {
    res.status(400).json({ error: 'You cannot disable your own account' });
    return;
  }

  values.push(userId);
  await pool.query(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, values);
  writeActivity(req.user, 'users.update', { userId, fields });
  const [rows] = await pool.query(
    'SELECT id, username, full_name, role, color, is_active, last_login_at, created_at FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  if (!rows.length) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  const updated = rows[0];
  res.json({
    user: {
      ...publicUser(updated),
      isActive: Boolean(updated.is_active),
      lastLoginAt: updated.last_login_at,
      createdAt: updated.created_at
    }
  });
});

app.delete('/api/users/:id', requireAuth, requirePermission('users.manage'), async (req, res) => {
  const userId = Number(req.params.id);
  if (userId === req.user.id) {
    res.status(400).json({ error: 'You cannot delete your own account' });
    return;
  }
  const [result] = await pool.query('DELETE FROM users WHERE id = ?', [userId]);
  if (!result.affectedRows) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  writeActivity(req.user, 'users.delete', { userId });
  res.json({ ok: true });
});

app.get('/api/dashboard', requireAuth, async (req, res) => {
  const dashboards = {
    admin: {
      title: 'Admin Dashboard',
      quickActions: ['Create users', 'Manage academics', 'Publish results', 'Broadcast announcement', 'Backup database'],
      menu: ['Users', 'Departments', 'Classes', 'Subjects', 'Timetable', 'Results', 'Attendance', 'Whiteboards', 'Notifications', 'System Logs']
    },
    teacher: {
      title: 'Teacher Dashboard',
      quickActions: ['Start live class', 'Upload materials', 'Create assignment', 'Mark attendance', 'Open whiteboard'],
      menu: ['Assigned Classes', 'Students', 'Materials', 'Assignments', 'Exams', 'Attendance', 'Whiteboard', 'Class Chat', 'AI Tools']
    },
    student: {
      title: 'Student Dashboard',
      quickActions: ['Join live class', 'View courses', 'Submit assignment', 'Check results', 'Open study assistant'],
      menu: ['Courses', 'Timetable', 'Notes', 'Videos', 'Assignments', 'Quizzes', 'Results', 'Attendance', 'Whiteboard', 'Messages']
    }
  };
  res.json({
    dashboard: dashboards[req.user.role],
    permissions: [...(rolePermissions[req.user.role] || [])],
    recentActivity: activityLog.filter((entry) => req.user.role === 'admin' || entry.actor?.id === req.user.id).slice(0, 12)
  });
});

app.get('/api/admin/summary', requireAuth, requireRoles('admin'), async (req, res) => {

  const [userRows] = await pool.query('SELECT role, COUNT(*) count FROM users GROUP BY role');
  const [boardRows] = await pool.query(
    'SELECT uuid, title, status, updated_at FROM whiteboards ORDER BY updated_at DESC LIMIT 20'
  );

  res.json({
    sockets: io.engine.clientsCount,
    activeBoards: boards.size,
    usersByRole: userRows.reduce((totals, row) => ({ ...totals, [row.role]: Number(row.count) }), {}),
    boards: boardRows.map((row) => ({
      id: row.uuid,
      title: row.title,
      status: row.status,
      updatedAt: row.updated_at
    })),
    activity: activityLog.slice(0, 20)
  });
});

app.get('/api/whiteboards/:id', requireAuth, async (req, res) => {
  const board = await loadBoard(req.params.id);
  res.json(board);
});

app.post('/api/whiteboards/:id/snapshot', requireAuth, async (req, res) => {
  const board = { ...req.body, id: req.params.id };
  boards.set(req.params.id, board);
  await persistBoard(board);
  io.to(req.params.id).emit('board:snapshot', board);
  res.json({ ok: true, updatedAt: board.updatedAt });
});

app.post('/api/whiteboards/:id/reset', requireAuth, async (req, res) => {
  if (!['admin', 'teacher'].includes(req.user.role)) {
    res.status(403).json({ error: 'Only admins and teachers can reset boards' });
    return;
  }
  const board = defaultBoard(req.params.id);
  boards.set(req.params.id, board);
  await persistBoard(board);
  io.to(req.params.id).emit('board:snapshot', board);
  res.json({ ok: true, board });
});

io.use(async (socket, next) => {
  const user = await authenticateToken(socket.handshake.auth?.token);
  if (!user) return next(new Error('Authentication required'));
  socket.data.authUser = user;
  return next();
});

io.on('connection', (socket) => {
  socket.on('board:join', async ({ boardId }) => {
    const board = await loadBoard(boardId);
    const user = socket.data.authUser;
    socket.data.boardId = boardId;
    socket.data.user = user;
    socket.join(boardId);
    socket.emit('board:snapshot', board);
    socket.to(boardId).emit('presence:joined', { socketId: socket.id, user });
  });

  socket.on('board:event', async (event) => {
    event = { ...event, user: socket.data.authUser };
    const boardId = socket.data.boardId || event.boardId;
    if (!boardId) return;
    const board = await loadBoard(boardId);

    if (event.type === 'board:replace') {
      const next = { ...event.payload, id: boardId };
      if (!canCollaborateOnBoard(event.user, board)) {
        socket.emit('board:error', { error: 'You do not have whiteboard editing permission' });
        return;
      }
      if (event.user.role === 'student' && !preservesTeacherContent(board, next)) {
        socket.emit('board:error', { error: 'Students cannot change or remove teacher content' });
        return;
      }
      boards.set(boardId, next);
      recordHistory(next, event);
      await persistBoard(next);
      socket.to(boardId).emit('board:event', event);
      writeActivity(event.user, 'whiteboard.update', { boardId });
      return;
    }

    if (event.type === 'permission:update') {
      if (!['admin', 'teacher'].includes(event.user.role)) {
        socket.emit('board:error', { error: 'Only admins and teachers can manage whiteboard permissions' });
        return;
      }
      board.permissions = { ...board.permissions, ...event.payload };
    }

    recordHistory(board, event);
    await persistBoard(board);
    socket.to(boardId).emit('board:event', event);
  });

  socket.on('cursor:move', (payload) => {
    const boardId = socket.data.boardId || payload.boardId;
    if (boardId) socket.to(boardId).emit('cursor:move', { ...payload, user: socket.data.authUser, socketId: socket.id });
  });

  socket.on('chat:message', (message) => {
    const boardId = socket.data.boardId || message.boardId;
    if (boardId) io.to(boardId).emit('chat:message', { ...message, user: socket.data.authUser, id: randomUUID(), at: new Date().toISOString() });
  });

  socket.on('hand:raise', (payload) => {
    const boardId = socket.data.boardId || payload.boardId;
    if (boardId) io.to(boardId).emit('hand:raise', { ...payload, user: socket.data.authUser, socketId: socket.id, at: new Date().toISOString() });
  });

  socket.on('disconnect', () => {
    const boardId = socket.data.boardId;
    if (boardId) socket.to(boardId).emit('presence:left', { socketId: socket.id, user: socket.data.user });
  });
});

await connectDb();
httpServer.listen(PORT, () => {
  console.log(`Whiteboard realtime server running on http://localhost:${PORT}`);
});
