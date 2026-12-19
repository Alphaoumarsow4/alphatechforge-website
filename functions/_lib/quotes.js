// Quote (estimate) emails: the client gets the actual prices in the email, not just a portal link.
import { money } from "./core.js";
import { sendEmail } from "./services.js";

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
      "To approve and pay securely, open your client portal and sign in with this email address (we'll send you a one-time sign-in link). Questions or changes? Just reply to this email."
    ].filter(Boolean),
    button: { label: isEstimate ? "Review and approve your quote" : "View and pay in your portal", url: `${origin}/portal/` }
  });
}
