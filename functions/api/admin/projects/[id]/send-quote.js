// Admin: email (or re-send) the quote for a project to its client.
import { handle, json, readJson, money, HttpError } from "../../../../_lib/core.js";
import { requireAdmin } from "../../../../_lib/auth.js";
import { addEvent, getDb, loadProjects } from "../../../../_lib/db.js";
import { sendQuoteEmail } from "../../../../_lib/quotes.js";

export const onRequestPost = handle(async ({ request, env, params }) => {
  await requireAdmin(request, env);
  await readJson(request, 1000);
  const db = await getDb(env);
  const [project] = await loadProjects(db, "p.id = ?", [String(params.id)]);
  if (!project) throw new HttpError(404, "Project not found.");
  if (!project.items.length) throw new HttpError(400, "Add at least one line item before sending a quote.");

  await sendQuoteEmail(env, new URL(request.url).origin, project);
  const total = project.items.reduce((s, i) => s + i.amountCents, 0);
  await addEvent(db, project.id, `Quote emailed to ${project.clientEmail} (${money(total)})`);
  return json({ ok: true });
});
