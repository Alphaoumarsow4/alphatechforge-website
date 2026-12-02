// Admin: approve, hide or delete a review.
import { HttpError, checkOrigin, handle, json, readJson } from "../../../_lib/core.js";
import { requireAdmin } from "../../../_lib/auth.js";
import { getDb } from "../../../_lib/db.js";

async function findReview(db, id) {
  const review = await db.prepare("SELECT id, status FROM reviews WHERE id = ?").bind(String(id)).first();
  if (!review) throw new HttpError(404, "Review not found.");
  return review;
}

export const onRequestPatch = handle(async ({ request, env, params }) => {
  await requireAdmin(request, env);
  const data = await readJson(request, 2000);
  const db = await getDb(env);
  const review = await findReview(db, params.id);

  // Feature one published review as the spotlight quote (only one at a time).
  if (typeof data.featured === "boolean") {
    if (data.featured && review.status !== "approved") throw new HttpError(400, "Publish the review before featuring it.");
    await db.batch([
      ...(data.featured ? [db.prepare("UPDATE reviews SET featured = 0 WHERE featured = 1")] : []),
      db.prepare("UPDATE reviews SET featured = ? WHERE id = ?").bind(data.featured ? 1 : 0, review.id)
    ]);
    return json({ ok: true });
  }

  if (!["approved", "hidden", "pending"].includes(data.status)) throw new HttpError(400, "Invalid status.");
  await db
    .prepare("UPDATE reviews SET status = ?, featured = CASE WHEN ? = 'approved' THEN featured ELSE 0 END, approved_at = CASE WHEN ? = 'approved' THEN COALESCE(approved_at, ?) ELSE approved_at END WHERE id = ?")
    .bind(data.status, data.status, data.status, Date.now(), review.id)
    .run();
  return json({ ok: true });
});

export const onRequestDelete = handle(async ({ request, env, params }) => {
  checkOrigin(request);
  await requireAdmin(request, env);
  const db = await getDb(env);
  const review = await findReview(db, params.id);
  await db.prepare("DELETE FROM reviews WHERE id = ?").bind(review.id).run();
  return json({ ok: true });
});
