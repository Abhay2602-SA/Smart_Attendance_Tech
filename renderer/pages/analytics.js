window.Pages = window.Pages || {};

window.Pages.analytics = {
  async render(container, user = CurrentUser) {
    const [students, departments, attendance] = await Promise.all([Store.students(), Store.departments(), Store.attendance()]);
    const deptMap = Object.fromEntries(departments.map(d => [d.id, d.name]));

    container.innerHTML = `
      <h2 class="page-title">Analytics</h2>
      <div class="grid-2">
        <div class="panel"><div class="panel-header"><h3>Department-wise Attendance</h3></div><div class="chart-wrap"><canvas id="deptChart"></canvas></div></div>
        <div class="panel"><div class="panel-header"><h3>Overall Distribution</h3></div><div class="chart-wrap"><canvas id="pieChart"></canvas></div></div>
      </div>
      <div class="panel" style="margin-bottom:16px;">
        <div class="panel-header"><h3>30-Day Attendance Trend</h3></div>
        <div class="chart-wrap"><canvas id="monthChart"></canvas></div>
      </div>
      <div class="grid-2">
        <div class="panel"><div class="panel-header"><h3>Top 5 Attendance</h3></div><div class="chart-wrap"><canvas id="topChart"></canvas></div></div>
        <div class="panel"><div class="panel-header"><h3>Lowest 5 Attendance</h3></div><div class="chart-wrap"><canvas id="lowChart"></canvas></div></div>
      </div>
    `;

    // Per-student aggregates
    const perStudent = {};
    attendance.forEach(a => {
      perStudent[a.studentId] = perStudent[a.studentId] || { present: 0, total: 0 };
      perStudent[a.studentId].total++;
      if (a.status !== 'Absent') perStudent[a.studentId].present++;
    });
    const ranked = students.map(s => {
      const rec = perStudent[s.id];
      return { name: s.name, dept: s.department, pct: rec && rec.total ? Math.round((rec.present / rec.total) * 100) : null };
    }).filter(s => s.pct !== null).sort((a, b) => b.pct - a.pct);

    // Department averages
    const deptAgg = {};
    ranked.forEach(r => {
      deptAgg[r.dept] = deptAgg[r.dept] || { sum: 0, n: 0 };
      deptAgg[r.dept].sum += r.pct; deptAgg[r.dept].n++;
    });
    const deptLabels = Object.keys(deptAgg).map(id => deptMap[id] || 'Unknown');
    const deptValues = Object.values(deptAgg).map(v => Math.round(v.sum / v.n));

    new Chart(document.getElementById('deptChart'), {
      type: 'bar',
      data: { labels: deptLabels, datasets: [{ label: 'Avg Attendance %', data: deptValues, backgroundColor: '#6d5cf6', borderRadius: 6 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { y: { min: 0, max: 100, ticks: { color: '#8892a6' }, grid: { color: '#232b3d' } }, x: { ticks: { color: '#8892a6' }, grid: { display: false } } } }
    });

    const totalPresent = attendance.filter(a => a.status === 'Present').length;
    const totalLate = attendance.filter(a => a.status === 'Late').length;
    const totalAbsent = Math.max(students.length * new Set(attendance.map(a => a.date)).size - totalPresent - totalLate, 0);
    new Chart(document.getElementById('pieChart'), {
      type: 'pie',
      data: { labels: ['Present', 'Late', 'Absent'], datasets: [{ data: [totalPresent, totalLate, totalAbsent], backgroundColor: ['#22c55e', '#f59e0b', '#ef4444'] }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { color: '#8892a6' } } } }
    });

    const days = [...Array(30)].map((_, i) => {
      const d = new Date(); d.setDate(d.getDate() - (29 - i)); return d.toISOString().slice(0, 10);
    });
    const monthTrend = days.map(day => {
      const dayRecs = attendance.filter(a => a.date === day && a.status !== 'Absent');
      return students.length ? Math.round((dayRecs.length / students.length) * 100) : 0;
    });
    new Chart(document.getElementById('monthChart'), {
      type: 'line',
      data: { labels: days.map(d => d.slice(5)), datasets: [{ data: monthTrend, borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,0.15)', fill: true, tension: 0.3, pointRadius: 0 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { y: { min: 0, max: 100, ticks: { color: '#8892a6' }, grid: { color: '#232b3d' } }, x: { ticks: { color: '#8892a6', maxTicksLimit: 10 }, grid: { display: false } } } }
    });

    const top5 = ranked.slice(0, 5);
    const low5 = ranked.slice(-5).reverse();
    new Chart(document.getElementById('topChart'), {
      type: 'bar',
      data: { labels: top5.map(s => s.name.split(' ')[0]), datasets: [{ data: top5.map(s => s.pct), backgroundColor: '#22c55e', borderRadius: 6 }] },
      options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { x: { min: 0, max: 100, ticks: { color: '#8892a6' }, grid: { color: '#232b3d' } }, y: { ticks: { color: '#8892a6' }, grid: { display: false } } } }
    });
    new Chart(document.getElementById('lowChart'), {
      type: 'bar',
      data: { labels: low5.map(s => s.name.split(' ')[0]), datasets: [{ data: low5.map(s => s.pct), backgroundColor: '#ef4444', borderRadius: 6 }] },
      options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { x: { min: 0, max: 100, ticks: { color: '#8892a6' }, grid: { color: '#232b3d' } }, y: { ticks: { color: '#8892a6' }, grid: { display: false } } } }
    });
  }
};
