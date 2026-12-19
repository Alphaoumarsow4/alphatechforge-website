// Quote (estimate) emails: the client gets the actual prices in the email, not just a portal link.
import { money } from "./core.js";
import { sendEmail } from "./services.js";
import { payLink } from "./paylinks.js";

const hoursLabel = h => {
  if (!h) return "";
  if (h % 24 === 0) return `${h / 24} day${h === 24 ? "" : "s"}`;
  return `${h} hours`;
};

// `project` is shaped like loadProjects() output (items/payments in cents).
// Throws if the email could not be sent, so the caller can tell the admin.
export async function sendQuoteEmail(env, origin, project) {
  const total = project.items.reduce((s, i) => s + i.amountCents, 0);
  const first = (project.clientName || "").trim().split(/\s+/)[0];
  const due = project.payments.filter(p => p.status === "due");
  const isEstimate = project.status === "estimate";
  const delivery = isEstimate ? hoursLabel(project.durationHours) : "";

  // Direct "Pay now" link for the first due payment: no portal sign-in needed.
  const payUrl = due.length ? await payLink(env, origin, due[0].id) : "";

  await sendEmail(env, {
    to: project.clientEmail,
    subject: `Your quote from AlphaTechForge: ${project.title}`,
    lines: [
      first ? `Hi ${first},` : "Hi,",
      `Thanks for reaching out. Here is your quote for "${project.title}" (${project.service}):`
    ],
    rows: project.items.map(i => [i.name, money(i.amountCents)]),
    total: ["Total", money(total)],
    after: [
      delivery ? `Estimated delivery: ${delivery} after you approve and the first payment is made.` : "",
      due.length > 1
        ? `Payment schedule: ${due.map(p => `${p.label} ${money(p.amountCents)}`).join(", ")}.`
        : "",
      payUrl
        ? `Tap the button below to pay ${money(due[0].amountCents)} securely by card. Questions or changes? Just reply to this email.`
        : "To pay securely, open your client portal and sign in with this email address. Questions or changes? Just reply to this email."
    ].filter(Boolean),
    button: payUrl
      ? { label: `Pay ${money(due[0].amountCents)} now`, url: payUrl }
      : { label: "Open your client portal", url: `${origin}/portal/` }
  });
}
