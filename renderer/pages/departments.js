window.Pages = window.Pages || {};

window.Pages.departments = {
  async render(container, user = CurrentUser) {
    const [departments, students] = await Promise.all([Store.departments(), Store.students()]);
    const viewOnly = Utils.isViewOnly(user);
    const countByDept = {};
    students.forEach(s => { countByDept[s.department] = (countByDept[s.department] || 0) + 1; });

    container.innerHTML = `
      <h2 class="page-title">Departments</h2>
      <div class="toolbar">${viewOnly ? '<span class="pill blue">View only</span>' : '<button class="btn sm" id="addDeptBtn" style="margin-left:auto;">+ Add Department</button>'}</div>
      <div class="grid-3" id="deptGrid"></div>
    `;

    const grid = document.getElementById('deptGrid');
    grid.innerHTML = departments.map(d => `
      <div class="panel">
        <div class="panel-header"><h3>${Utils.esc(d.name)}</h3><span class="pill purple">${Utils.esc(d.code)}</span></div>
        <div class="sub" style="margin-bottom:10px;">${countByDept[d.id] || 0} students enrolled</div>
        ${viewOnly ? '' : `
        <div class="form-actions" style="margin-top:0;justify-content:flex-start;">
          <button class="btn secondary sm" data-act="edit" data-id="${d.id}">Edit</button>
          <button class="btn danger sm" data-act="del" data-id="${d.id}">Delete</button>
        </div>`}
      </div>
    `).join('') || '<div class="empty-state">No departments yet.</div>';

    grid.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', async () => {
        const dept = departments.find(d => d.id === btn.dataset.id);
        if (btn.dataset.act === 'edit') return openDeptForm(dept);
        if (!confirm(`Delete department "${dept.name}"?`)) return;
        await window.api.remove('departments', dept.id);
        Utils.toast('Department deleted');
        window.Pages.departments.render(container, user);
      });
    });

    if (!viewOnly) {
      document.getElementById('addDeptBtn').addEventListener('click', () => openDeptForm(null));
    }
  }
};

function openDeptForm(dept) {
  const isEdit = !!dept;
  Utils.openModal(`
    <h3>${isEdit ? 'Edit Department' : 'Add Department'}</h3>
    <div class="form-row"><label>Department Name</label><input id="d_name" value="${Utils.esc(dept?.name || '')}" /></div>
    <div class="form-row"><label>Code</label><input id="d_code" value="${Utils.esc(dept?.code || '')}" /></div>
    <div class="form-actions">
      <button class="btn secondary" id="dCancel">Cancel</button>
      <button class="btn" id="dSave">${isEdit ? 'Save' : 'Add'}</button>
    </div>
  `);
  document.getElementById('dCancel').addEventListener('click', Utils.closeModal);
  document.getElementById('dSave').addEventListener('click', async () => {
    const payload = { name: document.getElementById('d_name').value.trim(), code: document.getElementById('d_code').value.trim() };
    if (!payload.name || !payload.code) { Utils.toast('Name and code are required', true); return; }
    if (isEdit) await window.api.update('departments', dept.id, payload);
    else await window.api.insert('departments', payload);
    Utils.toast(isEdit ? 'Department updated' : 'Department added');
    Utils.closeModal();
    window.Pages.departments.render(document.getElementById('content'));
  });
}
