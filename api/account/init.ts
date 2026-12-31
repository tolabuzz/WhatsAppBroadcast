import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getOwnerEmail, withErrorHandling, ApiError } from "../../server/http.js";
import { runMigrations } from "../../server/migrate.js";
import { createAccount } from "../../server/seed.js";
import { sql, isValidEmail, normalizeEmail } from "../../server/db.js";
import { validPassword, hashPassword, verifyPassword, createSession, destroySession, withinRateLimit, getSessionToken, digest } from "../../server/auth.js";

async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "GET") {
    const email = await getOwnerEmail(req);
    res.status(200).json({ email });
    return;
  }
  if (req.method !== "POST") throw new ApiError(405, "Method not allowed.");
  const body = req.body as { action?: string; email?: unknown; name?: unknown; password?: unknown; currentPassword?: unknown; newPassword?: unknown } | null;
  if (body?.action === "logout") {
    await destroySession(req, res);
    res.status(204).end();
    return;
  }
  const action = body?.action;
  if (action === "change-password") {
    const email = await getOwnerEmail(req);
    const current = body?.currentPassword;
    const password = body?.newPassword;
    if (!validPassword(current) || !validPassword(password)) throw new ApiError(400, "Enter both passwords (up to 128 characters).");
    if (current === password) throw new ApiError(400, "Choose a different password.");
    if (!await withinRateLimit(req, email, action)) throw new ApiError(429, "Too many attempts. Please try again in 15 minutes.");
    const token = getSessionToken(req);
    if (!token) throw new ApiError(401, "Please sign in to continue.");
    const { rows } = await sql`SELECT password_hash FROM accounts WHERE email = ${email}`;
    const previous = rows[0]?.password_hash;
    if (!await verifyPassword(current, previous)) throw new ApiError(400, "Current password is incorrect.");
    const next = await hashPassword(password);
    // Compare and swap, so simultaneous requests cannot overwrite a newer password.
    const changed = await sql`
      WITH updated AS (
        UPDATE accounts SET password_hash = ${next}
        WHERE email = ${email} AND password_hash = ${previous}
          AND EXISTS (SELECT 1 FROM wb_sessions WHERE token_hash = ${digest(token)} AND email = ${email} AND expires_at > ${Date.now()})
        RETURNING email
      ), revoked AS (
        DELETE FROM wb_sessions WHERE email IN (SELECT email FROM updated) AND token_hash <> ${digest(token)}
      )
      SELECT email FROM updated
    `;
    if (!changed.rows.length) throw new ApiError(409, "Password or session changed. Please sign in and try again.");
    res.status(204).end();
    return;
  }
  if (action === "activate") throw new ApiError(410, "Account activation has ended. Please sign in.");
  if (action !== "signin" && action !== "signup") throw new ApiError(400, "Choose sign in or signup.");
  if (typeof body?.email !== "string" || body.email.length > 254 || !isValidEmail(body.email)) throw new ApiError(400, "Enter a valid email address.");
  const email = normalizeEmail(body.email);
  const password = body.password;
  if (!validPassword(password)) throw new ApiError(400, "Enter a password of up to 128 characters.");
  await runMigrations();
  if (!await withinRateLimit(req, email, action)) throw new ApiError(429, "Too many attempts. Please try again in 15 minutes.");

  if (action === "signin") {
    const { rows } = await sql`SELECT password_hash FROM accounts WHERE email = ${email}`;
    const valid = await verifyPassword(password, rows[0]?.password_hash);
    if (!valid) throw new ApiError(401, "Incorrect email or password.");
  } else {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length < 1 || name.length > 100) throw new ApiError(400, "Enter your name (up to 100 characters).");
    const passwordHash = await hashPassword(password);
    if (!await createAccount(email, name, passwordHash)) throw new ApiError(409, "An account already exists. Please sign in.");
  }
  await createSession(req, res, email);
  res.status(200).json({ email });
}

export default withErrorHandling(handler);
