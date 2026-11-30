import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { decryptSecret, encryptSecret } from './crypto.js';

export const DATA_DIR = process.env.BIEGATAK_DATA_DIR
  ? path.resolve(process.env.BIEGATAK_DATA_DIR)
  : path.resolve(process.cwd(), 'data');

export const USERS_DIR = path.join(DATA_DIR, 'users');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(USERS_DIR)) {
  fs.mkdirSync(USERS_DIR, { recursive: true });
}

export interface TenantContext {
  userId: string;
  email: string;
  displayName: string;
  role: 'admin' | 'user';
  status: 'approved';
  isAdmin: boolean;
  allowSharedAiKeys: boolean;
  dbFile: string; // 'biegatak.db' or 'users/<uuid>.db'
  authMethod: 'session' | 'api_token' | 'local_dev';
  sessionId?: string;
}

const tenantStorage = new AsyncLocalStorage<TenantContext>();

export function runWithTenantContext<T>(ctx: TenantContext, fn: () => T): T {
  return tenantStorage.run(ctx, fn);
}

export function getTenantContext(): TenantContext | undefined {
  return tenantStorage.getStore();
}

export function isAdminContext(): boolean {
  const ctx = tenantStorage.getStore();
  return !ctx || ctx.isAdmin;
}

export function canUseSharedAiKeys(): boolean {
  const ctx = tenantStorage.getStore();
  return !ctx || ctx.isAdmin || ctx.allowSharedAiKeys;
}

function initTenantSchema(conn: DatabaseSync): void {
  conn.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activities (
      id TEXT PRIMARY KEY,
      start_date_local TEXT NOT NULL,
      type TEXT NOT NULL,
      name TEXT NOT NULL,
      distance REAL,
      moving_time REAL,
      elapsed_time REAL,
      total_elevation_gain REAL,
      average_speed REAL,
      gap REAL,
      average_heartrate REAL,
      max_heartrate REAL,
      average_cadence REAL,
      average_stride REAL,
      icu_training_load REAL,
      icu_ctl REAL,
      icu_atl REAL,
      compliance REAL,
      paired_event_id INTEGER,
      has_gps INTEGER DEFAULT 0,
      summary_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_activities_date ON activities(start_date_local DESC);
    CREATE INDEX IF NOT EXISTS idx_activities_type ON activities(type);

    CREATE TABLE IF NOT EXISTS activity_details (
      activity_id TEXT PRIMARY KEY,
      detail_json TEXT NOT NULL,
      streams_json TEXT NOT NULL,
      map_json TEXT,
      fetched_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS route_polylines (
      activity_id TEXT PRIMARY KEY,
      start_date_local TEXT NOT NULL,
      type TEXT NOT NULL,
      name TEXT NOT NULL,
      distance REAL,
      moving_time REAL,
      average_speed REAL,
      average_heartrate REAL,
      total_elevation_gain REAL,
      coords_json TEXT NOT NULL,
      bounds_json TEXT
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY,
      start_date_local TEXT NOT NULL,
      category TEXT NOT NULL,
      type TEXT,
      name TEXT,
      paired_activity_id TEXT,
      event_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_events_date ON events(start_date_local DESC);

    CREATE TABLE IF NOT EXISTS wellness (
      id TEXT PRIMARY KEY,
      ctl REAL,
      atl REAL,
      ramp_rate REAL,
      resting_hr REAL,
      hrv REAL,
      sleep_secs REAL,
      sleep_score REAL,
      weight REAL,
      wellness_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS coach_threads (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'chat',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS coach_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      thread_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      tool_trace_json TEXT,
      action_ids_json TEXT,
      model TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (thread_id) REFERENCES coach_threads(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_coach_messages_thread ON coach_messages(thread_id, id ASC);

    CREATE TABLE IF NOT EXISTS coach_actions (
      id TEXT PRIMARY KEY,
      thread_id TEXT,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      rationale TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      warnings_json TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      result_json TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_coach_actions_status ON coach_actions(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS coach_memory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      fact TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'seed',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS weather_cache (
      cache_key TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );
  `);

  const cols = conn.prepare('PRAGMA table_info(coach_threads)').all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'agy_conversation_id')) {
    conn.exec('ALTER TABLE coach_threads ADD COLUMN agy_conversation_id TEXT');
  }
}

export const authDb = new DatabaseSync(path.join(DATA_DIR, 'auth.db'));
authDb.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    status TEXT NOT NULL DEFAULT 'pending',
    allow_shared_ai_keys INTEGER NOT NULL DEFAULT 0,
    db_file TEXT NOT NULL,
    created_at TEXT NOT NULL,
    approved_at TEXT,
    last_login_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_used_at TEXT NOT NULL,
    user_agent TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

  CREATE TABLE IF NOT EXISTS password_resets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    code_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);
`);

const MAX_TENANT_POOL = 16;
const tenantPool = new Map<string, DatabaseSync>();

function resolveSafeTenantDbPath(dbFile: string): string {
  if (dbFile === 'biegatak.db') {
    return path.join(DATA_DIR, 'biegatak.db');
  }
  if (!dbFile.startsWith('users/') || !dbFile.endsWith('.db')) {
    throw new Error(`Invalid tenant database path: ${dbFile}`);
  }
  const resolved = path.resolve(DATA_DIR, dbFile);
  if (!resolved.startsWith(USERS_DIR + path.sep)) {
    throw new Error(`Unsafe tenant database path: ${dbFile}`);
  }
  return resolved;
}

export function getTenantDb(explicitDbFile?: string): DatabaseSync {
  const dbFile = explicitDbFile || tenantStorage.getStore()?.dbFile || 'biegatak.db';
  const existing = tenantPool.get(dbFile);
  if (existing) {
    // Refresh LRU order
    tenantPool.delete(dbFile);
    tenantPool.set(dbFile, existing);
    return existing;
  }

  const fullPath = resolveSafeTenantDbPath(dbFile);
  const parentDir = path.dirname(fullPath);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }

  const conn = new DatabaseSync(fullPath);
  initTenantSchema(conn);
  tenantPool.set(dbFile, conn);

  while (tenantPool.size > MAX_TENANT_POOL) {
    let evictedKey: string | null = null;
    for (const k of tenantPool.keys()) {
      if (k !== 'biegatak.db' && k !== dbFile) {
        evictedKey = k;
        break;
      }
    }
    if (!evictedKey) break;
    const evictedConn = tenantPool.get(evictedKey);
    tenantPool.delete(evictedKey);
    try {
      evictedConn?.close();
    } catch {
      // ignore close errors during eviction
    }
  }

  return conn;
}

export function closeTenantDb(dbFile: string): void {
  const conn = tenantPool.get(dbFile);
  if (conn) {
    tenantPool.delete(dbFile);
    try {
      conn.close();
    } catch {
      // ignore
    }
  }
}

export function deleteUserDbFile(dbFile: string): void {
  if (!dbFile.startsWith('users/') || dbFile === 'biegatak.db') {
    throw new Error('Refusing to delete non-user database file');
  }
  const fullPath = resolveSafeTenantDbPath(dbFile);
  closeTenantDb(dbFile);
  for (const suffix of ['', '-wal', '-shm']) {
    const target = `${fullPath}${suffix}`;
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  }
}

export function closeAllDatabases(): void {
  for (const [k, conn] of tenantPool.entries()) {
    try {
      conn.close();
    } catch {
      // ignore
    }
    tenantPool.delete(k);
  }
  try {
    authDb.close();
  } catch {
    // ignore
  }
}

// Initialize default admin database on startup
getTenantDb('biegatak.db');

export const db: DatabaseSync = new Proxy({} as DatabaseSync, {
  get(_target, prop) {
    const target = getTenantDb();
    const value = Reflect.get(target, prop, target);
    return typeof value === 'function' ? value.bind(target) : value;
  },
});

const SECRET_CONFIG_KEYS = new Set(['api_key', 'gemini_api_key', 'deepseek_api_key']);

export function getConfig(key: string): string | null {
  const row = db.prepare('SELECT value FROM config WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  if (!row) return null;
  if (SECRET_CONFIG_KEYS.has(key)) {
    try {
      return decryptSecret(row.value);
    } catch {
      return null;
    }
  }
  return row.value;
}

export function setConfig(key: string, value: string): void {
  const stored = SECRET_CONFIG_KEYS.has(key) && value ? encryptSecret(value) : value;
  db.prepare(
    'INSERT INTO config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, stored);
}

export function deleteConfig(key: string): void {
  db.prepare('DELETE FROM config WHERE key = ?').run(key);
}
