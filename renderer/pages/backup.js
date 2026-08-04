window.Pages = window.Pages || {};

window.Pages.backup = {
  async render(container, user = CurrentUser) {
    const [students, attendance, faculty, classrooms] = await Promise.all([
      Store.students(), Store.attendance(), Store.faculty(), Store.classrooms()
    ]);

    container.innerHTML = `
      <h2 class="page-title">Backup &amp; Restore</h2>
      <div class="grid-2">
        <div class="panel">
          <div class="panel-header"><h3>Database Snapshot</h3></div>
          <div class="list-row"><div>Students</div><div>${students.length}</div></div>
          <div class="list-row"><div>Faculty</div><div>${faculty.length}</div></div>
          <div class="list-row"><div>Classrooms</div><div>${classrooms.length}</div></div>
          <div class="list-row"><div>Attendance Records</div><div>${attendance.length}</div></div>
        </div>
        <div class="panel">
          <div class="panel-header"><h3>Actions</h3></div>
          <p class="sub">Export a full JSON backup of all students, faculty, classrooms, attendance, and settings. Import restores from a previously exported file, replacing current data.</p>
          <div style="display:flex;gap:10px;margin-top:14px;">
            <button class="btn" id="exportAllBtn">⬇ Export Full Backup</button>
            <button class="btn secondary" id="importAllBtn">⬆ Import Backup</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('exportAllBtn').addEventListener('click', async () => {
      const res = await window.api.exportBackup();
      if (res.ok) Utils.toast('Backup saved to ' + res.filePath);
    });

    document.getElementById('importAllBtn').addEventListener('click', async () => {
      if (!confirm('Importing will replace all current data with the backup file contents. Continue?')) return;
      const res = await window.api.importBackup();
      if (res.ok) {
        Utils.toast('Backup restored');
        window.Pages.backup.render(container);
      }
    });
  }
};
