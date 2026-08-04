window.Pages = window.Pages || {};

window.Pages.logs = {
  async render(container, user = CurrentUser) {
    const allLogs = (await Store.auditLogs()).slice().sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    const logs = allLogs.slice(0, 300);

    container.innerHTML = `
      <h2 class="page-title">System Logs</h2>
      <div class="toolbar">
        <input id="logSearch" placeholder="Filter by keyword (e.g. correction, login, deleted)..." style="min-width:300px;" />
        <button class="btn secondary sm" id="exportLogsBtn" style="margin-left:auto;">📤 Export CSV</button>
      </div>
      <div class="sub" style="margin-bottom:10px;">Showing the most recent ${logs.length} of ${allLogs.length} events. Export CSV includes everything.</div>
      <div class="panel">
        <table>
          <thead><tr><th>Timestamp</th><th>Event</th></tr></thead>
          <tbody id="logsTbody"></tbody>
        </table>
        <div id="logsEmpty"></div>
      </div>
    `;

    const render = (list) => {
      const tbody = document.getElementById('logsTbody');
      const empty = document.getElementById('logsEmpty');
      if (!list.length) { tbody.innerHTML = ''; empty.innerHTML = '<div class="empty-state">No matching activity.</div>'; return; }
      empty.innerHTML = '';
      tbody.innerHTML = list.map(l => `
        <tr><td class="sub">${new Date(l.timestamp).toLocaleString()}</td><td>${Utils.esc(l.message)}</td></tr>
      `).join('');
    };
    render(logs);

    document.getElementById('logSearch').addEventListener('input', Utils.debounce(() => {
      const q = document.getElementById('logSearch').value.toLowerCase();
      render(q ? logs.filter(l => l.message.toLowerCase().includes(q)) : logs);
    }, 150));

    document.getElementById('exportLogsBtn').addEventListener('click', async () => {
      const csv = Utils.toCsv(
        allLogs.map(l => ({ timestamp: new Date(l.timestamp).toLocaleString(), message: l.message })),
        [{ key: 'timestamp', label: 'Timestamp' }, { key: 'message', label: 'Event' }]
      );
      const res = await window.api.exportCsv(`system-logs-${Date.now()}.csv`, csv);
      if (res.ok) Utils.toast('Exported to ' + res.filePath);
    });
  }
};
