// Admin: create a project or an estimate for a client.
import { HOUR, clean, cleanEmail, handle, json, newId, readJson, validEmail, money, HttpError } from "../../../_lib/core.js";
import { requireAdmin } from "../../../_lib/auth.js";
import { DEFAULT_HOURS, SERVICES, addEvent, ensureUser, getDb, loadProjects, splitPayments } from "../../../_lib/db.js";
import { sendEmail } from "../../../_lib/services.js";
import { sendQuoteEmail } from "../../../_lib/quotes.js";

export const onRequestPost = handle(async ({ request, env }) => {
  await requireAdmin(request, env);
  const data = await readJson(request, 20000);

  const clientEmail = cleanEmail(data.clientEmail);
  const clientName = clean(data.clientName, 100);
  const title = clean(data.title, 120);
  const service = SERVICES.includes(data.service) ? data.service : null;
  const status = data.status === "estimate" ? "estimate" : "booked";
  const hours = Math.round(Number(data.durationHours) || DEFAULT_HOURS);
  const notes = clean(data.notes, 2000);

  if (!validEmail(clientEmail)) throw new HttpError(400, "Enter the client's email address.");
  if (!title) throw new HttpError(400, "Give the project a title.");
  if (!service) throw new HttpError(400, "Choose a service.");
  if (hours < 1 || hours > 24 * 365) throw new HttpError(400, "Delivery time must be between 1 hour and 1 year.");

  const items = (Array.isArray(data.items) ? data.items : [])
    .map(i => ({ name: clean(i?.name, 150), amountCents: Math.round(Number(i?.amount) * 100) }))
    .filter(i => i.name);
  if (!items.length || items.length > 30) throw new HttpError(400, "Add at least one line item.");
  if (items.some(i => !Number.isFinite(i.amountCents) || i.amountCents < 0 || i.amountCents > 100000000)) {
    throw new HttpError(400, "Check the item prices.");
  }
  const total = items.reduce((s, i) => s + i.amountCents, 0);

  const schedule = (Array.isArray(data.schedule) ? data.schedule : [])
    .map(s => ({ label: clean(s?.label, 60), percent: Number(s?.percent) }))
    .filter(s => s.label);
  if (total > 0) {
    if (!schedule.length || schedule.some(s => !(s.percent > 0)) || schedule.reduce((s, x) => s + x.percent, 0) !== 100) {
      throw new HttpError(400, "Payment percentages must add up to 100.");
    }
  }
  if (total > 0 && total < 50) throw new HttpError(400, "The total must be at least $0.50 for online payment.");

  const db = await getDb(env);
  const now = Date.now();
  const id = newId("prj");
  await ensureUser(db, clientEmail, clientName);
  const statements = [
    db
      .prepare(
        `INSERT INTO projects (id, client_email, title, service, status, duration_hours, start_at, due_at, notes,
         source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin', ?, ?)`
      )
      .bind(id, clientEmail, title, service, status, hours,
        status === "booked" ? now : null, status === "booked" ? now + hours * HOUR : null, notes, now, now),
    ...items.map((item, i) =>
      db.prepare("INSERT INTO items (id, project_id, name, amount_cents, position) VALUES (?, ?, ?, ?, ?)")
        .bind(newId("itm"), id, item.name, item.amountCents, i)
    ),
    ...(total > 0 ? splitPayments(total, schedule) : []).map((p, i) =>
      db.prepare(
        `INSERT INTO payments (id, project_id, label, amount_cents, status, position, created_at)
         VALUES (?, ?, ?, ?, 'due', ?, ?)`
      ).bind(newId("pay"), id, p.label, p.amountCents, i, now)
    )
  ];
  await db.batch(statements);
  await addEvent(db, id, status === "estimate" ? `Estimate created (${money(total)})` : "Project booked. The countdown has started.");

  // The email is sent after saving, and a failure is reported back to the admin instead of being
  // swallowed: before, a failed quote email looked like a success and the client never got it.
  let emailed = null, emailError = "";
  if (data.notify !== false) {
    const origin = new URL(request.url).origin;
    try {
      if (status === "estimate") {
        const [project] = await loadProjects(db, "p.id = ?", [id]);
        await sendQuoteEmail(env, origin, project);
        await addEvent(db, id, `Quote emailed to ${clientEmail}`);
      } else {
        await sendEmail(env, {
          to: clientEmail,
          subject: `Your project is set up: ${title}`,
          lines: [
            clientName ? `Hi ${clientName.split(" ")[0]},` : "Hi,",
            `Your project "${title}" is set up. You can follow its progress, countdown and files in your client portal.`,
            "Sign in with this email address; we'll send you a one-time sign-in link."
          ],
          button: { label: "Open your client portal", url: `${origin}/portal/` }
        });
      }
      emailed = true;
    } catch (err) {
      console.error("Client email failed", err?.message);
      emailed = false;
      emailError = err instanceof HttpError ? err.message : "Email could not be sent.";
    }
  }
  return json({ ok: true, id, emailed, emailError });
});
