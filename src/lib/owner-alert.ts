import { alertFromEmail } from "@/lib/admin/push";
import { sendAlert } from "@/lib/alerts";
import { LEGAL } from "@/lib/legal";

/** Tell the owner something needs them: their phone (if they turned alerts on in /admin), the alert webhook (if set) and their email. Never throws. */
export async function tellOwner({ title, subject, text, level = "info" }: { title: string; subject?: string; text: string; level?: "info" | "warning" }) {
  const phone = alertFromEmail({ title, subject, text });
  await sendAlert({ level, title, message: text });
  const key = process.env.RESEND_API_KEY;
  const from = process.env.BOOTH_EMAIL_FROM || process.env.GUEST_EMAIL_FROM;
  if (!key || !from) return phone;
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [process.env.OWNER_EMAIL || LEGAL.email], subject: subject ?? title, text }),
  }).catch(() => {});
  await phone;
}
