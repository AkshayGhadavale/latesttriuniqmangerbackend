const nodemailer = require('nodemailer');

const env = (k) => process.env[k] || '';
const emailConfigured = () => !!(env('SMTP_HOST') && env('SMTP_USER') && env('SMTP_PASS'));
const whatsappConfigured = () =>
  !!(env('TWILIO_ACCOUNT_SID') && env('TWILIO_AUTH_TOKEN') && env('TWILIO_WHATSAPP_FROM'));

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let transporter;
function getTransporter() {
  if (!transporter) {
    const port = Number(env('SMTP_PORT')) || 587;
    transporter = nodemailer.createTransport({
      host: env('SMTP_HOST'),
      port,
      secure: port === 465,
      auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS') },
    });
  }
  return transporter;
}

async function sendEmail(to, subject, text) {
  await getTransporter().sendMail({
    from: env('SMTP_FROM') || env('SMTP_USER'),
    to: to.join(', '),
    subject,
    text,
    html: `<pre style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap">${esc(text)}</pre>`,
  });
}

const waAddr = (n) => {
  let x = String(n).trim().replace(/^whatsapp:/, '').replace(/[\s-]/g, '');
  if (!x.startsWith('+')) x = '+' + x;
  return 'whatsapp:' + x;
};

// Twilio WhatsApp API. Succeeds if at least one recipient got the message.
async function sendWhatsApp(toList, body) {
  const sid = env('TWILIO_ACCOUNT_SID');
  const auth = Buffer.from(`${sid}:${env('TWILIO_AUTH_TOKEN')}`).toString('base64');
  const failed = [];
  let sent = 0;
  for (const to of toList) {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ From: waAddr(env('TWILIO_WHATSAPP_FROM')), To: waAddr(to), Body: body.slice(0, 1500) }),
    });
    if (res.ok) sent++;
    else {
      const j = await res.json().catch(() => ({}));
      failed.push(`${to}: ${j.message || res.status}`);
    }
  }
  if (!sent) throw new Error(failed.join('; ') || 'No WhatsApp recipient');
  return { sent, failed };
}

module.exports = { emailConfigured, whatsappConfigured, sendEmail, sendWhatsApp };
