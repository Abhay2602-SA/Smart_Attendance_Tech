window.Pages = window.Pages || {};

window.Pages.students = {
  async render(container, user = CurrentUser) {
    const [allStudents, departments, classrooms] = await Promise.all([Store.students(), Store.departments(), Store.classrooms()]);
    const viewOnly = Utils.isViewOnly(user);

    // Row-level scoping: Faculty only see/manage students enrolled in their
    // own classrooms. Admin/HOD/Principal see everyone (HOD/Principal are
    // still read-only via viewOnly above).
    let students = allStudents;
    let facultyScoped = false;
    if (user.role === 'faculty') {
      const ownRoomIds = new Set(classrooms.filter(c => c.faculty === user.linkedId).map(c => c.id));
      const ownStudentIds = new Set(classrooms.filter(c => ownRoomIds.has(c.id)).flatMap(c => c.studentIds || []));
      students = allStudents.filter(s => ownStudentIds.has(s.id));
      facultyScoped = true;
    }
    const canWrite = !viewOnly; // faculty can still edit/enroll faces for their own students, just can't create/import/delete
    const canCreate = user.role === 'administrator';

    container.innerHTML = `
      <h2 class="page-title">Students</h2>
      ${facultyScoped ? `<div class="sub" style="margin-bottom:10px;">Showing only students enrolled in your classrooms (${students.length} of ${allStudents.length} total).</div>` : ''}
      <div class="toolbar">
        <input id="studentSearchInput" placeholder="Search by name, roll no, reg no..." style="min-width:260px;" />
        <select id="deptFilter"><option value="">All Departments</option>
          ${departments.map(d => `<option value="${d.id}">${Utils.esc(d.name)}</option>`).join('')}
        </select>
        ${viewOnly ? '<span class="pill blue" style="margin-left:6px;">View only</span>' : ''}
        ${canCreate ? '<button class="btn secondary sm" id="importBtn">📥 Import Excel</button>' : ''}
        <button class="btn secondary sm" id="exportBtn">📤 Export CSV</button>
        ${canCreate ? '<button class="btn sm" id="addBtn" style="margin-left:auto;">+ Add Student</button>' : ''}
      </div>
      <div class="panel">
        <table>
          <thead><tr>
            <th></th><th>Name</th><th>Roll No</th><th>Department</th><th>Sem</th><th>Section</th><th>Face</th>${viewOnly ? '' : '<th>Actions</th>'}
          </tr></thead>
          <tbody id="studentsTbody"></tbody>
        </table>
        <div id="studentsEmpty"></div>
      </div>
    `;

    const deptMap = Object.fromEntries(departments.map(d => [d.id, d.name]));

    const renderRows = (list) => {
      const tbody = document.getElementById('studentsTbody');
      const empty = document.getElementById('studentsEmpty');
      if (!list.length) {
        tbody.innerHTML = '';
        empty.innerHTML = '<div class="empty-state">No students found.</div>';
        return;
      }
      empty.innerHTML = '';
      tbody.innerHTML = list.map(s => `
        <tr>
          <td><div class="small-avatar">${s.photo ? `<img src="${s.photo}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;">` : Utils.initials(s.name)}</div></td>
          <td>${Utils.esc(s.name)}<div class="sub">${Utils.esc(s.email || '')}</div></td>
          <td>${Utils.esc(s.rollNo || '—')}</td>
          <td>${Utils.esc(deptMap[s.department] || '—')}</td>
          <td>${Utils.esc(s.semester || '—')}</td>
          <td>${Utils.esc(s.section || '—')}</td>
          <td>${s.faceDescriptor && s.faceDescriptor.length ? '<span class="pill green">Enrolled</span>' : '<span class="pill red">Not enrolled</span>'}</td>
          ${viewOnly ? '' : `
          <td>
            <button class="btn secondary sm" data-act="face" data-id="${s.id}">Face</button>
            <button class="btn secondary sm" data-act="id" data-id="${s.id}">ID Card</button>
            <button class="btn secondary sm" data-act="edit" data-id="${s.id}">Edit</button>
            ${canCreate ? `<button class="btn danger sm" data-act="del" data-id="${s.id}">Del</button>` : ''}
          </td>`}
        </tr>
      `).join('');

      tbody.querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', () => onAction(btn.dataset.act, btn.dataset.id, list));
      });
    };

    const applyFilters = () => {
      const q = document.getElementById('studentSearchInput').value.trim().toLowerCase();
      const dept = document.getElementById('deptFilter').value;
      let list = students;
      if (dept) list = list.filter(s => s.department === dept);
      if (q) {
        list = list.filter(s =>
          (s.name || '').toLowerCase().includes(q) ||
          (s.rollNo || '').toLowerCase().includes(q) ||
          (s.regNo || '').toLowerCase().includes(q)
        );
      }
      renderRows(list);
    };

    renderRows(students);
    document.getElementById('studentSearchInput').addEventListener('input', Utils.debounce(applyFilters, 150));
    document.getElementById('deptFilter').addEventListener('change', applyFilters);

    if (canCreate) {
      document.getElementById('addBtn').addEventListener('click', () => openStudentForm(null, departments));
      document.getElementById('importBtn').addEventListener('click', () => importStudents(departments));
    }
    document.getElementById('exportBtn').addEventListener('click', () => exportStudents(students, deptMap));

    async function onAction(act, id, list) {
      const student = list.find(s => s.id === id);
      if (act === 'edit') return openStudentForm(student, departments);
      if (act === 'face') return openFaceEnroll(student);
      if (act === 'id') return window.api.openIdCard({
        name: student.name, rollNo: student.rollNo, regNo: student.regNo,
        department: deptMap[student.department] || '', semester: student.semester,
        section: student.section, photo: student.photo || ''
      });
      if (act === 'del') {
        if (!confirm(`Delete ${student.name}? This also removes them from any classroom rosters.`)) return;
        await window.api.remove('students', id);
        Utils.toast('Student deleted');
        window.Pages.students.render(container, user);
      }
    }
  }
};

function openStudentForm(student, departments) {
  const isEdit = !!student;
  Utils.openModal(`
    <h3>${isEdit ? 'Edit Student' : 'Add Student'}</h3>
    <div class="form-row"><label>Full Name</label><input id="f_name" value="${Utils.esc(student?.name || '')}" /></div>
    <div class="form-row"><label>Roll Number</label><input id="f_rollNo" value="${Utils.esc(student?.rollNo || '')}" /></div>
    <div class="form-row"><label>Registration Number</label><input id="f_regNo" value="${Utils.esc(student?.regNo || '')}" /></div>
    <div class="form-row"><label>Department</label>
      <select id="f_department">
        <option value="">—</option>
        ${departments.map(d => `<option value="${d.id}" ${student?.department === d.id ? 'selected' : ''}>${Utils.esc(d.name)}</option>`).join('')}
      </select>
    </div>
    <div class="form-row"><label>Semester</label><input id="f_semester" value="${Utils.esc(student?.semester || '')}" /></div>
    <div class="form-row"><label>Section</label><input id="f_section" value="${Utils.esc(student?.section || '')}" /></div>
    <div class="form-row"><label>Email</label><input id="f_email" value="${Utils.esc(student?.email || '')}" /></div>
    <div class="form-row"><label>Phone</label><input id="f_phone" value="${Utils.esc(student?.phone || '')}" /></div>
    <div class="form-row" style="border-top:1px solid var(--border);padding-top:12px;">
      <label>Parent / Guardian Email <span class="sub">(optional, used for parent alerts)</span></label>
      <input id="f_parentEmail" value="${Utils.esc(student?.parentEmail || '')}" />
    </div>
    <div class="form-row">
      <label>Parent / Guardian Phone <span class="sub">(optional, used for parent SMS alerts)</span></label>
      <input id="f_parentPhone" value="${Utils.esc(student?.parentPhone || '')}" />
    </div>
    <div class="form-actions">
      <button class="btn secondary" id="cancelBtn">Cancel</button>
      <button class="btn" id="saveBtn">${isEdit ? 'Save Changes' : 'Add Student'}</button>
    </div>
  `);
  document.getElementById('cancelBtn').addEventListener('click', Utils.closeModal);
  document.getElementById('saveBtn').addEventListener('click', async () => {
    const payload = {
      name: document.getElementById('f_name').value.trim(),
      rollNo: document.getElementById('f_rollNo').value.trim(),
      regNo: document.getElementById('f_regNo').value.trim(),
      department: document.getElementById('f_department').value,
      semester: document.getElementById('f_semester').value.trim(),
      section: document.getElementById('f_section').value.trim(),
      email: document.getElementById('f_email').value.trim(),
      phone: document.getElementById('f_phone').value.trim(),
      parentEmail: document.getElementById('f_parentEmail').value.trim(),
      parentPhone: document.getElementById('f_parentPhone').value.trim()
    };
    if (!payload.name) { Utils.toast('Name is required', true); return; }
    if (isEdit) await window.api.update('students', student.id, payload);
    else await window.api.insert('students', payload);
    Utils.toast(isEdit ? 'Student updated' : 'Student added');
    Utils.closeModal();
    window.Pages.students.render(document.getElementById('content'));
  });
}

async function openFaceEnroll(student) {
  Utils.openModal(`
    <h3>Enroll Face — ${Utils.esc(student.name)}</h3>
    <div class="cam-feed" style="height:260px;">
      <video id="enrollVideo" autoplay muted playsinline></video>
      <canvas id="enrollCanvas" class="cam-overlay-canvas"></canvas>
    </div>
    <div id="enrollStatus" class="sub" style="margin:10px 0;">Loading camera & AI models…</div>
    <div id="enrollWarnings"></div>
    <div class="form-actions">
      <button class="btn secondary" id="closeEnroll">Close</button>
      <button class="btn" id="captureBtn" disabled>Capture Face</button>
    </div>
  `);

  const video = document.getElementById('enrollVideo');
  const canvas = document.getElementById('enrollCanvas');
  const status = document.getElementById('enrollStatus');
  const warningsEl = document.getElementById('enrollWarnings');
  const captureBtn = document.getElementById('captureBtn');
  let stream = null;
  let liveCheckHandle = null;
  let lastDetection = null;

  document.getElementById('closeEnroll').addEventListener('click', () => {
    if (liveCheckHandle) clearTimeout(liveCheckHandle);
    if (stream) stream.getTracks().forEach(t => t.stop());
    Utils.closeModal();
  });

  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: 480, height: 360 } });
    video.srcObject = stream;
    await FaceEngine.ensureModelsLoaded();
    status.textContent = 'Position your face inside the frame…';
    captureBtn.disabled = false;
    runLiveQualityCheck();
  } catch (err) {
    status.textContent = 'Could not access camera or load AI models: ' + err.message +
      ' (face recognition requires camera permission and internet access on first run to fetch models).';
    return;
  }

  async function runLiveQualityCheck() {
    const detection = await FaceEngine.detectSingle(video).catch(() => null);
    lastDetection = detection;
    const { ok, warnings } = FaceEngine.qualityCheck(detection);
    if (ok) {
      status.textContent = '✅ Looks good — ready to capture.';
      warningsEl.innerHTML = '';
    } else {
      status.textContent = 'Adjust before capturing:';
      warningsEl.innerHTML = warnings.map(w => `<div class="sub" style="color:var(--orange);">⚠ ${Utils.esc(w)}</div>`).join('');
    }
    liveCheckHandle = setTimeout(runLiveQualityCheck, 500);
  }

  captureBtn.addEventListener('click', async () => {
    if (liveCheckHandle) clearTimeout(liveCheckHandle);
    captureBtn.disabled = true;
    status.textContent = 'Analyzing face…';
    const detection = lastDetection || await FaceEngine.detectSingle(video);
    if (!detection) {
      status.textContent = 'No face detected clearly. Try better lighting and face the camera directly.';
      captureBtn.disabled = false;
      runLiveQualityCheck();
      return;
    }
    const { warnings } = FaceEngine.qualityCheck(detection);
    if (warnings.length && !confirm('Enrollment quality warnings:\n\n' + warnings.join('\n') + '\n\nCapture anyway?')) {
      captureBtn.disabled = false;
      runLiveQualityCheck();
      return;
    }
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const photo = canvas.toDataURL('image/jpeg', 0.7);

    await window.api.update('students', student.id, {
      faceDescriptor: Array.from(detection.descriptor),
      photo,
      faceEnrolledAt: new Date().toISOString()
    });
    Utils.toast('Face enrolled successfully');
    if (stream) stream.getTracks().forEach(t => t.stop());
    Utils.closeModal();
    window.Pages.students.render(document.getElementById('content'));
  });
}

async function importStudents(departments) {
  const res = await window.api.importExcel();
  if (!res.ok) return;
  const deptByCode = Object.fromEntries(departments.map(d => [d.code.toLowerCase(), d.id]));
  const rows = res.rows.map(r => ({
    name: r.Name || r.name || '',
    rollNo: String(r.RollNo || r['Roll No'] || r.rollNo || ''),
    regNo: String(r.RegNo || r['Reg No'] || r.regNo || ''),
    department: deptByCode[String(r.Department || r.department || '').toLowerCase()] || '',
    semester: String(r.Semester || r.semester || ''),
    section: String(r.Section || r.section || ''),
    email: r.Email || r.email || '',
    phone: String(r.Phone || r.phone || '')
  })).filter(r => r.name);
  if (!rows.length) { Utils.toast('No valid rows found in file', true); return; }
  await window.api.bulkInsert('students', rows);
  Utils.toast(`Imported ${rows.length} students`);
  window.Pages.students.render(document.getElementById('content'));
}

async function exportStudents(students, deptMap) {
  const csv = Utils.toCsv(
    students.map(s => ({ ...s, departmentName: deptMap[s.department] || '' })),
    [
      { key: 'name', label: 'Name' },
      { key: 'rollNo', label: 'Roll No' },
      { key: 'regNo', label: 'Reg No' },
      { key: 'departmentName', label: 'Department' },
      { key: 'semester', label: 'Semester' },
      { key: 'section', label: 'Section' },
      { key: 'email', label: 'Email' },
      { key: 'phone', label: 'Phone' }
    ]
  );
  const res = await window.api.exportCsv('students.csv', csv);
  if (res.ok) Utils.toast('Exported to ' + res.filePath);
}
