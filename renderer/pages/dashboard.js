window.Pages = window.Pages || {};

window.Pages.dashboard = {
  async render(container, user = CurrentUser) {
    const [students, classrooms, attendance, recent] = await Promise.all([
      Store.students(), Store.classrooms(), Store.attendance(), Store.attendanceJoined(6)
    ]);
    const stats = await Store.todayStats();

    // Attendance % per student (all-time, based on classroom sessions they've had)
    const perStudent = {};
    attendance.forEach(a => {
      perStudent[a.studentId] = perStudent[a.studentId] || { present: 0, total: 0 };
      perStudent[a.studentId].total++;
      if (a.status !== 'Absent') perStudent[a.studentId].present++;
    });
    const ranked = students
      .map(s => {
        const rec = perStudent[s.id];
        const pct = rec && rec.total ? Math.round((rec.present / rec.total) * 100) : null;
        return { ...s, pct };
      })
      .filter(s => s.pct !== null)
      .sort((a, b) => b.pct - a.pct);
    const top3 = ranked.slice(0, 3);
    const bottom3 = ranked.slice(-3).reverse();

    // 14-day trend
    const days = [...Array(14)].map((_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (13 - i));
      return d.toISOString().slice(0, 10);
    });
    const trend = days.map(day => {
      const dayRecs = attendance.filter(a => a.date === day);
      const presentCount = dayRecs.filter(a => a.status !== 'Absent').length;
      return students.length ? Math.round((presentCount / students.length) * 100) : 0;
    });

    const late = attendance.filter(a => a.date === Utils.todayISO() && a.status === 'Late').length;
    const presentToday = attendance.filter(a => a.date === Utils.todayISO() && a.status !== 'Absent').length;

    container.innerHTML = `
      <h2 class="page-title">Dashboard</h2>
      <div class="stat-grid">
        ${statCard('👥', '#6d5cf6', 'Total Students', students.length, `+${students.length} total`)}
        ${statCard('✅', '#22c55e', 'Present Today', stats.present, `${stats.presentPct.toFixed(1)}%`)}
        ${statCard('❌', '#ef4444', 'Absent Today', stats.absent, `${(100 - stats.presentPct).toFixed(1)}%`)}
        ${statCard('🖥️', '#3b82f6', 'Active Classrooms', classrooms.length, 'Configured')}
        ${statCard('🎯', '#f59e0b', 'Recognition Threshold', ((await Store.settings()).confidenceThreshold * 100).toFixed(0) + '%', 'Configurable')}
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <h3>Live Classroom Feed</h3>
            <button class="btn sm" id="goLiveBtn">Open Live Attendance →</button>
          </div>
          <div class="cam-feed">
            <div class="cam-placeholder">📷 Start a live session from the Attendance tab<br>to see real-time face recognition here.</div>
          </div>
          <div class="cam-stats">
            <div class="item"><div class="label">Present</div><div class="value" style="color:var(--green)">${presentToday}</div></div>
            <div class="item"><div class="label">Late</div><div class="value" style="color:var(--orange)">${late}</div></div>
            <div class="item"><div class="label">Absent</div><div class="value" style="color:var(--red)">${stats.absent}</div></div>
            <div class="item"><div class="label">Classrooms</div><div class="value">${classrooms.length}</div></div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h3>Attendance Overview (14 days)</h3></div>
          <div class="chart-wrap"><canvas id="trendChart"></canvas></div>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header"><h3>Top Attendance</h3></div>
          ${top3.length ? top3.map((s, i) => listRow(i + 1, s.name, `${(s.department && Store.departmentName) ? '' : ''}Roll ${s.rollNo || '—'}`, `${s.pct}%`, 'green')).join('') : emptyRow()}
        </div>
        <div class="panel">
          <div class="panel-header"><h3>Lowest Attendance</h3></div>
          ${bottom3.length ? bottom3.map((s, i) => listRow(i + 1, s.name, `Roll ${s.rollNo || '—'}`, `${s.pct}%`, 'red')).join('') : emptyRow()}
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header"><h3>Recent Attendance</h3></div>
          ${recent.length ? recent.map(r => `
            <div class="list-row">
              <div style="display:flex;align-items:center;gap:10px;">
                <div class="small-avatar">${Utils.initials(r.studentName)}</div>
                <div>
                  <div>${Utils.esc(r.studentName)}</div>
                  <div class="sub">${Utils.esc(r.classroomName)}</div>
                </div>
              </div>
              <div style="text-align:right;">
                <span class="pill ${r.status === 'Present' ? 'green' : r.status === 'Late' ? 'orange' : 'red'}">${r.status}</span>
                <div class="sub">${r.time || ''}</div>
              </div>
            </div>
          `).join('') : emptyRow('No attendance recorded yet.')}
        </div>
        <div class="panel">
          <div class="panel-header"><h3>Attendance Analytics</h3></div>
          <div class="chart-wrap"><canvas id="donutChart"></canvas></div>
        </div>
      </div>
    `;

    document.getElementById('goLiveBtn').addEventListener('click', () => {
      document.querySelector('.nav-item[data-page="attendance"]').click();
    });

    new Chart(document.getElementById('trendChart'), {
      type: 'line',
      data: {
        labels: days.map(d => d.slice(5)),
        datasets: [{
          label: 'Present %',
          data: trend,
          borderColor: '#6d5cf6',
          backgroundColor: 'rgba(109,92,246,0.15)',
          fill: true,
          tension: 0.35,
          pointRadius: 0
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: { min: 0, max: 100, ticks: { color: '#8892a6' }, grid: { color: '#232b3d' } },
          x: { ticks: { color: '#8892a6' }, grid: { display: false } }
        }
      }
    });

    const donutPresent = stats.present - late;
    new Chart(document.getElementById('donutChart'), {
      type: 'doughnut',
      data: {
        labels: ['Present', 'Absent', 'Late'],
        datasets: [{
          data: [Math.max(donutPresent, 0), stats.absent, late],
          backgroundColor: ['#22c55e', '#ef4444', '#f59e0b'],
          borderWidth: 0
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: '70%',
        plugins: { legend: { position: 'bottom', labels: { color: '#8892a6' } } }
      }
    });
  }
};

function statCard(icon, color, label, value, sub) {
  return `
    <div class="stat-card">
      <div class="stat-icon" style="background:${color}22;color:${color};">${icon}</div>
      <div>
        <div class="stat-label">${label}</div>
        <div class="stat-value">${value}</div>
        <div class="stat-sub" style="color:${color}">${sub}</div>
      </div>
    </div>`;
}

function listRow(rank, name, sub, value, color) {
  return `
    <div class="list-row">
      <div><span class="rank">${rank}.</span>${Utils.esc(name)}<div class="sub" style="margin-left:18px;">${Utils.esc(sub)}</div></div>
      <div style="color:var(--${color});font-weight:700;">${value}</div>
    </div>`;
}

function emptyRow(msg = 'No data yet.') {
  return `<div class="empty-state">${msg}</div>`;
}
