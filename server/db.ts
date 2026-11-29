import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = process.env.BIEGATAK_DATA_DIR
  ? path.resolve(process.env.BIEGATAK_DATA_DIR)
  : path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'biegatak.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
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

// Idempotent column migration for Antigravity CLI conversation continuity
{
  const cols = db.prepare('PRAGMA table_info(coach_threads)').all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'agy_conversation_id')) {
    db.exec('ALTER TABLE coach_threads ADD COLUMN agy_conversation_id TEXT');
  }
}

export function getConfig(key: string): string | null {
  const row = db.prepare('SELECT value FROM config WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : null;
}

export function setConfig(key: string, value: string): void {
  db.prepare(
    'INSERT INTO config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

export function deleteConfig(key: string): void {
  db.prepare('DELETE FROM config WHERE key = ?').run(key);
}
