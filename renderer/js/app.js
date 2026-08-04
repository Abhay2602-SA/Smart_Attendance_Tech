const content = document.getElementById('content');
const navItems = document.querySelectorAll('.nav-item');

let CurrentUser = null; // { id, username, name, role, linkedId }
let currentPage = null;

const ROLE_LABELS = {
  administrator: 'Administrator',
  hod: 'Head of Department',
  principal: 'Principal',
  faculty: 'Faculty',
  student: 'Student'
};

const ROLE_DEFAULT_PAGE = {
  administrator: 'dashboard',
  hod: 'dashboard',
  principal: 'dashboard',
  faculty: 'dashboard',
  student: 'myattendance'
};

function applyRoleVisibility() {
  navItems.forEach(item => {
    const roles = (item.dataset.roles || '').split(',');
    item.style.display = roles.includes(CurrentUser.role) ? 'flex' : 'none';
  });
  document.getElementById('footerAvatar').textContent = Utils.initials(CurrentUser.name);
  document.getElementById('footerName').textContent = CurrentUser.name;
  document.getElementById('footerRole').textContent = '● ' + (ROLE_LABELS[CurrentUser.role] || CurrentUser.role);
  document.getElementById('topAvatar').textContent = Utils.initials(CurrentUser.name);
  document.getElementById('topName').textContent = CurrentUser.name;
  document.getElementById('topRole').textContent = ROLE_LABELS[CurrentUser.role] || CurrentUser.role;
}

function pageAllowed(page) {
  const item = document.querySelector(`.nav-item[data-page="${page}"]`);
  if (!item) return false;
  const roles = (item.dataset.roles || '').split(',');
  return roles.includes(CurrentUser.role);
}

async function navigate(page) {
  if (!pageAllowed(page)) page = ROLE_DEFAULT_PAGE[CurrentUser.role] || 'dashboard';

  if (currentPage && window.Pages[currentPage] && typeof window.Pages[currentPage].cleanup === 'function') {
    try { window.Pages[currentPage].cleanup(); } catch (e) { /* ignore */ }
  }
  currentPage = page;

  navItems.forEach(n => n.classList.toggle('active', n.dataset.page === page));
  content.innerHTML = '<div class="empty-state">Loading…</div>';
  const mod = window.Pages && window.Pages[page];
  if (!mod || !mod.render) {
    content.innerHTML = `<div class="empty-state">Page "${page}" not found.</div>`;
    return;
  }
  try {
    await mod.render(content, CurrentUser);
  } catch (err) {
    console.error(err);
    content.innerHTML = `<div class="empty-state">Something went wrong loading this page.<br>${Utils.esc(err.message)}</div>`;
  }
  refreshNotifBadge();
}

navItems.forEach(item => {
  item.addEventListener('click', () => navigate(item.dataset.page));
});

async function refreshNotifBadge() {
  try {
    const notifs = await Store.notifications();
    const unread = notifs.filter(n => !n.read).length;
    const badge = document.getElementById('notifBadge');
    badge.textContent = unread;
    badge.style.display = unread ? 'inline-block' : 'none';
  } catch (e) { /* ignore */ }
}

// ---------------------------------------------------------------------
// Unified quick search — students, faculty, classrooms
// ---------------------------------------------------------------------
const searchInput = document.getElementById('globalSearch');
const searchResults = document.getElementById('searchResults');

async function runQuickSearch(q) {
  if (!q) { searchResults.classList.remove('open'); searchResults.innerHTML = ''; return; }
  const ql = q.toLowerCase();
  const [students, faculty, classrooms] = await Promise.all([Store.students(), Store.faculty(), Store.classrooms()]);

  const matchedStudents = students.filter(s => (s.name || '').toLowerCase().includes(ql) || (s.rollNo || '').toLowerCase().includes(ql)).slice(0, 5);
  const matchedFaculty = pageAllowed('faculty') ? faculty.filter(f => (f.name || '').toLowerCase().includes(ql)).slice(0, 5) : [];
  const matchedClassrooms = classrooms.filter(c => (c.name || '').toLowerCase().includes(ql) || (c.subject || '').toLowerCase().includes(ql)).slice(0, 5);

  if (!matchedStudents.length && !matchedFaculty.length && !matchedClassrooms.length) {
    searchResults.innerHTML = '<div class="result-row sub">No matches found.</div>';
    searchResults.classList.add('open');
    return;
  }

  let html = '';
  if (matchedStudents.length) {
    html += '<div class="group-label">Students</div>';
    html += matchedStudents.map(s => `<div class="result-row" data-nav="students" data-q="${Utils.esc(s.name)}"><span>${Utils.esc(s.name)}</span><span class="sub">Roll ${Utils.esc(s.rollNo || '—')}</span></div>`).join('');
  }
  if (matchedFaculty.length) {
    html += '<div class="group-label">Faculty</div>';
    html += matchedFaculty.map(f => `<div class="result-row" data-nav="faculty" data-q="${Utils.esc(f.name)}"><span>${Utils.esc(f.name)}</span><span class="sub">Faculty</span></div>`).join('');
  }
  if (matchedClassrooms.length) {
    html += '<div class="group-label">Classrooms</div>';
    html += matchedClassrooms.map(c => `<div class="result-row" data-nav="classrooms" data-q=""><span>${Utils.esc(c.name)}</span><span class="sub">${Utils.esc(c.subject || '')}</span></div>`).join('');
  }
  searchResults.innerHTML = html;
  searchResults.classList.add('open');

  searchResults.querySelectorAll('.result-row[data-nav]').forEach(row => {
    row.addEventListener('click', async () => {
      const targetPage = row.dataset.nav;
      const q = row.dataset.q;
      searchResults.classList.remove('open');
      await navigate(targetPage);
      const searchField = targetPage === 'students' ? document.getElementById('studentSearchInput') : document.getElementById('facSearch');
      if (searchField && q) { searchField.value = q; searchField.dispatchEvent(new Event('input')); }
    });
  });
}

searchInput.addEventListener('input', Utils.debounce((e) => runQuickSearch(e.target.value.trim()), 200));
searchInput.addEventListener('focus', () => { if (searchInput.value.trim()) searchResults.classList.add('open'); });
document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-box')) searchResults.classList.remove('open');
});

// ---------------------------------------------------------------------
// Logout
// ---------------------------------------------------------------------
document.getElementById('logoutBtn').addEventListener('click', async () => {
  if (currentPage && window.Pages[currentPage] && typeof window.Pages[currentPage].cleanup === 'function') {
    try { window.Pages[currentPage].cleanup(); } catch (e) { /* ignore */ }
  }
  await window.api.forgetSession();
  CurrentUser = null;
  currentPage = null;
  document.getElementById('app').style.display = 'none';
  document.getElementById('loginScreen').style.display = 'flex';
  document.getElementById('loginPassword').value = '';
});

// ---------------------------------------------------------------------
// Login (with optional "remember me" session persistence, backed by
// OS-level encrypted storage in the main process)
// ---------------------------------------------------------------------
function enterApp(user) {
  CurrentUser = user;
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('app').style.display = 'grid';
  applyRoleVisibility();
  navigate(ROLE_DEFAULT_PAGE[CurrentUser.role] || 'dashboard');
}

async function attemptLogin() {
  const username = document.getElementById('loginUsername').value.trim();
  const password = document.getElementById('loginPassword').value;
  const remember = document.getElementById('loginRemember').checked;
  const errEl = document.getElementById('loginError');
  errEl.textContent = '';
  if (!username || !password) { errEl.textContent = 'Enter both username and password.'; return; }

  const res = await window.api.login(username, password);
  if (!res.ok) { errEl.textContent = res.reason || 'Login failed.'; return; }

  if (remember) await window.api.rememberSession(res.user.id);
  enterApp(res.user);
}

document.getElementById('loginBtn').addEventListener('click', attemptLogin);
document.getElementById('loginPassword').addEventListener('keydown', (e) => { if (e.key === 'Enter') attemptLogin(); });
document.getElementById('loginUsername').addEventListener('keydown', (e) => { if (e.key === 'Enter') attemptLogin(); });

// Attempt silent auto-login from a remembered session before showing the
// login screen at all.
(async () => {
  try {
    const res = await window.api.autoLogin();
    if (res.ok) { enterApp(res.user); return; }
  } catch (e) { /* fall through to manual login */ }
})();
