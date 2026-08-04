window.Pages = window.Pages || {};

window.Pages.visitors = {
  async render(container, user = CurrentUser) {
    const visitors = (await window.api.getAll('visitors')).slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const viewOnly = Utils.isViewOnly(user);

    container.innerHTML = `
      <h2 class="page-title">Visitor Management</h2>
      <div class="toolbar">
        ${viewOnly ? '<span class="pill blue">View only</span>' : '<button class="btn sm" id="checkInBtn" style="margin-left:auto;">+ Check In Visitor</button>'}
      </div>
      <div class="panel">
        <table>
          <thead><tr><th></th><th>Name</th><th>Purpose</th><th>Host</th><th>Check-in</th><th>Check-out</th>${viewOnly ? '' : '<th>Actions</th>'}</tr></thead>
          <tbody id="visitorsTbody"></tbody>
        </table>
        <div id="visitorsEmpty"></div>
      </div>
    `;

    const tbody = document.getElementById('visitorsTbody');
    const empty = document.getElementById('visitorsEmpty');
    if (!visitors.length) {
      empty.innerHTML = '<div class="empty-state">No visitors logged yet.</div>';
    } else {
      empty.innerHTML = '';
      tbody.innerHTML = visitors.map(v => `
        <tr>
          <td><div class="small-avatar">${v.photo ? `<img src="${v.photo}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;">` : Utils.initials(v.name)}</div></td>
          <td>${Utils.esc(v.name)}<div class="sub">${Utils.esc(v.phone || '')}</div></td>
          <td>${Utils.esc(v.purpose || '—')}</td>
          <td>${Utils.esc(v.host || '—')}</td>
          <td class="sub">${Utils.formatDate(v.checkInAt)} ${Utils.formatTime(v.checkInAt)}</td>
          <td>${v.checkOutAt ? `<span class="sub">${Utils.formatDate(v.checkOutAt)} ${Utils.formatTime(v.checkOutAt)}</span>` : '<span class="pill orange">On premises</span>'}</td>
          ${viewOnly ? '' : `<td>${!v.checkOutAt ? `<button class="btn secondary sm" data-id="${v.id}">Check Out</button>` : ''}</td>`}
        </tr>
      `).join('');
      tbody.querySelectorAll('button[data-id]').forEach(btn => {
        btn.addEventListener('click', async () => {
          await window.api.update('visitors', btn.dataset.id, { checkOutAt: new Date().toISOString() });
          Utils.toast('Visitor checked out');
          window.Pages.visitors.render(container, user);
        });
      });
    }

    if (!viewOnly) {
      document.getElementById('checkInBtn').addEventListener('click', () => openVisitorForm(container, user));
    }
  }
};

function openVisitorForm(container, user) {
  Utils.openModal(`
    <h3>Check In Visitor</h3>
    <div class="cam-feed" style="height:200px;">
      <video id="visitorVideo" autoplay muted playsinline></video>
    </div>
    <div class="sub" style="margin:8px 0;">Optional: capture a photo for the visitor log.</div>
    <button class="btn secondary sm" id="captureVisitorPhoto" style="margin-bottom:12px;">📷 Capture Photo</button>
    <div id="visitorPhotoPreview"></div>
    <div class="form-row"><label>Full Name</label><input id="v_name" /></div>
    <div class="form-row"><label>Phone</label><input id="v_phone" /></div>
    <div class="form-row"><label>Purpose of Visit</label><input id="v_purpose" placeholder="e.g. Parent meeting, Interview, Delivery" /></div>
    <div class="form-row"><label>Host (person they're visiting)</label><input id="v_host" /></div>
    <div class="form-actions">
      <button class="btn secondary" id="vCancel">Cancel</button>
      <button class="btn" id="vSave">Check In</button>
    </div>
  `);

  const video = document.getElementById('visitorVideo');
  let stream = null;
  let capturedPhoto = '';

  navigator.mediaDevices.getUserMedia({ video: { width: 400, height: 260 } })
    .then(s => { stream = s; video.srcObject = s; })
    .catch(() => { document.querySelector('.cam-feed').innerHTML = '<div class="cam-placeholder">Camera unavailable — photo is optional.</div>'; });

  function stopCam() { if (stream) stream.getTracks().forEach(t => t.stop()); }

  document.getElementById('captureVisitorPhoto').addEventListener('click', () => {
    if (!video.videoWidth) { Utils.toast('Camera not ready yet', true); return; }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    capturedPhoto = canvas.toDataURL('image/jpeg', 0.7);
    document.getElementById('visitorPhotoPreview').innerHTML = `<img src="${capturedPhoto}" style="width:60px;height:60px;border-radius:50%;object-fit:cover;margin-bottom:10px;" />`;
  });

  document.getElementById('vCancel').addEventListener('click', () => { stopCam(); Utils.closeModal(); });
  document.getElementById('vSave').addEventListener('click', async () => {
    const name = document.getElementById('v_name').value.trim();
    if (!name) { Utils.toast('Name is required', true); return; }
    await window.api.insert('visitors', {
      name,
      phone: document.getElementById('v_phone').value.trim(),
      purpose: document.getElementById('v_purpose').value.trim(),
      host: document.getElementById('v_host').value.trim(),
      photo: capturedPhoto,
      checkInAt: new Date().toISOString(),
      checkOutAt: null
    });
    Utils.toast('Visitor checked in');
    stopCam();
    Utils.closeModal();
    window.Pages.visitors.render(container, user);
  });
}
