window.Pages = window.Pages || {};

window.Pages.faculty = {
  async render(container, user = CurrentUser) {
    const [faculty, departments] = await Promise.all([Store.faculty(), Store.departments()]);
    const deptMap = Object.fromEntries(departments.map(d => [d.id, d.name]));
    const viewOnly = Utils.isViewOnly(user);

    container.innerHTML = `
      <h2 class="page-title">Faculty</h2>
      <div class="toolbar">
        <input id="facSearch" placeholder="Search faculty..." style="min-width:260px;" />
        ${viewOnly ? '<span class="pill blue">View only</span>' : '<button class="btn sm" id="addFacBtn" style="margin-left:auto;">+ Add Faculty</button>'}
      </div>
      <div class="panel">
        <table>
          <thead><tr><th></th><th>Name</th><th>Department</th><th>Subjects</th><th>Email</th>${viewOnly ? '' : '<th>Actions</th>'}</tr></thead>
          <tbody id="facTbody"></tbody>
        </table>
        <div id="facEmpty"></div>
      </div>
    `;

    const render = (list) => {
      const tbody = document.getElementById('facTbody');
      const empty = document.getElementById('facEmpty');
      if (!list.length) { tbody.innerHTML = ''; empty.innerHTML = '<div class="empty-state">No faculty found.</div>'; return; }
      empty.innerHTML = '';
      tbody.innerHTML = list.map(f => `
        <tr>
          <td><div class="small-avatar">${Utils.initials(f.name)}</div></td>
          <td>${Utils.esc(f.name)}</td>
          <td>${Utils.esc(deptMap[f.department] || '—')}</td>
          <td>${Utils.esc((f.subjects || []).join(', '))}</td>
          <td>${Utils.esc(f.email || '—')}</td>
          ${viewOnly ? '' : `
          <td>
            <button class="btn secondary sm" data-act="edit" data-id="${f.id}">Edit</button>
            <button class="btn danger sm" data-act="del" data-id="${f.id}">Del</button>
          </td>`}
        </tr>
      `).join('');
      tbody.querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', async () => {
          const item = list.find(x => x.id === btn.dataset.id);
          if (btn.dataset.act === 'edit') return openFacultyForm(item, departments);
          if (!confirm(`Delete ${item.name}?`)) return;
          await window.api.remove('faculty', item.id);
          Utils.toast('Faculty removed');
          window.Pages.faculty.render(container, user);
        });
      });
    };

    render(faculty);
    document.getElementById('facSearch').addEventListener('input', Utils.debounce(() => {
      const q = document.getElementById('facSearch').value.toLowerCase();
      render(faculty.filter(f => (f.name || '').toLowerCase().includes(q)));
    }, 150));
    if (!viewOnly) {
      document.getElementById('addFacBtn').addEventListener('click', () => openFacultyForm(null, departments));
    }
  }
};

function openFacultyForm(faculty, departments) {
  const isEdit = !!faculty;
  Utils.openModal(`
    <h3>${isEdit ? 'Edit Faculty' : 'Add Faculty'}</h3>
    <div class="form-row"><label>Full Name</label><input id="ff_name" value="${Utils.esc(faculty?.name || '')}" /></div>
    <div class="form-row"><label>Department</label>
      <select id="ff_dept"><option value="">—</option>
        ${departments.map(d => `<option value="${d.id}" ${faculty?.department === d.id ? 'selected' : ''}>${Utils.esc(d.name)}</option>`).join('')}
      </select>
    </div>
    <div class="form-row"><label>Subjects (comma separated)</label><input id="ff_subjects" value="${Utils.esc((faculty?.subjects || []).join(', '))}" /></div>
    <div class="form-row"><label>Email</label><input id="ff_email" value="${Utils.esc(faculty?.email || '')}" /></div>
    <div class="form-row"><label>Phone</label><input id="ff_phone" value="${Utils.esc(faculty?.phone || '')}" /></div>
    <div class="form-actions">
      <button class="btn secondary" id="ffCancel">Cancel</button>
      <button class="btn" id="ffSave">${isEdit ? 'Save Changes' : 'Add Faculty'}</button>
    </div>
  `);
  document.getElementById('ffCancel').addEventListener('click', Utils.closeModal);
  document.getElementById('ffSave').addEventListener('click', async () => {
    const payload = {
      name: document.getElementById('ff_name').value.trim(),
      department: document.getElementById('ff_dept').value,
      subjects: document.getElementById('ff_subjects').value.split(',').map(s => s.trim()).filter(Boolean),
      email: document.getElementById('ff_email').value.trim(),
      phone: document.getElementById('ff_phone').value.trim()
    };
    if (!payload.name) { Utils.toast('Name is required', true); return; }
    if (isEdit) await window.api.update('faculty', faculty.id, payload);
    else await window.api.insert('faculty', payload);
    Utils.toast(isEdit ? 'Faculty updated' : 'Faculty added');
    Utils.closeModal();
    window.Pages.faculty.render(document.getElementById('content'));
  });
}
