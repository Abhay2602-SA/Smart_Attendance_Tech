# SmartFace Attendance — Electron App

An AI-powered facial recognition attendance management desktop app, built with
Electron + vanilla JS (no framework/bundler needed) and a local JSON database.

## What's implemented

**Core**
- **Dashboard** — live stats, 14-day trend chart, top/lowest attendance, recent activity, present/absent/late donut
- **Students** — full CRUD, search/filter, Excel import (`.xlsx`/`.csv`), CSV export, webcam **face enrollment** with live quality feedback, printable **digital ID cards**, parent/guardian contact fields
- **Faculty / Departments / Classrooms** — CRUD, with classrooms supporting camera config, schedule, campus tag, and per-room student roster
- **Attendance (Live)** — real-time face detection & recognition (face-api.js), bounding boxes over the feed, automatic marking enforced server-side (confidence threshold, liveness, enrollment, no duplicates, auto-close)
- **Reports** — daily / date-range / per-student / defaulter-list (<75%) with CSV export
- **Analytics** — department comparison, 30-day trend, distribution, top/lowest attendance charts
- **Backup & Restore** — full JSON export/import of the entire database

**Access control**
- **Login & roles** — Administrator, HOD, Principal, Faculty, Student, each with a different sidebar and landing page. Passwords are salted+hashed (scrypt); only the main process ever touches raw passwords.
- **"Remember me"** — optional persistent session using an OS-keychain-encrypted token (Electron `safeStorage`), so you don't have to log in every launch.
- **Row + action-level permissions**: HOD/Principal are true view-only everywhere (no create/edit/delete, can't run sessions or corrections). Faculty are scoped to *their own* classrooms — Students, Reports, and Notifications all filter down to only the students in their rooms; they can't create/import/delete students or classrooms, only Admin can. Students see only their own data via the self-service **My Attendance** portal.
- **Users & Access page (admin-only)** — create logins and link them to existing Faculty/Student records.

**Attendance intelligence**
- **Manual correction** — Faculty/Admin can set a student's status for any date without the camera; flagged (`correction: true`, who/when) and logged.
- **Blink-based liveness** — tracks Eye-Aspect-Ratio per *recognized* student across frames (no generic multi-face tracking needed, since a face match already gives a stable identity key) and looks for a real close→open blink cycle before trusting a match, falling back to the original expression-variance heuristic if no blink lands within the short window yet.
- **Enrollment quality checks** — live feedback during face capture for low detection confidence, closed eyes, head tilt, and face-too-small-in-frame, with a confirm-to-override if you capture anyway.
- **Adaptive descriptor learning** — after 3 consecutive very-high-confidence matches in a session, the stored face descriptor is nudged slightly toward the live one (90/10 blend) so slow appearance changes (haircut, new glasses) don't erode accuracy — capped and slow by design.
- **Auto-close attendance window** — live sessions stop themselves automatically after the configured number of minutes.

**Cameras**
- **Multi-camera** — device picker when more than one webcam is attached.
- **IP cameras** — MJPEG and HLS (.m3u8) stream URLs per classroom, alongside built-in/USB webcam.

**Notifications & integrations**
- **Real Email (SMTP) & SMS (Twilio)** — configure under Settings, send test messages, optionally auto-notify students *and* their parent/guardian contact on low-attendance alerts. Each notification also has its own Email/SMS send buttons.
- **Desktop (OS-level) notifications** — no internet needed, fires on alert generation.
- **Integration webhook** — POSTs a JSON payload to any URL you configure on every attendance mark/correction, for wiring into Zapier/Make/Google Apps Script/a custom LMS endpoint.
- **Secrets encrypted at rest** — SMTP password and Twilio auth token are encrypted via Electron's `safeStorage` (OS keychain/DPAPI/libsecret), never sent to the renderer in plain form; the Settings UI always shows blank password fields with a "configured" indicator instead of the real value.

**Other**
- **Visitor Management** — check-in/check-out log with optional photo capture, purpose, and host.
- **Unified quick search** — the top search bar now searches students, faculty, and classrooms with a live dropdown, not just students.
- **System Logs** — filterable audit trail with CSV export.
- **Unit tests** — `npm test` runs real tests (Node's built-in test runner) against the core database and attendance-rule logic — the one part of this build I could actually execute and verify in my own sandbox (see "Testing" below).

## How it works

- **No server, no native database** — all data lives in JSON files under Electron's
  per-OS `userData` folder, read/written by the main process (`main/db.js`) and
  exposed to the UI over `contextBridge`/IPC (`main/preload.js`).
- **Face recognition runs on-device** in the renderer using
  [face-api.js](https://github.com/justadudewhohacks/face-api.js) (TensorFlow.js).
  Nothing is uploaded anywhere — descriptors and photos stay in your local database.
- **Business rules are enforced in the main process** (`Database.markAttendance` /
  `Database.correctAttendance` in `main/db.js`), not just the UI: a face match only
  becomes an attendance record if it passes the confidence threshold, liveness,
  classroom enrollment, and hasn't already been marked that day. This is also what
  makes the rules directly unit-testable — see `tests/db.test.js`.

## Setup

Requires [Node.js](https://nodejs.org) 18+ installed on your machine.

```bash
cd smartface-app
npm install
npm start
```

On first launch, click **Attendance → Start Session** or **Students → Face** —
this triggers a one-time download of the face-api.js AI models from a CDN, so
an internet connection is needed for that first run. After that, face
recognition works fully offline.

## Testing

```bash
npm test
```

Runs 17 unit tests (Node's built-in `node:test`, no Electron/network needed)
covering: CRUD round-trips, login/user creation, every branch of the
`markAttendance` and `correctAttendance` rule chains (liveness, threshold,
enrollment, duplicate prevention, late calculation, correction overwrite),
and the settings-encryption round trip. I ran these myself and all 17 pass —
it's the one layer of this app I could actually execute and verify, as
opposed to the Electron/browser UI code which is syntax-checked and
reasoned-through but not launched (see limitations below).

## Building an installer (optional)

```bash
npm run dist
```

Uses `electron-builder` (config already in `package.json`) to produce a
platform installer in `dist/`. Untested in this sandbox — no network/Electron
available here — but the config follows the standard pattern.

## Login

Default admin account: **admin / admin123** — change this immediately after first
login (Users & Access → Edit → set a new password) since it ships in the source.

To onboard other people: as admin, go to **Users & Access → Add User**, pick a
role, and (for Faculty/Student) link them to their existing Faculty/Student
record so their portal/scoping shows the right data.

## Fixed since last version

- **App icon** — `npm run dist` builds were showing the default Electron logo instead of the app's own icon, because no icon was configured for electron-builder. Added a generated app icon (`build/icon.ico` for Windows, `build/icon.icns` for macOS, `build/icon.png` for Linux) wired into `package.json`'s `build` config, plus set on the `BrowserWindow` itself so the taskbar icon is correct in `npm start` dev mode too, not just packaged builds.
- **Face model loading 404** — the original `face-api.js@0.22.2` npm package never actually published its model weight files to npm (only its GitHub repo has a `weights/` folder, which jsDelivr's npm-package mirror can't see), so `Students → Face` and `Attendance` would fail with a 404 fetching `tiny_face_detector_model-weights_manifest.json`. Switched to [`@vladmandic/face-api`](https://github.com/vladmandic/face-api), an actively maintained, drop-in API-compatible fork whose npm package genuinely bundles its model weights — this is now what's loaded for both the script and the models.

## Deliberately out of scope

Some spec items need infrastructure or vendor integration this app has no way
to provide generically, so rather than fake them, here's what's *not* here and why:

- **True hardware anti-spoofing** (IR/depth cameras) — blink-based liveness is a
  real, meaningfully-better software signal than a single frame's score, but it's
  still not the same as depth-sensing hardware. A high-quality printed photo
  animated on a screen could still potentially pass.
- **A trained mask/blur classifier** — enrollment quality checks (tilt, closed
  eyes, low confidence, face size) are real heuristics from face-api.js landmarks,
  but there's no bundled mask-detection model, so that spec item is left undone
  rather than approximated unreliably.
- **True multi-server cloud sync across campuses** — the "Campus" field lets you
  tag classrooms/tag data within one local database, but syncing that database
  across multiple physical machines/campuses needs a real backend (Postgres +
  API server, or similar) that's a different project, not a checkbox.
- **Vendor-specific LMS APIs** (Canvas, Moodle, etc.) — the generic outbound
  webhook is the honest version of this: it'll fire on every attendance event,
  and you wire it to whatever LMS-specific auth/endpoint you need via
  Zapier/Make/a small relay script.
- **Scannable ID card barcode/QR** — the printable ID card is real (opens a
  clean print-ready window via `window.api.openIdCard`), but the barcode graphic
  on it is decorative, not a real scannable code. Wire in a QR library
  (e.g. `qrcode`) if you need actual scan-to-verify.

## Important honesty notes / known limitations

- **Raw RTSP still can't play directly in a browser window** — hard technical
  limit of Chromium/Electron. Run a small restreamer (e.g.
  [MediaMTX](https://github.com/bluenviron/mediamtx) or
  [go2rtc](https://github.com/AlexxIT/go2rtc)) to convert RTSP → MJPEG/HLS,
  then point the classroom's Stream URL at that.
- **Face matching accuracy** depends on lighting, camera quality, and a clean
  enrollment photo. Re-enroll if recognition is unreliable.
- The **Excel import** expects headers like `Name`, `RollNo`, `RegNo`,
  `Department` (a department code, e.g. `CSE`), `Semester`, `Section`, `Email`,
  `Phone` — adjust `renderer/pages/students.js` → `importStudents()` for
  different headers.
- **safeStorage encryption depends on the OS** having a keychain/credential
  store available (true for normal desktop installs on macOS/Windows/most
  Linux desktops with libsecret). If unavailable, it falls back to storing the
  value in a clearly-tagged plain form rather than silently failing — check
  `main/secure.js` if you need to harden this further for your environment.
- Sessions default to logging out on close unless "Remember me" was checked at
  login.
- **I built and tested this in two very different ways, worth being clear
  about:** the pure business logic in `main/db.js` (attendance rules, auth,
  settings encryption) is covered by real unit tests I wrote *and ran* in my
  sandbox — those 17 tests genuinely pass. Everything Electron/browser-based
  (the UI, camera capture, MJPEG/HLS playback, actual SMTP/Twilio calls, the
  login screen, IPC wiring) is syntax-checked and carefully reasoned through,
  but I have no Electron runtime or internet access in my environment, so none
  of it has actually been launched. Test the full app on your machine before
  relying on it for real attendance tracking — the camera/recognition flow and
  the email/SMS sends are the highest-value things to check first.

## Project structure

```
smartface-app/
  main/
    main.js        Electron entry point, window + all IPC handlers
    preload.js      contextBridge API exposed to the renderer
    db.js           JSON-file database: CRUD, auth, attendance rules, backup
    notify.js       Email (nodemailer)/SMS (Twilio)/webhook sending
    secure.js       OS-keychain secret encryption (Electron safeStorage)
  renderer/
    index.html      App shell (login screen, sidebar, topbar, content mount)
    idcard.html      Standalone printable ID card window
    css/styles.css  Dark theme matching the reference design
    js/
      utils.js      Toasts, modals, CSV, formatting helpers
      store.js      Data-access layer + joins over window.api
      faceEngine.js face-api.js wrapper: detection, matching, blink liveness,
                     enrollment quality checks
      app.js        SPA router, auth/session, unified search
    pages/*.js      One file per sidebar section
  tests/
    db.test.js      Unit tests for main/db.js (run with `npm test`)
```
