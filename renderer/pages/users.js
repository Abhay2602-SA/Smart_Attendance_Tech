window.Pages = window.Pages || {};

window.Pages.users = {
  async render(container, user = CurrentUser) {
    const [users, faculty, students] = await Promise.all([window.api.listUsers(), Store.faculty(), Store.students()]);

    container.innerHTML = `
      <h2 class="page-title">Users &amp; Access</h2>
      <div class="toolbar">
        <div class="sub">Create login accounts for faculty, students, HODs, and principals. Roles control which pages they can see.</div>
        <button class="btn sm" id="addUserBtn" style="margin-left:auto;">+ Add User</button>
      </div>
      <div class="panel">
        <table>
          <thead><tr><th></th><th>Name</th><th>Username</th><th>Role</th><th>Linked Record</th><th>Actions</th></tr></thead>
          <tbody id="usersTbody"></tbody>
        </table>
      </div>
    `;

    const facMap = Object.fromEntries(faculty.map(f => [f.id, f.name]));
    const stuMap = Object.fromEntries(students.map(s => [s.id, s.name]));
    const linkedLabel = (u) => {
      if (u.role === 'faculty') return facMap[u.linkedId] || '—';
      if (u.role === 'student') return stuMap[u.linkedId] || '—';
      return '—';
    };

    const roleColor = { administrator: 'purple', hod: 'blue', principal: 'blue', faculty: 'orange', student: 'green' };

    const tbody = document.getElementById('usersTbody');
    tbody.innerHTML = users.map(u => `
      <tr>
        <td><div class="small-avatar">${Utils.initials(u.name)}</div></td>
        <td>${Utils.esc(u.name)}</td>
        <td>${Utils.esc(u.username)}</td>
        <td><span class="pill ${roleColor[u.role] || 'purple'}">${Utils.esc(u.role)}</span></td>
        <td>${Utils.esc(linkedLabel(u))}</td>
        <td><button class="btn secondary sm" data-id="${u.id}">Edit</button></td>
      </tr>
    `).join('');

    tbody.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => openUserForm(users.find(u => u.id === btn.dataset.id), faculty, students));
    });

    document.getElementById('addUserBtn').addEventListener('click', () => openUserForm(null, faculty, students));
  }
};

function openUserForm(user, faculty, students) {
  const isEdit = !!user;
  Utils.openModal(`
    <h3>${isEdit ? 'Edit User' : 'Add User'}</h3>
    <div class="form-row"><label>Full Name</label><input id="u_name" value="${Utils.esc(user?.name || '')}" /></div>
    <div class="form-row"><label>Username</label><input id="u_username" value="${Utils.esc(user?.username || '')}" ${isEdit ? 'disabled' : ''} /></div>
    <div class="form-row"><label>${isEdit ? 'New Password (leave blank to keep current)' : 'Password'}</label><input id="u_password" type="password" /></div>
    <div class="form-row"><label>Role</label>
      <select id="u_role">
        <option value="administrator" ${user?.role === 'administrator' ? 'selected' : ''}>Administrator</option>
        <option value="hod" ${user?.role === 'hod' ? 'selected' : ''}>HOD</option>
        <option value="principal" ${user?.role === 'principal' ? 'selected' : ''}>Principal</option>
        <option value="faculty" ${user?.role === 'faculty' ? 'selected' : ''}>Faculty</option>
        <option value="student" ${user?.role === 'student' ? 'selected' : ''}>Student</option>
      </select>
    </div>
    <div class="form-row" id="linkRow"><label>Linked Record</label><select id="u_linked"><option value="">—</option></select></div>
    <div class="form-actions">
      <button class="btn secondary" id="uCancel">Cancel</button>
      <button class="btn" id="uSave">${isEdit ? 'Save Changes' : 'Create User'}</button>
    </div>
  `);

  const roleSelect = document.getElementById('u_role');
  const linkedSelect = document.getElementById('u_linked');

  function refreshLinkedOptions() {
    const role = roleSelect.value;
    if (role === 'faculty') {
      linkedSelect.innerHTML = '<option value="">—</option>' + faculty.map(f => `<option value="${f.id}" ${user?.linkedId === f.id ? 'selected' : ''}>${Utils.esc(f.name)}</option>`).join('');
      document.getElementById('linkRow').style.display = 'block';
    } else if (role === 'student') {
      linkedSelect.innerHTML = '<option value="">—</option>' + students.map(s => `<option value="${s.id}" ${user?.linkedId === s.id ? 'selected' : ''}>${Utils.esc(s.name)} (Roll ${Utils.esc(s.rollNo || '—')})</option>`).join('');
      document.getElementById('linkRow').style.display = 'block';
    } else {
      document.getElementById('linkRow').style.display = 'none';
    }
  }
  roleSelect.addEventListener('change', refreshLinkedOptions);
  refreshLinkedOptions();

  document.getElementById('uCancel').addEventListener('click', Utils.closeModal);
  document.getElementById('uSave').addEventListener('click', async () => {
    const name = document.getElementById('u_name').value.trim();
    const username = document.getElementById('u_username').value.trim();
    const password = document.getElementById('u_password').value;
    const role = roleSelect.value;
    const linkedId = linkedSelect.value || null;

    if (!name || !username) { Utils.toast('Name and username are required', true); return; }
    if (!isEdit && !password) { Utils.toast('Password is required for new users', true); return; }

    if (isEdit) {
      const patch = { name, role, linkedId };
      if (password) patch.password = password;
      const res = await window.api.updateUser(user.id, patch);
      if (!res.ok) { Utils.toast(res.reason, true); return; }
      Utils.toast('User updated');
    } else {
      const res = await window.api.createUser({ username, password, name, role, linkedId });
      if (!res.ok) { Utils.toast(res.reason, true); return; }
      Utils.toast('User created');
    }
    Utils.closeModal();
    window.Pages.users.render(document.getElementById('content'));
  });
}
