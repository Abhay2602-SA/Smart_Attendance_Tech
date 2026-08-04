window.Pages = window.Pages || {};

window.Pages.settings = {
  async render(container) {
    const settings = await Store.settings(); // safe view: secrets are masked, *Set booleans indicate configured
    const smtp = settings.smtp || {};
    const twilio = settings.twilio || {};

    container.innerHTML = `
      <h2 class="page-title">Settings</h2>
      <div class="grid-2">
        <div class="panel">
          <div class="panel-header"><h3>Recognition &amp; Attendance Rules</h3></div>
          <div class="form-row">
            <label>Confidence Threshold (${Math.round(settings.confidenceThreshold * 100)}%)</label>
            <input type="range" id="s_conf" min="0.3" max="0.9" step="0.05" value="${settings.confidenceThreshold}" style="width:100%;" />
            <div class="sub">Attendance is only auto-marked when face-match confidence is at or above this value.</div>
          </div>
          <div class="form-row">
            <label>Late Threshold (minutes after class start)</label>
            <input type="number" id="s_late" value="${settings.lateThresholdMinutes}" min="0" />
          </div>
          <div class="form-row">
            <label>Auto-close Attendance Window (minutes)</label>
            <input type="number" id="s_autoclose" value="${settings.autoCloseMinutes}" min="1" />
            <div class="sub">A live camera session stops itself automatically after this many minutes, whether or not it was manually stopped.</div>
          </div>
          <button class="btn" id="saveSettingsBtn">Save Settings</button>
        </div>

        <div class="panel">
          <div class="panel-header"><h3>Institution</h3></div>
          <div class="form-row">
            <label>Institution Name</label>
            <input id="s_inst" value="${Utils.esc(settings.institutionName || '')}" />
          </div>
          <button class="btn secondary" id="saveInstBtn">Save</button>

          <div class="panel-header" style="margin-top:24px;"><h3>Integration Webhook</h3></div>
          <div class="sub" style="margin-bottom:8px;">POSTs a JSON payload to this URL every time attendance is marked or corrected — point it at Zapier/Make/Google Apps Script or a custom LMS endpoint to react to attendance events. This is a generic hook, not a specific vendor's LMS API.</div>
          <div class="form-row"><input id="s_webhook" value="${Utils.esc(settings.webhookUrl || '')}" placeholder="https://hooks.example.com/attendance" /></div>
          <button class="btn secondary" id="saveWebhookBtn">Save Webhook</button>

          <div class="panel-header" style="margin-top:24px;"><h3>Desktop Notifications</h3></div>
          <div class="sub" style="margin-bottom:8px;">OS-level notifications (no internet needed) for events like new low-attendance alerts.</div>
          <button class="btn secondary" id="testDesktopBtn">Send Test Notification</button>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header"><h3>Email (SMTP)</h3></div>
          <div class="sub" style="margin-bottom:10px;">Used for low-attendance alerts and any "Send Email" action in Notifications. Works with Gmail (use an app password), Outlook, SendGrid SMTP, or your institution's mail server. Credentials are encrypted at rest using your OS keychain.</div>
          <div class="form-row"><label>SMTP Host</label><input id="e_host" value="${Utils.esc(smtp.host)}" placeholder="smtp.gmail.com" /></div>
          <div class="form-row" style="display:flex;gap:10px;">
            <div style="flex:1;"><label>Port</label><input id="e_port" type="number" value="${smtp.port || 587}" /></div>
            <div style="flex:1;"><label>Secure (TLS)</label>
              <select id="e_secure"><option value="false" ${!smtp.secure ? 'selected' : ''}>No (STARTTLS, port 587)</option><option value="true" ${smtp.secure ? 'selected' : ''}>Yes (SSL, port 465)</option></select>
            </div>
          </div>
          <div class="form-row"><label>SMTP Username</label><input id="e_user" value="${Utils.esc(smtp.user)}" /></div>
          <div class="form-row"><label>SMTP Password / App Password ${smtp.passSet ? '<span class="pill green">configured</span>' : ''}</label><input id="e_pass" type="password" placeholder="${smtp.passSet ? 'Leave blank to keep current password' : 'Enter password'}" /></div>
          <div class="form-row"><label>From Address</label><input id="e_from" value="${Utils.esc(smtp.fromAddress)}" placeholder="attendance@yourcollege.edu" /></div>
          <div class="form-row"><label><input type="checkbox" id="e_auto" ${settings.autoEmailOnLowAttendance ? 'checked' : ''} /> Automatically email students when a low-attendance alert is generated</label></div>
          <div class="form-row"><label><input type="checkbox" id="notify_parents" ${settings.notifyParentsToo ? 'checked' : ''} /> Also notify parent/guardian contact (if on file) for low-attendance alerts</label></div>
          <div style="display:flex;gap:10px;">
            <button class="btn" id="saveEmailBtn">Save Email Settings</button>
            <button class="btn secondary" id="testEmailBtn">Send Test Email</button>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h3>SMS (Twilio)</h3></div>
          <div class="sub" style="margin-bottom:10px;">Used for low-attendance SMS alerts. Requires a Twilio account, Account SID, Auth Token, and a Twilio phone number. Credentials are encrypted at rest using your OS keychain.</div>
          <div class="form-row"><label>Account SID</label><input id="t_sid" value="${Utils.esc(twilio.accountSid)}" /></div>
          <div class="form-row"><label>Auth Token ${twilio.authTokenSet ? '<span class="pill green">configured</span>' : ''}</label><input id="t_token" type="password" placeholder="${twilio.authTokenSet ? 'Leave blank to keep current token' : 'Enter auth token'}" /></div>
          <div class="form-row"><label>From Number</label><input id="t_from" value="${Utils.esc(twilio.fromNumber)}" placeholder="+15551234567" /></div>
          <div class="form-row"><label><input type="checkbox" id="t_auto" ${settings.autoSmsOnLowAttendance ? 'checked' : ''} /> Automatically text students when a low-attendance alert is generated</label></div>
          <div class="form-row"><label>Test Phone Number</label><input id="t_test_to" placeholder="+15557654321" /></div>
          <div style="display:flex;gap:10px;">
            <button class="btn" id="saveSmsBtn">Save SMS Settings</button>
            <button class="btn secondary" id="testSmsBtn">Send Test SMS</button>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header"><h3>About</h3></div>
        <div class="sub">SmartFace Attendance — AI-powered facial recognition attendance management.</div>
        <div class="sub" style="margin-top:6px;">Face recognition engine: face-api.js (TensorFlow.js) running fully on-device in the renderer. Data is stored locally as JSON — no cloud sync by default.</div>
      </div>
    `;

    document.getElementById('saveSettingsBtn').addEventListener('click', async () => {
      await window.api.updateSettings({
        confidenceThreshold: parseFloat(document.getElementById('s_conf').value),
        lateThresholdMinutes: parseInt(document.getElementById('s_late').value, 10) || 0,
        autoCloseMinutes: parseInt(document.getElementById('s_autoclose').value, 10) || 20
      });
      Utils.toast('Settings saved');
    });

    document.getElementById('saveInstBtn').addEventListener('click', async () => {
      await window.api.updateSettings({ institutionName: document.getElementById('s_inst').value.trim() });
      Utils.toast('Institution details saved');
    });

    document.getElementById('saveWebhookBtn').addEventListener('click', async () => {
      await window.api.updateSettings({ webhookUrl: document.getElementById('s_webhook').value.trim() });
      Utils.toast('Webhook saved');
    });

    document.getElementById('testDesktopBtn').addEventListener('click', async () => {
      const res = await window.api.sendDesktopNotification('SmartFace Attendance', 'This is a test desktop notification.');
      if (!res.ok) Utils.toast(res.reason, true);
    });

    function readSmtpForm() {
      return {
        host: document.getElementById('e_host').value.trim(),
        port: parseInt(document.getElementById('e_port').value, 10) || 587,
        secure: document.getElementById('e_secure').value === 'true',
        user: document.getElementById('e_user').value.trim(),
        pass: document.getElementById('e_pass').value, // blank means "keep existing" (handled in db.js)
        fromAddress: document.getElementById('e_from').value.trim()
      };
    }
    function readTwilioForm() {
      return {
        accountSid: document.getElementById('t_sid').value.trim(),
        authToken: document.getElementById('t_token').value.trim(), // blank means "keep existing"
        fromNumber: document.getElementById('t_from').value.trim()
      };
    }

    document.getElementById('saveEmailBtn').addEventListener('click', async () => {
      await window.api.updateSettings({
        smtp: readSmtpForm(),
        autoEmailOnLowAttendance: document.getElementById('e_auto').checked,
        notifyParentsToo: document.getElementById('notify_parents').checked
      });
      Utils.toast('Email settings saved');
      window.Pages.settings.render(container);
    });
    document.getElementById('testEmailBtn').addEventListener('click', async () => {
      await window.api.updateSettings({ smtp: readSmtpForm() });
      const to = prompt('Send a test email to:');
      if (!to) return;
      Utils.toast('Sending test email…');
      const res = await window.api.sendEmail({ to, subject: 'SmartFace Attendance — Test Email', text: 'This is a test email from your SmartFace Attendance installation.' });
      Utils.toast(res.ok ? 'Test email sent!' : 'Failed: ' + res.reason, !res.ok);
      window.Pages.settings.render(container);
    });

    document.getElementById('saveSmsBtn').addEventListener('click', async () => {
      await window.api.updateSettings({ twilio: readTwilioForm(), autoSmsOnLowAttendance: document.getElementById('t_auto').checked });
      Utils.toast('SMS settings saved');
      window.Pages.settings.render(container);
    });
    document.getElementById('testSmsBtn').addEventListener('click', async () => {
      await window.api.updateSettings({ twilio: readTwilioForm() });
      const to = document.getElementById('t_test_to').value.trim();
      if (!to) { Utils.toast('Enter a test phone number first', true); return; }
      Utils.toast('Sending test SMS…');
      const res = await window.api.sendSms({ to, body: 'SmartFace Attendance: this is a test SMS.' });
      Utils.toast(res.ok ? 'Test SMS sent!' : 'Failed: ' + res.reason, !res.ok);
      window.Pages.settings.render(container);
    });
  }
};
