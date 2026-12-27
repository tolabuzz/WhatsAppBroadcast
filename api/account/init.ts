import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getOwnerEmail, withErrorHandling, ApiError } from "../../server/http.js";
import { runMigrations } from "../../server/migrate.js";
import { createAccount } from "../../server/seed.js";
import { sql, isValidEmail, normalizeEmail } from "../../server/db.js";
import { ACTIVATION_HASH, validActivationCode, validPassword, hashPassword, verifyPassword, createSession, destroySession, withinRateLimit } from "../../server/auth.js";

async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === "GET") {
    const email = await getOwnerEmail(req);
    res.status(200).json({ email });
    return;
  }
  if (req.method !== "POST") throw new ApiError(405, "Method not allowed.");
  const body = req.body as { action?: string; email?: unknown; name?: unknown; password?: unknown; code?: unknown } | null;
  if (body?.action === "logout") {
    await destroySession(req, res);
    res.status(204).end();
    return;
  }
  const action = body?.action;
  if (action !== "signin" && action !== "signup" && action !== "activate") throw new ApiError(400, "Choose sign in, signup or account activation.");
  if (typeof body?.email !== "string" || body.email.length > 254 || !isValidEmail(body.email)) throw new ApiError(400, "Enter a valid email address.");
  const email = normalizeEmail(body.email);
  const password = body.password;
  if (typeof password !== "string" || password.length < 1 || password.length > 128) throw new ApiError(400, "Enter a password.");
  if (action !== "signin" && !validPassword(password)) throw new ApiError(400, "Use a password between 12 and 128 characters.");
  await runMigrations();
  if (!await withinRateLimit(req, email, action)) throw new ApiError(429, "Too many attempts. Please try again in 15 minutes.");

  if (action === "signin") {
    const { rows } = await sql`SELECT password_hash FROM accounts WHERE email = ${email}`;
    const valid = await verifyPassword(password, rows[0]?.password_hash);
    if (!valid) throw new ApiError(401, "Incorrect email or password. If you are an existing user, use account activation.");
  } else if (action === "signup") {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length < 1 || name.length > 100) throw new ApiError(400, "Enter your name (up to 100 characters).");
    const passwordHash = await hashPassword(password);
    if (!await createAccount(email, name, passwordHash)) throw new ApiError(409, "An account already exists. Sign in or activate your existing account.");
  } else {
    if (!validActivationCode(body.code)) throw new ApiError(401, "Invalid or already used activation code.");
    const passwordHash = await hashPassword(password);
    // One-time redemption and update happen atomically. Legacy data never moves.
    const { rows } = await sql`
      WITH claimed AS (
        INSERT INTO wb_activation_claims (code_hash, email, claimed_at)
        SELECT ${ACTIVATION_HASH}, email, ${Date.now()} FROM accounts
        WHERE email = ${email} AND password_hash IS NULL
        ON CONFLICT (code_hash) DO NOTHING RETURNING email
      )
      UPDATE accounts SET password_hash = ${passwordHash}
      WHERE email IN (SELECT email FROM claimed) AND password_hash IS NULL
      RETURNING email
    `;
    if (!rows.length) throw new ApiError(401, "Invalid or already used activation code.");
  }
  await createSession(req, res, email);
  res.status(200).json({ email });
}

export default withErrorHandling(handler);
