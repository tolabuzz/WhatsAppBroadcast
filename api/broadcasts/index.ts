import type { VercelRequest, VercelResponse } from "@vercel/node";
import { v4 as uuidv4 } from "uuid";
import { sql, toPgTextArray } from "../../server/db.js";
import { getOwnerEmail, withErrorHandling, ApiError } from "../../server/http.js";
import { broadcastFromRow } from "../../server/mappers.js";

interface BroadcastRecipient {
  contactId?: string;
  firstName: string;
  lastName: string;
  phone: string;
  status: "pending" | "sent" | "skipped";
  sentAt?: number;
}

// ~3MB raw file, base64-encoded (base64 inflates size by ~4/3).
const MAX_ATTACHMENT_BASE64_LENGTH = 4_400_000;

async function handler(req: VercelRequest, res: VercelResponse) {
  const owner = getOwnerEmail(req);

  if (req.method === "GET") {
    const { rows } = await sql`
      SELECT id, title, message_body, status, recipients, current_index,
             created_at, updated_at, source_group_ids, attachment_name, attachment_type
      FROM broadcasts WHERE owner_email = ${owner} ORDER BY updated_at DESC
    `;
    res.status(200).json(rows.map(broadcastFromRow));
    return;
  }

  if (req.method === "POST") {
    const body = req.body as {
      title: string;
      messageBody: string;
      recipients: BroadcastRecipient[];
      sourceGroupIds?: string[];
      status?: "draft" | "active";
      attachmentData?: string;
      attachmentName?: string;
      attachmentType?: string;
    };
    if (body.attachmentData && body.attachmentData.length > MAX_ATTACHMENT_BASE64_LENGTH) {
      throw new ApiError(413, "Attachment is too large. Please use a file under 3MB.");
    }
    const now = Date.now();
    const id = uuidv4();
    const status = body.status ?? "draft";
    const { rows } = await sql`
      INSERT INTO broadcasts (id, owner_email, title, message_body, status, recipients, current_index, created_at, updated_at, source_group_ids, attachment_data, attachment_name, attachment_type)
      VALUES (${id}, ${owner}, ${body.title.trim()}, ${body.messageBody}, ${status},
              ${JSON.stringify(body.recipients)}::jsonb, 0, ${now}, ${now}, ${toPgTextArray(body.sourceGroupIds ?? [])}::text[],
              ${body.attachmentData ?? null}, ${body.attachmentName ?? null}, ${body.attachmentType ?? null})
      RETURNING *
    `;
    res.status(201).json(broadcastFromRow(rows[0]));
    return;
  }

  res.status(405).json({ error: "Method not allowed" });
}

export default withErrorHandling(handler);
