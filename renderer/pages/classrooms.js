window.Pages = window.Pages || {};

window.Pages.classrooms = {
  async render(container, user = CurrentUser) {
    const [allClassrooms, faculty, students] = await Promise.all([Store.classrooms(), Store.faculty(), Store.students()]);
    const facMap = Object.fromEntries(faculty.map(f => [f.id, f.name]));
    const viewOnly = Utils.isViewOnly(user);

    // Row-level scoping: Faculty only manage their own classrooms and can't
    // create new ones or delete — that stays with Administrator.
    const facultyScoped = user.role === 'faculty';
    const classrooms = facultyScoped ? allClassrooms.filter(c => c.faculty === user.linkedId) : allClassrooms;
    const canCreate = user.role === 'administrator';
    const canDelete = user.role === 'administrator';
    const canEdit = !viewOnly; // faculty can edit their own (already filtered above)

    container.innerHTML = `
      <h2 class="page-title">Classrooms</h2>
      ${facultyScoped ? `<div class="sub" style="margin-bottom:10px;">Showing only classrooms assigned to you (${classrooms.length} of ${allClassrooms.length} total). This also serves as your timetable.</div>` : ''}
      <div class="toolbar">
        ${viewOnly ? '<span class="pill blue">View only</span>' : ''}
        ${canCreate ? '<button class="btn sm" id="addRoomBtn" style="margin-left:auto;">+ Add Classroom</button>' : ''}
      </div>
      <div class="grid-3" id="roomGrid"></div>
    `;

    const srcLabel = { webcam: '📷 Built-in / USB Camera', mjpeg: '🌐 IP Camera (MJPEG)', hls: '🌐 IP Camera (HLS)' };

    const grid = document.getElementById('roomGrid');
    grid.innerHTML = classrooms.map(c => `
      <div class="panel">
        <div class="panel-header"><h3>${Utils.esc(c.name)}</h3><span class="pill blue">${Utils.esc(c.cameraId || 'No Camera')}</span></div>
        ${c.campus ? `<div class="sub">🏢 Campus: ${Utils.esc(c.campus)}</div>` : ''}
        <div class="sub">📍 ${Utils.esc(c.location || '—')}</div>
        <div class="sub">📘 ${Utils.esc(c.subject || '—')}</div>
        <div class="sub">👤 ${Utils.esc(facMap[c.faculty] || '—')}</div>
        <div class="sub">🕐 ${Utils.esc(c.scheduleStart || '--:--')} – ${Utils.esc(c.scheduleEnd || '--:--')}</div>
        <div class="sub">${srcLabel[c.streamType] || srcLabel.webcam}</div>
        <div class="sub" style="margin-bottom:10px;">🎓 ${(c.studentIds || []).length} students enrolled</div>
        ${canEdit ? `
        <div class="form-actions" style="margin-top:0;justify-content:flex-start;">
          <button class="btn secondary sm" data-act="edit" data-id="${c.id}">Edit</button>
          ${canDelete ? `<button class="btn danger sm" data-act="del" data-id="${c.id}">Delete</button>` : ''}
        </div>` : ''}
      </div>
    `).join('') || '<div class="empty-state">No classrooms configured yet.</div>';

    grid.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', async () => {
        const room = classrooms.find(c => c.id === btn.dataset.id);
        if (btn.dataset.act === 'edit') return openRoomForm(room, faculty, students);
        if (!confirm(`Delete classroom "${room.name}"?`)) return;
        await window.api.remove('classrooms', room.id);
        Utils.toast('Classroom deleted');
        window.Pages.classrooms.render(container, user);
      });
    });

    if (canCreate) {
      document.getElementById('addRoomBtn').addEventListener('click', () => openRoomForm(null, faculty, students));
    }
  }
};

function openRoomForm(room, faculty, students) {
  const isEdit = !!room;
  const selectedIds = new Set(room?.studentIds || []);
  const streamType = room?.streamType || 'webcam';
  Utils.openModal(`
    <h3>${isEdit ? 'Edit Classroom' : 'Add Classroom'}</h3>
    <div class="form-row"><label>Classroom / Section Name</label><input id="r_name" value="${Utils.esc(room?.name || '')}" placeholder="e.g. CSE 3rd Year - Room 301" /></div>
    <div class="form-row"><label>Camera ID / Label</label><input id="r_cam" value="${Utils.esc(room?.cameraId || '')}" placeholder="CAM 04" /></div>
    <div class="form-row">
      <label>Camera Source</label>
      <select id="r_streamType">
        <option value="webcam" ${streamType === 'webcam' ? 'selected' : ''}>Built-in / USB Webcam</option>
        <option value="mjpeg" ${streamType === 'mjpeg' ? 'selected' : ''}>IP Camera — MJPEG stream URL</option>
        <option value="hls" ${streamType === 'hls' ? 'selected' : ''}>IP Camera — HLS (.m3u8) URL</option>
      </select>
    </div>
    <div class="form-row" id="streamUrlRow" style="display:${streamType === 'webcam' ? 'none' : 'block'};">
      <label>Stream URL</label>
      <input id="r_streamUrl" value="${Utils.esc(room?.streamUrl || '')}" placeholder="http://192.168.1.50:8080/video" />
      <div class="sub" style="margin-top:4px;">
        Raw RTSP (rtsp://…) can't play directly in a browser window. Point this at an
        MJPEG/HLS URL — most IP cameras/NVRs expose one directly, or run a small
        restreamer (e.g. <b>MediaMTX</b> or <b>go2rtc</b>) to convert your RTSP feed
        into HLS/MJPEG first, then use that URL here.
      </div>
    </div>
    <div class="form-row"><label>Location</label><input id="r_loc" value="${Utils.esc(room?.location || '')}" /></div>
    <div class="form-row"><label>Campus <span class="sub">(optional — for multi-campus institutions)</span></label><input id="r_campus" value="${Utils.esc(room?.campus || '')}" placeholder="e.g. North Campus" /></div>
    <div class="form-row"><label>Subject</label><input id="r_subject" value="${Utils.esc(room?.subject || '')}" /></div>
    <div class="form-row"><label>Faculty</label>
      <select id="r_faculty"><option value="">—</option>
        ${faculty.map(f => `<option value="${f.id}" ${room?.faculty === f.id ? 'selected' : ''}>${Utils.esc(f.name)}</option>`).join('')}
      </select>
    </div>
    <div class="form-row" style="display:flex;gap:10px;">
      <div style="flex:1;"><label>Start Time</label><input type="time" id="r_start" value="${room?.scheduleStart || ''}" /></div>
      <div style="flex:1;"><label>End Time</label><input type="time" id="r_end" value="${room?.scheduleEnd || ''}" /></div>
    </div>
    <div class="form-row">
      <label>Enrolled Students (${selectedIds.size} selected)</label>
      <div style="max-height:160px;overflow-y:auto;border:1px solid var(--border);border-radius:8px;padding:8px;">
        ${students.map(s => `
          <label style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:13px;">
            <input type="checkbox" class="r_student" value="${s.id}" ${selectedIds.has(s.id) ? 'checked' : ''}/>
            ${Utils.esc(s.name)} <span class="sub">(${Utils.esc(s.rollNo || '—')})</span>
          </label>
        `).join('') || '<div class="sub">No students yet — add students first.</div>'}
      </div>
    </div>
    <div class="form-actions">
      <button class="btn secondary" id="rCancel">Cancel</button>
      <button class="btn" id="rSave">${isEdit ? 'Save' : 'Add'}</button>
    </div>
  `);

  document.getElementById('r_streamType').addEventListener('change', (e) => {
    document.getElementById('streamUrlRow').style.display = e.target.value === 'webcam' ? 'none' : 'block';
  });

  document.getElementById('rCancel').addEventListener('click', Utils.closeModal);
  document.getElementById('rSave').addEventListener('click', async () => {
    const studentIds = Array.from(document.querySelectorAll('.r_student:checked')).map(el => el.value);
    const payload = {
      name: document.getElementById('r_name').value.trim(),
      cameraId: document.getElementById('r_cam').value.trim(),
      streamType: document.getElementById('r_streamType').value,
      streamUrl: document.getElementById('r_streamUrl').value.trim(),
      location: document.getElementById('r_loc').value.trim(),
      campus: document.getElementById('r_campus').value.trim(),
      subject: document.getElementById('r_subject').value.trim(),
      faculty: document.getElementById('r_faculty').value,
      scheduleStart: document.getElementById('r_start').value,
      scheduleEnd: document.getElementById('r_end').value,
      studentIds
    };
    if (!payload.name) { Utils.toast('Classroom name is required', true); return; }
    if (payload.streamType !== 'webcam' && !payload.streamUrl) { Utils.toast('Enter a stream URL for IP cameras', true); return; }
    if (isEdit) await window.api.update('classrooms', room.id, payload);
    else await window.api.insert('classrooms', payload);
    Utils.toast(isEdit ? 'Classroom updated' : 'Classroom added');
    Utils.closeModal();
    window.Pages.classrooms.render(document.getElementById('content'));
  });
}
