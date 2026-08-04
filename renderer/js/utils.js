// Shared helpers available globally as window.Utils

const Utils = {
  esc(str) {
    if (str === undefined || str === null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  },

  toast(message, isError = false) {
    const el = document.createElement('div');
    el.className = 'toast' + (isError ? ' error' : '');
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  },

  todayISO() {
    return new Date().toISOString().slice(0, 10);
  },

  formatDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  },

  formatTime(iso) {
    const d = new Date(iso);
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  },

  initials(name) {
    if (!name) return '?';
    return name.split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase();
  },

  // HOD/Principal get read access across the app but cannot create/edit/delete
  // records or run actions that write data (starting live sessions, manual
  // corrections, generating alerts, imports). Administrator and the record's
  // own Faculty always retain full access where the page allows it.
  isViewOnly(user) {
    return !!user && (user.role === 'hod' || user.role === 'principal');
  },

  openModal(html) {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.id = 'activeModal';
    backdrop.innerHTML = `<div class="modal">${html}</div>`;
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) Utils.closeModal();
    });
    document.body.appendChild(backdrop);
  },

  closeModal() {
    const m = document.getElementById('activeModal');
    if (m) m.remove();
  },

  toCsv(rows, columns) {
    const header = columns.map(c => `"${c.label}"`).join(',');
    const body = rows.map(row =>
      columns.map(c => `"${String(row[c.key] ?? '').replace(/"/g, '""')}"`).join(',')
    ).join('\n');
    return header + '\n' + body;
  },

  debounce(fn, wait = 250) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), wait);
    };
  }
};
