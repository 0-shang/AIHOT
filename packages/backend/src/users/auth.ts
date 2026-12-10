import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { sql } from "../db.ts";
import { cookie, parseCookies } from "../admin/auth.ts";

export const USER_SESSION_COOKIE = "cw_user_session";
export const USER_SESSION_DAYS = 30;

const AVATAR_COLORS = ["#CE1141", "#0F172A", "#1D428A", "#007A33", "#5A2D81", "#E56020"];

export interface UserPrincipal {
  id: number;
  username: string;
  displayName: string;
  avatarColor: string;
  role: string;
  createdAt: string;
}

export class UserAuthError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const key = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${key}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, expected] = stored.split(":");
  if (!salt || !expected) return false;
  const actual = scryptSync(password, salt, 64);
  const expBuf = Buffer.from(expected, "hex");
  if (actual.length !== expBuf.length) return false;
  return timingSafeEqual(actual, expBuf);
}

function normalizeUsername(raw: string): string {
  return raw.trim();
}

function validateCredentials(username: string, password: string) {
  if (username.length < 2 || username.length > 24) {
    throw new UserAuthError(400, "invalid_username", "用户名长度需在 2 到 24 个字符之间");
  }
  if (!/^[\u4e00-\u9fa5a-zA-Z0-9_.-]+$/.test(username)) {
    throw new UserAuthError(400, "invalid_username", "用户名仅支持中英文、数字、下划线、点或短横线");
  }
  if (password.length < 6 || password.length > 72) {
    throw new UserAuthError(400, "invalid_password", "密码长度需在 6 到 72 个字符之间");
  }
}

async function touchDailyActive(userId: number) {
  await sql`
    INSERT INTO user_daily_active (user_id, active_date)
    VALUES (${userId}, (now() AT TIME ZONE 'Asia/Shanghai')::date)
    ON CONFLICT DO NOTHING
  `;
  await sql`
    UPDATE users SET last_active_at = now()
    WHERE id = ${userId} AND (last_active_at IS NULL OR last_active_at < now() - interval '30 minutes')
  `;
}

async function createSession(userId: number, userAgent?: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + USER_SESSION_DAYS * 86400_000);
  await sql`
    INSERT INTO user_sessions (token_hash, user_id, expires_at, user_agent)
    VALUES (${tokenHash}, ${userId}, ${expiresAt}, ${userAgent ? userAgent.slice(0, 240) : null})
  `;
  await touchDailyActive(userId);
  return token;
}

export async function registerUser(input: {
  username: string;
  password: string;
  displayName?: string;
  userAgent?: string;
}): Promise<{ user: UserPrincipal; token: string }> {
  const username = normalizeUsername(input.username);
  const displayName = normalizeUsername(input.displayName || username).slice(0, 24) || username;
  validateCredentials(username, input.password);

  const existing = await sql<{ id: number }[]>`
    SELECT id FROM users WHERE lower(username) = lower(${username}) LIMIT 1
  `;
  if (existing.length > 0) {
    throw new UserAuthError(409, "username_taken", "该用户名已被注册，请换一个或直接登录");
  }

  const passwordHash = hashPassword(input.password);
  const avatarColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)]!;

  const [created] = await sql<{
    id: number;
    username: string;
    display_name: string;
    avatar_color: string;
    role: string;
    created_at: Date;
  }[]>`
    INSERT INTO users (username, display_name, password_hash, avatar_color, last_active_at)
    VALUES (${username}, ${displayName}, ${passwordHash}, ${avatarColor}, now())
    RETURNING id, username, display_name, avatar_color, role, created_at
  `;

  const token = await createSession(created!.id, input.userAgent);
  return {
    user: {
      id: created!.id,
      username: created!.username,
      displayName: created!.display_name,
      avatarColor: created!.avatar_color,
      role: created!.role,
      createdAt: created!.created_at.toISOString(),
    },
    token,
  };
}

export async function loginUser(input: {
  username: string;
  password: string;
  userAgent?: string;
}): Promise<{ user: UserPrincipal; token: string }> {
  const username = normalizeUsername(input.username);
  if (!username || !input.password) {
    throw new UserAuthError(400, "missing_credentials", "请输入用户名和密码");
  }

  const [row] = await sql<{
    id: number;
    username: string;
    display_name: string;
    password_hash: string;
    avatar_color: string;
    role: string;
    created_at: Date;
  }[]>`
    SELECT id, username, display_name, password_hash, avatar_color, role, created_at
    FROM users WHERE lower(username) = lower(${username}) LIMIT 1
  `;
  if (!row || !verifyPassword(input.password, row.password_hash)) {
    throw new UserAuthError(401, "invalid_credentials", "用户名或密码不正确");
  }

  const token = await createSession(row.id, input.userAgent);
  return {
    user: {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      avatarColor: row.avatar_color,
      role: row.role,
      createdAt: row.created_at.toISOString(),
    },
    token,
  };
}

export async function userSessionPrincipal(cookieHeader: string | undefined): Promise<UserPrincipal | null> {
  const cookies = parseCookies(cookieHeader);
  const raw = cookies[USER_SESSION_COOKIE];
  if (!raw) return null;

  const tokenHash = hashToken(raw);
  const [row] = await sql<{
    id: number;
    username: string;
    display_name: string;
    avatar_color: string;
    role: string;
    created_at: Date;
  }[]>`
    SELECT u.id, u.username, u.display_name, u.avatar_color, u.role, u.created_at
    FROM user_sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${tokenHash} AND s.expires_at > now()
    LIMIT 1
  `;
  if (!row) return null;

  // Background touch (best-effort)
  touchDailyActive(row.id).catch(() => {});

  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    role: row.role,
    createdAt: row.created_at.toISOString(),
  };
}

export async function logoutUser(cookieHeader: string | undefined): Promise<void> {
  const cookies = parseCookies(cookieHeader);
  const raw = cookies[USER_SESSION_COOKIE];
  if (!raw) return;
  await sql`DELETE FROM user_sessions WHERE token_hash = ${hashToken(raw)}`;
}

export function buildUserSessionCookie(token: string, secure: boolean): string {
  return cookie(USER_SESSION_COOKIE, token, USER_SESSION_DAYS * 86400, secure);
}

export function clearUserSessionCookie(secure: boolean): string {
  return cookie(USER_SESSION_COOKIE, "", 0, secure);
}
