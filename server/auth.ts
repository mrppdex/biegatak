import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { authDb, deleteUserDbFile, type TenantContext } from './db.js';
import {
  generateOpaqueToken,
  generateResetCode,
  hashPassword,
  sha256Hex,
  timingSafeTokenMatch,
  verifyPassword,
} from './crypto.js';

export const SESSION_TTL_DAYS = 30;
export const RESET_CODE_TTL_HOURS = 24;
export const MAX_PENDING_USERS = 25;

export type UserRole = 'admin' | 'user';
export type UserStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  allowSharedAiKeys: boolean;
  createdAt: string;
  approvedAt: string | null;
  lastLoginAt: string | null;
}

export class AuthError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface RawUserRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  role: UserRole;
  status: UserStatus;
  allow_shared_ai_keys: number;
  db_file: string;
  created_at: string;
  approved_at: string | null;
  last_login_at: string | null;
}

function toPublicUser(row: RawUserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    allowSharedAiKeys: row.allow_shared_ai_keys === 1,
    createdAt: row.created_at,
    approvedAt: row.approved_at,
    lastLoginAt: row.last_login_at,
  };
}

function normalizeEmail(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

function validateEmail(email: string): void {
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AuthError(400, 'INVALID_EMAIL', 'Enter a valid email address.');
  }
}

function validatePassword(password: unknown): string {
  if (typeof password !== 'string' || password.length < 8) {
    throw new AuthError(400, 'INVALID_PASSWORD', 'Password must be at least 8 characters.');
  }
  if (password.length > 256) {
    throw new AuthError(400, 'INVALID_PASSWORD', 'Password is too long.');
  }
  return password;
}

function validateDisplayName(raw: unknown, fallbackEmail?: string): string {
  const cleaned = typeof raw === 'string' ? raw.trim() : '';
  if (cleaned.length >= 2 && cleaned.length <= 80) return cleaned;
  if (fallbackEmail) {
    const localPart = fallbackEmail.split('@')[0]?.trim();
    if (localPart && localPart.length >= 2) return localPart.slice(0, 80);
  }
  throw new AuthError(400, 'INVALID_NAME', 'Display name must be at least 2 characters.');
}

function createSessionForUser(userId: string, userAgent?: string): { token: string; sessionId: string } {
  const token = generateOpaqueToken(32);
  const tokenHash = sha256Hex(token);
  const sessionId = crypto.randomUUID();
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  authDb
    .prepare(
      `INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, last_used_at, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      sessionId,
      userId,
      tokenHash,
      now.toISOString(),
      expires.toISOString(),
      now.toISOString(),
      userAgent ? userAgent.slice(0, 200) : null
    );
  return { token, sessionId };
}

export function createRateLimiter(opts: { windowMs: number; max: number }) {
  const buckets = new Map<string, number[]>();
  let lastPrune = Date.now();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const cutoff = now - opts.windowMs;
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';

    if (now - lastPrune > opts.windowMs) {
      for (const [k, timestamps] of buckets.entries()) {
        const active = timestamps.filter((t) => t > cutoff);
        if (active.length === 0) buckets.delete(k);
        else buckets.set(k, active);
      }
      lastPrune = now;
    }

    const recent = (buckets.get(ip) || []).filter((t) => t > cutoff);
    if (recent.length >= opts.max) {
      res.status(429).json({
        error: 'Too many requests. Please wait a few minutes and try again.',
        code: 'RATE_LIMITED',
      });
      return;
    }
    recent.push(now);
    buckets.set(ip, recent);
    next();
  };
}

export function hasAdminUser(): boolean {
  const row = authDb
    .prepare("SELECT 1 as ok FROM users WHERE role = 'admin' LIMIT 1")
    .get() as { ok: number } | undefined;
  return Boolean(row);
}

export function hasAnyUsers(): boolean {
  const row = authDb.prepare('SELECT 1 as ok FROM users LIMIT 1').get() as
    | { ok: number }
    | undefined;
  return Boolean(row);
}

export function seedAdminFromEnv(): void {
  if (hasAdminUser()) return;
  const email = normalizeEmail(process.env.BIEGATAK_ADMIN_EMAIL || '');
  const password = process.env.BIEGATAK_ADMIN_PASSWORD || '';
  if (!email || !password) return;

  validateEmail(email);
  validatePassword(password);
  const displayName = validateDisplayName(process.env.BIEGATAK_ADMIN_NAME || 'Admin', email);
  const now = new Date().toISOString();
  authDb
    .prepare(
      `INSERT INTO users (
         id, email, display_name, password_hash, role, status, allow_shared_ai_keys,
         db_file, created_at, approved_at
       ) VALUES (?, ?, ?, ?, 'admin', 'approved', 1, 'biegatak.db', ?, ?)`
    )
    .run(crypto.randomUUID(), email, displayName, hashPassword(password), now, now);
}

export function setupInitialAdmin(input: {
  setupToken?: string;
  email: string;
  displayName?: string;
  password: string;
  apiToken: string;
  userAgent?: string;
}): { token: string; user: PublicUser } {
  if (hasAdminUser()) {
    throw new AuthError(409, 'ADMIN_EXISTS', 'Admin account is already configured.');
  }
  if (input.apiToken) {
    const provided = (input.setupToken || '').trim();
    if (!provided || !timingSafeTokenMatch(provided, input.apiToken)) {
      throw new AuthError(401, 'INVALID_SETUP_TOKEN', 'Invalid setup token (must match BIEGATAK_API_TOKEN).');
    }
  }

  const email = normalizeEmail(input.email);
  validateEmail(email);
  const password = validatePassword(input.password);
  const displayName = validateDisplayName(input.displayName, email);

  const existing = authDb
    .prepare('SELECT id FROM users WHERE email = ?')
    .get(email) as { id: string } | undefined;
  if (existing) {
    throw new AuthError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  authDb
    .prepare(
      `INSERT INTO users (
         id, email, display_name, password_hash, role, status, allow_shared_ai_keys,
         db_file, created_at, approved_at, last_login_at
       ) VALUES (?, ?, ?, ?, 'admin', 'approved', 1, 'biegatak.db', ?, ?, ?)`
    )
    .run(id, email, displayName, hashPassword(password), now, now, now);

  const row = authDb.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as RawUserRow;
  const { token } = createSessionForUser(id, input.userAgent);
  return { token, user: toPublicUser(row) };
}

export function registerUser(input: {
  email: string;
  displayName: string;
  password: string;
}): { user: PublicUser } {
  const email = normalizeEmail(input.email);
  validateEmail(email);
  const password = validatePassword(input.password);
  const displayName = validateDisplayName(input.displayName, email);

  const pendingCount = (
    authDb.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'pending'").get() as { c: number }
  ).c;
  if (pendingCount >= MAX_PENDING_USERS) {
    throw new AuthError(
      429,
      'PENDING_QUEUE_FULL',
      'Registration queue is temporarily full. Ask the administrator to review pending accounts.'
    );
  }

  const existing = authDb
    .prepare('SELECT id FROM users WHERE email = ?')
    .get(email) as { id: string } | undefined;
  if (existing) {
    throw new AuthError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const dbFile = `users/${id}.db`;
  authDb
    .prepare(
      `INSERT INTO users (
         id, email, display_name, password_hash, role, status, allow_shared_ai_keys,
         db_file, created_at
       ) VALUES (?, ?, ?, ?, 'user', 'pending', 0, ?, ?)`
    )
    .run(id, email, displayName, hashPassword(password), dbFile, now);

  const row = authDb.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as RawUserRow;
  return { user: toPublicUser(row) };
}

export function loginUser(input: {
  email: string;
  password: string;
  userAgent?: string;
}): { token: string; user: PublicUser } {
  const email = normalizeEmail(input.email);
  if (!email || typeof input.password !== 'string' || !input.password) {
    throw new AuthError(400, 'INVALID_CREDENTIALS', 'Email and password are required.');
  }

  const row = authDb.prepare('SELECT * FROM users WHERE email = ?').get(email) as
    | RawUserRow
    | undefined;
  if (!row || !verifyPassword(input.password, row.password_hash)) {
    throw new AuthError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  if (row.status === 'pending') {
    throw new AuthError(
      403,
      'PENDING_APPROVAL',
      'Your account is pending admin approval. Try again once approved.'
    );
  }
  if (row.status === 'rejected' || row.status === 'suspended') {
    throw new AuthError(
      403,
      'ACCOUNT_DISABLED',
      'Your account does not have active access. Contact the administrator.'
    );
  }

  const now = new Date().toISOString();
  authDb.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, row.id);
  row.last_login_at = now;

  const { token } = createSessionForUser(row.id, input.userAgent);
  return { token, user: toPublicUser(row) };
}

export function redeemPasswordReset(input: {
  email: string;
  code: string;
  newPassword: string;
}): void {
  const email = normalizeEmail(input.email);
  validateEmail(email);
  const newPassword = validatePassword(input.newPassword);
  const normalizedCode = typeof input.code === 'string' ? input.code.trim().toUpperCase() : '';
  if (!normalizedCode) {
    throw new AuthError(400, 'INVALID_RESET_CODE', 'Reset code is required.');
  }

  const user = authDb.prepare('SELECT * FROM users WHERE email = ?').get(email) as
    | RawUserRow
    | undefined;
  if (!user) {
    throw new AuthError(400, 'INVALID_RESET_CODE', 'Invalid email or reset code.');
  }

  const nowIso = new Date().toISOString();
  const codeHash = sha256Hex(normalizedCode);
  const resetRow = authDb
    .prepare(
      `SELECT id FROM password_resets
       WHERE user_id = ? AND code_hash = ? AND used_at IS NULL AND expires_at > ?`
    )
    .get(user.id, codeHash, nowIso) as { id: string } | undefined;

  if (!resetRow) {
    throw new AuthError(400, 'INVALID_RESET_CODE', 'Invalid or expired reset code.');
  }

  authDb.exec('BEGIN');
  try {
    authDb
      .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .run(hashPassword(newPassword), user.id);
    authDb
      .prepare('UPDATE password_resets SET used_at = ? WHERE id = ?')
      .run(nowIso, resetRow.id);
    authDb.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    authDb.exec('COMMIT');
  } catch (err) {
    authDb.exec('ROLLBACK');
    throw err;
  }
}

export function authenticateRequest(
  req: Request,
  apiToken: string,
  isProd: boolean
): TenantContext | null {
  const auth = req.headers.authorization || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  const provided = match?.[1]?.trim() || '';

  if (provided && apiToken && timingSafeTokenMatch(provided, apiToken)) {
    const adminRow = authDb
      .prepare("SELECT * FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1")
      .get() as RawUserRow | undefined;
    return {
      userId: adminRow?.id || 'api-token-admin',
      email: adminRow?.email || 'admin@local',
      displayName: adminRow?.display_name || 'Admin',
      role: 'admin',
      status: 'approved',
      isAdmin: true,
      allowSharedAiKeys: true,
      dbFile: adminRow?.db_file || 'biegatak.db',
      authMethod: 'api_token',
    };
  }

  if (provided) {
    const tokenHash = sha256Hex(provided);
    const nowIso = new Date().toISOString();
    const row = authDb
      .prepare(
        `SELECT s.id as session_id, s.last_used_at, u.*
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'approved'
         LIMIT 1`
      )
      .get(tokenHash, nowIso) as (RawUserRow & { session_id: string; last_used_at: string }) | undefined;

    if (!row) {
      return null;
    }

    const lastUsedMs = Date.parse(row.last_used_at);
    if (!Number.isFinite(lastUsedMs) || Date.now() - lastUsedMs > 5 * 60 * 1000) {
      authDb.prepare('UPDATE sessions SET last_used_at = ? WHERE id = ?').run(nowIso, row.session_id);
    }

    return {
      userId: row.id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
      status: 'approved',
      isAdmin: row.role === 'admin',
      allowSharedAiKeys: row.role === 'admin' || row.allow_shared_ai_keys === 1,
      dbFile: row.db_file,
      authMethod: 'session',
      sessionId: row.session_id,
    };
  }

  if (!apiToken && !isProd && !hasAnyUsers()) {
    return {
      userId: 'local-dev-admin',
      email: 'local@dev',
      displayName: 'Local Dev',
      role: 'admin',
      status: 'approved',
      isAdmin: true,
      allowSharedAiKeys: true,
      dbFile: 'biegatak.db',
      authMethod: 'local_dev',
    };
  }

  return null;
}

export function revokeSession(sessionId?: string): void {
  if (!sessionId) return;
  authDb.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
}

export function changeOwnPassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  keepSessionId?: string
): void {
  const row = authDb.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | RawUserRow
    | undefined;
  if (!row) {
    throw new AuthError(404, 'USER_NOT_FOUND', 'User account not found.');
  }
  if (!verifyPassword(currentPassword, row.password_hash)) {
    throw new AuthError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect.');
  }
  const validated = validatePassword(newPassword);
  authDb.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(validated), userId);
  if (keepSessionId) {
    authDb
      .prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?')
      .run(userId, keepSessionId);
  } else {
    authDb.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
}

export function listAllUsers(): PublicUser[] {
  const rows = authDb
    .prepare(
      `SELECT * FROM users
       ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 WHEN 'suspended' THEN 2 ELSE 3 END,
                created_at DESC`
    )
    .all() as unknown as RawUserRow[];
  return rows.map(toPublicUser);
}

function getTargetUserOrThrow(userId: string): RawUserRow {
  const row = authDb.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | RawUserRow
    | undefined;
  if (!row) {
    throw new AuthError(404, 'USER_NOT_FOUND', 'User not found.');
  }
  return row;
}

export function approveUser(userId: string): PublicUser {
  const target = getTargetUserOrThrow(userId);
  const now = new Date().toISOString();
  authDb
    .prepare("UPDATE users SET status = 'approved', approved_at = COALESCE(approved_at, ?) WHERE id = ?")
    .run(now, target.id);
  return toPublicUser(getTargetUserOrThrow(target.id));
}

export function rejectUser(userId: string, actorUserId: string): PublicUser {
  const target = getTargetUserOrThrow(userId);
  if (target.id === actorUserId || target.role === 'admin') {
    throw new AuthError(400, 'CANNOT_MODIFY_ADMIN', 'Cannot reject an admin account.');
  }
  authDb.prepare("UPDATE users SET status = 'rejected' WHERE id = ?").run(target.id);
  authDb.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
  return toPublicUser(getTargetUserOrThrow(target.id));
}

export function suspendUser(userId: string, actorUserId: string): PublicUser {
  const target = getTargetUserOrThrow(userId);
  if (target.id === actorUserId || target.role === 'admin') {
    throw new AuthError(400, 'CANNOT_MODIFY_ADMIN', 'Cannot suspend an admin account.');
  }
  authDb.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(target.id);
  authDb.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
  return toPublicUser(getTargetUserOrThrow(target.id));
}

export function updateUserPermissions(
  userId: string,
  _actorUserId: string,
  patch: { allowSharedAiKeys?: boolean }
): PublicUser {
  const target = getTargetUserOrThrow(userId);
  if (typeof patch.allowSharedAiKeys === 'boolean') {
    authDb
      .prepare('UPDATE users SET allow_shared_ai_keys = ? WHERE id = ?')
      .run(patch.allowSharedAiKeys ? 1 : 0, target.id);
  }
  return toPublicUser(getTargetUserOrThrow(target.id));
}

export function createPasswordResetCode(userId: string): { code: string; expiresAt: string } {
  const target = getTargetUserOrThrow(userId);
  const code = generateResetCode();
  const codeHash = sha256Hex(code);
  const now = new Date();
  const expires = new Date(now.getTime() + RESET_CODE_TTL_HOURS * 60 * 60 * 1000);

  authDb.exec('BEGIN');
  try {
    authDb
      .prepare('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL')
      .run(now.toISOString(), target.id);
    authDb
      .prepare(
        `INSERT INTO password_resets (id, user_id, code_hash, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(crypto.randomUUID(), target.id, codeHash, now.toISOString(), expires.toISOString());
    authDb.exec('COMMIT');
  } catch (err) {
    authDb.exec('ROLLBACK');
    throw err;
  }

  return { code, expiresAt: expires.toISOString() };
}

export function deleteUserAndData(userId: string, actorUserId: string): void {
  const target = getTargetUserOrThrow(userId);
  if (target.id === actorUserId || target.role === 'admin' || target.db_file === 'biegatak.db') {
    throw new AuthError(400, 'CANNOT_DELETE_ADMIN', 'Cannot delete an admin account or primary database.');
  }
  authDb.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
  authDb.prepare('DELETE FROM users WHERE id = ?').run(target.id);
  deleteUserDbFile(target.db_file);
}
