import type { VercelRequest, VercelResponse } from "@vercel/node";
import { v4 as uuidv4 } from "uuid";
import { sql, toPgTextArray } from "../../server/db.js";
import { getOwnerEmail, withErrorHandling } from "../../server/http.js";
import { contactFromRow } from "../../server/mappers.js";
import { normalizePhone } from "../../src/lib/phone.js";

async function handler(req: VercelRequest, res: VercelResponse) {
  const owner = await getOwnerEmail(req);

  if (req.method === "GET") {
    const { rows } = await sql`
      SELECT * FROM contacts WHERE owner_email = ${owner} ORDER BY first_name ASC
    `;
    res.status(200).json(rows.map(contactFromRow));
    return;
  }

  if (req.method === "POST") {
    const body = req.body as {
      firstName: string;
      lastName?: string;
      phone: string;
      email?: string;
      notes?: string;
      groupIds?: string[];
      customData?: Record<string, string>;
    };
    const now = Date.now();
    const id = uuidv4();
    const phone = normalizePhone(body.phone);
    const { rows } = await sql`
      INSERT INTO contacts (id, owner_email, first_name, last_name, phone, email, notes, group_ids, custom_data, created_at, updated_at)
      VALUES (${id}, ${owner}, ${body.firstName.trim()}, ${body.lastName?.trim() ?? ""}, ${phone},
              ${body.email?.trim() || null}, ${body.notes?.trim() || null}, ${toPgTextArray(body.groupIds ?? [])}::text[],
              ${JSON.stringify(body.customData ?? {})}::jsonb, ${now}, ${now})
      RETURNING *
    `;
    res.status(201).json(contactFromRow(rows[0]));
    return;
  }

  res.status(405).json({ error: "Method not allowed" });
}

export default withErrorHandling(handler);
