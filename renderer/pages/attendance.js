window.Pages = window.Pages || {};

window.Pages.attendance = {
  async render(container, user = CurrentUser) {
    const [allClassrooms, students] = await Promise.all([Store.classrooms(), Store.students()]);
    const studentMap = Object.fromEntries(students.map(s => [s.id, s]));
    const viewOnly = Utils.isViewOnly(user);
    const canCorrect = user.role === 'administrator' || user.role === 'faculty';
    const canRunSession = !viewOnly;

    // Faculty only see & operate their own assigned classrooms
    const classrooms = user.role === 'faculty'
      ? allClassrooms.filter(c => c.faculty === user.linkedId)
      : allClassrooms;

    container.innerHTML = `
      <h2 class="page-title">Live Attendance</h2>
      <div class="toolbar">
        <select id="roomSelect" style="min-width:260px;">
          <option value="">Select a classroom session…</option>
          ${classrooms.map(c => `<option value="${c.id}">${Utils.esc(c.name)} ${c.cameraId ? '('+Utils.esc(c.cameraId)+')' : ''}</option>`).join('')}
        </select>
        <select id="deviceSelect" style="display:none;min-width:220px;"></select>
        ${canRunSession ? `
          <button class="btn sm" id="startBtn">▶ Start Session</button>
          <button class="btn danger sm" id="stopBtn" disabled>■ Stop Session</button>
        ` : '<span class="pill blue">View only — sessions run by faculty/admin</span>'}
      </div>
      ${!classrooms.length ? `<div class="empty-state">${user.role === 'faculty' ? 'No classrooms are assigned to you yet — ask an administrator to assign one under Classrooms.' : 'No classrooms configured yet.'}</div>` : ''}

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <h3>Camera Feed</h3>
            <span class="tag-live" id="liveTag" style="display:none;">LIVE</span>
          </div>
          <div class="cam-feed" id="camFeedWrap">
            <div class="cam-placeholder" id="camPlaceholder">Select a classroom and click Start Session.<br><br>
              <span class="sub">Face recognition uses face-api.js — the first run downloads AI models from a CDN, so an internet connection is required once. IP cameras (MJPEG/HLS) are also supported — configure the stream URL on the classroom.</span>
            </div>
            <video id="liveVideo" autoplay muted playsinline style="display:none;"></video>
            <img id="liveImg" style="display:none;width:100%;height:100%;object-fit:cover;" crossorigin="anonymous" />
            <canvas id="overlayCanvas" class="cam-overlay-canvas"></canvas>
          </div>
          <div class="cam-stats">
            <div class="item"><div class="label">Present</div><div class="value" id="statPresent" style="color:var(--green)">0</div></div>
            <div class="item"><div class="label">Absent</div><div class="value" id="statAbsent" style="color:var(--red)">0</div></div>
            <div class="item"><div class="label">Late</div><div class="value" id="statLate" style="color:var(--orange)">0</div></div>
            <div class="item"><div class="label">Unknown</div><div class="value" id="statUnknown">0</div></div>
            <div class="item"><div class="label">Time Elapsed</div><div class="value" id="statTimer">00:00:00</div></div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h3>Class Roster</h3>
            ${canCorrect ? `<input type="date" id="correctionDate" value="${Utils.todayISO()}" style="max-width:150px;" />` : ''}
          </div>
          ${canCorrect ? '<div class="sub" style="margin-bottom:8px;">Use the buttons to manually correct a student\'s status for the selected date (e.g. if recognition missed them).</div>' : ''}
          <div id="rosterList" style="max-height:420px;overflow-y:auto;">
            <div class="empty-state">Select a classroom to view its roster.</div>
          </div>
        </div>
      </div>
    `;

    let stream = null;
    let hlsInstance = null;
    let loopHandle = null;
    let timerHandle = null;
    let elapsedSec = 0;
    let markedThisSession = new Set();
    let currentRoom = null;
    let unknownCount = 0;
    let autoClosed = false;
    let blinkTracker = FaceEngine.createBlinkTracker();
    let highConfidenceStreak = new Map(); // studentId -> consecutive high-confidence match count, for adaptive descriptor updates

    const video = document.getElementById('liveVideo');
    const imgEl = document.getElementById('liveImg');
    const canvas = document.getElementById('overlayCanvas');
    const placeholder = document.getElementById('camPlaceholder');
    const liveTag = document.getElementById('liveTag');
    const startBtn = document.getElementById('startBtn');
    const stopBtn = document.getElementById('stopBtn');
    const roomSelect = document.getElementById('roomSelect');
    const deviceSelect = document.getElementById('deviceSelect');

    async function populateDeviceSelect() {
      if (!currentRoom || (currentRoom.streamType && currentRoom.streamType !== 'webcam')) {
        deviceSelect.style.display = 'none';
        return;
      }
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const cams = devices.filter(d => d.kind === 'videoinput');
        if (cams.length <= 1) { deviceSelect.style.display = 'none'; return; }
        deviceSelect.innerHTML = cams.map((c, i) => `<option value="${c.deviceId}">${Utils.esc(c.label || 'Camera ' + (i + 1))}</option>`).join('');
        deviceSelect.style.display = 'inline-block';
      } catch (e) { deviceSelect.style.display = 'none'; }
    }

    async function renderRoster() {
      const rosterList = document.getElementById('rosterList');
      if (!currentRoom) { rosterList.innerHTML = '<div class="empty-state">Select a classroom to view its roster.</div>'; return; }
      const ids = currentRoom.studentIds || [];
      if (!ids.length) { rosterList.innerHTML = '<div class="empty-state">No students enrolled in this classroom yet.</div>'; return; }

      const date = canCorrect ? document.getElementById('correctionDate').value : Utils.todayISO();
      const att = await Store.attendance();
      const recForDate = (id) => att.find(a => a.studentId === id && a.classroomId === currentRoom.id && a.date === date) || null;

      rosterList.innerHTML = ids.map(id => {
        const s = studentMap[id];
        if (!s) return '';
        const rec = recForDate(id);
        const statusPill = rec
          ? `<span class="pill ${rec.status === 'Present' ? 'green' : rec.status === 'Late' ? 'orange' : 'red'}">${rec.status}${rec.correction ? ' ✎' : ''}</span>`
          : (s.faceDescriptor && s.faceDescriptor.length ? '<span class="pill orange">Pending</span>' : '<span class="pill red">No Face Data</span>');

        return `
          <div class="list-row" style="align-items:flex-start;">
            <div style="display:flex;align-items:center;gap:10px;">
              <div class="small-avatar">${s.photo ? `<img src="${s.photo}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;">` : Utils.initials(s.name)}</div>
              <div><div>${Utils.esc(s.name)}</div><div class="sub">Roll ${Utils.esc(s.rollNo || '—')}</div></div>
            </div>
            <div style="text-align:right;">
              <div>${statusPill}</div>
              ${canCorrect ? `
                <div style="margin-top:6px;display:flex;gap:4px;justify-content:flex-end;">
                  <button class="btn secondary sm" data-correct="Present" data-id="${id}">P</button>
                  <button class="btn secondary sm" data-correct="Late" data-id="${id}">L</button>
                  <button class="btn secondary sm" data-correct="Absent" data-id="${id}">A</button>
                </div>` : ''}
            </div>
          </div>`;
      }).join('');

      if (canCorrect) {
        rosterList.querySelectorAll('button[data-correct]').forEach(btn => {
          btn.addEventListener('click', async () => {
            const date = document.getElementById('correctionDate').value;
            const res = await window.api.correctAttendance({
              studentId: btn.dataset.id,
              classroomId: currentRoom.id,
              date,
              status: btn.dataset.correct,
              correctedBy: user.name
            });
            if (res.ok) {
              Utils.toast(`Marked ${studentMap[btn.dataset.id].name} as ${btn.dataset.correct} for ${date}`);
              if (date === Utils.todayISO()) {
                if (btn.dataset.correct !== 'Absent') markedThisSession.add(btn.dataset.id);
                else markedThisSession.delete(btn.dataset.id);
              }
              renderRoster();
            } else {
              Utils.toast(res.reason, true);
            }
          });
        });
      }

      updateStatCounts();
    }

    function updateStatCounts() {
      if (!currentRoom) return;
      const total = (currentRoom.studentIds || []).length;
      document.getElementById('statPresent').textContent = markedThisSession.size;
      document.getElementById('statAbsent').textContent = Math.max(total - markedThisSession.size, 0);
      document.getElementById('statUnknown').textContent = unknownCount;
    }

    roomSelect.addEventListener('change', async () => {
      currentRoom = classrooms.find(c => c.id === roomSelect.value) || null;
      markedThisSession = new Set();
      unknownCount = 0;
      renderRoster();
      await populateDeviceSelect();
    });

    if (canCorrect) {
      document.getElementById('correctionDate').addEventListener('change', renderRoster);
    }

    if (canRunSession) {
      startBtn.addEventListener('click', () => startSession());
      stopBtn.addEventListener('click', () => stopSession(false));
    }

    async function startSession() {
      if (!currentRoom) { Utils.toast('Please select a classroom first', true); return; }
      const enrolledStudents = (currentRoom.studentIds || [])
        .map(id => studentMap[id])
        .filter(s => s && s.faceDescriptor && s.faceDescriptor.length);
      if (!enrolledStudents.length) {
        Utils.toast('No students in this classroom have enrolled faces yet (Students → Face)', true);
        return;
      }

      const sourceType = currentRoom.streamType || 'webcam';
      let sourceEl;

      try {
        if (sourceType === 'webcam') {
          const constraints = { video: { width: 640, height: 480 } };
          if (deviceSelect.style.display !== 'none' && deviceSelect.value) {
            constraints.video.deviceId = { exact: deviceSelect.value };
          }
          stream = await navigator.mediaDevices.getUserMedia(constraints);
          video.srcObject = stream;
          video.style.display = 'block';
          imgEl.style.display = 'none';
          sourceEl = video;
        } else if (sourceType === 'hls') {
          if (!currentRoom.streamUrl) throw new Error('No stream URL configured for this classroom');
          if (window.Hls && Hls.isSupported()) {
            hlsInstance = new Hls();
            hlsInstance.loadSource(currentRoom.streamUrl);
            hlsInstance.attachMedia(video);
          } else {
            video.src = currentRoom.streamUrl; // Safari-style native HLS fallback
          }
          video.style.display = 'block';
          imgEl.style.display = 'none';
          sourceEl = video;
        } else if (sourceType === 'mjpeg') {
          if (!currentRoom.streamUrl) throw new Error('No stream URL configured for this classroom');
          imgEl.src = currentRoom.streamUrl;
          imgEl.style.display = 'block';
          video.style.display = 'none';
          sourceEl = imgEl;
        }
      } catch (err) {
        Utils.toast('Could not start camera/stream: ' + err.message, true);
        return;
      }

      placeholder.style.display = 'none';
      liveTag.style.display = 'inline-block';
      startBtn.disabled = true;
      stopBtn.disabled = false;
      roomSelect.disabled = true;
      deviceSelect.disabled = true;
      autoClosed = false;
      blinkTracker = FaceEngine.createBlinkTracker();
      highConfidenceStreak = new Map();

      await FaceEngine.ensureModelsLoaded();

      const settingsNow = await Store.settings();
      elapsedSec = 0;
      timerHandle = setInterval(() => {
        elapsedSec++;
        const h = String(Math.floor(elapsedSec / 3600)).padStart(2, '0');
        const m = String(Math.floor((elapsedSec % 3600) / 60)).padStart(2, '0');
        const s = String(elapsedSec % 60).padStart(2, '0');
        document.getElementById('statTimer').textContent = `${h}:${m}:${s}`;

        const limitSec = (settingsNow.autoCloseMinutes || 20) * 60;
        if (elapsedSec >= limitSec && !autoClosed) {
          autoClosed = true;
          Utils.toast(`Attendance window auto-closed after ${settingsNow.autoCloseMinutes} minute(s)`);
          stopSession(true);
        }
      }, 1000);

      runDetectionLoop(sourceEl, sourceType, enrolledStudents, settingsNow);
    }

    async function runDetectionLoop(sourceEl, sourceType, enrolledStudents, settingsNow) {
      let detections = [];
      try {
        const ready = sourceType === 'mjpeg' ? sourceEl.complete && sourceEl.naturalWidth > 0 : sourceEl.readyState >= 2;
        if (ready) detections = await FaceEngine.detectAll(sourceEl);
      } catch (e) { detections = []; }

      const w = sourceType === 'mjpeg' ? (sourceEl.naturalWidth || 640) : (sourceEl.videoWidth || 640);
      const h = sourceType === 'mjpeg' ? (sourceEl.naturalHeight || 480) : (sourceEl.videoHeight || 480);
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (const det of (detections || [])) {
        const box = det.detection.box;
        const match = FaceEngine.matchDescriptor(Array.from(det.descriptor), enrolledStudents, 0.6);

        let label, color;
        if (match) {
          // Blink-based liveness is the strong signal; it's tracked per
          // recognized student across frames (see faceEngine.js). If no
          // blink has registered yet in this short window, fall back to
          // the original expression-variance heuristic so attendance isn't
          // blocked indefinitely for someone who simply hasn't blinked yet.
          const blinked = blinkTracker.observe(match.student.id, det.landmarks);
          const liveOk = blinked || FaceEngine.livenessHeuristic(det, null);

          label = `${match.student.name.split(' ')[0]} (${Math.round(match.confidence * 100)}%)${blinked ? ' 👁' : ''}`;
          color = '#22c55e';

          // Adaptive learning: after several consecutive very-high-confidence
          // matches in one session, nudge the stored descriptor a little
          // toward the live one (small weight) so slow appearance changes
          // (haircut, new glasses) don't erode accuracy over time. Capped
          // and slow by design to avoid drifting from a single bad frame.
          if (match.confidence > 0.85) {
            const streak = (highConfidenceStreak.get(match.student.id) || 0) + 1;
            highConfidenceStreak.set(match.student.id, streak);
            if (streak === 3) {
              adaptDescriptor(match.student, Array.from(det.descriptor));
              highConfidenceStreak.set(match.student.id, 0);
            }
          }

          if (!markedThisSession.has(match.student.id) && liveOk && match.confidence >= (settingsNow.confidenceThreshold || 0.55)) {
            markedThisSession.add(match.student.id);
            window.api.markAttendance({
              studentId: match.student.id,
              classroomId: currentRoom.id,
              confidence: match.confidence,
              livenessPassed: true
            }).then(res => {
              if (res.ok) {
                Utils.toast(`${match.student.name} marked ${res.status}`);
              } else if (res.reason !== 'Attendance already marked') {
                markedThisSession.delete(match.student.id);
              }
              renderRoster();
            });
            renderRoster();
          }
        } else {
          label = 'Unknown';
          color = '#ef4444';
          unknownCount++;
        }

        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.strokeRect(box.x, box.y, box.width, box.height);
        ctx.fillStyle = color;
        ctx.font = '14px sans-serif';
        const textWidth = ctx.measureText(label).width;
        ctx.fillRect(box.x, box.y - 20, textWidth + 10, 20);
        ctx.fillStyle = '#0a0e17';
        ctx.fillText(label, box.x + 5, box.y - 5);
      }

      updateStatCounts();
      loopHandle = setTimeout(() => runDetectionLoop(sourceEl, sourceType, enrolledStudents, settingsNow), 700);
    }

    // Blend a small amount of the live descriptor into the student's stored
    // one (90/10 weighting) and persist. Called sparingly (see call site) —
    // this is what lets recognition track slow, natural appearance changes
    // over time without needing a full manual re-enrollment.
    async function adaptDescriptor(student, liveDescriptor) {
      try {
        const stored = student.faceDescriptor;
        if (!stored || stored.length !== liveDescriptor.length) return;
        const blended = stored.map((v, i) => v * 0.9 + liveDescriptor[i] * 0.1);
        await window.api.update('students', student.id, { faceDescriptor: blended });
        student.faceDescriptor = blended; // keep in-memory copy in sync for this session
      } catch (e) { /* non-critical — skip silently */ }
    }

    function stopSession() {
      if (loopHandle) clearTimeout(loopHandle);
      if (timerHandle) clearInterval(timerHandle);
      if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
      if (hlsInstance) { hlsInstance.destroy(); hlsInstance = null; }
      video.removeAttribute('src');
      video.srcObject = null;
      imgEl.removeAttribute('src');
      video.style.display = 'none';
      imgEl.style.display = 'none';
      placeholder.style.display = 'flex';
      liveTag.style.display = 'none';
      if (canRunSession) {
        startBtn.disabled = false;
        stopBtn.disabled = true;
      }
      roomSelect.disabled = false;
      deviceSelect.disabled = false;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }

    // Clean up if the user navigates away mid-session or closes the app
    window.addEventListener('beforeunload', () => stopSession());
    window.Pages.attendance.cleanup = () => stopSession();
  }
};
