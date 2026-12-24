/*
 * Optional email through Resend's HTTP API. Does nothing unless both
 * RESEND_API_KEY and MAIL_FROM are set.
 */

export function mailEnabled(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
}

/** Returns true when the provider accepted the message. Never throws. */
export async function sendMail(message: {
  to: string;
  subject: string;
  text: string;
}): Promise<boolean> {
  if (!mailEnabled()) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.MAIL_FROM,
        to: [message.to],
        subject: message.subject,
        text: message.text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error(`Email not sent: provider answered ${res.status}`);
    return res.ok;
  } catch (err) {
    console.error("Email not sent:", err instanceof Error ? err.message : err);
    return false;
  }
}
