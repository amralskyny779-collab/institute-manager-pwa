/* ==========================================================================
   مزامنة Firebase Firestore السحابية اللحظية - معهد النخبة PWA
   ========================================================================== */

const CLOUD_CONFIG_KEY = 'institute_cloud_config_v1';
const CLOUD_DEVICE_ID_KEY = 'institute_device_id_v1';
const FIREBASE_SDK_VER = '10.12.2';

let cloudApp = null;
let cloudDb = null;
let cloudAuth = null;
let cloudUnsubDoc = null;
let cloudUnsubCheckins = null;
let cloudApplyingRemote = false;
let cloudPushTimer = null;
let cloudStatus = 'off'; // 'off' | 'connecting' | 'online' | 'error' | 'auth_needed'
let cloudLastError = '';
let cloudLastSyncAt = null;
let cloudSdkPromise = null;
let cloudAuthUser = null;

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
}

function sanitizeCode(code) {
  const c = String(code || 'nukhba-main').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  return c || 'nukhba-main';
}

function getInstituteDocRef(cfg) {
  const code = sanitizeCode(cfg.instituteCode);
  return cloudDb.collection('institutes').doc(code);
}

function getCheckinsColRef(cfg) {
  return getInstituteDocRef(cfg).collection('checkins');
}

async function initCloudSync() {
  stopCloudListeners();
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
      cloudAuth.onAuthStateChanged((user) => {
        cloudAuthUser = user || null;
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

  const docRef = getInstituteDocRef(cfg);
  const myDeviceId = getDeviceId();
  let firstSnapshot = true;

  cloudUnsubDoc = docRef.onSnapshot(
    (snap) => {
      setCloudStatus('online');
      cloudLastSyncAt = Date.now();
      updateCloudBadgeUI();
      if (!snap.exists) {
        firstSnapshot = false;
        return;
      }
      const remote = snap.data();
      if (!remote || !remote.payload) {
        firstSnapshot = false;
        return;
      }
      const remoteTs = Number(remote.updatedAt) || 0;
      const localTs = Number(localStorage.getItem('institute_state_updated_at') || 0);

      // Ignore own echo
      if (remote.updatedBy === myDeviceId && !firstSnapshot) return;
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
            attendance: parsed.attendance || {},
            attendanceTimes: parsed.attendanceTimes || {},
      attendanceTeachers: parsed.attendanceTeachers || {},
            exams: parsed.exams || [],
            staffLogs: parsed.staffLogs || [],
            notifications: parsed.notifications || []
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
          localStorage.setItem('institute_state_updated_at', String(remoteTs));
          renderCurrentView();
        } catch (err) {
          console.error('Cloud apply error:', err);
        } finally {
          cloudApplyingRemote = false;
        }
      }
    },
    (err) => {
      const code = String(err?.code || '');
      if (code.includes('permission-denied')) {
        setCloudStatus('auth_needed', 'قواعد الحماية تتطلب تسجيل دخول الإدارة');
      } else {
        setCloudStatus('error', err?.message || 'انقطع الاتصال بقاعدة البيانات');
      }
    }
  );

  // Listen to real-time check-in/out events from OTHER devices (wall QR scans!)
  const sinceTs = Number(localStorage.getItem('institute_last_checkin_seen') || (Date.now() - 60000));
  cloudUnsubCheckins = getCheckinsColRef(cfg)
    .where('ts', '>', sinceTs)
    .orderBy('ts', 'asc')
    .limit(50)
    .onSnapshot(
      (qs) => {
        let maxTs = Number(localStorage.getItem('institute_last_checkin_seen') || sinceTs);
        qs.docChanges().forEach((chg) => {
          if (chg.type !== 'added') return;
          const ev = chg.doc.data() || {};
          const ts = Number(ev.ts) || 0;
          if (ts > maxTs) maxTs = ts;
          if (ev.deviceId === myDeviceId) return; // Already handled locally
          handleIncomingCloudCheckin(ev);
        });
        localStorage.setItem('institute_last_checkin_seen', String(maxTs));
      },
      () => {}
    );
}

function handleIncomingCloudCheckin(ev) {
  const title = ev.action === 'out'
    ? `خروج ${ev.personType === 'student' ? 'طالب' : 'مدرس'}: ${ev.name || ''}`
    : `دخول ${ev.personType === 'student' ? 'طالب' : 'مدرس'}: ${ev.name || ''}`;
  const namesTxt = Array.isArray(ev.studentsNames) && ev.studentsNames.length ? ` (${ev.studentsNames.join('، ')})` : '';
  const body = `الساعة ${formatTime12h(ev.time)} • ${ev.date || todayISO()}${ev.studentsCount !== undefined ? ` • طلاب اليوم: ${ev.studentsCount}${namesTxt}` : ''} (عبر باركود الحائط)`;

  // Avoid duplicate notification by event id
  const exists = (state.notifications || []).some((n) => n.cloudEventId === ev.id);
  if (exists) return;

  cloudApplyingRemote = true;
  try {
    if (!state.notifications) state.notifications = [];
    state.notifications.unshift({
      id: uid('ntf'),
      cloudEventId: ev.id || '',
      title,
      body,
      type: ev.action === 'out' ? 'out' : 'in',
      date: ev.date || todayISO(),
      time: ev.time || new Date().toTimeString().slice(0, 5),
      read: false
    });
    if (state.notifications.length > 80) state.notifications = state.notifications.slice(0, 80);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } finally {
    cloudApplyingRemote = false;
  }

  updateNotifBadge();
  playNotifChime();
  showToast(`🔔 ${title}`, 'success');
  if ('Notification' in window && Notification.permission === 'granted') {
    try { new Notification(title, { body }); } catch {}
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
      manualPayments: parsed.manualPayments || [],
      notifications: parsed.notifications || []
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    localStorage.setItem('institute_state_updated_at', String(remote.updatedAt || Date.now()));
    cloudApplyingRemote = false;
    cloudLastSyncAt = Date.now();
    setCloudStatus('online');
    renderCurrentView();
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
    showToast(`تم تسجيل دخول الإدارة: ${res.user.email}`, 'success');
    attachCloudListeners(getCloudConfig());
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
    <div class="alert-banner ${cloudStatus === 'online' ? '' : (cloudStatus === 'error' || cloudStatus === 'auth_needed' ? 'danger' : '')}" style="${cloudStatus === 'online' ? 'background:#f0fdf4; border-color:#86efac; color:#166534;' : ''}">
      <div class="alert-banner-top" style="margin:0;">
        <strong style="font-size:0.86rem;">الحالة: ${escapeHTML(statusTxt)}</strong>
        ${cfg.enabled ? `<span class="badge badge-teal">${escapeHTML(sanitizeCode(cfg.instituteCode))}</span>` : ''}
      </div>
      ${cloudLastError ? `<div style="font-size:0.75rem; margin-top:4px;">${escapeHTML(cloudLastError)}</div>` : ''}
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
    setCloudStatus('off');
    showToast('تم إيقاف المزامنة السحابية (الوضع المحلي فقط)');
    openCloudSettingsModal();
  }
}
