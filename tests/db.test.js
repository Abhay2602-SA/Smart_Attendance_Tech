// Unit tests for the pure business logic in main/db.js.
// These run under plain Node (`npm test` -> `node --test tests`) with no
// Electron and no network required — main/secure.js falls back to a plain
// (clearly-tagged) storage mode outside Electron so this stays testable.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Database } = require('../main/db');

function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartface-test-'));
  return { db: new Database(dir), dir };
}

test('seeds a default admin user and departments on first run', () => {
  const { db } = freshDb();
  const users = db.listUsersSafe();
  assert.equal(users.length, 1);
  assert.equal(users[0].username, 'admin');
  assert.equal(users[0].role, 'administrator');
  assert.ok(!('passwordHash' in users[0]), 'safe user list must not leak password hash');
  assert.ok(db.getAll('departments').length > 0);
});

test('login: correct password succeeds, wrong password fails, safe user has no password fields', () => {
  const { db } = freshDb();
  const ok = db.login('admin', 'admin123');
  assert.equal(ok.ok, true);
  assert.equal(ok.user.role, 'administrator');
  assert.ok(!('passwordHash' in ok.user));

  const bad = db.login('admin', 'wrong-password');
  assert.equal(bad.ok, false);

  const noSuchUser = db.login('nobody', 'x');
  assert.equal(noSuchUser.ok, false);
});

test('createUser rejects duplicate usernames and hashes the password', () => {
  const { db } = freshDb();
  const first = db.createUser({ username: 'jdoe', password: 'secret123', name: 'Jane Doe', role: 'faculty', linkedId: null });
  assert.equal(first.ok, true);
  assert.ok(!('passwordHash' in first.user));

  const dupe = db.createUser({ username: 'JDoe', password: 'other', name: 'Someone Else', role: 'student', linkedId: null });
  assert.equal(dupe.ok, false);
  assert.match(dupe.reason, /already exists/i);

  // login works with the new account
  const loginRes = db.login('jdoe', 'secret123');
  assert.equal(loginRes.ok, true);
});

test('generic CRUD: insert, update, remove round-trip', () => {
  const { db } = freshDb();
  const student = db.insert('students', { name: 'Alice Kumar', rollNo: '101' });
  assert.ok(student.id);
  assert.equal(db.getById('students', student.id).name, 'Alice Kumar');

  const updated = db.update('students', student.id, { rollNo: '102' });
  assert.equal(updated.rollNo, '102');

  const removed = db.remove('students', student.id);
  assert.equal(removed, true);
  assert.equal(db.getById('students', student.id), null);
});

function makeClassroomWithStudent(db, opts = {}) {
  const student = db.insert('students', { name: 'Test Student', rollNo: '1' });
  const classroom = db.insert('classrooms', {
    name: 'Room 1',
    studentIds: [student.id],
    scheduleStart: opts.scheduleStart || null
  });
  return { student, classroom };
}

test('markAttendance: rejects when liveness fails', () => {
  const { db } = freshDb();
  const { student, classroom } = makeClassroomWithStudent(db);
  const res = db.markAttendance({ studentId: student.id, classroomId: classroom.id, confidence: 0.9, livenessPassed: false });
  assert.equal(res.ok, false);
  assert.match(res.reason, /liveness/i);
});

test('markAttendance: rejects when confidence is below the configured threshold', () => {
  const { db } = freshDb();
  const { student, classroom } = makeClassroomWithStudent(db);
  db.updateSettings({ confidenceThreshold: 0.7 });
  const res = db.markAttendance({ studentId: student.id, classroomId: classroom.id, confidence: 0.5, livenessPassed: true });
  assert.equal(res.ok, false);
  assert.match(res.reason, /confidence/i);
});

test('markAttendance: rejects a student not enrolled in the classroom', () => {
  const { db } = freshDb();
  const { classroom } = makeClassroomWithStudent(db);
  const outsider = db.insert('students', { name: 'Outsider', rollNo: '999' });
  const res = db.markAttendance({ studentId: outsider.id, classroomId: classroom.id, confidence: 0.9, livenessPassed: true });
  assert.equal(res.ok, false);
  assert.match(res.reason, /not enrolled/i);
});

test('markAttendance: rejects an unknown classroom', () => {
  const { db } = freshDb();
  const student = db.insert('students', { name: 'X', rollNo: '1' });
  const res = db.markAttendance({ studentId: student.id, classroomId: 'does-not-exist', confidence: 0.9, livenessPassed: true });
  assert.equal(res.ok, false);
  assert.match(res.reason, /unknown classroom/i);
});

test('markAttendance: succeeds once and prevents a duplicate mark same day', () => {
  const { db } = freshDb();
  const { student, classroom } = makeClassroomWithStudent(db);
  const first = db.markAttendance({ studentId: student.id, classroomId: classroom.id, confidence: 0.9, livenessPassed: true });
  assert.equal(first.ok, true);
  assert.equal(first.status, 'Present');

  const dupe = db.markAttendance({ studentId: student.id, classroomId: classroom.id, confidence: 0.9, livenessPassed: true });
  assert.equal(dupe.ok, false);
  assert.match(dupe.reason, /already marked/i);

  // exactly one attendance record was actually stored
  const records = db.getAll('attendance').filter(a => a.studentId === student.id);
  assert.equal(records.length, 1);
});

test('markAttendance: marks Late when past the configured grace period', () => {
  const { db } = freshDb();
  db.updateSettings({ lateThresholdMinutes: 5 });
  // schedule start 1 hour in the past guarantees "late" regardless of current time
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const hh = String(oneHourAgo.getHours()).padStart(2, '0');
  const mm = String(oneHourAgo.getMinutes()).padStart(2, '0');
  const { student, classroom } = makeClassroomWithStudent(db, { scheduleStart: `${hh}:${mm}` });

  const res = db.markAttendance({ studentId: student.id, classroomId: classroom.id, confidence: 0.9, livenessPassed: true });
  assert.equal(res.ok, true);
  assert.equal(res.status, 'Late');
});

test('correctAttendance: creates a flagged correction record for an unmarked student', () => {
  const { db } = freshDb();
  const { student, classroom } = makeClassroomWithStudent(db);
  const res = db.correctAttendance({ studentId: student.id, classroomId: classroom.id, date: '2026-01-15', status: 'Present', correctedBy: 'Prof. Rao' });
  assert.equal(res.ok, true);
  assert.equal(res.record.correction, true);
  assert.equal(res.record.correctedBy, 'Prof. Rao');
  assert.equal(res.record.status, 'Present');
});

test('correctAttendance: overwrites an existing same-day record rather than duplicating it', () => {
  const { db } = freshDb();
  const { student, classroom } = makeClassroomWithStudent(db);
  db.markAttendance({ studentId: student.id, classroomId: classroom.id, confidence: 0.9, livenessPassed: true });
  const today = new Date().toISOString().slice(0, 10);

  const corrected = db.correctAttendance({ studentId: student.id, classroomId: classroom.id, date: today, status: 'Absent', correctedBy: 'Admin' });
  assert.equal(corrected.ok, true);
  assert.equal(corrected.record.status, 'Absent');
  assert.equal(corrected.record.correction, true);

  const records = db.getAll('attendance').filter(a => a.studentId === student.id && a.date === today);
  assert.equal(records.length, 1, 'correction should overwrite, not duplicate, the same-day record');
});

test('correctAttendance: rejects a student not enrolled in the classroom', () => {
  const { db } = freshDb();
  const { classroom } = makeClassroomWithStudent(db);
  const outsider = db.insert('students', { name: 'Outsider', rollNo: '999' });
  const res = db.correctAttendance({ studentId: outsider.id, classroomId: classroom.id, date: '2026-01-15', status: 'Present', correctedBy: 'Admin' });
  assert.equal(res.ok, false);
  assert.match(res.reason, /not enrolled/i);
});

test('settings: secrets round-trip through updateSettings and are masked in the safe view', () => {
  const { db } = freshDb();
  db.updateSettings({ smtp: { host: 'smtp.example.com', user: 'me@example.com', pass: 'super-secret' } });

  const safe = db.getSettingsSafe();
  assert.equal(safe.smtp.pass, '', 'safe settings must never include the real secret');
  assert.equal(safe.smtp.passSet, true);
  assert.equal(safe.smtp.host, 'smtp.example.com');

  const decrypted = db.getDecryptedSettings();
  assert.equal(decrypted.smtp.pass, 'super-secret', 'main-process-only view should recover the real secret');
});

test('settings: leaving password blank on a later update keeps the previously stored secret', () => {
  const { db } = freshDb();
  db.updateSettings({ smtp: { host: 'smtp.example.com', user: 'me@example.com', pass: 'super-secret' } });
  db.updateSettings({ smtp: { host: 'smtp.example.com', user: 'me2@example.com', pass: '' } });

  const decrypted = db.getDecryptedSettings();
  assert.equal(decrypted.smtp.user, 'me2@example.com', 'non-secret fields should still update');
  assert.equal(decrypted.smtp.pass, 'super-secret', 'blank password on update must not wipe the stored secret');
});

test('backup: exportAll then importAll round-trips all collections', () => {
  const { db } = freshDb();
  const s = db.insert('students', { name: 'Backup Test', rollNo: '55' });
  const snapshot = db.exportAll();

  const { db: db2 } = freshDb();
  db2.importAll(snapshot);
  assert.deepEqual(db2.getById('students', s.id).name, 'Backup Test');
});

test('bulkInsert adds multiple rows with generated ids', () => {
  const { db } = freshDb();
  const rows = db.bulkInsert('students', [{ name: 'A' }, { name: 'B' }, { name: 'C' }]);
  assert.equal(rows.length, 3);
  assert.equal(db.getAll('students').length, 3);
  assert.ok(rows.every(r => !!r.id));
});
