// Admin: list every review (pending, approved and hidden), including the reviewer's email.
import { handle, json } from "../../../_lib/core.js";
import { requireAdmin } from "../../../_lib/auth.js";
import { getDb } from "../../../_lib/db.js";
import { publicReview } from "../../reviews.js";

export const onRequestGet = handle(async ({ request, env }) => {
  await requireAdmin(request, env);
  const db = await getDb(env);
  const { results } = await db.prepare("SELECT * FROM reviews ORDER BY created_at DESC LIMIT 500").all();
  return json({
    reviews: results.map(r => ({ ...publicReview(r), email: r.email, status: r.status, createdAt: r.created_at }))
  });
});
