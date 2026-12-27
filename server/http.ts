import type { VercelRequest, VercelResponse } from "@vercel/node";
import { sessionEmail } from "./auth.js";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function getOwnerEmail(req: VercelRequest): Promise<string> {
  const email = await sessionEmail(req);
  if (!email) throw new ApiError(401, "Please sign in to continue.");
  return email;
}

export function getIdParam(req: VercelRequest): string {
  const id = req.query.id;
  const value = Array.isArray(id) ? id[0] : id;
  if (!value) throw new ApiError(400, "Missing id parameter.");
  return value;
}

type Handler = (req: VercelRequest, res: VercelResponse) => Promise<void>;

export function withErrorHandling(handler: Handler): Handler {
  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
        const origin = req.headers.origin;
        if (origin && origin !== "https://" + req.headers.host && !(process.env.NODE_ENV !== "production" && origin === "http://" + req.headers.host)) {
          throw new ApiError(403, "Request origin not allowed.");
        }
        if (req.headers["sec-fetch-site"] === "cross-site") throw new ApiError(403, "Request origin not allowed.");
      }
      await handler(req, res);
    } catch (err) {
      if (err instanceof ApiError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error("API request failed", err instanceof Error ? err.name : "UnknownError");
      res.status(500).json({ error: "Internal server error." });
    }
  };
}
