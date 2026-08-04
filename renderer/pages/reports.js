window.Pages = window.Pages || {};

window.Pages.reports = {
  async render(container, user = CurrentUser) {
    const allClassrooms = await Store.classrooms();
    const allStudents = await Store.students();

    // Row-level scoping: Faculty only report on their own classrooms/students.
    const facultyScoped = user.role === 'faculty';
    const classrooms = facultyScoped ? allClassrooms.filter(c => c.faculty === user.linkedId) : allClassrooms;
    const scopedClassroomIds = new Set(classrooms.map(c => c.id));
    const students = facultyScoped
      ? allStudents.filter(s => classrooms.some(c => (c.studentIds || []).includes(s.id)))
      : allStudents;

    container.innerHTML = `
      <h2 class="page-title">Reports</h2>
      ${facultyScoped ? `<div class="sub" style="margin-bottom:10px;">Scoped to your ${classrooms.length} classroom(s).</div>` : ''}
      <div class="toolbar">
        <select id="reportType">
          <option value="daily">Daily Report</option>
          <option value="range">Custom Range</option>
          <option value="student">Student Report</option>
          <option value="defaulter">Defaulter List (&lt; 75%)</option>
        </select>
        <input type="date" id="fromDate" value="${Utils.todayISO()}" />
        <input type="date" id="toDate" value="${Utils.todayISO()}" />
        <select id="classroomFilter"><option value="">All Classrooms</option>
          ${classrooms.map(c => `<option value="${c.id}">${Utils.esc(c.name)}</option>`).join('')}
        </select>
        <select id="studentFilter" style="display:none;"><option value="">Select student…</option>
          ${students.map(s => `<option value="${s.id}">${Utils.esc(s.name)}</option>`).join('')}
        </select>
        <button class="btn sm" id="genBtn">Generate</button>
        <button class="btn secondary sm" id="exportRepBtn" style="margin-left:auto;">📤 Export CSV</button>
      </div>
      <div class="panel">
        <div id="reportSummary" class="sub" style="margin-bottom:10px;"></div>
        <table>
          <thead><tr><th>Date</th><th>Student</th><th>Roll No</th><th>Classroom</th><th>Time</th><th>Status</th><th>Confidence</th></tr></thead>
          <tbody id="reportTbody"></tbody>
        </table>
        <div id="reportEmpty"></div>
      </div>
    `;

    let currentRows = [];

    document.getElementById('reportType').addEventListener('change', (e) => {
      document.getElementById('studentFilter').style.display = e.target.value === 'student' ? 'inline-block' : 'none';
    });

    async function generate() {
      const type = document.getElementById('reportType').value;
      const from = document.getElementById('fromDate').value;
      const to = document.getElementById('toDate').value;
      const classroomId = document.getElementById('classroomFilter').value;
      const studentId = document.getElementById('studentFilter').value;

      let rows = await Store.attendanceJoined();
      if (facultyScoped) rows = rows.filter(r => scopedClassroomIds.has(r.classroomId));

      if (type === 'daily') {
        rows = rows.filter(r => r.date === (from || Utils.todayISO()));
      } else if (type === 'range') {
        rows = rows.filter(r => r.date >= from && r.date <= to);
      } else if (type === 'student') {
        if (studentId) rows = rows.filter(r => r.studentId === studentId);
      } else if (type === 'defaulter') {
        const perStudent = {};
        rows.forEach(r => {
          perStudent[r.studentId] = perStudent[r.studentId] || { present: 0, total: 0, name: r.studentName, rollNo: r.rollNo };
          perStudent[r.studentId].total++;
          if (r.status !== 'Absent') perStudent[r.studentId].present++;
        });
        const defaulters = Object.entries(perStudent)
          .map(([id, v]) => ({ id, ...v, pct: v.total ? Math.round((v.present / v.total) * 100) : 0 }))
          .filter(v => v.pct < 75);
        renderDefaulters(defaulters);
        currentRows = defaulters;
        return;
      }

      if (classroomId) rows = rows.filter(r => r.classroomId === classroomId);

      renderAttendanceTable(rows);
      currentRows = rows;
    }

    function renderAttendanceTable(rows) {
      const tbody = document.getElementById('reportTbody');
      const empty = document.getElementById('reportEmpty');
      document.getElementById('reportSummary').textContent = `${rows.length} record(s) found`;
      document.querySelector('thead').innerHTML = `<tr><th>Date</th><th>Student</th><th>Roll No</th><th>Classroom</th><th>Time</th><th>Status</th><th>Confidence</th></tr>`;
      if (!rows.length) { tbody.innerHTML = ''; empty.innerHTML = '<div class="empty-state">No records match these filters.</div>'; return; }
      empty.innerHTML = '';
      tbody.innerHTML = rows.map(r => `
        <tr>
          <td>${Utils.esc(r.date)}</td>
          <td>${Utils.esc(r.studentName)}</td>
          <td>${Utils.esc(r.rollNo)}</td>
          <td>${Utils.esc(r.classroomName)}</td>
          <td>${Utils.esc(r.time || '')}</td>
          <td><span class="pill ${r.status === 'Present' ? 'green' : r.status === 'Late' ? 'orange' : 'red'}">${r.status}</span></td>
          <td>${r.confidence ? Math.round(r.confidence * 100) + '%' : '—'}</td>
        </tr>
      `).join('');
    }

    function renderDefaulters(rows) {
      const tbody = document.getElementById('reportTbody');
      const empty = document.getElementById('reportEmpty');
      document.getElementById('reportSummary').textContent = `${rows.length} student(s) below 75% attendance`;
      document.querySelector('thead').innerHTML = `<tr><th>Student</th><th>Roll No</th><th>Sessions Present</th><th>Total Sessions</th><th>Attendance %</th></tr>`;
      if (!rows.length) { tbody.innerHTML = ''; empty.innerHTML = '<div class="empty-state">No defaulters found — nice!</div>'; return; }
      empty.innerHTML = '';
      tbody.innerHTML = rows.map(r => `
        <tr>
          <td>${Utils.esc(r.name)}</td>
          <td>${Utils.esc(r.rollNo)}</td>
          <td>${r.present}</td>
          <td>${r.total}</td>
          <td><span class="pill red">${r.pct}%</span></td>
        </tr>
      `).join('');
    }

    document.getElementById('genBtn').addEventListener('click', generate);
    document.getElementById('exportRepBtn').addEventListener('click', async () => {
      if (!currentRows.length) { Utils.toast('Generate a report first', true); return; }
      const type = document.getElementById('reportType').value;
      const columns = type === 'defaulter'
        ? [{ key: 'name', label: 'Student' }, { key: 'rollNo', label: 'Roll No' }, { key: 'present', label: 'Present' }, { key: 'total', label: 'Total' }, { key: 'pct', label: 'Attendance %' }]
        : [{ key: 'date', label: 'Date' }, { key: 'studentName', label: 'Student' }, { key: 'rollNo', label: 'Roll No' }, { key: 'classroomName', label: 'Classroom' }, { key: 'time', label: 'Time' }, { key: 'status', label: 'Status' }];
      const csv = Utils.toCsv(currentRows, columns);
      const res = await window.api.exportCsv(`report-${type}-${Date.now()}.csv`, csv);
      if (res.ok) Utils.toast('Exported to ' + res.filePath);
    });

    generate();
  }
};
