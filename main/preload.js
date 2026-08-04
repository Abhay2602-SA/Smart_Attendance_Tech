const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // generic collection CRUD
  getAll: (collection) => ipcRenderer.invoke('db:getAll', collection),
  getById: (collection, id) => ipcRenderer.invoke('db:getById', collection, id),
  insert: (collection, record) => ipcRenderer.invoke('db:insert', collection, record),
  update: (collection, id, patch) => ipcRenderer.invoke('db:update', collection, id, patch),
  remove: (collection, id) => ipcRenderer.invoke('db:remove', collection, id),
  bulkInsert: (collection, records) => ipcRenderer.invoke('db:bulkInsert', collection, records),
  getSettings: () => ipcRenderer.invoke('db:getSettings'),
  updateSettings: (patch) => ipcRenderer.invoke('db:updateSettings', patch),

  // attendance
  markAttendance: (payload) => ipcRenderer.invoke('attendance:mark', payload),
  correctAttendance: (payload) => ipcRenderer.invoke('attendance:correct', payload),

  // auth, users, session persistence
  login: (username, password) => ipcRenderer.invoke('auth:login', { username, password }),
  listUsers: () => ipcRenderer.invoke('users:list'),
  createUser: (payload) => ipcRenderer.invoke('users:create', payload),
  updateUser: (id, patch) => ipcRenderer.invoke('users:update', id, patch),
  rememberSession: (userId) => ipcRenderer.invoke('auth:remember', userId),
  forgetSession: () => ipcRenderer.invoke('auth:forget'),
  autoLogin: () => ipcRenderer.invoke('auth:autoLogin'),

  // backup / restore / export
  exportBackup: () => ipcRenderer.invoke('backup:export'),
  importBackup: () => ipcRenderer.invoke('backup:import'),
  exportCsv: (filename, csvContent) => ipcRenderer.invoke('export:csv', { filename, csvContent }),
  importExcel: () => ipcRenderer.invoke('import:excel'),

  openInFolder: (filePath) => ipcRenderer.invoke('shell:openPath', filePath),

  // notifications (real email / SMS / desktop)
  sendEmail: (payload) => ipcRenderer.invoke('notify:sendEmail', payload),
  sendSms: (payload) => ipcRenderer.invoke('notify:sendSms', payload),
  sendDesktopNotification: (title, body) => ipcRenderer.invoke('notify:desktop', { title, body }),

  // digital ID card window
  openIdCard: (student) => ipcRenderer.invoke('idcard:open', student),
  printIdCard: () => ipcRenderer.invoke('idcard:print'),
  onIdCardData: (callback) => ipcRenderer.on('idcard:data', (evt, student) => callback(student))
});
