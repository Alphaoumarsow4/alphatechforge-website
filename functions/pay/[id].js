// Public payment page reached from a signed link (/pay/<paymentId>?k=<token>).
// Shows what is being paid, asks the client to accept the Terms, then sends them to Stripe Checkout.
import catalog from "../../catalog.json";
import { money } from "../_lib/core.js";
import { getDb } from "../_lib/db.js";
import { checkPayToken } from "../_lib/paylinks.js";
import { createCheckoutSession } from "../_lib/services.js";

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Same look as the client portal (/portal/portal.css): header, project card, items, pay row, terms box.
const LOGO = `<svg viewBox="0 0 40 46" fill="none" aria-hidden="true"><path d="M20 2 36 8v14c0 10-6 17-16 22C10 39 4 32 4 22V8L20 2Z" stroke="#D9B461" stroke-width="3"/><path d="m11 32 9-21 9 21M15 25h10" stroke="#F5F3EE" stroke-width="3.5" stroke-linecap="square"/><path d="M17 25h6" stroke="#F47A3B" stroke-width="3.5"/></svg>`;
const page = (title, body, status = 200) =>
  new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | AlphaTechForge</title><meta name="robots" content="noindex">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/portal/portal.css">
<style>main{padding:28px 0 60px}.p-body{display:grid;gap:14px}.err{color:var(--bad);margin:0}</style></head><body>
<header class="top"><div class="wrap"><a class="brand" href="/">${LOGO}<span>Alpha<b>Tech</b>Forge</span><small>Client portal</small></a>
<a class="btn small" href="/portal/">Sign in</a></div></header>
<main class="wrap" style="max-width:720px"><article class="project">${body}</article>
<p class="muted small" style="text-align:center;margin-top:18px">Payments are processed securely by Stripe. Questions? Reply to our email.</p></main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
const notice = (h, msg = "") => `<div class="p-head"><h2>${h}</h2></div><div class="p-body"><p class="muted">${msg}</p></div>`;

// A link is valid if it carries the signed token, or the random token stored on the payment row.
function sameToken(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length < 24 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function load(env, id, token) {
  const invalid = { error: page("Link not valid", notice("This payment link isn't valid", "Please ask AlphaTechForge for a new link."), 404) };
  const db = await getDb(env);
  const payment = await db.prepare("SELECT * FROM payments WHERE id = ?").bind(id).first();
  if (!payment) return invalid;
  if (!(await checkPayToken(env, id, token)) && !sameToken(token, payment.pay_token)) return invalid;
  if (payment.status === "paid") return { error: page("Paid", notice("Payment received ✓", "Thank you! Your payment is confirmed. You can follow your project in the <a href='/portal/'>client portal</a>.")) };
  const project = await db.prepare("SELECT * FROM projects WHERE id = ?").bind(payment.project_id).first();
  if (!project || project.status === "cancelled") return { error: page("Closed", notice("This project is closed"), 410) };
  const { results: items } = await db.prepare("SELECT * FROM items WHERE project_id = ? ORDER BY position").bind(project.id).all();
  const { results: pays } = await db.prepare("SELECT amount_cents, status FROM payments WHERE project_id = ?").bind(project.id).all();
  const paid = pays.filter(x => x.status === "paid").reduce((s, x) => s + x.amount_cents, 0);
  return { db, payment, project, items, paid };
}

export async function onRequestGet({ request, env, params }) {
  const url = new URL(request.url);
  const r = await load(env, String(params.id), url.searchParams.get("k"));
  if (r.error) return r.error;
  const { payment, project, items } = r;
  const total = items.reduce((s, i) => s + i.amount_cents, 0);
  const failed = url.searchParams.get("e");
  const paidSoFar = r.paid;
  return page(`Pay ${money(payment.amount_cents)}`, `
    <div class="p-head"><div><h2>${esc(project.title)}</h2><div class="meta">${esc(project.service)}</div></div>
      <span class="pill warn">1 due</span></div>
    <div class="p-body">
      <div class="lines">${items.map(i => `<div><span>${esc(i.name)}</span><span class="amt">${money(i.amount_cents)}</span></div>`).join("")}
        <div class="total"><span>Total</span><span class="amt">${money(total)}</span></div></div>
      <form method="post" style="display:grid;gap:14px">
        ${failed ? `<p class="err">${failed === "terms" ? "Please accept the Terms of Service first." : "We couldn't start the payment. Please try again."}</p>` : ""}
        <div class="pay-row"><span class="l"><b>${esc(payment.label)} · ${money(payment.amount_cents)}</b><small>Due</small></span>
          <button class="btn small primary" type="submit">Pay ${money(payment.amount_cents)}</button></div>
        <label class="check"><input type="checkbox" name="agree" value="1" required><span>I agree to the <a href="/terms.html" target="_blank" rel="noopener">Terms of Service</a>.</span></label>
      </form>
      <p class="muted small" style="margin:0">Paid so far: ${money(paidSoFar)}</p>
    </div>`);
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
