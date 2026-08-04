window.Pages = window.Pages || {};

window.Pages.myattendance = {
  async render(container, user) {
    if (!user.linkedId) {
      container.innerHTML = `
        <h2 class="page-title">My Attendance</h2>
        <div class="empty-state">Your account isn't linked to a student record yet. Ask an administrator to link it under Users &amp; Access.</div>
      `;
      return;
    }

    const [student, classrooms, attendanceAll] = await Promise.all([
      Store.studentById(user.linkedId), Store.classrooms(), Store.attendance()
    ]);
    if (!student) {
      container.innerHTML = `<h2 class="page-title">My Attendance</h2><div class="empty-state">Linked student record not found.</div>`;
      return;
    }

    const myClassrooms = classrooms.filter(c => (c.studentIds || []).includes(student.id));
    const myAttendance = attendanceAll
      .filter(a => a.studentId === student.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    const total = myAttendance.length;
    const present = myAttendance.filter(a => a.status !== 'Absent').length;
    const late = myAttendance.filter(a => a.status === 'Late').length;
    const pct = total ? Math.round((present / total) * 100) : 0;

    // subject-wise breakdown
    const classroomMap = Object.fromEntries(classrooms.map(c => [c.id, c]));
    const bySubject = {};
    myAttendance.forEach(a => {
      const c = classroomMap[a.classroomId];
      const key = c ? (c.subject || c.name) : 'Unknown';
      bySubject[key] = bySubject[key] || { present: 0, total: 0 };
      bySubject[key].total++;
      if (a.status !== 'Absent') bySubject[key].present++;
    });

    container.innerHTML = `
      <h2 class="page-title">My Attendance — ${Utils.esc(student.name)}</h2>
      <div class="stat-grid" style="grid-template-columns:repeat(4,1fr);">
        <div class="stat-card"><div class="stat-icon" style="background:#6d5cf622;color:#6d5cf6;">🎯</div><div><div class="stat-label">Overall Attendance</div><div class="stat-value">${pct}%</div></div></div>
        <div class="stat-card"><div class="stat-icon" style="background:#22c55e22;color:#22c55e;">✅</div><div><div class="stat-label">Present Sessions</div><div class="stat-value">${present}</div></div></div>
        <div class="stat-card"><div class="stat-icon" style="background:#f59e0b22;color:#f59e0b;">🕒</div><div><div class="stat-label">Late Arrivals</div><div class="stat-value">${late}</div></div></div>
        <div class="stat-card"><div class="stat-icon" style="background:#3b82f622;color:#3b82f6;">📚</div><div><div class="stat-label">Enrolled Classes</div><div class="stat-value">${myClassrooms.length}</div></div></div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header"><h3>Subject-wise Attendance</h3></div>
          ${Object.keys(bySubject).length ? Object.entries(bySubject).map(([subj, v]) => {
            const p = Math.round((v.present / v.total) * 100);
            return `<div class="list-row"><div>${Utils.esc(subj)}<div class="sub">${v.present}/${v.total} sessions</div></div><div style="color:${p < 75 ? 'var(--red)' : 'var(--green)'};font-weight:700;">${p}%</div></div>`;
          }).join('') : '<div class="empty-state">No attendance recorded yet.</div>'}
        </div>
        <div class="panel">
          <div class="panel-header"><h3>My Timetable</h3></div>
          ${myClassrooms.length ? myClassrooms.map(c => `
            <div class="list-row">
              <div>${Utils.esc(c.subject || c.name)}<div class="sub">${Utils.esc(c.name)} · ${Utils.esc(c.location || '')}</div></div>
              <div class="sub">${Utils.esc(c.scheduleStart || '--:--')}–${Utils.esc(c.scheduleEnd || '--:--')}</div>
            </div>
          `).join('') : '<div class="empty-state">Not enrolled in any classroom yet.</div>'}
        </div>
      </div>

      <div class="panel">
        <div class="panel-header"><h3>Recent Attendance History</h3></div>
        <table>
          <thead><tr><th>Date</th><th>Classroom</th><th>Time</th><th>Status</th></tr></thead>
          <tbody>
            ${myAttendance.slice(0, 30).map(a => `
              <tr>
                <td>${Utils.esc(a.date)}</td>
                <td>${Utils.esc(classroomMap[a.classroomId]?.name || 'Unknown')}</td>
                <td>${Utils.esc(a.time || '')}</td>
                <td><span class="pill ${a.status === 'Present' ? 'green' : a.status === 'Late' ? 'orange' : 'red'}">${a.status}</span></td>
              </tr>
            `).join('') || '<tr><td colspan="4"><div class="empty-state">No attendance history yet.</div></td></tr>'}
          </tbody>
        </table>
      </div>
    `;
  }
};
