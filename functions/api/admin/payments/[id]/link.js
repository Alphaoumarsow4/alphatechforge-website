// Admin: get a direct payment link for one due payment (to text or email to the client).
import { handle, json, HttpError } from "../../../../_lib/core.js";
import { requireAdmin } from "../../../../_lib/auth.js";
import { getDb } from "../../../../_lib/db.js";
import { payLink } from "../../../../_lib/paylinks.js";

export const onRequestGet = handle(async ({ request, env, params }) => {
  await requireAdmin(request, env);
  const db = await getDb(env);
  const payment = await db.prepare("SELECT id, status FROM payments WHERE id = ?").bind(String(params.id)).first();
  if (!payment) throw new HttpError(404, "Payment not found.");
  if (payment.status === "paid") throw new HttpError(400, "This payment is already paid.");
  const url = await payLink(env, new URL(request.url).origin, payment.id);
  if (!url) throw new HttpError(503, "Online payment isn't set up yet (STRIPE_SECRET_KEY is missing).");
  return json({ url });
});
