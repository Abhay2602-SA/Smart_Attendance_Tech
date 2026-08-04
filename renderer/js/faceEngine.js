// Thin wrapper around face-api.js (loaded via CDN in index.html).
// Handles model loading (once), descriptor extraction for enrollment,
// best-match recognition, enrollment quality checks, and a real
// blink-based liveness signal (tracked per recognized student across
// frames, since matching gives us a stable identity key without needing
// generic multi-face tracking).
//
// Models are fetched from a CDN on first use, so live face recognition
// requires an internet connection on the machine running the app.

const FaceEngine = (() => {
  // The original justadudewhohacks/face-api.js npm package never actually
  // published its model weights to npm — only its GitHub repo has a
  // `weights/` folder, which jsDelivr's npm-package CDN mirror can't see,
  // so that path always 404s. @vladmandic/face-api is an actively
  // maintained, API-compatible fork whose npm package genuinely bundles
  // the weights (under `model/`), so we use that instead.
  const MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model';
  let loaded = false;
  let loadingPromise = null;

  async function ensureModelsLoaded() {
    if (loaded) return true;
    if (loadingPromise) return loadingPromise;
    loadingPromise = (async () => {
      await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
      await faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL);
      await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
      await faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL);
      loaded = true;
      return true;
    })();
    return loadingPromise;
  }

  async function detectAll(mediaEl) {
    await ensureModelsLoaded();
    const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
    return faceapi
      .detectAllFaces(mediaEl, options)
      .withFaceLandmarks()
      .withFaceExpressions()
      .withFaceDescriptors();
  }

  async function detectSingle(mediaEl) {
    await ensureModelsLoaded();
    const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
    return faceapi
      .detectSingleFace(mediaEl, options)
      .withFaceLandmarks()
      .withFaceExpressions()
      .withFaceDescriptor();
  }

  function matchDescriptor(liveDescriptor, students, maxDistance = 0.6) {
    let best = null;
    let bestDist = Infinity;
    for (const s of students) {
      if (!s.faceDescriptor || !s.faceDescriptor.length) continue;
      const dist = faceapi.euclideanDistance(liveDescriptor, s.faceDescriptor);
      if (dist < bestDist) {
        bestDist = dist;
        best = s;
      }
    }
    if (!best || bestDist > maxDistance) return null;
    const confidence = Math.max(0, 1 - bestDist / maxDistance);
    return { student: best, distance: bestDist, confidence };
  }

  // --- Eye Aspect Ratio (EAR) — standard blink-detection metric -----------
  // EAR = (|p2-p6| + |p3-p5|) / (2 * |p1-p4|) over the 6 eye landmark points.
  // Drops sharply (~<0.2) when the eye closes, then recovers — that dip+rise
  // is what we look for as a real blink signal.
  function dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function earFor(eyePoints) {
    if (!eyePoints || eyePoints.length < 6) return null;
    const [p1, p2, p3, p4, p5, p6] = eyePoints;
    const vertical = dist(p2, p6) + dist(p3, p5);
    const horizontal = 2 * dist(p1, p4);
    if (horizontal === 0) return null;
    return vertical / horizontal;
  }

  function averageEAR(landmarks) {
    if (!landmarks) return null;
    const left = earFor(landmarks.getLeftEye());
    const right = earFor(landmarks.getRightEye());
    if (left == null || right == null) return null;
    return (left + right) / 2;
  }

  // Rough head-tilt (roll) angle in degrees, from the eye-to-eye line.
  function headTiltDegrees(landmarks) {
    const left = landmarks.getLeftEye();
    const right = landmarks.getRightEye();
    if (!left?.length || !right?.length) return 0;
    const l = left[0], r = right[right.length - 1];
    const dx = r.x - l.x, dy = r.y - l.y;
    return Math.abs(Math.atan2(dy, dx) * (180 / Math.PI));
  }

  // --- Enrollment quality check --------------------------------------
  // Flags common causes of bad enrollment photos so the person can fix
  // them before the descriptor gets saved, per the spec's "Face
  // Registration Quality Check" module. Heuristic, not a trained
  // blur/mask classifier — documented as such.
  function qualityCheck(detection) {
    const warnings = [];
    if (!detection) {
      warnings.push('No face detected — center your face in the frame with good lighting.');
      return { ok: false, warnings };
    }
    if (detection.detection.score < 0.7) {
      warnings.push('Detection confidence is low — improve lighting or move closer to the camera.');
    }
    const ear = averageEAR(detection.landmarks);
    if (ear != null && ear < 0.16) {
      warnings.push('Eyes appear closed — keep your eyes open and look at the camera.');
    }
    const tilt = headTiltDegrees(detection.landmarks);
    if (tilt > 15) {
      warnings.push('Face looks tilted — hold your head level and look straight ahead.');
    }
    const box = detection.detection.box;
    if (box.width < 90) {
      warnings.push('Face looks small in frame — move closer to the camera.');
    }
    return { ok: warnings.length === 0, warnings };
  }

  // --- Blink-based liveness tracker -----------------------------------
  // Keyed by a stable identity (the matched student's id), since we don't
  // need generic multi-face tracking once a face has been recognized.
  // Call `observe(studentId, landmarks)` once per detection per loop tick;
  // it returns true once a real close→open blink cycle has been seen
  // within the tracking window, which is a materially stronger signal
  // than a single frame's expression score.
  function createBlinkTracker(windowSize = 8, closedThreshold = 0.19, openThreshold = 0.24) {
    const history = new Map(); // studentId -> { ears: number[], blinked: boolean }

    function observe(studentId, landmarks) {
      const ear = averageEAR(landmarks);
      if (ear == null) return false;
      let entry = history.get(studentId);
      if (!entry) { entry = { ears: [], blinked: false }; history.set(studentId, entry); }
      entry.ears.push(ear);
      if (entry.ears.length > windowSize) entry.ears.shift();

      // Look for a dip below closedThreshold followed by a rise above openThreshold.
      let sawClosed = false;
      for (const v of entry.ears) {
        if (v < closedThreshold) sawClosed = true;
        else if (sawClosed && v > openThreshold) { entry.blinked = true; break; }
      }
      return entry.blinked;
    }

    function hasBlinked(studentId) {
      return !!history.get(studentId)?.blinked;
    }

    function reset(studentId) {
      history.delete(studentId);
    }

    return { observe, hasBlinked, reset };
  }

  // Combined liveness signal: a confirmed blink is the strongest evidence;
  // absent that (person may not have blinked yet in the short window),
  // fall back to the original expression-variance + detector-confidence
  // heuristic so attendance isn't blocked indefinitely. Still not hardware
  // anti-spoofing — see README limitations.
  function livenessHeuristic(detection, previousExpressions) {
    if (!detection || detection.detection.score < 0.7) return false;
    if (!previousExpressions) return true; // first frame — give benefit of the doubt
    const expr = detection.expressions;
    let changed = false;
    for (const key of Object.keys(expr)) {
      if (Math.abs((expr[key] || 0) - (previousExpressions[key] || 0)) > 0.08) changed = true;
    }
    return changed || detection.detection.score > 0.85;
  }

  return {
    ensureModelsLoaded, detectAll, detectSingle, matchDescriptor,
    livenessHeuristic, qualityCheck, averageEAR, headTiltDegrees, createBlinkTracker
  };
})();
