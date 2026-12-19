// Signed payment links: let a client pay a specific payment without signing in to the portal.
// The link only works for that one payment, and only while it is still due.
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");

const linkSecret = env => env.PAY_LINK_SECRET || env.STRIPE_SECRET_KEY || "";

export async function payToken(env, paymentId) {
  const secret = linkSecret(env);
  if (!secret) return "";
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(`pay:${paymentId}`))).slice(0, 32);
}

export async function checkPayToken(env, paymentId, token) {
  const expected = await payToken(env, paymentId);
  if (!expected || typeof token !== "string" || token.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < token.length; i++) diff |= token.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

export async function payLink(env, origin, paymentId) {
  const token = await payToken(env, paymentId);
  return token ? `${origin}/pay/${encodeURIComponent(paymentId)}?k=${token}` : "";
}
