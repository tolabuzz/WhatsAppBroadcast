import { sql } from "./db.js";
import { v4 as uuidv4 } from "uuid";

const STARTER_TEMPLATES: Array<{ name: string; category: string; body: string }> = [
  {
    name: "Meeting Reminder",
    category: "Meeting Reminder",
    body: "Hi {{FirstName}},\n\nJust a reminder that our meeting starts today at 5:00 PM. Looking forward to seeing you there!",
  },
  {
    name: "Birthday Wishes",
    category: "Birthday",
    body: "Happy birthday, {{FirstName}}! 🎉 Wishing you a wonderful year ahead filled with joy and blessings.",
  },
  {
    name: "Event Reminder",
    category: "Event Reminder",
    body: "Hi {{FirstName}}, this is a friendly reminder about our upcoming event. We'd love to have you there!",
  },
  {
    name: "Follow-up",
    category: "Follow-up",
    body: "Hi {{FirstName}}, just following up on our last conversation. Let me know if you have any questions!",
  },
];

/** Atomically creates a new authenticated account and its starter templates. Never reseeds a legacy account. */
export async function createAccount(email: string, name: string, passwordHash: string): Promise<boolean> {
  const now = Date.now();
  const templates = STARTER_TEMPLATES.map(t => ({ ...t, id: uuidv4() }));
  const { rows } = await sql`
    WITH created AS (
      INSERT INTO accounts (email, name, password_hash, created_at)
      VALUES (${email}, ${name}, ${passwordHash}, ${now})
      ON CONFLICT (email) DO NOTHING RETURNING email
    ), seeded AS (
      INSERT INTO templates (id, owner_email, name, category, body, created_at, updated_at)
      SELECT t.id, created.email, t.name, t.category, t.body, ${now}, ${now}
      FROM created CROSS JOIN jsonb_to_recordset(${JSON.stringify(templates)}::jsonb)
        AS t(id text, name text, category text, body text)
      RETURNING id
    )
    SELECT email FROM created
  `;
  return rows.length === 1;
}
