import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { sql } from "./db.js";

const COOKIE = "__Host-wb_session";
const SESSION_SECONDS = 30 * 24 * 60 * 60;
// The high-entropy, single-use activation code is never stored in plaintext.
const LEGACY_ACTIVATION_HASH = process.env.WB_ACTIVATION_CODE_HASH ?? "0acc05e4c369e8ee71ca356deec9070bf5259f6969da1e3f9d2a0012f87f0f2e";
export const ACTIVATION_HASH = LEGACY_ACTIVATION_HASH;
const params = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function validPassword(value: unknown): value is string {
  return typeof value === "string" && value.length >= 12 && value.length <= 128;
}

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, params, (err, key) => err ? reject(err) : resolve(key));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return "scrypt-v1:" + salt.toString("hex") + ":" + key.toString("hex");
}

export async function verifyPassword(password: string, stored: unknown): Promise<boolean> {
  const [version, salt, expected] = typeof stored === "string" ? stored.split(":") : [];
  const valid = version === "scrypt-v1" && /^[0-9a-f]{32}$/.test(salt ?? "") && /^[0-9a-f]{128}$/.test(expected ?? "");
  const calculated = await derive(password, valid ? Buffer.from(salt, "hex") : Buffer.alloc(16));
  return valid && timingSafeEqual(calculated, Buffer.from(expected, "hex"));
}

export function validActivationCode(value: unknown): boolean {
  if (typeof value !== "string" || !/^[0-9a-f]{40}$/i.test(value.trim())) return false;
  const configured = LEGACY_ACTIVATION_HASH;
  return /^[0-9a-f]{64}$/.test(configured) &&
    timingSafeEqual(Buffer.from(digest(value.trim().toLowerCase()), "hex"), Buffer.from(configured, "hex"));
}

export function getSessionToken(req: VercelRequest): string | null {
  const raw = req.headers.cookie ?? "";
  const token = raw.split(";").map(part => part.trim()).find(part => part.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
  return token && /^[0-9a-f]{64}$/.test(token) ? token : null;
}

function cookie(value: string, maxAge: number): string {
  return `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;
}

export async function sessionEmail(req: VercelRequest): Promise<string | null> {
  const token = getSessionToken(req);
  if (!token) return null;
  const { rows } = await sql`
    SELECT s.email FROM wb_sessions s JOIN accounts a ON a.email = s.email
    WHERE s.token_hash = ${digest(token)} AND s.expires_at > ${Date.now()} AND a.password_hash IS NOT NULL
  `;
  return (rows[0]?.email as string | undefined) ?? null;
}

export async function createSession(req: VercelRequest, res: VercelResponse, email: string): Promise<void> {
  const old = getSessionToken(req);
  if (old) await sql`DELETE FROM wb_sessions WHERE token_hash = ${digest(old)}`;
  await sql`DELETE FROM wb_sessions WHERE expires_at <= ${Date.now()}`;
  const token = randomBytes(32).toString("hex");
  await sql`INSERT INTO wb_sessions (token_hash, email, expires_at) VALUES (${digest(token)}, ${email}, ${Date.now() + SESSION_SECONDS * 1000})`;
  res.setHeader("Set-Cookie", cookie(token, SESSION_SECONDS));
}

export async function destroySession(req: VercelRequest, res: VercelResponse): Promise<void> {
  const token = getSessionToken(req);
  if (token) await sql`DELETE FROM wb_sessions WHERE token_hash = ${digest(token)}`;
  res.setHeader("Set-Cookie", cookie("", 0));
}

// Persistent fixed-window limits apply across serverless instances.
export async function withinRateLimit(req: VercelRequest, email: string, action: string): Promise<boolean> {
  const ip = req.headers["x-vercel-forwarded-for"] ?? req.headers["x-forwarded-for"] ?? req.socket?.remoteAddress ?? "unknown";
  const client = String(ip).split(",")[0].trim().slice(0, 100);
  const bucket = Math.floor(Date.now() / 900000);
  await sql`DELETE FROM wb_auth_limits WHERE bucket < ${bucket - 1}`;
  async function increment(key: string): Promise<number> {
    const { rows } = await sql`
      INSERT INTO wb_auth_limits (key, bucket, attempts) VALUES (${digest(key)}, ${bucket}, 1)
      ON CONFLICT (key, bucket) DO UPDATE SET attempts = wb_auth_limits.attempts + 1
      RETURNING attempts
    `;
    return Number(rows[0]?.attempts ?? 1000);
  }
  // Limit all authentication attempts globally per IP, and per scoped email.
  const ipCount = await increment("ip:" + client);
  if (ipCount > 40) return false;
  return (await increment("email:" + action + ":" + email)) <= 8;
}
