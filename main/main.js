const { app, BrowserWindow, ipcMain, dialog, shell, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { Database } = require('./db');
const notify = require('./notify');
const secure = require('./secure');

let mainWindow;
let db;
let idCardWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#0b0e17',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false // needs to be false so preload can use ipcRenderer + node APIs for dialogs proxying
    },
    icon: path.join(__dirname, '..', 'build', 'icon.png')
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  mainWindow.setMenuBarVisibility(false);

  // Uncomment for debugging:
  // mainWindow.webContents.openDevTools();
}

app.whenReady().then(() => {
  const dataDir = path.join(app.getPath('userData'), 'smartface-data');
  db = new Database(dataDir);

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---------------------------------------------------------------------
// Generic collection CRUD over IPC
// ---------------------------------------------------------------------
ipcMain.handle('db:getAll', (evt, collection) => {
  if (collection === 'users') return db.listUsersSafe(); // never leak password hashes
  return db.getAll(collection);
});
ipcMain.handle('db:getById', (evt, collection, id) => db.getById(collection, id));
ipcMain.handle('db:insert', (evt, collection, record) => db.insert(collection, record));
ipcMain.handle('db:update', (evt, collection, id, patch) => db.update(collection, id, patch));
ipcMain.handle('db:remove', (evt, collection, id) => db.remove(collection, id));
ipcMain.handle('db:bulkInsert', (evt, collection, records) => db.bulkInsert(collection, records));
ipcMain.handle('db:getSettings', () => db.getSettingsSafe()); // secrets masked for renderer
ipcMain.handle('db:updateSettings', (evt, patch) => db.updateSettings(patch));

// ---------------------------------------------------------------------
// Auth, users, and "remember me" session persistence
// ---------------------------------------------------------------------
ipcMain.handle('auth:login', (evt, { username, password }) => db.login(username, password));
ipcMain.handle('users:list', () => db.listUsersSafe());
ipcMain.handle('users:create', (evt, payload) => db.createUser(payload));
ipcMain.handle('users:update', (evt, id, patch) => db.updateUser(id, patch));

function sessionFilePath() {
  return path.join(app.getPath('userData'), 'session.token');
}

ipcMain.handle('auth:remember', (evt, userId) => {
  try {
    fs.writeFileSync(sessionFilePath(), secure.encrypt(userId));
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
});

ipcMain.handle('auth:forget', () => {
  try {
    const fp = sessionFilePath();
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
});

ipcMain.handle('auth:autoLogin', () => {
  try {
    const fp = sessionFilePath();
    if (!fs.existsSync(fp)) return { ok: false };
    const userId = secure.decrypt(fs.readFileSync(fp, 'utf-8'));
    const user = db.userById(userId);
    if (!user) return { ok: false };
    return { ok: true, user };
  } catch (e) {
    return { ok: false };
  }
});

// ---------------------------------------------------------------------
// Attendance business rules — actual logic lives in db.js (and is unit
// tested there); these handlers just call it and fan out side effects
// (desktop notification, outbound integration webhook) on success.
// ---------------------------------------------------------------------
ipcMain.handle('attendance:mark', (evt, payload) => {
  const res = db.markAttendance(payload);
  if (res.ok) fireIntegrationWebhook('attendance.marked', res.record);
  return res;
});

ipcMain.handle('attendance:correct', (evt, payload) => {
  const res = db.correctAttendance(payload);
  if (res.ok) fireIntegrationWebhook('attendance.corrected', res.record);
  return res;
});

function fireIntegrationWebhook(event, record) {
  const settings = db.getSettings();
  if (!settings.webhookUrl) return;
  notify.sendWebhook(settings.webhookUrl, { event, record, sentAt: new Date().toISOString() })
    .then(res => { if (!res.ok) db._log(`Webhook delivery failed (${event}): ${res.reason || res.status}`); })
    .catch(() => {});
}

// ---------------------------------------------------------------------
// Desktop (OS-level) notifications
// ---------------------------------------------------------------------
ipcMain.handle('notify:desktop', (evt, { title, body }) => {
  if (!Notification.isSupported()) return { ok: false, reason: 'OS notifications not supported here' };
  new Notification({ title, body }).show();
  return { ok: true };
});

// ---------------------------------------------------------------------
// Backup / restore / import / export via native file dialogs
// ---------------------------------------------------------------------
ipcMain.handle('backup:export', async () => {
  const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export SmartFace Backup',
    defaultPath: `smartface-backup-${Date.now()}.json`,
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { ok: false };
  fs.writeFileSync(filePath, JSON.stringify(db.exportAll(), null, 2));
  return { ok: true, filePath };
});

ipcMain.handle('backup:import', async () => {
  const { filePaths, canceled } = await dialog.showOpenDialog(mainWindow, {
    title: 'Import SmartFace Backup',
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile']
  });
  if (canceled || !filePaths[0]) return { ok: false };
  const payload = JSON.parse(fs.readFileSync(filePaths[0], 'utf-8'));
  db.importAll(payload);
  return { ok: true };
});

ipcMain.handle('export:csv', async (evt, { filename, csvContent }) => {
  const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export CSV',
    defaultPath: filename,
    filters: [{ name: 'CSV', extensions: ['csv'] }]
  });
  if (canceled || !filePath) return { ok: false };
  fs.writeFileSync(filePath, csvContent);
  return { ok: true, filePath };
});

ipcMain.handle('import:excel', async () => {
  const { filePaths, canceled } = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Students from Excel',
    filters: [{ name: 'Excel', extensions: ['xlsx', 'xls', 'csv'] }],
    properties: ['openFile']
  });
  if (canceled || !filePaths[0]) return { ok: false };
  const XLSX = require('xlsx');
  const wb = XLSX.readFile(filePaths[0]);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet);
  return { ok: true, rows };
});

ipcMain.handle('shell:openPath', (evt, filePath) => shell.showItemInFolder(filePath));

// ---------------------------------------------------------------------
// Email / SMS (decrypted settings, main-process only)
// ---------------------------------------------------------------------
ipcMain.handle('notify:sendEmail', async (evt, payload) => {
  try {
    return await notify.sendEmail(db.getDecryptedSettings(), payload);
  } catch (err) {
    return { ok: false, reason: err.message };
  }
});

ipcMain.handle('notify:sendSms', async (evt, payload) => {
  try {
    return await notify.sendSms(db.getDecryptedSettings(), payload);
  } catch (err) {
    return { ok: false, reason: err.message };
  }
});

// ---------------------------------------------------------------------
// Printable digital ID card — opened as its own small window so it can be
// printed cleanly without the app chrome (sidebar/topbar) around it.
// ---------------------------------------------------------------------
ipcMain.handle('idcard:open', (evt, student) => {
  if (idCardWindow) { idCardWindow.close(); idCardWindow = null; }
  idCardWindow = new BrowserWindow({
    width: 440,
    height: 680,
    parent: mainWindow,
    backgroundColor: '#0a0e17',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  idCardWindow.setMenuBarVisibility(false);
  idCardWindow.loadFile(path.join(__dirname, '..', 'renderer', 'idcard.html'));
  idCardWindow.webContents.once('did-finish-load', () => {
    idCardWindow.webContents.send('idcard:data', student);
  });
  idCardWindow.on('closed', () => { idCardWindow = null; });
  return { ok: true };
});

ipcMain.handle('idcard:print', () => {
  if (idCardWindow) idCardWindow.webContents.print({ silent: false });
  return { ok: true };
});
