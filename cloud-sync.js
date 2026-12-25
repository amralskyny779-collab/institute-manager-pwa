/* ==========================================================================
   مزامنة Firebase Firestore السحابية اللحظية - معهد النخبة PWA
   ========================================================================== */

const CLOUD_CONFIG_KEY = 'institute_cloud_config_v1';
const CLOUD_DEVICE_ID_KEY = 'institute_device_id_v1';
const CLOUD_PROCESSED_CHECKINS_KEY = 'institute_processed_checkins_v1';
const CLOUD_CHECKINS_LOOKBACK_MS = 48 * 60 * 60 * 1000; // 48 hours
const FIREBASE_SDK_VER = '10.12.2';

let cloudApp = null;
let cloudDb = null;
let cloudAuth = null;
let cloudUnsubDoc = null;
let cloudUnsubCheckins = null;
let cloudUnsubAuth = null;
let cloudPollTimer = null;
let cloudLifecycleBound = false;
let cloudPullCheckinsInFlight = false;
let cloudApplyingRemote = false;
let cloudPushTimer = null;
let cloudStatus = 'off'; // 'off' | 'connecting' | 'online' | 'error' | 'auth_needed'
let cloudLastError = '';
let cloudCheckinsError = '';
let cloudLastSyncAt = null;
let cloudSdkPromise = null;
let cloudAuthUser = null;
const cloudUnmatchedCheckinIds = new Set();

function getProcessedCheckinIds() {
  try {
    const raw = localStorage.getItem(CLOUD_PROCESSED_CHECKINS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function hasProcessedCheckinId(evId) {
  if (!evId) return false;
  return getProcessedCheckinIds().includes(evId);
}

function markCheckinIdProcessed(evId) {
  if (!evId) return;
  try {
    const arr = getProcessedCheckinIds();
    if (!arr.includes(evId)) {
      arr.push(evId);
      const trimmed = arr.length > 500 ? arr.slice(arr.length - 500) : arr;
      localStorage.setItem(CLOUD_PROCESSED_CHECKINS_KEY, JSON.stringify(trimmed));
    }
  } catch {}
}

function getCheckinsClearedAt() {
  return Number(localStorage.getItem('institute_checkins_cleared_at') || 0);
}

function getDeviceId() {
  let id = localStorage.getItem(CLOUD_DEVICE_ID_KEY);
  if (!id) {
    id = 'dev_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    localStorage.setItem(CLOUD_DEVICE_ID_KEY, id);
  }
  return id;
}

function getCloudConfig() {
  try {
    const raw = localStorage.getItem(CLOUD_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {}
  if (window.INSTITUTE_FIREBASE_CONFIG && window.INSTITUTE_FIREBASE_CONFIG.projectId) {
    return {
      enabled: true,
      instituteCode: window.INSTITUTE_FIREBASE_CONFIG.instituteCode || 'nukhba-main',
      ...window.INSTITUTE_FIREBASE_CONFIG
    };
  }
  return {
    enabled: false,
    instituteCode: 'nukhba-main',
    apiKey: '',
    authDomain: '',
    projectId: '',
    appId: ''
  };
}

function saveCloudConfigObj(cfg) {
  localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(cfg));
}

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-cloud-src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') return resolve();
      existing.addEventListener('load', resolve, { once: true });
      existing.addEventListener('error', reject, { once: true });
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.dataset.cloudSrc = src;
    s.onload = () => {
      s.dataset.loaded = '1';
      resolve();
    };
    s.onerror = () => reject(new Error('تعذر تحميل مكتبة Firebase — تأكد من الاتصال بالإنترنت'));
    document.head.appendChild(s);
  });
}

async function ensureFirebaseSdk() {
  if (window.firebase && window.firebase.firestore) return;
  if (!cloudSdkPromise) {
    cloudSdkPromise = (async () => {
      const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VER}`;
      await loadScriptOnce(`${base}/firebase-app-compat.js`);
      await loadScriptOnce(`${base}/firebase-auth-compat.js`);
      await loadScriptOnce(`${base}/firebase-firestore-compat.js`);
    })().catch((err) => {
      cloudSdkPromise = null;
      throw err;
    });
  }
  await cloudSdkPromise;
}

function getCloudStatusLabel() {
  if (cloudStatus === 'online') return 'متصل سحابياً';
  if (cloudStatus === 'connecting') return 'جاري الاتصال...';
  if (cloudStatus === 'auth_needed') return 'يلزم تسجيل الدخول';
  if (cloudStatus === 'error') return 'تعذر الاتصال السحابي';
  return 'محلي فقط';
}

function updateCloudBadgeUI() {
  const el = document.getElementById('cloud-status-pill');
  if (!el) return;
  el.className = `cloud-pill cloud-${cloudStatus}`;
  const icon =
    cloudStatus === 'online' ? '●' :
    cloudStatus === 'connecting' ? '◌' :
    cloudStatus === 'error' || cloudStatus === 'auth_needed' ? '!' : '○';
  el.textContent = `${icon} ${getCloudStatusLabel()}`;
  el.title = cloudLastError || (cloudLastSyncAt ? `آخر مزامنة: ${new Date(cloudLastSyncAt).toLocaleTimeString('ar-IQ')}` : 'اضغط لفتح إعدادات السحابة');
}

function setCloudStatus(status, errMsg = '') {
  cloudStatus = status;
  cloudLastError = errMsg || '';
  updateCloudBadgeUI();
}

function stopCloudListeners() {
  if (typeof cloudUnsubDoc === 'function') {
    try { cloudUnsubDoc(); } catch {}
    cloudUnsubDoc = null;
  }
  if (typeof cloudUnsubCheckins === 'function') {
    try { cloudUnsubCheckins(); } catch {}
    cloudUnsubCheckins = null;
  }
  if (cloudPollTimer) {
    clearInterval(cloudPollTimer);
    cloudPollTimer = null;
  }
}

function bindCloudLifecycleEvents() {
  if (cloudLifecycleBound) return;
  cloudLifecycleBound = true;
  const onWake = () => {
    const cfg = getCloudConfig();
    if (!cfg.enabled || !cloudDb) return;
    if (cloudStatus === 'error' || cloudCheckinsError) {
      attachCloudListeners(cfg);
    } else {
      pullPendingCloudCheckins(false);
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') onWake();
  });
  window.addEventListener('focus', onWake);
  window.addEventListener('online', onWake);
}

function sanitizeCode(code) {
  const c = String(code || 'nukhba-main').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  return c || 'nukhba-main';
}

function getInstituteDocRef(cfg) {
  const code = sanitizeCode(cfg.instituteCode);
  return cloudDb.collection('institutes').doc(code);
}

function getPublicRosterDocRef(cfg) {
  return getInstituteDocRef(cfg).collection('public').doc('roster');
}

function getCheckinsColRef(cfg) {
  return getInstituteDocRef(cfg).collection('checkins');
}

function getCompactCloudLinkParams() {
  const cfg = getCloudConfig();
  if (!cfg.enabled || !cfg.projectId || !cfg.apiKey) return null;
  return {
    p: cfg.projectId.trim(),
    k: cfg.apiKey.trim(),
    c: sanitizeCode(cfg.instituteCode)
  };
}

function fetchWithTimeout(url, options = {}, timeoutMs = 7500) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  const opts = ctrl ? { ...options, signal: ctrl.signal } : options;
  return fetch(url, opts).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function parseFirestoreRestValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) {
    return (v.arrayValue?.values || []).map(parseFirestoreRestValue);
  }
  if ('mapValue' in v) {
    const out = {};
    const fields = v.mapValue?.fields || {};
    Object.keys(fields).forEach((k) => {
      out[k] = parseFirestoreRestValue(fields[k]);
    });
    return out;
  }
  return null;
}

function parseFirestoreRestDoc(docJson) {
  if (!docJson || !docJson.fields) return null;
  const out = {};
  Object.keys(docJson.fields).forEach((k) => {
    out[k] = parseFirestoreRestValue(docJson.fields[k]);
  });
  return out;
}

function toFirestoreRestValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreRestValue) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    Object.keys(val).forEach((k) => {
      if (val[k] !== undefined) fields[k] = toFirestoreRestValue(val[k]);
    });
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function buildRosterFromMainPayload(payloadRaw) {
  const parsed = typeof payloadRaw === 'string' ? JSON.parse(payloadRaw) : payloadRaw;
  const today = todayISO();
  const openTeachers = {};
  (parsed.staffLogs || []).forEach((l) => {
    if (l.date === today && !l.checkOut && l.teacherId) {
      openTeachers[l.teacherId] = { checkIn: l.checkIn, logId: l.id };
    }
  });
  return {
    instituteName: parsed.settings?.instituteName || '',
    shiftStart: parsed.settings?.shiftStart || '15:00',
    shiftEnd: parsed.settings?.shiftEnd || '20:30',
    adminPhone: parsed.settings?.adminPhone || '',
    today,
    openTeachers,
    teachers: (parsed.teachers || []).map((t) => ({
      id: t.id,
      name: t.name,
      subject: t.subject || '',
      barcode: t.barcode || ''
    }))
  };
}

async function fetchKioskPublicRoster(fbParams) {
  if (!fbParams || !fbParams.p || !fbParams.k) return { ok: false, reason: 'no_config' };
  const projectId = encodeURIComponent(String(fbParams.p).trim());
  const apiKey = encodeURIComponent(String(fbParams.k).trim());
  const code = encodeURIComponent(sanitizeCode(fbParams.c || 'nukhba-main'));
  const baseRest = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/institutes/${code}`;

  try {
    // 1. Fast direct REST read of public/roster (no heavy Firebase SDK download needed!)
    const r1 = await fetchWithTimeout(`${baseRest}/public/roster?key=${apiKey}`, { method: 'GET' }, 7000);
    if (r1.ok) {
      const json = await r1.json();
      const data = parseFirestoreRestDoc(json);
      if (data) return { ok: true, data, source: 'public_roster' };
    }

    // 2. Fallback: if Firestore is in test mode, try reading main institute doc
    if (r1.status === 404 || r1.status === 403) {
      try {
        const r2 = await fetchWithTimeout(`${baseRest}?key=${apiKey}`, { method: 'GET' }, 6000);
        if (r2.ok) {
          const j2 = await r2.json();
          const d2 = parseFirestoreRestDoc(j2);
          if (d2 && d2.payload) {
            return { ok: true, data: buildRosterFromMainPayload(d2.payload), source: 'main_doc' };
          }
        }
      } catch {}
    }

    if (r1.status === 403) return { ok: false, reason: 'permission-denied' };
    if (r1.status === 404) return { ok: false, reason: 'not_found' };
    return { ok: false, reason: `http_${r1.status}` };
  } catch (err) {
    if (err && err.name === 'AbortError') return { ok: false, reason: 'timeout' };
    return { ok: false, reason: 'network_error' };
  }
}

async function publishKioskCloudCheckin(fbParams, personType, action, person, extra = {}) {
  if (!fbParams || !fbParams.p || !fbParams.k) {
    return { ok: false, error: 'الربط السحابي غير مفعّل' };
  }
  const projectId = encodeURIComponent(String(fbParams.p).trim());
  const apiKey = encodeURIComponent(String(fbParams.k).trim());
  const code = encodeURIComponent(sanitizeCode(fbParams.c || 'nukhba-main'));
  const ev = {
    id: uid('chk'),
    deviceId: getDeviceId(),
    personType,
    action, // 'in' | 'out' | 'toggle'
    personId: person.id || '',
    name: person.name || '',
    barcode: person.barcode || '',
    date: extra.date || todayISO(),
    time: extra.time || new Date().toTimeString().slice(0, 5),
    studentsCount: extra.studentsCount !== undefined ? Number(extra.studentsCount) : 0,
    studentsNames: Array.isArray(extra.studentsNames) ? extra.studentsNames : [],
    workedMinutes: extra.workedMinutes !== undefined ? Number(extra.workedMinutes) : 0,
    source: 'wall_qr',
    ts: Date.now()
  };

  try {
    const restUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/institutes/${code}/checkins?key=${apiKey}`;
    const fields = {};
    Object.keys(ev).forEach((k) => {
      fields[k] = toFirestoreRestValue(ev[k]);
    });
    const res = await fetchWithTimeout(
      restUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields })
      },
      8000
    );
    if (res.ok) {
      return { ok: true, id: ev.id };
    }
    if (res.status === 403) {
      return { ok: false, error: 'قواعد الحماية في Firebase تمنع الإرسال — حدّث Firestore Rules' };
    }
    return { ok: false, error: `تعذر الإرسال (رمز ${res.status})` };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return { ok: false, error: 'انتهت مهلة الاتصال بالإنترنت' };
    }
    return { ok: false, error: err?.message || 'فشل إرسال السجل للسحابة' };
  }
}

async function syncPublicRosterToCloud(cfg) {
  if (!cfg || !cfg.enabled || !cloudDb) return false;
  try {
    const today = todayISO();
    const openTeachers = {};
    (state.staffLogs || []).forEach((l) => {
      if (l.date === today && !l.checkOut && l.teacherId) {
        openTeachers[l.teacherId] = { checkIn: l.checkIn, logId: l.id };
      }
    });
    const teachers = (state.teachers || []).map((t) => ({
      id: t.id,
      name: t.name,
      subject: t.subject || '',
      barcode: t.barcode || ''
    }));
    await getPublicRosterDocRef(cfg).set({
      instituteName: state.settings.instituteName || '',
      shiftStart: state.settings.shiftStart || '15:00',
      shiftEnd: state.settings.shiftEnd || '20:30',
      adminPhone: state.settings.adminPhone || '',
      today,
      openTeachers,
      teachers,
      updatedAt: Date.now()
    });
    return true;
  } catch {
    return false;
  }
}

async function initCloudSync() {
  stopCloudListeners();
  if (typeof cloudUnsubAuth === 'function') {
    try { cloudUnsubAuth(); } catch {}
    cloudUnsubAuth = null;
  }
  cloudCheckinsError = '';
  bindCloudLifecycleEvents();

  const cfg = getCloudConfig();
  if (!cfg.enabled || !cfg.apiKey || !cfg.projectId) {
    setCloudStatus('off');
    return false;
  }

  setCloudStatus('connecting');
  try {
    await ensureFirebaseSdk();
    const fbCfg = {
      apiKey: cfg.apiKey.trim(),
      authDomain: (cfg.authDomain || `${cfg.projectId.trim()}.firebaseapp.com`).trim(),
      projectId: cfg.projectId.trim(),
      appId: (cfg.appId || '').trim()
    };

    const appName = `institute_${fbCfg.projectId}`;
    const existing = (window.firebase.apps || []).find((a) => a.name === appName);
    cloudApp = existing || window.firebase.initializeApp(fbCfg, appName);
    cloudDb = cloudApp.firestore();
    cloudAuth = cloudApp.auth ? cloudApp.auth() : null;

    // Enable offline persistence safely (ignore multi-tab warning)
    try {
      await cloudDb.enablePersistence({ synchronizeTabs: true });
    } catch {}

    if (cloudAuth) {
      cloudAuthUser = cloudAuth.currentUser || null;
      let lastAuthUid = cloudAuthUser ? cloudAuthUser.uid : null;
      cloudUnsubAuth = cloudAuth.onAuthStateChanged((user) => {
        cloudAuthUser = user || null;
        const nextUid = user ? user.uid : null;
        updateCloudBadgeUI();
        // Critical fix: Firebase Auth restores persisted sessions asynchronously after page load.
        // Re-attach listeners & pull missed wall QR check-ins as soon as admin auth resolves!
        if (nextUid !== lastAuthUid) {
          lastAuthUid = nextUid;
          const liveCfg = getCloudConfig();
          if (liveCfg.enabled && cloudDb) {
            cloudCheckinsError = '';
            attachCloudListeners(liveCfg);
            if (user) {
              pullPendingCloudCheckins(false);
            }
          }
        }
      });
    }

    attachCloudListeners(cfg);
    return true;
  } catch (err) {
    setCloudStatus('error', err?.message || 'فشل تهيئة Firebase');
    return false;
  }
}

function attachCloudListeners(cfg) {
  stopCloudListeners();
  if (!cloudDb) return;

  cloudCheckinsError = '';
  const docRef = getInstituteDocRef(cfg);
  const myDeviceId = getDeviceId();
  let firstSnapshot = true;

  cloudUnsubDoc = docRef.onSnapshot(
    (snap) => {
      setCloudStatus('online');
      cloudLastSyncAt = Date.now();
      updateCloudBadgeUI();
      if (firstSnapshot && Array.isArray(state.teachers) && state.teachers.length > 0) {
        syncPublicRosterToCloud(cfg);
      }
      if (!snap.exists) {
        firstSnapshot = false;
        pullPendingCloudCheckins(false, { reconcileMissing: true });
        return;
      }
      const remote = snap.data();
      if (!remote || !remote.payload) {
        firstSnapshot = false;
        pullPendingCloudCheckins(false, { reconcileMissing: true });
        return;
      }
      const remoteTs = Number(remote.updatedAt) || 0;
      const localTs = Number(localStorage.getItem('institute_state_updated_at') || 0);

      // Ignore own echo
      if (remote.updatedBy === myDeviceId && !firstSnapshot) return;
      const wasFirst = firstSnapshot;
      firstSnapshot = false;

      if (remoteTs > localTs) {
        try {
          const parsed = typeof remote.payload === 'string' ? JSON.parse(remote.payload) : remote.payload;
          const def = getDefaultState();
          cloudApplyingRemote = true;
          state = {
            ...def,
            ...parsed,
            settings: { ...def.settings, ...(parsed.settings || {}) },
            students: parsed.students || [],
            teachers: parsed.teachers || [],
            classes: parsed.classes || [],
            payments: parsed.payments || [],
            manualPayments: parsed.manualPayments || [],
            expenses: parsed.expenses || [],
            teacherPayouts: parsed.teacherPayouts || [],
            teacherAdjustments: parsed.teacherAdjustments || [],
            attendance: parsed.attendance || {},
            attendanceTimes: parsed.attendanceTimes || {},
            attendanceTeachers: parsed.attendanceTeachers || {},
            attendanceDurations: parsed.attendanceDurations || {},
            exams: parsed.exams || [],
            staffLogs: parsed.staffLogs || [],
            notifications: parsed.notifications || []
          };
          cloudUnmatchedCheckinIds.clear();
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
          localStorage.setItem('institute_state_updated_at', String(remoteTs));
          renderCurrentView();
        } catch (err) {
          console.error('Cloud apply error:', err);
        } finally {
          cloudApplyingRemote = false;
        }
        // Reconcile any wall QR check-ins that aren't in the remote snapshot yet
        pullPendingCloudCheckins(false, { reconcileMissing: true });
      } else if (wasFirst) {
        pullPendingCloudCheckins(false, { reconcileMissing: true });
      }
    },
    (err) => {
      const code = String(err?.code || '');
      if (code.includes('permission-denied')) {
        setCloudStatus('auth_needed', 'قواعد الحماية تتطلب تسجيل دخول الإدارة');
      } else {
        setCloudStatus('error', err?.message || 'انقطع الاتصال بقاعدة البيانات');
      }
      if (typeof currentView !== 'undefined' && currentView === 'staff' && typeof renderCurrentView === 'function') {
        renderCurrentView();
      }
    }
  );

  // Listen to real-time check-in/out events from wall QR scans over a wide 48h window.
  // Using descending order + limit(200) ensures newest events are never cut off and clock skew never skips events.
  const lookbackTs = Date.now() - CLOUD_CHECKINS_LOOKBACK_MS;

  cloudUnsubCheckins = getCheckinsColRef(cfg)
    .where('ts', '>=', lookbackTs)
    .orderBy('ts', 'desc')
    .limit(200)
    .onSnapshot(
      (qs) => {
        const hadErr = Boolean(cloudCheckinsError);
        cloudCheckinsError = '';
        const addedEvents = [];
        qs.docChanges().forEach((chg) => {
          if (chg.type !== 'added') return;
          const ev = chg.doc.data() || {};
          if (!ev.id) ev.id = chg.doc.id;
          addedEvents.push(ev);
        });
        const applied = addedEvents.length
          ? processCloudCheckinBatch(addedEvents, { myDeviceId })
          : 0;
        if (hadErr && applied === 0 && typeof currentView !== 'undefined' && currentView === 'staff' && typeof renderCurrentView === 'function') {
          renderCurrentView();
        }
      },
      (err) => {
        const code = String(err?.code || '');
        if (code.includes('permission-denied')) {
          cloudCheckinsError = 'قواعد الحماية (Firestore Rules) تمنع قراءة تسجيلات باركود الحائط — سجّل دخول الإدارة من إعدادات السحابة أو انسخ القواعد المحدّثة.';
          if (cloudStatus !== 'auth_needed') {
            setCloudStatus('auth_needed', 'قواعد الحماية تتطلب تسجيل دخول الإدارة');
          }
        } else {
          cloudCheckinsError = err?.message || 'تعذر استقبال تسجيلات باركود الحائط من السحابة';
        }
        if (typeof currentView !== 'undefined' && currentView === 'staff' && typeof renderCurrentView === 'function') {
          renderCurrentView();
        }
      }
    );

  // Periodic background-safe poll every 30s while app is open & online (guards against mobile WebSocket stalls)
  cloudPollTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && navigator.onLine !== false) {
      pullPendingCloudCheckins(false);
    }
  }, 30000);

  // Also run an immediate pull in case listener served stale cache first
  pullPendingCloudCheckins(false);
}

function processCloudCheckinBatch(events, opts = {}) {
  if (!Array.isArray(events) || events.length === 0) return 0;
  const myDeviceId = opts.myDeviceId || getDeviceId();
  const clearedAt = getCheckinsClearedAt();
  const reconcileMissing = Boolean(opts.reconcileMissing);

  // Process chronologically (oldest -> newest) so check-ins always precede check-outs
  const sorted = [...events].sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0));
  const deferUi = sorted.length > 1;

  let appliedCount = 0;
  let mutatedAny = false;
  let lastTitle = '';

  sorted.forEach((ev) => {
    if (!ev || typeof ev !== 'object') return;
    const evTs = Number(ev.ts) || 0;
    if (clearedAt > 0 && evTs > 0 && evTs < clearedAt) return;
    // Only skip own echo if it was NOT submitted via the wall QR kiosk
    // (wall QR kiosk writes directly to Firestore without modifying local admin state.staffLogs)
    if (ev.deviceId === myDeviceId && ev.source !== 'wall_qr') return;

    const res = handleIncomingCloudCheckin(ev, { deferUi, reconcileMissing });
    if (res && res.applied) {
      appliedCount++;
      if (res.title) lastTitle = res.title;
      if (res.mutated) mutatedAny = true;
    }
  });

  if (appliedCount > 0 && deferUi) {
    updateNotifBadge();
    playNotifChime();
    const toastMsg =
      appliedCount === 1 && lastTitle
        ? `🔔 ${lastTitle}`
        : `🔔 تم تسجيل ${appliedCount} حركة حضور/خروج من باركود الحائط`;
    showToast(toastMsg, 'success');
  }

  if (mutatedAny) {
    localStorage.setItem('institute_state_updated_at', String(Date.now()));
    if (deferUi) {
      renderCurrentView();
      scheduleCloudPush();
    }
  }

  return appliedCount;
}

function normalizeMatchText(v) {
  return String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function handleIncomingCloudCheckin(ev, opts = {}) {
  const evId = ev.id || '';
  const evDate = ev.date || todayISO();
  const evTime = ev.time || new Date().toTimeString().slice(0, 5);
  const deferUi = Boolean(opts.deferUi);
  const reconcileMissing = Boolean(opts.reconcileMissing);

  const alreadyNotified = Boolean(evId && (state.notifications || []).some((n) => n.cloudEventId === evId));
  const alreadyLogged = Boolean(evId && (state.staffLogs || []).some((l) => l.cloudInEventId === evId || l.cloudOutEventId === evId));

  if (ev.personType === 'teacher') {
    if (alreadyLogged) {
      markCheckinIdProcessed(evId);
      return { applied: false, mutated: false };
    }
    if (!reconcileMissing && evId && (alreadyNotified || hasProcessedCheckinId(evId))) {
      return { applied: false, mutated: false };
    }
  } else {
    if (alreadyNotified || alreadyLogged || (evId && hasProcessedCheckinId(evId))) {
      return { applied: false, mutated: false };
    }
  }

  let appliedAction = ev.action === 'out' ? 'out' : 'in';
  let stateMutated = false;
  let extraBody = '';
  let matchedPerson = null;

  cloudApplyingRemote = true;
  try {
    if (ev.personType === 'teacher') {
      const evCodeNorm = normalizeMatchText(ev.barcode);
      const evNameNorm = normalizeMatchText(ev.name);
      const teacher = (state.teachers || []).find(
        (t) =>
          (ev.personId && t.id === ev.personId) ||
          (evCodeNorm && normalizeMatchText(t.barcode) === evCodeNorm) ||
          (evNameNorm && normalizeMatchText(t.name) === evNameNorm)
      );

      if (!teacher) {
        // Defer without marking permanently processed in case remote teachers list hasn't finished loading yet
        if (evId) cloudUnmatchedCheckinIds.add(evId);
        return { applied: false, mutated: false };
      }
      matchedPerson = teacher;
      if (evId) cloudUnmatchedCheckinIds.delete(evId);

      if (!state.staffLogs) state.staffLogs = [];
      // During reconciliation after a remote state overwrite, avoid duplicating an already-present log with identical timestamp
      const duplicateByTime = reconcileMissing && state.staffLogs.some(
        (l) => l.teacherId === teacher.id && l.date === evDate && (
          (ev.action === 'out' && l.checkOut === evTime) ||
          (ev.action !== 'out' && l.checkIn === evTime)
        )
      );
      if (duplicateByTime) {
        markCheckinIdProcessed(evId);
        return { applied: false, mutated: false };
      }

      const openLog = state.staffLogs.find((l) => l.teacherId === teacher.id && l.date === evDate && !l.checkOut);
      const shouldCheckout =
        ev.action === 'out' ||
        (ev.action === 'toggle' && Boolean(openLog)) ||
        (ev.action === 'in' && openLog && Math.abs(timeToMinutes(evTime) - timeToMinutes(openLog.checkIn)) >= 2);

      if (shouldCheckout && openLog) {
        appliedAction = 'out';
        openLog.checkOut = evTime;
        openLog.cloudOutEventId = evId;
        const m = calcShiftMetrics(openLog.checkIn, openLog.checkOut);
        const stuDetails = getTeacherDailyStudentDetails(teacher.id, evDate);
        openLog.workedMinutes = m.workedMinutes;
        openLog.lateMinutes = m.lateMinutes;
        openLog.studentsCount = stuDetails.count;
        openLog.studentsNames = stuDetails.names;
        openLog.studentsDurations = stuDetails.studentsDurations || {};
        openLog.totalLectureMinutes = stuDetails.totalLectureMinutes || 0;
        const stAfter = calculateTeacherStats(teacher, evDate);
        openLog.dailyEarning = stAfter.dailyEstimatedPay;
        const namesTxt = stuDetails.names.length ? ` (${stuDetails.names.join('، ')})` : '';
        const durTxt = stuDetails.totalLectureMinutes > 0 ? ` • محاضرات: ${formatMinutesText(stuDetails.totalLectureMinutes)}` : '';
        extraBody = ` • المدة: ${formatMinutesText(m.workedMinutes)} • طلاب اليوم: ${stuDetails.count}${namesTxt}${durTxt}`;
        stateMutated = true;
      } else if (ev.action === 'out' && !openLog) {
        appliedAction = 'out';
        const stuDetails = getTeacherDailyStudentDetails(teacher.id, evDate);
        state.staffLogs.unshift({
          id: uid('log'),
          teacherId: teacher.id,
          date: evDate,
          checkIn: evTime,
          checkOut: evTime,
          workedMinutes: 0,
          lateMinutes: 0,
          studentsCount: stuDetails.count,
          studentsNames: stuDetails.names,
          studentsDurations: stuDetails.studentsDurations || {},
          totalLectureMinutes: stuDetails.totalLectureMinutes || 0,
          cloudOutEventId: evId
        });
        stateMutated = true;
      } else if (!openLog) {
        appliedAction = 'in';
        const mIn = calcShiftMetrics(evTime, null);
        const stuDetails = getTeacherDailyStudentDetails(teacher.id, evDate);
        state.staffLogs.unshift({
          id: uid('log'),
          teacherId: teacher.id,
          date: evDate,
          checkIn: evTime,
          checkOut: null,
          lateMinutes: mIn.lateMinutes,
          studentsCount: stuDetails.count,
          studentsNames: stuDetails.names,
          studentsDurations: stuDetails.studentsDurations || {},
          totalLectureMinutes: stuDetails.totalLectureMinutes || 0,
          cloudInEventId: evId
        });
        const lateTxt = mIn.lateMinutes > 0 ? ` • تأخير ${formatMinutesText(mIn.lateMinutes)}` : '';
        extraBody = `${lateTxt} • طلاب اليوم: ${stuDetails.count}`;
        stateMutated = true;
      } else {
        // Duplicate check-in tap within 2 minutes while already checked in: mark processed so it won't loop
        markCheckinIdProcessed(evId);
        return { applied: false, mutated: false };
      }
    } else if (ev.personType === 'student') {
      const evCodeNorm = normalizeMatchText(ev.barcode);
      const evNameNorm = normalizeMatchText(ev.name);
      const student = (state.students || []).find(
        (s) =>
          (ev.personId && s.id === ev.personId) ||
          (evCodeNorm && normalizeMatchText(s.barcode) === evCodeNorm) ||
          (evNameNorm && normalizeMatchText(s.name) === evNameNorm)
      );
      if (!student || !student.classId) {
        if (evId) cloudUnmatchedCheckinIds.add(evId);
        return { applied: false, mutated: false };
      }
      matchedPerson = student;
      if (evId) cloudUnmatchedCheckinIds.delete(evId);

      const key = `${evDate}::${student.classId}`;
      if (!state.attendance) state.attendance = {};
      if (!state.attendance[key]) state.attendance[key] = {};
      if (!state.attendanceTimes) state.attendanceTimes = {};
      if (!state.attendanceTimes[key]) state.attendanceTimes[key] = {};
      const rec = state.attendanceTimes[key][student.id] || { checkIn: null, checkOut: null };
      if (ev.action === 'out' || (rec.checkIn && !rec.checkOut && ev.action === 'toggle')) {
        appliedAction = 'out';
        rec.checkOut = evTime;
      } else {
        appliedAction = 'in';
        rec.checkIn = evTime;
        rec.checkOut = null;
      }
      state.attendance[key][student.id] = 'present';
      state.attendanceTimes[key][student.id] = rec;
      stateMutated = true;
    }

    const displayName = matchedPerson?.name || ev.name || '';
    const title = appliedAction === 'out'
      ? `خروج ${ev.personType === 'student' ? 'طالب' : 'مدرس'}: ${displayName}`
      : `دخول ${ev.personType === 'student' ? 'طالب' : 'مدرس'}: ${displayName}`;
    const body = `الساعة ${formatTime12h(evTime)} • ${evDate}${extraBody} (عبر باركود الحائط)`;

    if (!alreadyNotified) {
      if (!state.notifications) state.notifications = [];
      state.notifications.unshift({
        id: uid('ntf'),
        cloudEventId: evId,
        title,
        body,
        type: appliedAction === 'out' ? 'out' : 'in',
        date: evDate,
        time: evTime,
        read: false
      });
      if (state.notifications.length > 80) state.notifications = state.notifications.slice(0, 80);
    }

    markCheckinIdProcessed(evId);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (stateMutated) {
      localStorage.setItem('institute_state_updated_at', String(Date.now()));
    }

    if (!deferUi) {
      updateNotifBadge();
      playNotifChime();
      showToast(`🔔 ${title}`, 'success');
      if ('Notification' in window && Notification.permission === 'granted') {
        try { new Notification(title, { body }); } catch {}
      }
    }
    return { applied: true, mutated: stateMutated, title };
  } finally {
    cloudApplyingRemote = false;
    if (stateMutated && !deferUi) {
      renderCurrentView();
      scheduleCloudPush();
    }
  }
}

async function pullPendingCloudCheckins(showToastResult = false, opts = {}) {
  const cfg = getCloudConfig();
  if (!cfg.enabled || !cfg.projectId || !cfg.apiKey) {
    if (showToastResult) showToast('الربط السحابي غير مفعّل بعد — فعّله من الإعدادات', 'error');
    return 0;
  }
  if (!cloudDb) {
    const ok = await initCloudSync();
    if (!ok || !cloudDb) {
      if (showToastResult) showToast('تعذر الاتصال بقاعدة البيانات السحابية', 'error');
      return 0;
    }
  }
  if (cloudPullCheckinsInFlight) {
    if (showToastResult) showToast('جاري التحديث من السحابة...', 'default');
    return 0;
  }

  cloudPullCheckinsInFlight = true;
  try {
    const lookbackTs = Date.now() - CLOUD_CHECKINS_LOOKBACK_MS;
    const query = getCheckinsColRef(cfg)
      .where('ts', '>=', lookbackTs)
      .orderBy('ts', 'desc')
      .limit(200);

    let qs = null;
    try {
      qs = await query.get({ source: 'server' });
    } catch (serverErr) {
      const sCode = String(serverErr?.code || '');
      if (sCode.includes('permission-denied')) throw serverErr;
      // Offline / transient network fallback to default cache+server
      qs = await query.get();
    }

    const hadErr = Boolean(cloudCheckinsError);
    cloudCheckinsError = '';
    const events = [];
    qs.forEach((doc) => {
      const ev = doc.data() || {};
      if (!ev.id) ev.id = doc.id;
      events.push(ev);
    });

    const appliedCount = processCloudCheckinBatch(events, {
      myDeviceId: getDeviceId(),
      reconcileMissing: Boolean(opts.reconcileMissing)
    });

    cloudLastSyncAt = Date.now();
    if (cloudStatus === 'auth_needed' || cloudStatus === 'error') {
      setCloudStatus('online');
    } else {
      updateCloudBadgeUI();
    }

    if (hadErr && appliedCount === 0 && typeof currentView !== 'undefined' && currentView === 'staff' && typeof renderCurrentView === 'function') {
      renderCurrentView();
    }

    if (showToastResult) {
      if (appliedCount > 0) {
        showToast(`تم جلب ${appliedCount} تسجيل جديد من باركود الحائط ✓`, 'success');
      } else {
        showToast('سجل الدوام محدّث بالكامل — لا توجد تسجيلات جديدة ✓', 'success');
      }
    }
    return appliedCount;
  } catch (err) {
    const code = String(err?.code || '');
    if (code.includes('permission-denied')) {
      cloudCheckinsError = 'قواعد الحماية (Firestore Rules) تمنع قراءة تسجيلات باركود الحائط — سجّل دخول الإدارة من إعدادات السحابة أو انسخ القواعد المحدّثة.';
      setCloudStatus('auth_needed', 'قواعد الحماية تتطلب تسجيل دخول الإدارة');
    } else {
      cloudCheckinsError = err?.message || 'تعذر جلب تسجيلات باركود الحائط من السحابة';
    }
    if (typeof currentView !== 'undefined' && currentView === 'staff' && typeof renderCurrentView === 'function') {
      renderCurrentView();
    }
    if (showToastResult) {
      showToast(`تعذر التحديث: ${cloudCheckinsError}`, 'error');
    }
    return 0;
  } finally {
    cloudPullCheckinsInFlight = false;
  }
}

function scheduleCloudPush() {
  if (cloudApplyingRemote) return;
  const nowTs = Date.now();
  localStorage.setItem('institute_state_updated_at', String(nowTs));
  const cfg = getCloudConfig();
  if (!cfg.enabled || !cloudDb || cloudStatus === 'off') return;
  clearTimeout(cloudPushTimer);
  cloudPushTimer = setTimeout(() => {
    pushStateToCloud(false);
  }, 600);
}

async function pushStateToCloud(showMessage = true) {
  const cfg = getCloudConfig();
  if (!cfg.enabled || !cloudDb) {
    if (showMessage) showToast('الربط السحابي غير مفعّل بعد', 'error');
    return false;
  }
  try {
    const ts = Date.now();
    localStorage.setItem('institute_state_updated_at', String(ts));
    await getInstituteDocRef(cfg).set(
      {
        instituteName: state.settings.instituteName || '',
        updatedAt: ts,
        updatedBy: getDeviceId(),
        payload: JSON.stringify(state)
      },
      { merge: true }
    );
    // Also publish lightweight public roster for wall QR teacher phones (non-blocking if rules not updated yet)
    syncPublicRosterToCloud(cfg);
    cloudLastSyncAt = ts;
    setCloudStatus('online');
    if (showMessage) showToast('تم رفع جميع البيانات إلى السحابة بنجاح', 'success');
    return true;
  } catch (err) {
    const code = String(err?.code || '');
    if (code.includes('permission-denied')) {
      setCloudStatus('auth_needed', 'سجّل دخول الإدارة أولاً أو راجع قواعد Firestore');
    } else {
      setCloudStatus('error', err?.message || 'فشل رفع البيانات');
    }
    if (showMessage) showToast(`تعذر الرفع: ${cloudLastError}`, 'error');
    return false;
  }
}

async function pullStateFromCloud(showMessage = true) {
  const cfg = getCloudConfig();
  if (!cfg.enabled || !cloudDb) {
    if (showMessage) showToast('الربط السحابي غير مفعّل بعد', 'error');
    return false;
  }
  try {
    const snap = await getInstituteDocRef(cfg).get();
    if (!snap.exists || !snap.data()?.payload) {
      if (showMessage) showToast('لا توجد نسخة مرفوعة بعد — اضغط "رفع البيانات للسحابة" أولاً', 'default');
      return false;
    }
    const remote = snap.data();
    const parsed = typeof remote.payload === 'string' ? JSON.parse(remote.payload) : remote.payload;
    const def = getDefaultState();
    cloudApplyingRemote = true;
    state = {
      ...def,
      ...parsed,
      settings: { ...def.settings, ...(parsed.settings || {}) },
      attendanceTimes: parsed.attendanceTimes || {},
      attendanceTeachers: parsed.attendanceTeachers || {},
      attendanceDurations: parsed.attendanceDurations || {},
      teacherAdjustments: parsed.teacherAdjustments || [],
      manualPayments: parsed.manualPayments || [],
      notifications: parsed.notifications || []
    };
    cloudUnmatchedCheckinIds.clear();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    localStorage.setItem('institute_state_updated_at', String(remote.updatedAt || Date.now()));
    cloudApplyingRemote = false;
    cloudLastSyncAt = Date.now();
    setCloudStatus('online');
    renderCurrentView();
    // Immediately pull & reconcile any wall QR check-ins after applying remote snapshot
    await pullPendingCloudCheckins(false, { reconcileMissing: true });
    if (showMessage) showToast('تم جلب أحدث نسخة من السحابة بنجاح', 'success');
    return true;
  } catch (err) {
    cloudApplyingRemote = false;
    setCloudStatus('error', err?.message || 'فشل جلب البيانات');
    if (showMessage) showToast(`تعذر الجلب: ${cloudLastError}`, 'error');
    return false;
  }
}

async function publishCloudCheckinEvent(personType, action, person, extra = {}) {
  const cfg = getCloudConfig();
  if (!cfg.enabled || !cloudDb) return;
  try {
    const ev = {
      id: uid('chk'),
      deviceId: getDeviceId(),
      personType,
      action, // 'in' | 'out'
      personId: person.id,
      name: person.name,
      barcode: person.barcode || '',
      date: extra.date || todayISO(),
      time: extra.time || new Date().toTimeString().slice(0, 5),
      studentsCount: extra.studentsCount,
      studentsNames: Array.isArray(extra.studentsNames) ? extra.studentsNames : [],
      workedMinutes: extra.workedMinutes,
      ts: Date.now()
    };
    await getCheckinsColRef(cfg).add(ev);
  } catch {}
}

async function cloudSignInAdmin(email, password) {
  if (!cloudAuth) {
    showToast('قم بتفعيل الاتصال السحابي أولاً', 'error');
    return false;
  }
  try {
    const res = await cloudAuth.signInWithEmailAndPassword(email.trim(), password);
    cloudAuthUser = res.user;
    cloudCheckinsError = '';
    showToast(`تم تسجيل دخول الإدارة: ${res.user.email}`, 'success');
    attachCloudListeners(getCloudConfig());
    await pullPendingCloudCheckins(false);
    openCloudSettingsModal();
    return true;
  } catch (err) {
    showToast(`فشل تسجيل الدخول: ${err?.message || 'تحقق من البريد وكلمة المرور'}`, 'error');
    return false;
  }
}

async function cloudSignOutAdmin() {
  if (!cloudAuth) return;
  await cloudAuth.signOut();
  cloudAuthUser = null;
  showToast('تم تسجيل الخروج من حساب السحابة');
  openCloudSettingsModal();
}

function parseFirebaseConfigInput(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return null;
  // Support pasting either raw JSON or JS snippet `const firebaseConfig = { ... };`
  const m = txt.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let objStr = m[0];
  try {
    return JSON.parse(objStr);
  } catch {
    // Convert unquoted JS object keys & single quotes into strict JSON
    try {
      const normalized = objStr
        .replace(/\/\/.*$/gm, '')
        .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
        .replace(/'/g, '"')
        .replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(normalized);
    } catch {
      return null;
    }
  }
}

function handlePasteFirebaseConfig() {
  const area = document.getElementById('fb-paste-area');
  const parsed = parseFirebaseConfigInput(area?.value || '');
  if (!parsed || !parsed.apiKey || !parsed.projectId) {
    showToast('لم يتم التعرف على إعدادات Firebase — الصق الكود كما يظهر من موقع Firebase', 'error');
    return;
  }
  const form = area.closest('form');
  if (!form) return;
  if (parsed.apiKey) form.apiKey.value = parsed.apiKey;
  if (parsed.authDomain) form.authDomain.value = parsed.authDomain;
  if (parsed.projectId) form.projectId.value = parsed.projectId;
  if (parsed.appId) form.appId.value = parsed.appId;
  showToast('تم تعبئة الحقول تلقائياً — اضغط حفظ وتفعيل', 'success');
}

function getFirestoreRulesText() {
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /institutes/{instituteId} {
      // قراءة ومزامنة بيانات المعهد للإدارة المسجّلة فقط
      allow read, write: if request.auth != null;

      // قائمة أسماء المدرسين لشاشة باركود الحائط (بدون بيانات مالية أو طلاب)
      match /public/roster {
        allow read: if true;
        allow write: if request.auth != null;
      }

      // أحداث تسجيل الدخول والخروج عبر باركود الحائط
      match /checkins/{eventId} {
        allow read: if request.auth != null;
        allow create: if request.resource.data.keys().hasAll(['personType', 'action', 'name', 'date', 'time', 'ts']);
      }
    }
  }
}`;
}

function copyFirestoreRules() {
  const txt = getFirestoreRulesText();
  if (navigator.clipboard) {
    navigator.clipboard.writeText(txt).then(() => showToast('تم نسخ قواعد الحماية (Firestore Rules)', 'success')).catch(() => showToast('انسخ القواعد من الصندوق أدناه'));
  } else {
    showToast('انسخ القواعد من الصندوق أدناه');
  }
}

function openCloudSettingsModal() {
  const cfg = getCloudConfig();
  const statusTxt = getCloudStatusLabel();
  const rulesTxt = getFirestoreRulesText();
  const signedInTxt = cloudAuthUser
    ? `<div class="alert-banner" style="background:#f0fdf4; border-color:#86efac; color:#166534;">
         <div class="alert-banner-top" style="margin:0;">
           <span style="font-size:0.8rem;"><strong>✓ حساب الإدارة متصل:</strong> ${escapeHTML(cloudAuthUser.email)}</span>
           <button type="button" class="btn btn-sm btn-danger" onclick="cloudSignOutAdmin()">خروج</button>
         </div>
       </div>`
    : (cfg.enabled && cfg.apiKey ? `
       <div class="card" style="background:var(--surface-muted); margin-bottom:10px;">
         <div style="font-size:0.8rem; font-weight:800; margin-bottom:6px;">تسجيل دخول الإدارة (إذا فعّلت قواعد الحماية Auth)</div>
         <div class="form-row" style="margin-bottom:6px;">
           <input id="cloud-login-email" type="email" class="input" placeholder="البريد الإلكتروني" />
           <input id="cloud-login-pass" type="password" class="input" placeholder="كلمة المرور" />
         </div>
         <button type="button" class="btn btn-sm btn-primary btn-block" onclick="cloudSignInAdmin(document.getElementById('cloud-login-email').value, document.getElementById('cloud-login-pass').value)">تسجيل الدخول للسحابة</button>
       </div>` : '');

  openModal(
    'الربط السحابي (Firebase Firestore)',
    `
    <div class="alert-banner ${cloudStatus === 'online' && !cloudCheckinsError ? '' : (cloudStatus === 'error' || cloudStatus === 'auth_needed' || cloudCheckinsError ? 'danger' : '')}" style="${cloudStatus === 'online' && !cloudCheckinsError ? 'background:#f0fdf4; border-color:#86efac; color:#166534;' : ''}">
      <div class="alert-banner-top" style="margin:0;">
        <strong style="font-size:0.86rem;">الحالة: ${escapeHTML(statusTxt)}</strong>
        ${cfg.enabled ? `<span class="badge badge-teal">${escapeHTML(sanitizeCode(cfg.instituteCode))}</span>` : ''}
      </div>
      ${cloudLastError ? `<div style="font-size:0.75rem; margin-top:4px;">${escapeHTML(cloudLastError)}</div>` : ''}
      ${cloudCheckinsError ? `<div style="font-size:0.75rem; margin-top:4px;"><strong>تنبيه باركود الحائط:</strong> ${escapeHTML(cloudCheckinsError)}</div>` : ''}
    </div>

    ${signedInTxt}

    <form onsubmit="saveCloudSettingsForm(event)">
      <div class="form-group" style="display:flex; align-items:center; gap:8px;">
        <input type="checkbox" id="chk-cloud-enabled" name="enabled" ${cfg.enabled ? 'checked' : ''} />
        <label for="chk-cloud-enabled" style="font-size:0.88rem; font-weight:800;">تفعيل المزامنة السحابية اللحظية</label>
      </div>

      <div class="form-group">
        <label class="form-label">كود المعهد (موحد لجميع الأجهزة والمدرسين)</label>
        <input required name="instituteCode" class="input" placeholder="nukhba-main" value="${escapeHTML(cfg.instituteCode || 'nukhba-main')}" />
      </div>

      <div class="card" style="background:var(--surface-muted); margin-bottom:10px;">
        <label class="form-label">لصق سريع لكود firebaseConfig من موقع Firebase (اختياري):</label>
        <textarea id="fb-paste-area" class="input" rows="3" style="direction:ltr; font-family:monospace; font-size:0.75rem;" placeholder='const firebaseConfig = { apiKey: "...", authDomain: "...", projectId: "...", appId: "..." };'></textarea>
        <button type="button" class="btn btn-sm btn-secondary btn-block" style="margin-top:6px;" onclick="handlePasteFirebaseConfig()">تعبئة الحقول تلقائياً</button>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Project ID</label>
          <input name="projectId" class="input" style="direction:ltr;" placeholder="nukhba-institute" value="${escapeHTML(cfg.projectId || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">API Key</label>
          <input name="apiKey" class="input" style="direction:ltr;" placeholder="AIza..." value="${escapeHTML(cfg.apiKey || '')}" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Auth Domain</label>
          <input name="authDomain" class="input" style="direction:ltr;" placeholder="xxx.firebaseapp.com" value="${escapeHTML(cfg.authDomain || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">App ID</label>
          <input name="appId" class="input" style="direction:ltr;" placeholder="1:...:web:..." value="${escapeHTML(cfg.appId || '')}" />
        </div>
      </div>

      <button type="submit" class="btn btn-primary btn-block">حفظ وتفعيل الربط السحابي</button>
    </form>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:10px;">
      <button type="button" class="btn btn-secondary" onclick="pushStateToCloud(true)">↑ رفع البيانات للسحابة</button>
      <button type="button" class="btn btn-secondary" onclick="pullStateFromCloud(true)">↓ جلب من السحابة</button>
    </div>
    ${cfg.enabled ? `<button type="button" class="btn btn-amber btn-block" style="margin-top:8px;" onclick="pullPendingCloudCheckins(true)">🔄 جلب تسجيلات باركود الحائط الآن</button>` : ''}

    <hr style="border:none; border-top:1px solid var(--border); margin:14px 0;" />
    <div style="font-size:0.8rem; font-weight:800; color:var(--primary); margin-bottom:6px;">قواعد الحماية الجاهزة (Firestore Rules)</div>
    <pre style="direction:ltr; text-align:left; background:#0f172a; color:#e2e8f0; padding:10px; border-radius:10px; font-size:0.68rem; overflow-x:auto; margin:0 0 8px;">${escapeHTML(rulesTxt)}</pre>
    <button type="button" class="btn btn-sm btn-secondary btn-block" onclick="copyFirestoreRules()">نسخ قواعد الحماية</button>
    <div class="item-meta" style="margin-top:8px; text-align:center;">
      خطوات الإعداد بالتفصيل موجودة داخل ملف <strong>FIREBASE_SETUP_AR.md</strong> في مشروعك على GitHub.
    </div>
    `
  );
}

async function saveCloudSettingsForm(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const enabled = Boolean(fd.get('enabled'));
  const cfg = {
    enabled,
    instituteCode: sanitizeCode(fd.get('instituteCode')),
    projectId: fd.get('projectId').trim(),
    apiKey: fd.get('apiKey').trim(),
    authDomain: fd.get('authDomain').trim(),
    appId: fd.get('appId').trim()
  };

  if (enabled && (!cfg.projectId || !cfg.apiKey)) {
    showToast('يرجى إدخال Project ID و API Key لتفعيل الربط السحابي', 'error');
    return;
  }

  saveCloudConfigObj(cfg);
  if (enabled) {
    showToast('جاري الاتصال بـ Firebase...');
    const ok = await initCloudSync();
    if (ok) {
      showToast('تم تفعيل الربط السحابي بنجاح!', 'success');
    }
    openCloudSettingsModal();
  } else {
    stopCloudListeners();
    if (typeof cloudUnsubAuth === 'function') {
      try { cloudUnsubAuth(); } catch {}
      cloudUnsubAuth = null;
    }
    cloudCheckinsError = '';
    setCloudStatus('off');
    showToast('تم إيقاف المزامنة السحابية (الوضع المحلي فقط)');
    openCloudSettingsModal();
  }
}
