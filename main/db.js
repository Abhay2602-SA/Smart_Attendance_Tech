// Simple JSON-file backed database. No native deps, no build step.
// Each collection is stored as data/<collection>.json and loaded into memory.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const secure = require('./secure');

function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(plain, salt, 64).toString('hex');
  return { passwordSalt: salt, passwordHash: hash };
}

function verifyPassword(plain, salt, hash) {
  if (!salt || !hash) return false;
  const check = crypto.scryptSync(plain, salt, 64).toString('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(check, 'hex'), Buffer.from(hash, 'hex'));
  } catch (e) {
    return false;
  }
}

function stripPassword(user) {
  if (!user) return user;
  const { passwordHash, passwordSalt, ...safe } = user;
  return safe;
}

const COLLECTIONS = [
  'students',
  'faculty',
  'departments',
  'classrooms',
  'attendance',
  'notifications',
  'auditLogs',
  'settings',
  'users',
  'visitors'
];

class Database {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.cache = {};
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    for (const name of COLLECTIONS) this._load(name);
    this._seedIfEmpty();
  }

  _filePath(name) {
    return path.join(this.dataDir, `${name}.json`);
  }

  _load(name) {
    const fp = this._filePath(name);
    if (fs.existsSync(fp)) {
      try {
        this.cache[name] = JSON.parse(fs.readFileSync(fp, 'utf-8'));
      } catch (e) {
        this.cache[name] = name === 'settings' ? {} : [];
      }
    } else {
      this.cache[name] = name === 'settings' ? {} : [];
      this._save(name);
    }
  }

  _save(name) {
    fs.writeFileSync(this._filePath(name), JSON.stringify(this.cache[name], null, 2));
  }

  _seedIfEmpty() {
    if (Object.keys(this.cache.settings).length === 0) {
      this.cache.settings = {
        confidenceThreshold: 0.55,
        lateThresholdMinutes: 10,
        autoCloseMinutes: 20,
        institutionName: 'SmartFace Institute',
        theme: 'dark',
        smtp: { host: '', port: 587, secure: false, user: '', pass: '', fromAddress: '' },
        twilio: { accountSid: '', authToken: '', fromNumber: '' },
        autoEmailOnLowAttendance: false,
        autoSmsOnLowAttendance: false,
        notifyParentsToo: false,
        webhookUrl: ''
      };
      this._save('settings');
    }
    if (this.cache.departments.length === 0) {
      const seedDepts = ['CSE', 'ECE', 'ME', 'CE', 'IT'].map(code => ({
        id: this._id(),
        name: code === 'CSE' ? 'Computer Science & Engineering' :
              code === 'ECE' ? 'Electronics & Communication' :
              code === 'ME' ? 'Mechanical Engineering' :
              code === 'CE' ? 'Civil Engineering' : 'Information Technology',
        code,
        createdAt: new Date().toISOString()
      }));
      this.cache.departments = seedDepts;
      this._save('departments');
    }
    if (this.cache.users.length === 0) {
      this.cache.users = [{
        id: this._id(),
        username: 'admin',
        name: 'Administrator',
        role: 'administrator',
        linkedId: null,
        ...hashPassword('admin123'),
        createdAt: new Date().toISOString()
      }];
      this._save('users');
    }
  }

  _id() {
    return crypto.randomBytes(6).toString('hex');
  }

  // Generic CRUD -------------------------------------------------
  getAll(collection) {
    return this.cache[collection] || [];
  }

  getById(collection, id) {
    return (this.cache[collection] || []).find(r => r.id === id) || null;
  }

  insert(collection, record) {
    const row = { id: this._id(), createdAt: new Date().toISOString(), ...record };
    this.cache[collection].push(row);
    this._save(collection);
    this._log(`Created record in ${collection}: ${row.id}`);
    return row;
  }

  update(collection, id, patch) {
    const idx = this.cache[collection].findIndex(r => r.id === id);
    if (idx === -1) return null;
    this.cache[collection][idx] = { ...this.cache[collection][idx], ...patch, updatedAt: new Date().toISOString() };
    this._save(collection);
    this._log(`Updated record in ${collection}: ${id}`);
    return this.cache[collection][idx];
  }

  remove(collection, id) {
    const before = this.cache[collection].length;
    this.cache[collection] = this.cache[collection].filter(r => r.id !== id);
    this._save(collection);
    this._log(`Deleted record in ${collection}: ${id}`);
    return before !== this.cache[collection].length;
  }

  bulkInsert(collection, records) {
    const rows = records.map(r => ({ id: this._id(), createdAt: new Date().toISOString(), ...r }));
    this.cache[collection].push(...rows);
    this._save(collection);
    this._log(`Bulk inserted ${rows.length} records into ${collection}`);
    return rows;
  }

  // Settings ---------------------------------------------------
  // Raw settings (as stored, secrets still encrypted) — main-process-only use.
  getSettings() {
    return this.cache.settings;
  }

  // Renderer-safe view: never sends real/encrypted secret bytes out, just
  // whether each secret is configured.
  getSettingsSafe() {
    const s = this.cache.settings || {};
    const smtp = { ...(s.smtp || {}) };
    const twilio = { ...(s.twilio || {}) };
    const smtpConfigured = !!smtp.pass;
    const twilioConfigured = !!twilio.authToken;
    smtp.pass = '';
    twilio.authToken = '';
    return { ...s, smtp: { ...smtp, passSet: smtpConfigured }, twilio: { ...twilio, authTokenSet: twilioConfigured } };
  }

  // Decrypted view for main-process code that actually needs to send mail/SMS.
  getDecryptedSettings() {
    const s = this.cache.settings || {};
    const smtp = { ...(s.smtp || {}) };
    const twilio = { ...(s.twilio || {}) };
    smtp.pass = secure.decrypt(smtp.pass);
    twilio.authToken = secure.decrypt(twilio.authToken);
    return { ...s, smtp, twilio };
  }

  updateSettings(patch) {
    const next = { ...this.cache.settings };
    for (const key of Object.keys(patch)) {
      if (key === 'smtp') {
        const incoming = patch.smtp || {};
        const merged = { ...(next.smtp || {}), ...incoming };
        if ('pass' in incoming) {
          merged.pass = incoming.pass ? secure.encrypt(incoming.pass) : (next.smtp?.pass || '');
        }
        next.smtp = merged;
      } else if (key === 'twilio') {
        const incoming = patch.twilio || {};
        const merged = { ...(next.twilio || {}), ...incoming };
        if ('authToken' in incoming) {
          merged.authToken = incoming.authToken ? secure.encrypt(incoming.authToken) : (next.twilio?.authToken || '');
        }
        next.twilio = merged;
      } else {
        next[key] = patch[key];
      }
    }
    this.cache.settings = next;
    this._save('settings');
    this._log('Settings updated');
    return this.getSettingsSafe();
  }

  _log(message) {
    this.cache.auditLogs.push({ id: this._id(), message, timestamp: new Date().toISOString() });
    if (this.cache.auditLogs.length > 5000) this.cache.auditLogs.shift();
    this._save('auditLogs');
  }

  addNotification(notif) {
    return this.insert('notifications', notif);
  }

  // Users / auth -----------------------------------------------
  listUsersSafe() {
    return this.cache.users.map(stripPassword);
  }

  login(username, password) {
    const user = this.cache.users.find(u => u.username.toLowerCase() === String(username || '').toLowerCase());
    if (!user) return { ok: false, reason: 'No account with that username' };
    if (!verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      return { ok: false, reason: 'Incorrect password' };
    }
    this._log(`Login: ${user.username} (${user.role})`);
    return { ok: true, user: stripPassword(user) };
  }

  createUser({ username, password, name, role, linkedId }) {
    if (this.cache.users.some(u => u.username.toLowerCase() === String(username).toLowerCase())) {
      return { ok: false, reason: 'Username already exists' };
    }
    const row = {
      id: this._id(),
      username,
      name,
      role,
      linkedId: linkedId || null,
      ...hashPassword(password),
      createdAt: new Date().toISOString()
    };
    this.cache.users.push(row);
    this._save('users');
    this._log(`Created user: ${username} (${role})`);
    return { ok: true, user: stripPassword(row) };
  }

  updateUser(id, patch) {
    const idx = this.cache.users.findIndex(u => u.id === id);
    if (idx === -1) return { ok: false, reason: 'User not found' };
    const next = { ...this.cache.users[idx] };
    if (patch.username) next.username = patch.username;
    if (patch.name) next.name = patch.name;
    if (patch.role) next.role = patch.role;
    if ('linkedId' in patch) next.linkedId = patch.linkedId || null;
    if (patch.password) Object.assign(next, hashPassword(patch.password));
    next.updatedAt = new Date().toISOString();
    this.cache.users[idx] = next;
    this._save('users');
    this._log(`Updated user: ${next.username}`);
    return { ok: true, user: stripPassword(next) };
  }

  userById(id) {
    return stripPassword(this.cache.users.find(u => u.id === id) || null);
  }

  // Attendance rules ---------------------------------------------
  // Moved here (out of main.js) so the rule chain is directly unit-testable
  // with plain Node (see /tests/db.test.js) instead of only reachable via IPC.
  markAttendance({ studentId, classroomId, confidence, livenessPassed }) {
    const settings = this.getSettings();

    if (!livenessPassed) {
      return { ok: false, reason: 'Liveness check failed' };
    }
    if (confidence < settings.confidenceThreshold) {
      return { ok: false, reason: 'Confidence below threshold' };
    }

    const classroom = this.getById('classrooms', classroomId);
    if (!classroom) return { ok: false, reason: 'Unknown classroom' };
    if (!classroom.studentIds || !classroom.studentIds.includes(studentId)) {
      return { ok: false, reason: 'Student not enrolled in this class' };
    }

    const today = new Date().toISOString().slice(0, 10);
    const already = this.getAll('attendance').find(
      a => a.studentId === studentId && a.classroomId === classroomId && a.date === today
    );
    if (already) {
      return { ok: false, reason: 'Attendance already marked', existing: already };
    }

    const now = new Date();
    let status = 'Present';
    if (classroom.scheduleStart) {
      const [h, m] = classroom.scheduleStart.split(':').map(Number);
      const startDate = new Date(now);
      startDate.setHours(h, m, 0, 0);
      const diffMinutes = (now - startDate) / 60000;
      if (diffMinutes > settings.lateThresholdMinutes) status = 'Late';
    }

    const record = this.insert('attendance', {
      studentId, classroomId, date: today,
      time: now.toTimeString().slice(0, 8),
      status, confidence
    });

    return { ok: true, record, status };
  }

  // Manual/faculty correction — no face recognition, but still enforces
  // classroom enrollment. Overwrites any existing record for that
  // student+classroom+date and flags it as a correction for audit purposes.
  correctAttendance({ studentId, classroomId, date, status, correctedBy }) {
    const classroom = this.getById('classrooms', classroomId);
    if (!classroom) return { ok: false, reason: 'Unknown classroom' };
    if (!classroom.studentIds || !classroom.studentIds.includes(studentId)) {
      return { ok: false, reason: 'Student not enrolled in this class' };
    }
    const targetDate = date || new Date().toISOString().slice(0, 10);
    const existing = this.getAll('attendance').find(
      a => a.studentId === studentId && a.classroomId === classroomId && a.date === targetDate
    );
    const student = this.getById('students', studentId);
    let record;
    if (existing) {
      record = this.update('attendance', existing.id, {
        status, correction: true, correctedBy: correctedBy || 'Faculty', correctedAt: new Date().toISOString()
      });
    } else {
      record = this.insert('attendance', {
        studentId, classroomId, date: targetDate,
        time: new Date().toTimeString().slice(0, 8),
        status, confidence: null,
        correction: true, correctedBy: correctedBy || 'Faculty', correctedAt: new Date().toISOString()
      });
    }
    this._log(`Attendance correction: ${student ? student.name : studentId} marked ${status} for ${targetDate} in classroom ${classroom.name} by ${correctedBy || 'Faculty'}`);
    return { ok: true, record };
  }

  // Backup / restore -----------------------------------------------
  exportAll() {
    const out = {};
    for (const name of COLLECTIONS) out[name] = this.cache[name];
    out._exportedAt = new Date().toISOString();
    return out;
  }

  importAll(payload) {
    for (const name of COLLECTIONS) {
      if (payload[name]) {
        this.cache[name] = payload[name];
        this._save(name);
      }
    }
    return true;
  }
}

module.exports = { Database, COLLECTIONS };
