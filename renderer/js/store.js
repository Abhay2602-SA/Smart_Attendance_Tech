// Thin data-access layer over the preload-exposed window.api, with a few
// convenience joins so pages don't each re-implement lookups.

const Store = {
  async students() { return window.api.getAll('students'); },
  async faculty() { return window.api.getAll('faculty'); },
  async departments() { return window.api.getAll('departments'); },
  async classrooms() { return window.api.getAll('classrooms'); },
  async attendance() { return window.api.getAll('attendance'); },
  async notifications() { return window.api.getAll('notifications'); },
  async auditLogs() { return window.api.getAll('auditLogs'); },
  async settings() { return window.api.getSettings(); },

  async studentById(id) {
    const list = await this.students();
    return list.find(s => s.id === id) || null;
  },

  async departmentName(id) {
    const list = await this.departments();
    const d = list.find(x => x.id === id);
    return d ? d.name : '—';
  },

  async classroomName(id) {
    const list = await this.classrooms();
    const c = list.find(x => x.id === id);
    return c ? c.name : '—';
  },

  // Attendance rows joined with student + classroom names, newest first
  async attendanceJoined(limit = null) {
    const [att, students, classrooms] = await Promise.all([
      this.attendance(), this.students(), this.classrooms()
    ]);
    const sMap = Object.fromEntries(students.map(s => [s.id, s]));
    const cMap = Object.fromEntries(classrooms.map(c => [c.id, c]));
    const rows = att
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map(a => ({
        ...a,
        studentName: sMap[a.studentId]?.name || 'Unknown',
        rollNo: sMap[a.studentId]?.rollNo || '',
        classroomName: cMap[a.classroomId]?.name || 'Unknown'
      }));
    return limit ? rows.slice(0, limit) : rows;
  },

  async todayStats() {
    const [students, att] = await Promise.all([this.students(), this.attendance()]);
    const today = Utils.todayISO();
    const todays = att.filter(a => a.date === today);
    const presentIds = new Set(todays.filter(a => a.status !== 'Absent').map(a => a.studentId));
    const total = students.length;
    const present = presentIds.size;
    const absent = Math.max(total - present, 0);
    const late = todays.filter(a => a.status === 'Late').length;
    return { total, present, absent, late, presentPct: total ? (present / total * 100) : 0 };
  }
};
