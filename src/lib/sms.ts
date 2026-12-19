/**
 * Text messages (Twilio REST). Needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM
 * (a verified toll-free or 10DLC number, +1…). Without them nothing is sent: callers get false
 * and the message is only logged.
 */
export const smsOn = () => !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM);

/** A US/international phone number as +E.164, or null if it doesn't look like one. */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  const digits = t.replace(/\D/g, "");
  if (t.startsWith("+")) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

/** Send one text. Returns whether Twilio accepted it. */
export async function sendSms(to: string, body: string): Promise<boolean> {
  if (!smsOn()) {
    console.log(`[sms] (not configured) to ${to.slice(0, -4)}****: ${body.slice(0, 80)}`);
    return false;
  }
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: to, From: process.env.TWILIO_FROM!, Body: body.slice(0, 1200) }),
    });
    if (!r.ok) console.error("[sms] Twilio said", r.status, (await r.text()).slice(0, 300));
    return r.ok;
  } catch (e) {
    console.error("[sms] send failed:", e);
    return false;
  }
}
