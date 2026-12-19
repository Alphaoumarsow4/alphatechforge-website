// Public payment page reached from a signed link (/pay/<paymentId>?k=<token>).
// Shows what is being paid, asks the client to accept the Terms, then sends them to Stripe Checkout.
import catalog from "../../catalog.json";
import { money } from "../_lib/core.js";
import { getDb } from "../_lib/db.js";
import { checkPayToken } from "../_lib/paylinks.js";
import { createCheckoutSession } from "../_lib/services.js";

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const page = (title, body, status = 200) =>
  new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | AlphaTechForge</title><meta name="robots" content="noindex">
<style>body{margin:0;background:#12141a;color:#e9e6df;font:16px/1.6 system-ui,-apple-system,Segoe UI,Arial,sans-serif}
main{max-width:520px;margin:0 auto;padding:40px 20px}.brand{font-weight:700;font-size:20px;margin-bottom:28px}.brand b{color:#d9b461}
.card{background:#1a1d25;border:1px solid #2a2f3a;border-radius:14px;padding:24px}h1{font-size:22px;margin:0 0 6px}
.muted{color:#9aa0ab;font-size:14px}table{width:100%;border-collapse:collapse;margin:18px 0}td{padding:9px 0;border-bottom:1px solid #2a2f3a}
td:last-child{text-align:right;white-space:nowrap}tr.total td{font-weight:700;border-bottom:0;border-top:2px solid #e9e6df}
label{display:flex;gap:10px;align-items:flex-start;margin:18px 0;font-size:15px}input{margin-top:5px;width:18px;height:18px;accent-color:#d9b461}
a{color:#d9b461}button{width:100%;background:#d9b461;color:#12141a;border:0;border-radius:10px;padding:14px;font-size:17px;font-weight:700;cursor:pointer}
.err{color:#f08a8a}</style></head><body><main><div class="brand">Alpha<b>Tech</b>Forge</div><div class="card">${body}</div>
<p class="muted" style="text-align:center;margin-top:20px">Payments are processed securely by Stripe. Questions? Reply to our email.</p></main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

async function load(env, id, token) {
  if (!(await checkPayToken(env, id, token))) return { error: page("Link not valid", "<h1>This payment link isn't valid</h1><p class='muted'>Please ask AlphaTechForge for a new link.</p>", 404) };
  const db = await getDb(env);
  const payment = await db.prepare("SELECT * FROM payments WHERE id = ?").bind(id).first();
  if (!payment) return { error: page("Link not valid", "<h1>This payment link isn't valid</h1>", 404) };
  if (payment.status === "paid") return { error: page("Already paid", "<h1>This payment is already paid</h1><p class='muted'>Thank you! Nothing more is needed.</p>") };
  const project = await db.prepare("SELECT * FROM projects WHERE id = ?").bind(payment.project_id).first();
  if (!project || project.status === "cancelled") return { error: page("Closed", "<h1>This project is closed</h1>", 410) };
  const { results: items } = await db.prepare("SELECT * FROM items WHERE project_id = ? ORDER BY position").bind(project.id).all();
  return { db, payment, project, items };
}

export async function onRequestGet({ request, env, params }) {
  const url = new URL(request.url);
  const r = await load(env, String(params.id), url.searchParams.get("k"));
  if (r.error) return r.error;
  const { payment, project, items } = r;
  const total = items.reduce((s, i) => s + i.amount_cents, 0);
  const failed = url.searchParams.get("e");
  return page(`Pay ${money(payment.amount_cents)}`, `
    <h1>${esc(project.title)}</h1><div class="muted">${esc(project.service)}</div>
    <table>${items.map(i => `<tr><td>${esc(i.name)}</td><td>${money(i.amount_cents)}</td></tr>`).join("")}
    <tr class="total"><td>Total</td><td>${money(total)}</td></tr></table>
    <p><b>Paying now:</b> ${esc(payment.label)} &middot; <b>${money(payment.amount_cents)}</b></p>
    <form method="post">
      ${failed ? `<p class="err">${failed === "terms" ? "Please accept the Terms of Service to continue." : "We couldn't start the payment. Please try again."}</p>` : ""}
      <label><input type="checkbox" name="agree" value="1" required> I agree to the <a href="/terms.html" target="_blank" rel="noopener">Terms of Service</a>.</label>
      <button type="submit">Pay ${money(payment.amount_cents)} securely</button>
    </form>`);
}

export async function onRequestPost({ request, env, params }) {
  const url = new URL(request.url);
  const id = String(params.id), token = url.searchParams.get("k");
  const back = e => Response.redirect(`${url.origin}/pay/${encodeURIComponent(id)}?k=${encodeURIComponent(token || "")}&e=${e}`, 303);
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) return new Response("Invalid request origin.", { status: 403 });
  const r = await load(env, id, token);
  if (r.error) return r.error;
  const form = await request.formData().catch(() => null);
  if (form?.get("agree") !== "1") return back("terms");

  const { db, payment, project } = r;
  const p = new URLSearchParams();
  p.set("mode", "payment");
  p.set("customer_email", project.client_email);
  p.set("success_url", `${url.origin}/pay/${encodeURIComponent(id)}?k=${encodeURIComponent(token)}`);
  p.set("cancel_url", `${url.origin}/pay/${encodeURIComponent(id)}?k=${encodeURIComponent(token)}`);
  p.set("line_items[0][quantity]", "1");
  p.set("line_items[0][price_data][currency]", catalog.currency);
  p.set("line_items[0][price_data][unit_amount]", String(payment.amount_cents));
  p.set("line_items[0][price_data][product_data][name]", `${project.title}: ${payment.label}`.slice(0, 250));
  const metadata = {
    portal_payment_id: payment.id,
    project_id: project.id,
    terms_version: catalog.termsVersion,
    terms_accepted_at: new Date().toISOString()
  };
  for (const [k, v] of Object.entries(metadata)) {
    p.set(`metadata[${k}]`, v);
    p.set(`payment_intent_data[metadata][${k}]`, v);
  }
  p.set("payment_intent_data[description]", `AlphaTechForge: ${project.title} (${payment.label})`.slice(0, 1000));
  try {
    const session = await createCheckoutSession(env, p);
    await db.prepare("UPDATE payments SET stripe_session_id = ? WHERE id = ?").bind(session.id || null, payment.id).run();
    return Response.redirect(session.url, 303);
  } catch (err) {
    console.error("Pay link checkout failed", err?.message);
    return back("stripe");
  }
}
