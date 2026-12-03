// Public reviews.
// GET  /api/reviews  -> approved reviews shown on the homepage (never includes emails)
// POST /api/reviews  -> a visitor submits a review; it waits for admin approval before it appears
import { HttpError, clean, cleanEmail, handle, json, newId, readJson, sha256, validEmail } from "../_lib/core.js";
import { SERVICES, getDb } from "../_lib/db.js";
import { notifyAdmins } from "../_lib/services.js";

const DAY = 24 * 60 * 60 * 1000;

export const publicReview = r => ({
  id: r.id,
  name: r.name,
  role: r.role || "",
  service: r.service || "",
  rating: r.rating,
  body: r.body,
  verified: Boolean(r.verified),
  featured: Boolean(r.featured),
  at: r.approved_at || r.created_at
});

// Approved reviews and their average, as shown publicly. Never throws.
export async function loadPublicReviews(env) {
  const empty = { reviews: [], count: 0, average: 0 };
  if (!env.DB) return empty; // the homepage keeps working before the database is set up
  try {
    const db = await getDb(env);
    const { results } = await db
      .prepare("SELECT * FROM reviews WHERE status = 'approved' ORDER BY featured DESC, approved_at DESC LIMIT 60")
      .all();
    const stats = await db
      .prepare("SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews WHERE status = 'approved'")
      .first();
    return {
      reviews: results.map(publicReview),
      count: stats?.n || 0,
      average: stats?.avg ? Math.round(stats.avg * 10) / 10 : 0
    };
  } catch (err) {
    console.error("Reviews load error", err?.message);
    return empty;
  }
}

export const onRequestGet = async ({ env }) =>
  json(await loadPublicReviews(env), 200, { "Cache-Control": "public, max-age=60" });

export const onRequestPost = handle(async ({ request, env }) => {
  const data = await readJson(request, 8000);
  if (data.website) return json({ ok: true }); // honeypot: bots fill the hidden field

  const name = clean(data.name, 80);
  const email = cleanEmail(data.email);
  const role = clean(data.role, 80);
  const service = SERVICES.includes(data.service) ? data.service : "";
  const rating = Math.round(Number(data.rating));
  const body = clean(data.body, 1200);

  if (name.length < 2) throw new HttpError(400, "Please enter your name.");
  if (!validEmail(email)) throw new HttpError(400, "Please enter a valid email address.");
  if (!(rating >= 1 && rating <= 5)) throw new HttpError(400, "Please choose a star rating.");
  if (body.length < 20) throw new HttpError(400, "Please write at least 20 characters about your experience.");
  if (/https?:\/\/|www\./i.test(body + " " + name + " " + role)) {
    throw new HttpError(400, "Please leave links out of your review.");
  }

  const db = await getDb(env);
  const now = Date.now();
  const ipHash = await sha256("review:" + (request.headers.get("CF-Connecting-IP") || "unknown"));

  // Light rate limiting: 2 reviews per email and 4 per network per day.
  const recent = await db
    .prepare(
      `SELECT SUM(CASE WHEN email = ? THEN 1 ELSE 0 END) AS by_email, SUM(CASE WHEN ip_hash = ? THEN 1 ELSE 0 END) AS by_ip
       FROM reviews WHERE created_at > ?`
    )
    .bind(email, ipHash, now - DAY)
    .first();
  if ((recent?.by_email || 0) >= 2 || (recent?.by_ip || 0) >= 4) {
    throw new HttpError(429, "Thanks! We've already received your review today.");
  }

  // "Verified client" = this email has a real project with us (not just an unapproved estimate).
  const client = await db
    .prepare("SELECT 1 FROM projects WHERE client_email = ? AND status NOT IN ('estimate', 'cancelled') LIMIT 1")
    .bind(email)
    .first();

  await db
    .prepare(
      `INSERT INTO reviews (id, name, email, role, service, rating, body, status, verified, ip_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
    )
    .bind(newId("rev"), name, email, role, service, rating, body, client ? 1 : 0, ipHash, now)
    .run();

  await notifyAdmins(env, {
    subject: `New ${rating}-star review waiting for approval`,
    lines: [
      `${name} (${email})${client ? ", a verified client," : ""} left a ${rating}-star review${service ? ` for ${service}` : ""}:`,
      body,
      "It won't appear on the website until you approve it."
    ],
    button: { label: "Review it in the admin dashboard", url: `${new URL(request.url).origin}/portal/admin.html#reviews` }
  });

  return json({ ok: true });
});
