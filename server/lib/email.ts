import { APP_NAME } from '../../shared/config.ts'
import { emailReady, env } from '../env.ts'

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Sends through Brevo over HTTPS because Render's free plan blocks SMTP. Returns false if it was not sent. */
export async function sendEmail(to: string, subject: string, lines: string[], button: { text: string; url: string }): Promise<boolean> {
  if (!emailReady()) return false
  const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;color:#2b1b3d"><h1 style="font-size:24px">${esc(APP_NAME)}</h1>${lines
    .map((l) => `<p style="font-size:16px;line-height:1.5">${esc(l)}</p>`)
    .join('')}<p><a href="${esc(button.url)}" style="display:inline-block;background:#0b7d74;color:#fff;padding:14px 22px;border-radius:14px;text-decoration:none;font-weight:700">${esc(button.text)}</a></p><p style="font-size:13px;color:#6b5a7d">If the button does not work, copy this link: ${esc(button.url)}</p></div>`
  try {
    const res = await fetch(`${env.brevoUrl}/smtp/email`, {
      method: 'POST',
      headers: { 'api-key': env.brevoKey!, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: APP_NAME, email: env.emailFrom }, to: [{ email: to }], subject, htmlContent: html }),
      signal: AbortSignal.timeout(10_000),
    })
    return res.ok
  } catch {
    return false
  }
}
