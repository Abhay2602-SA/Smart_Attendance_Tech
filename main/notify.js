// Real email + SMS sending, driven by settings the admin enters in-app.
// Email uses nodemailer over SMTP (works with Gmail app passwords, Outlook,
// SendGrid SMTP, institutional mail servers, etc).
// SMS uses Twilio's REST API directly over Node's built-in https module, so
// no extra dependency is required beyond an Account SID / Auth Token / from
// number the admin enters in Settings.

const https = require('https');

function getTransport(settings) {
  // Lazily require nodemailer so the app doesn't hard-crash if it hasn't
  // been installed yet (e.g. before `npm install` on a fresh checkout).
  let nodemailer;
  try {
    nodemailer = require('nodemailer');
  } catch (e) {
    throw new Error("nodemailer isn't installed — run `npm install` in the project folder.");
  }
  const cfg = settings.smtp || {};
  if (!cfg.host || !cfg.user || !cfg.pass) {
    throw new Error('SMTP is not configured yet — set it under Settings → Notification Channels.');
  }
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port || 587,
    secure: !!cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass }
  });
}

async function sendEmail(settings, { to, subject, text }) {
  if (!to) throw new Error('No recipient email address on file.');
  const transport = getTransport(settings);
  const from = settings.smtp?.fromAddress || settings.smtp?.user;
  const info = await transport.sendMail({ from, to, subject, text });
  return { ok: true, messageId: info.messageId };
}

function sendSms(settings, { to, body }) {
  return new Promise((resolve, reject) => {
    const cfg = settings.twilio || {};
    if (!cfg.accountSid || !cfg.authToken || !cfg.fromNumber) {
      return reject(new Error('SMS (Twilio) is not configured yet — set it under Settings → Notification Channels.'));
    }
    if (!to) return reject(new Error('No recipient phone number on file.'));

    const postData = new URLSearchParams({ To: to, From: cfg.fromNumber, Body: body }).toString();
    const auth = Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString('base64');

    const req = https.request({
      hostname: 'api.twilio.com',
      path: `/2010-04-01/Accounts/${cfg.accountSid}/Messages.json`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postData),
        Authorization: `Basic ${auth}`
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve({ ok: true, sid: parsed.sid });
          } else {
            reject(new Error(parsed.message || `Twilio error (HTTP ${res.statusCode})`));
          }
        } catch (e) {
          reject(new Error('Unexpected response from Twilio'));
        }
      });
    });
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

module.exports = { sendEmail, sendSms, sendWebhook };

// Generic outbound webhook — the practical, honest version of "LMS
// integration": POST a JSON payload to any URL the admin configures
// (Zapier, Make, Google Apps Script, a custom LMS endpoint, etc). Fire on
// every attendance mark/correction so external systems can react to it.
// This deliberately does NOT attempt to speak any specific vendor's
// proprietary LMS API — that would need per-vendor auth/config this app
// has no way to know about in advance.
function sendWebhook(url, payload) {
  return new Promise((resolve) => {
    if (!url) return resolve({ ok: false, reason: 'No webhook URL configured' });
    let target;
    try {
      target = new URL(url);
    } catch (e) {
      return resolve({ ok: false, reason: 'Invalid webhook URL' });
    }
    const lib = target.protocol === 'http:' ? require('http') : https;
    const body = JSON.stringify(payload);
    const req = lib.request({
      hostname: target.hostname,
      port: target.port || (target.protocol === 'http:' ? 80 : 443),
      path: target.pathname + target.search,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      timeout: 5000
    }, (res) => {
      res.on('data', () => {});
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode }));
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, reason: 'Webhook timed out' }); });
    req.on('error', (err) => resolve({ ok: false, reason: err.message }));
    req.write(body);
    req.end();
  });
}
