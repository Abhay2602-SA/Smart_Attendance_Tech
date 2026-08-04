window.Pages = window.Pages || {};

window.Pages.notifications = {
  async render(container, user = CurrentUser) {
    const [notifs, allStudents, settings, allClassrooms] = await Promise.all([
      Store.notifications(), Store.students(), Store.settings(), Store.classrooms()
    ]);
    const sorted = notifs.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const studentMap = Object.fromEntries(allStudents.map(s => [s.id, s]));
    const viewOnly = Utils.isViewOnly(user);
    const canSend = user.role === 'administrator' || user.role === 'faculty';
    const emailConfigured = !!(settings.smtp && settings.smtp.host && settings.smtp.user);
    const smsConfigured = !!(settings.twilio && settings.twilio.accountSid);

    // Row-level scoping: Faculty can only generate alerts for their own students.
    const students = user.role === 'faculty'
      ? allStudents.filter(s => allClassrooms.some(c => c.faculty === user.linkedId && (c.studentIds || []).includes(s.id)))
      : allStudents;

    container.innerHTML = `
      <h2 class="page-title">Notifications</h2>
      <div class="toolbar">
        <button class="btn secondary sm" id="markAllBtn">Mark all as read</button>
        ${viewOnly ? '<span class="pill blue" style="margin-left:auto;">View only</span>' : `<button class="btn sm" id="genLowAttBtn" style="margin-left:auto;">Generate low-attendance alerts</button>`}
      </div>
      ${!emailConfigured && !smsConfigured ? '<div class="sub" style="margin-bottom:10px;">Tip: configure Email/SMS under Settings → Notification Channels to actually deliver these alerts to students.</div>' : ''}
      <div class="panel" id="notifPanel"></div>
    `;

    const panel = document.getElementById('notifPanel');
    panel.innerHTML = sorted.length ? sorted.map(n => {
      const student = n.studentId ? studentMap[n.studentId] : null;
      return `
      <div class="list-row" style="align-items:flex-start;">
        <div>
          <div>${n.read ? '' : '🔵 '}${Utils.esc(n.message)}</div>
          <div class="sub">${Utils.esc(n.type || 'general')} · ${Utils.formatDate(n.createdAt)} ${Utils.formatTime(n.createdAt)}
            ${n.emailSentAt ? ' · ✉️ emailed' : ''}${n.smsSentAt ? ' · 📱 texted' : ''}</div>
        </div>
        <div style="text-align:right;display:flex;flex-direction:column;gap:4px;align-items:flex-end;">
          ${!n.read ? `<button class="btn secondary sm" data-act="read" data-id="${n.id}">Mark read</button>` : '<span class="pill green">Read</span>'}
          ${canSend && student ? `
            <div style="display:flex;gap:4px;">
              ${student.email ? `<button class="btn secondary sm" data-act="email" data-id="${n.id}">✉️ Email</button>` : ''}
              ${student.phone ? `<button class="btn secondary sm" data-act="sms" data-id="${n.id}">📱 SMS</button>` : ''}
            </div>` : ''}
        </div>
      </div>`;
    }).join('') : '<div class="empty-state">No notifications yet.</div>';

    panel.querySelectorAll('button[data-act="read"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        await window.api.update('notifications', btn.dataset.id, { read: true });
        window.Pages.notifications.render(container, user);
      });
    });

    panel.querySelectorAll('button[data-act="email"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const n = sorted.find(x => x.id === btn.dataset.id);
        const student = studentMap[n.studentId];
        Utils.toast('Sending email…');
        const res = await window.api.sendEmail({ to: student.email, subject: 'Attendance Alert', text: n.message });
        if (res.ok) {
          await window.api.update('notifications', n.id, { emailSentAt: new Date().toISOString() });
          Utils.toast(`Emailed ${student.name}`);
        } else {
          Utils.toast('Failed: ' + res.reason, true);
        }
        window.Pages.notifications.render(container, user);
      });
    });

    panel.querySelectorAll('button[data-act="sms"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const n = sorted.find(x => x.id === btn.dataset.id);
        const student = studentMap[n.studentId];
        Utils.toast('Sending SMS…');
        const res = await window.api.sendSms({ to: student.phone, body: n.message });
        if (res.ok) {
          await window.api.update('notifications', n.id, { smsSentAt: new Date().toISOString() });
          Utils.toast(`Texted ${student.name}`);
        } else {
          Utils.toast('Failed: ' + res.reason, true);
        }
        window.Pages.notifications.render(container, user);
      });
    });

    document.getElementById('markAllBtn').addEventListener('click', async () => {
      await Promise.all(sorted.filter(n => !n.read).map(n => window.api.update('notifications', n.id, { read: true })));
      window.Pages.notifications.render(container, user);
    });

    if (!viewOnly) {
      document.getElementById('genLowAttBtn').addEventListener('click', async () => {
        const attendance = await Store.attendance();
        const perStudent = {};
        attendance.forEach(a => {
          perStudent[a.studentId] = perStudent[a.studentId] || { present: 0, total: 0 };
          perStudent[a.studentId].total++;
          if (a.status !== 'Absent') perStudent[a.studentId].present++;
        });
        let created = 0, emailed = 0, texted = 0;
        for (const s of students) {
          const rec = perStudent[s.id];
          if (!rec || !rec.total) continue;
          const pct = Math.round((rec.present / rec.total) * 100);
          if (pct < 75) {
            const message = `${s.name} (Roll ${s.rollNo || '—'}) has low attendance: ${pct}%`;
            const notif = await window.api.insert('notifications', {
              type: 'low-attendance', message, read: false, studentId: s.id
            });
            created++;

            if (settings.autoEmailOnLowAttendance && s.email) {
              const res = await window.api.sendEmail({ to: s.email, subject: 'Attendance Alert', text: message });
              if (res.ok) { await window.api.update('notifications', notif.id, { emailSentAt: new Date().toISOString() }); emailed++; }
            }
            if (settings.autoSmsOnLowAttendance && s.phone) {
              const res = await window.api.sendSms({ to: s.phone, body: message });
              if (res.ok) { await window.api.update('notifications', notif.id, { smsSentAt: new Date().toISOString() }); texted++; }
            }
            if (settings.notifyParentsToo) {
              const parentMsg = `Attendance Alert: your ward ${s.name} (Roll ${s.rollNo || '—'}) has low attendance: ${pct}%`;
              if (settings.autoEmailOnLowAttendance && s.parentEmail) {
                const res = await window.api.sendEmail({ to: s.parentEmail, subject: 'Attendance Alert (Parent/Guardian)', text: parentMsg });
                if (res.ok) emailed++;
              }
              if (settings.autoSmsOnLowAttendance && s.parentPhone) {
                const res = await window.api.sendSms({ to: s.parentPhone, body: parentMsg });
                if (res.ok) texted++;
              }
            }
          }
        }
        let msg = created ? `Generated ${created} low-attendance alert(s)` : 'No students below 75% attendance';
        if (emailed) msg += `, emailed ${emailed}`;
        if (texted) msg += `, texted ${texted}`;
        Utils.toast(msg);
        if (created) window.api.sendDesktopNotification('SmartFace Attendance', msg);
        window.Pages.notifications.render(container, user);
      });
    }
  }
};
