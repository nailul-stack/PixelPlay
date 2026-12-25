import { getStore } from "@netlify/blobs";

export const site = "https://pixelplayid.netlify.app";
export const subscriptions = () => getStore({ name: "weekly-mail", consistency: "strong" });
export const configured = () => Boolean(process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL);

export async function send(email, subject, textContent, unsubscribe) {
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      sender: { name: "PixelPlay", email: process.env.BREVO_SENDER_EMAIL },
      to: [{ email }], subject, textContent,
      headers: unsubscribe ? {
        "List-Unsubscribe": `<${unsubscribe}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"
      } : undefined
    }),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`Brevo HTTP ${response.status}`);
}

export function actionLink(action, id, token) {
  return `${site}/api/newsletter?${new URLSearchParams({ action, id, token })}`;
}
