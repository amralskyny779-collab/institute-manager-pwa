/* ==========================================================================
   تطبيق إدارة معهد التدريس الخصوصي - PWA المتكامل
   ========================================================================== */

const STORAGE_KEY = 'institute_manager_v1';

// Helper: Today's ISO date YYYY-MM-DD
const todayISO = () => new Date().toISOString().slice(0, 10);

// Helper: Format IQD currency
const formatMoney = (num) => {
  const n = Number(num) || 0;
  return n.toLocaleString('en-US') + ' د.ع';
};

// Helper: Format WhatsApp phone (Iraq 07xx -> 9647xx)
function formatWhatsAppPhone(phone) {
  let clean = String(phone || '').replace(/[^\d]/g, '');
  if (clean.startsWith('00')) clean = clean.slice(2);
  if (clean.startsWith('07') && clean.length === 11) {
    clean = '964' + clean.slice(1);
  } else if (clean.startsWith('7') && clean.length === 10) {
    clean = '964' + clean;
  }
  return clean;
}

function openWhatsApp(phone, message) {
  const formatted = formatWhatsAppPhone(phone);
  if (!formatted) {
    showToast('رقم الواتساب غير صالح — يرجى إضافته أولاً', 'error');
    return false;
  }
  const url = `https://wa.me/${formatted}?text=${encodeURIComponent(message)}`;
  window.open(url, '_blank', 'noopener');
  return true;
}

function escapeHTML(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function timeToMinutes(hhmm) {
  if (!hhmm || !String(hhmm).includes(':')) return null;
  const [h, m] = String(hhmm).split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function formatTime12h(hhmm) {
  if (!hhmm || !String(hhmm).includes(':')) return '-';
  const [h, m] = String(hhmm).split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const period = h >= 12 ? 'م' : 'ص';
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function calcWorkedMinutes(checkIn, checkOut) {
  const m1 = timeToMinutes(checkIn);
  const m2 = timeToMinutes(checkOut);
  if (m1 === null || m2 === null || m2 <= m1) return 0;
  return m2 - m1;
}

function formatMinutesText(mins) {
  if (!mins || mins <= 0) return '0 د';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h} س ${m} د`;
  if (h > 0) return `${h} ساعة`;
  return `${m} دقيقة`;
}

function calcDurationText(checkIn, checkOut) {
  if (!checkIn || !checkOut) return 'مستمر';
  const mins = calcWorkedMinutes(checkIn, checkOut);
  if (mins <= 0) return '-';
  return formatMinutesText(mins);
}

function calcShiftMetrics(checkIn, checkOut) {
  const sStart = timeToMinutes(state?.settings?.shiftStart || '15:00') ?? 900;
  const sEnd = timeToMinutes(state?.settings?.shiftEnd || '20:30') ?? 1230;
  const shiftDuration = Math.max(60, sEnd - sStart);
  const inMin = timeToMinutes(checkIn);
  const outMin = timeToMinutes(checkOut);
  const workedMinutes = inMin !== null && outMin !== null && outMin > inMin ? outMin - inMin : 0;
  const lateMinutes = inMin !== null ? Math.max(0, inMin - sStart) : 0;
  const earlyLeaveMinutes = outMin !== null ? Math.max(0, sEnd - outMin) : 0;
  const overtimeMinutes = outMin !== null ? Math.max(0, outMin - sEnd) : 0;
  const dailyRatio = Math.min(1.5, workedMinutes / shiftDuration);
  return { shiftDuration, workedMinutes, lateMinutes, earlyLeaveMinutes, overtimeMinutes, dailyRatio };
}

function defaultGradCapSvg(size = 24) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>`;
}

function getInstituteLogoHtml(size = 24) {
  const logo = state?.settings?.instituteLogo;
  if (logo) {
    return `<img src="${logo}" alt="شعار المعهد" />`;
  }
  return defaultGradCapSvg(size);
}

function getAvatarHtml(photo, name, clsName = 'avatar-circle') {
  if (photo) {
    return `<img src="${photo}" alt="${escapeHTML(name || '')}" class="${clsName}" />`;
  }
  const initial = String(name || 'أ').replace(/^أ\.\s*/, '').trim().charAt(0) || 'أ';
  return `<div class="${clsName}">${escapeHTML(initial)}</div>`;
}

function compressImageToDataUrl(file, maxSize = 260, quality = 0.82) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('invalid'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function encodeQrPayloadObj(obj) {
  try {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return '';
  }
}

function decodeQrPayloadObj(str) {
  try {
    if (!str) return null;
    let b64 = String(str).replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function buildDeepLinkUrl(paramName, code, extraParams = {}) {
  const base = window.location.href.split('?')[0].split('#')[0];
  if (base.startsWith('http://') || base.startsWith('https://')) {
    const qs = new URLSearchParams();
    qs.set(paramName, code);
    Object.entries(extraParams || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    return `${base}?${qs.toString()}`;
  }
  return code;
}

function buildWallQrUrl() {
  const extra = {};
  const fbParams = typeof getCompactCloudLinkParams === 'function' ? getCompactCloudLinkParams() : null;
  if (fbParams) {
    extra.fb = encodeQrPayloadObj(fbParams);
  }
  // Always include real institute name & teachers dynamically fitted to QR capacity (NEVER drop to empty!)
  const allTeachers = (state.teachers || []).map((x) => [x.id, x.name, x.subject || '', x.barcode || '']);
  const maxWLen = fbParams ? 1200 : 1450;
  let fitted = allTeachers.slice(0, 24);
  let compactRoster = {
    i: state.settings.instituteName || '',
    s: state.settings.shiftStart || '15:00',
    e: state.settings.shiftEnd || '20:30',
    a: state.settings.adminPhone || '',
    t: fitted
  };
  let wEnc = encodeQrPayloadObj(compactRoster);
  while (wEnc.length > maxWLen && fitted.length > 1) {
    fitted = fitted.slice(0, fitted.length - 1);
    compactRoster.t = fitted;
    wEnc = encodeQrPayloadObj(compactRoster);
  }
  if (wEnc) {
    extra.w = wEnc;
  }
  return buildDeepLinkUrl('checkin', INSTITUTE_QR_CODE, extra);
}

function buildTeacherQrUrl(teacher) {
  const extra = {};
  const fbParams = typeof getCompactCloudLinkParams === 'function' ? getCompactCloudLinkParams() : null;
  if (fbParams) {
    extra.fb = encodeQrPayloadObj(fbParams);
  }
  const compactTeacher = {
    i: state.settings.instituteName || '',
    s: state.settings.shiftStart || '15:00',
    e: state.settings.shiftEnd || '20:30',
    a: state.settings.adminPhone || '',
    t: [[teacher.id, teacher.name, teacher.subject || '', teacher.barcode || '']]
  };
  const wEnc = encodeQrPayloadObj(compactTeacher);
  if (wEnc) extra.w = wEnc;
  return buildDeepLinkUrl('checkin', teacher.barcode, extra);
}

function extractBarcodePayload(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return { type: 'teacher', code: '' };
  if (txt.includes('?')) {
    try {
      const u = new URL(txt);
      if (u.searchParams.has('student_checkin')) {
        return { type: 'student', code: u.searchParams.get('student_checkin').trim() };
      }
      if (u.searchParams.has('checkin')) {
        return { type: 'teacher', code: u.searchParams.get('checkin').trim() };
      }
    } catch {}
  }
  if (txt.toUpperCase().startsWith('STD-')) {
    return { type: 'student', code: txt };
  }
  return { type: 'teacher', code: txt };
}

function addMonthsISO(isoDate, monthsToAdd) {
  const base = isoDate ? new Date(`${isoDate}T12:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) return todayISO();
  const d = new Date(base);
  d.setMonth(d.getMonth() + monthsToAdd);
  return d.toISOString().slice(0, 10);
}

function daysBetweenISO(fromISO, toISO) {
  const d1 = new Date(`${fromISO}T00:00:00`).getTime();
  const d2 = new Date(`${toISO}T00:00:00`).getTime();
  return Math.round((d2 - d1) / 86400000);
}

function monthsBetweenISO(startISO, endISO) {
  const d1 = new Date(`${startISO}T12:00:00`);
  const d2 = new Date(`${endISO}T12:00:00`);
  if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime()) || d2 <= d1) return 10;
  return Math.max(1, (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth()) + (d2.getDate() >= d1.getDate() ? 1 : 0));
}

function getEffectiveTakenByTeacherIds(dateStr, classId, studentId) {
  if (!state.attendanceTeachers) state.attendanceTeachers = {};
  const key = `${dateStr}::${classId}`;
  const raw = state.attendanceTeachers[key]?.[studentId];
  if (Array.isArray(raw)) return raw.filter(Boolean);
  if (typeof raw === 'string' && raw) return [raw];
  const cls = state.classes.find((c) => c.id === classId);
  return cls?.teacherId ? [cls.teacherId] : [];
}

// Legacy single-value alias returning first assigned teacher id
function getEffectiveTakenByTeacherId(dateStr, classId, studentId) {
  return getEffectiveTakenByTeacherIds(dateStr, classId, studentId)[0] || '';
}

function getLectureDurationRec(dateStr, classId, studentId, teacherId) {
  const key = `${dateStr}::${classId}`;
  const rec = state.attendanceDurations?.[key]?.[studentId]?.[teacherId];
  if (!rec || typeof rec !== 'object') return null;
  let mins = Number(rec.minutes) || 0;
  if (mins <= 0 && rec.startTime && rec.endTime) {
    mins = calcWorkedMinutes(rec.startTime, rec.endTime);
  }
  return {
    minutes: Math.max(0, Math.round(mins)),
    startTime: rec.startTime || '',
    endTime: rec.endTime || '',
    note: rec.note || ''
  };
}

function getLectureDurationMinutes(dateStr, classId, studentId, teacherId) {
  const rec = getLectureDurationRec(dateStr, classId, studentId, teacherId);
  return rec ? rec.minutes : 0;
}

function getStudentDailyLectureTotalMinutes(dateStr, classId, studentId) {
  const ids = getEffectiveTakenByTeacherIds(dateStr, classId, studentId);
  return ids.reduce((sum, tid) => sum + getLectureDurationMinutes(dateStr, classId, studentId, tid), 0);
}

function formatLectureTimeRange(rec) {
  if (!rec) return '';
  if (rec.startTime && rec.endTime) return `${formatTime12h(rec.startTime)} - ${formatTime12h(rec.endTime)}`;
  if (rec.startTime) return `من ${formatTime12h(rec.startTime)}`;
  return '';
}

function setLectureDurationRec(studentId, teacherId, durationObj, dateStr = selectedAttDate, classId = null, silentToast = false) {
  const s = state.students.find((x) => x.id === studentId);
  if (!s) return;
  const cid = classId || s.classId;
  const key = `${dateStr}::${cid}`;
  if (!state.attendance) state.attendance = {};
  if (!state.attendance[key]) state.attendance[key] = {};
  if (!state.attendanceTimes) state.attendanceTimes = {};
  if (!state.attendanceTimes[key]) state.attendanceTimes[key] = {};
  if (!state.attendanceTeachers) state.attendanceTeachers = {};
  if (!state.attendanceTeachers[key]) state.attendanceTeachers[key] = {};
  if (!state.attendanceDurations) state.attendanceDurations = {};
  if (!state.attendanceDurations[key]) state.attendanceDurations[key] = {};
  if (!state.attendanceDurations[key][studentId]) state.attendanceDurations[key][studentId] = {};

  const startTime = String(durationObj?.startTime || '').trim();
  const endTime = String(durationObj?.endTime || '').trim();
  const note = String(durationObj?.note || '').trim();
  let mins = Math.max(0, Math.round(Number(durationObj?.minutes) || 0));
  if (mins <= 0 && startTime && endTime) {
    mins = calcWorkedMinutes(startTime, endTime);
  }

  if (mins <= 0 && !startTime && !endTime && !note) {
    delete state.attendanceDurations[key][studentId][teacherId];
  } else {
    state.attendanceDurations[key][studentId][teacherId] = {
      minutes: mins,
      startTime,
      endTime,
      note
    };
    const curIds = getEffectiveTakenByTeacherIds(dateStr, cid, studentId);
    if (!curIds.includes(teacherId)) {
      state.attendanceTeachers[key][studentId] = [...curIds, teacherId];
    }
    state.attendance[key][studentId] = 'present';
    if (!state.attendanceTimes[key][studentId]?.checkIn) {
      state.attendanceTimes[key][studentId] = { checkIn: startTime || new Date().toTimeString().slice(0, 5), checkOut: endTime || null };
    }
  }

  syncTeacherLogsForDate(dateStr, [teacherId]);
  saveState();
  if (!silentToast) {
    const t = state.teachers.find((x) => x.id === teacherId);
    if (mins > 0) {
      showToast(`تم تسجيل مدة المحاضرة (${formatMinutesText(mins)}) للطالب ${s.name} مع ${t?.name || 'المدرس'}`, 'success');
    } else {
      showToast(`تم مسح مدة المحاضرة للطالب ${s.name}`);
    }
  }
  renderCurrentView();
}

function getTeacherDailyStudentDetails(teacherId, dateStr = todayISO()) {
  const presentMap = new Map();
  const prefix = `${dateStr}::`;
  Object.entries(state.attendance || {}).forEach(([key, rec]) => {
    if (!key.startsWith(prefix)) return;
    const cid = key.slice(prefix.length);
    Object.entries(rec || {}).forEach(([sid, status]) => {
      if (status !== 'present') return;
      const effIds = getEffectiveTakenByTeacherIds(dateStr, cid, sid);
      if (effIds.includes(teacherId) && !presentMap.has(sid)) {
        presentMap.set(sid, cid);
      }
    });
  });
  const students = [];
  const names = [];
  const items = [];
  let totalLectureMinutes = 0;
  presentMap.forEach((cid, sid) => {
    const s = state.students.find((x) => x.id === sid);
    if (s) {
      const durRec = getLectureDurationRec(dateStr, cid, sid, teacherId);
      const mins = durRec?.minutes || 0;
      totalLectureMinutes += mins;
      students.push(s);
      names.push(s.name);
      items.push({
        studentId: s.id,
        classId: cid,
        name: s.name,
        minutes: mins,
        startTime: durRec?.startTime || '',
        endTime: durRec?.endTime || '',
        note: durRec?.note || ''
      });
    }
  });
  return { count: students.length, names, students, items, totalLectureMinutes };
}

function getTeacherMonthlyLectureMinutes(teacherId, refDate = todayISO()) {
  const monthPrefix = String(refDate).slice(0, 7);
  let total = 0;
  Object.entries(state.attendance || {}).forEach(([key, rec]) => {
    const [dStr, cid] = key.split('::');
    if (!String(dStr || '').startsWith(monthPrefix)) return;
    Object.entries(rec || {}).forEach(([sid, status]) => {
      if (status !== 'present') return;
      if (getEffectiveTakenByTeacherIds(dStr, cid, sid).includes(teacherId)) {
        total += getLectureDurationMinutes(dStr, cid, sid, teacherId);
      }
    });
  });
  return total;
}

function getStudentAllLectures(studentId) {
  const monthPrefix = todayISO().slice(0, 7);
  const sessions = [];
  let totalMinutes = 0;
  let monthMinutes = 0;
  let monthCount = 0;

  Object.entries(state.attendance || {}).forEach(([key, rec]) => {
    if (rec?.[studentId] !== 'present') return;
    const [dStr, cid] = key.split('::');
    const cls = state.classes.find((c) => c.id === cid);
    const teacherIds = getEffectiveTakenByTeacherIds(dStr, cid, studentId);
    teacherIds.forEach((tid) => {
      const t = state.teachers.find((x) => x.id === tid);
      const durRec = getLectureDurationRec(dStr, cid, studentId, tid);
      const mins = durRec?.minutes || 0;
      totalMinutes += mins;
      if (String(dStr || '').startsWith(monthPrefix)) {
        monthMinutes += mins;
        monthCount += 1;
      }
      sessions.push({
        date: dStr,
        classId: cid,
        className: cls?.name || '',
        teacherId: tid,
        teacherName: t?.name || 'مدرس',
        subject: t?.subject || cls?.subject || '',
        minutes: mins,
        startTime: durRec?.startTime || '',
        endTime: durRec?.endTime || '',
        note: durRec?.note || ''
      });
    });
  });

  sessions.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { sessions, count: sessions.length, totalMinutes, monthCount, monthMinutes };
}

function syncTeacherLogsForDate(dateStr, teacherIds = []) {
  const ids = new Set(teacherIds.filter(Boolean));
  if (ids.size === 0) return;
  (state.staffLogs || []).forEach((l) => {
    if (l.date === dateStr && ids.has(l.teacherId)) {
      const det = getTeacherDailyStudentDetails(l.teacherId, dateStr);
      l.studentsCount = det.count;
      l.studentsNames = det.names;
      l.studentsDurations = det.items.map((it) => ({
        studentId: it.studentId,
        classId: it.classId,
        name: it.name,
        minutes: it.minutes,
        startTime: it.startTime,
        endTime: it.endTime
      }));
      l.totalLectureMinutes = det.totalLectureMinutes;
      const t = state.teachers.find((x) => x.id === l.teacherId);
      if (t) {
        l.dailyEarning = calculateTeacherStats(t, dateStr).dailyEstimatedPay;
      }
    }
  });
}

function saveStudentTakenByList(studentId, teacherIds, dateStr = selectedAttDate, classId = null, silentToast = false, durationsByTeacher = null) {
  const s = state.students.find((x) => x.id === studentId);
  if (!s) return;
  const cid = classId || s.classId;
  const key = `${dateStr}::${cid}`;
  if (!state.attendance[key]) state.attendance[key] = {};
  if (!state.attendanceTimes[key]) state.attendanceTimes[key] = {};
  if (!state.attendanceTeachers) state.attendanceTeachers = {};
  if (!state.attendanceTeachers[key]) state.attendanceTeachers[key] = {};
  if (!state.attendanceDurations) state.attendanceDurations = {};
  if (!state.attendanceDurations[key]) state.attendanceDurations[key] = {};
  if (!state.attendanceDurations[key][studentId]) state.attendanceDurations[key][studentId] = {};

  const prevIds = getEffectiveTakenByTeacherIds(dateStr, cid, studentId);
  const cleanIds = Array.from(new Set((teacherIds || []).filter(Boolean)));
  state.attendanceTeachers[key][studentId] = cleanIds;

  if (durationsByTeacher && typeof durationsByTeacher === 'object') {
    cleanIds.forEach((tid) => {
      if (Object.prototype.hasOwnProperty.call(durationsByTeacher, tid)) {
        const dObj = durationsByTeacher[tid];
        const mins = Math.max(0, Math.round(Number(dObj?.minutes) || 0));
        const st = String(dObj?.startTime || '').trim();
        const en = String(dObj?.endTime || '').trim();
        const nt = String(dObj?.note || '').trim();
        if (mins > 0 || st || en || nt) {
          state.attendanceDurations[key][studentId][tid] = { minutes: mins, startTime: st, endTime: en, note: nt };
        } else {
          delete state.attendanceDurations[key][studentId][tid];
        }
      }
    });
  }

  // Clean durations for removed teachers
  Object.keys(state.attendanceDurations[key][studentId] || {}).forEach((tid) => {
    if (!cleanIds.includes(tid)) delete state.attendanceDurations[key][studentId][tid];
  });

  if (cleanIds.length > 0) {
    state.attendance[key][studentId] = 'present';
    if (!state.attendanceTimes[key][studentId]?.checkIn) {
      state.attendanceTimes[key][studentId] = { checkIn: new Date().toTimeString().slice(0, 5), checkOut: null };
    }
  }

  syncTeacherLogsForDate(dateStr, [...prevIds, ...cleanIds]);
  saveState();

  if (!silentToast) {
    const totMins = getStudentDailyLectureTotalMinutes(dateStr, cid, studentId);
    const durSuffix = totMins > 0 ? ` • المدة: ${formatMinutesText(totMins)}` : '';
    if (cleanIds.length === 0) {
      showToast(`تم إلغاء تحديد المدرسين للطالب (${s.name})`);
    } else if (cleanIds.length === state.teachers.length && state.teachers.length > 0) {
      showToast(`تم حفظ (${s.name}) ضمن حساب جميع المدرسين (${cleanIds.length})${durSuffix}`, 'success');
    } else {
      showToast(`تم حفظ (${s.name}) ضمن حساب ${cleanIds.length} مدرس${durSuffix}`, 'success');
    }
  }
  renderCurrentView();
}

function removeTeacherFromStudent(studentId, teacherId, dateStr = selectedAttDate, classId = null) {
  const s = state.students.find((x) => x.id === studentId);
  if (!s) return;
  const cid = classId || s.classId;
  const nextIds = getEffectiveTakenByTeacherIds(dateStr, cid, studentId).filter((id) => id !== teacherId);
  saveStudentTakenByList(studentId, nextIds, dateStr, cid, false);
}

function assignAllTeachersToStudent(studentId, dateStr = selectedAttDate, classId = null) {
  const allIds = state.teachers.map((t) => t.id);
  saveStudentTakenByList(studentId, allIds, dateStr, classId, false);
}

function openLectureDurationModal(studentId, teacherId, dateStr = selectedAttDate, classId = null) {
  const s = state.students.find((x) => x.id === studentId);
  const t = state.teachers.find((x) => x.id === teacherId);
  if (!s || !t) return;
  const cid = classId || s.classId;
  const cur = getLectureDurationRec(dateStr, cid, studentId, teacherId) || { minutes: 0, startTime: '', endTime: '', note: '' };
  const presets = [30, 45, 60, 75, 90, 120, 150, 180, 240];

  openModal(
    `مدة المحاضرة — ${s.name}`,
    `
    <div class="alert-banner" style="background:var(--primary-soft); border-color:#99f6e4; color:var(--primary-text); margin-bottom:10px;">
      <div style="font-size:0.84rem; font-weight:800;">الأستاذ: ${escapeHTML(t.name)} (${escapeHTML(t.subject || '')})</div>
      <div style="font-size:0.76rem; margin-top:2px;">التاريخ: <strong>${dateStr}</strong></div>
    </div>
    <form id="lecture-dur-form" onsubmit="saveLectureDurationForm(event, '${s.id}', '${t.id}', '${dateStr}', '${cid}')">
      <div class="form-group">
        <label class="form-label">اختيار سريع لمدة المحاضرة</label>
        <div class="dur-preset-grid">
          ${presets.map((m) => `
            <button type="button" class="dur-preset-btn ${cur.minutes === m ? 'active' : ''}" data-mins="${m}" onclick="pickLecturePreset(this, ${m})">${formatMinutesText(m)}</button>
          `).join('')}
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">أو أدخل المدة يدوياً (بالدقائق)</label>
        <input id="ld-minutes" type="number" min="0" max="600" step="5" name="minutes" class="input" placeholder="مثال: 60 أو 90" value="${cur.minutes > 0 ? cur.minutes : ''}" oninput="syncLecturePresetHighlight()" />
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">من الساعة (اختياري)</label>
          <div style="display:flex; gap:5px;">
            <input id="ld-start" type="time" name="startTime" class="input" value="${escapeHTML(cur.startTime)}" oninput="recalcLectureFromTimes()" />
            <button type="button" class="btn btn-sm btn-secondary" style="white-space:nowrap;" onclick="setLectureTimeNow('ld-start')">الآن</button>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">إلى الساعة (اختياري)</label>
          <div style="display:flex; gap:5px;">
            <input id="ld-end" type="time" name="endTime" class="input" value="${escapeHTML(cur.endTime)}" oninput="recalcLectureFromTimes()" />
            <button type="button" class="btn btn-sm btn-secondary" style="white-space:nowrap;" onclick="setLectureTimeNow('ld-end')">الآن</button>
          </div>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">ملاحظة المحاضرة (اختياري)</label>
        <input name="note" class="input" placeholder="مثال: شرح الفصل الثاني / مراجعة امتحان" value="${escapeHTML(cur.note)}" />
      </div>

      <div style="display:grid; grid-template-columns: 1fr auto; gap:8px; margin-top:10px;">
        <button type="submit" class="btn btn-primary">حفظ مدة المحاضرة</button>
        ${cur.minutes > 0 || cur.startTime ? `<button type="button" class="btn btn-danger" onclick="clearLectureDuration('${s.id}', '${t.id}', '${dateStr}', '${cid}')">مسح</button>` : ''}
      </div>
    </form>
    `
  );
}

function pickLecturePreset(btn, mins) {
  const inp = document.getElementById('ld-minutes');
  if (inp) inp.value = String(mins);
  syncLecturePresetHighlight();
}

function syncLecturePresetHighlight() {
  const val = Number(document.getElementById('ld-minutes')?.value || 0);
  document.querySelectorAll('#lecture-dur-form .dur-preset-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.mins) === val);
  });
}

function setLectureTimeNow(inputId) {
  const el = document.getElementById(inputId);
  if (!el) return;
  el.value = new Date().toTimeString().slice(0, 5);
  recalcLectureFromTimes();
}

function recalcLectureFromTimes() {
  const st = document.getElementById('ld-start')?.value || '';
  const en = document.getElementById('ld-end')?.value || '';
  if (st && en) {
    const mins = calcWorkedMinutes(st, en);
    if (mins > 0) {
      const inp = document.getElementById('ld-minutes');
      if (inp) inp.value = String(mins);
      syncLecturePresetHighlight();
    }
  }
}

function saveLectureDurationForm(e, studentId, teacherId, dateStr, classId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const minutes = Number(fd.get('minutes')) || 0;
  const startTime = String(fd.get('startTime') || '').trim();
  const endTime = String(fd.get('endTime') || '').trim();
  const note = String(fd.get('note') || '').trim();
  closeModal();
  setLectureDurationRec(studentId, teacherId, { minutes, startTime, endTime, note }, dateStr, classId, false);
}

function clearLectureDuration(studentId, teacherId, dateStr, classId) {
  closeModal();
  setLectureDurationRec(studentId, teacherId, { minutes: 0, startTime: '', endTime: '', note: '' }, dateStr, classId, false);
}

function openStudentLecturesHistoryModal(studentId) {
  const s = state.students.find((x) => x.id === studentId);
  if (!s) return;
  const cls = state.classes.find((c) => c.id === s.classId);
  const info = getStudentAllLectures(studentId);

  const listHtml = info.sessions.length === 0
    ? '<div class="empty-state">لا توجد محاضرات مسجلة لهذا الطالب بعد.</div>'
    : info.sessions.map((ses) => {
        const rangeTxt = formatLectureTimeRange(ses);
        const durBadge = ses.minutes > 0
          ? `<span class="badge badge-teal">⏱ ${formatMinutesText(ses.minutes)}</span>`
          : `<span class="badge badge-muted">بدون مدة</span>`;
        return `
          <div class="att-row" style="margin-bottom:6px; align-items:flex-start;">
            <div style="min-width:0; flex:1;">
              <div class="item-title" style="font-size:0.86rem;">${escapeHTML(ses.teacherName)} <span class="item-meta" style="display:inline;">(${escapeHTML(ses.subject)})</span></div>
              <div class="item-meta">📅 ${ses.date}${rangeTxt ? ` • 🕒 ${rangeTxt}` : ''}${ses.note ? ` • ${escapeHTML(ses.note)}` : ''}</div>
            </div>
            <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px; flex-shrink:0;">
              ${durBadge}
              <button type="button" class="taken-by-mini-btn" onclick="openLectureDurationModal('${s.id}', '${ses.teacherId}', '${ses.date}', '${ses.classId}')">تعديل المدة</button>
            </div>
          </div>
        `;
      }).join('');

  openModal(
    `سجل محاضرات الطالب: ${s.name}`,
    `
    <div class="item-stats" style="margin-bottom:10px;">
      <div>
        <div class="mini-stat-label">محاضرات الشهر</div>
        <div class="mini-stat-val">${info.monthCount} (${formatMinutesText(info.monthMinutes)})</div>
      </div>
      <div>
        <div class="mini-stat-label">إجمالي المحاضرات</div>
        <div class="mini-stat-val">${info.count}</div>
      </div>
      <div>
        <div class="mini-stat-label">مجموع الأوقات</div>
        <div class="mini-stat-val" style="color:var(--primary)">${formatMinutesText(info.totalMinutes)}</div>
      </div>
    </div>
    <div style="display:flex; gap:8px; margin-bottom:10px;">
      <button type="button" class="btn btn-sm btn-primary" style="flex:1;" onclick="openStudentTeachersPickerModal('${s.id}', '${todayISO()}', '${s.classId}')">+ تسجيل محاضرة اليوم ومدتها</button>
      ${s.guardianPhone ? `<button type="button" class="btn btn-sm btn-whatsapp" onclick="sendStudentLecturesWhatsApp('${s.id}')">تقرير واتساب</button>` : ''}
    </div>
    <div class="item-meta" style="margin-bottom:6px;">الصف: <strong>${escapeHTML(cls?.name || '')}</strong></div>
    ${listHtml}
    `
  );
}

function sendStudentLecturesWhatsApp(studentId) {
  const s = state.students.find((x) => x.id === studentId);
  if (!s || !s.guardianPhone) {
    showToast('رقم ولي الأمر غير مسجل', 'error');
    return;
  }
  const info = getStudentAllLectures(studentId);
  const recent = info.sessions.slice(0, 10).map((ses, i) => {
    const dur = ses.minutes > 0 ? formatMinutesText(ses.minutes) : 'غير محددة';
    const rng = formatLectureTimeRange(ses);
    return `${i + 1}. ${ses.date} | ${ses.teacherName} (${ses.subject}) — المدة: ${dur}${rng ? ` (${rng})` : ''}`;
  });
  const msg = `السلام عليكم ولي أمر الطالب (${s.name}) المحترم.\nتقرير أوقات المحاضرات من ${state.settings.instituteName}:\n- محاضرات هذا الشهر: ${info.monthCount} محاضرة (${formatMinutesText(info.monthMinutes)})\n- إجمالي المحاضرات المسجلة: ${info.count} (${formatMinutesText(info.totalMinutes)})\n${recent.length ? '\nآخر المحاضرات:\n' + recent.join('\n') : ''}\nمع التحية.`;
  openWhatsApp(s.guardianPhone, msg);
}

function openStudentTeachersPickerModal(studentId, dateStr = selectedAttDate, classId = null) {
  const s = state.students.find((x) => x.id === studentId);
  if (!s) return;
  const cid = classId || s.classId;
  const selectedSet = new Set(getEffectiveTakenByTeacherIds(dateStr, cid, studentId));
  const presetOpts = [0, 30, 45, 60, 75, 90, 120, 150, 180];

  const rows = state.teachers.length === 0
    ? '<div class="empty-state">لا يوجد مدرسون مسجلون بعد.</div>'
    : state.teachers.map((t) => {
        const curRec = getLectureDurationRec(dateStr, cid, studentId, t.id);
        const curMins = curRec?.minutes || 0;
        const isPreset = presetOpts.includes(curMins);
        return `
          <div class="att-row" style="margin-bottom:8px; flex-direction:column; align-items:stretch; gap:8px;">
            <label style="display:flex; align-items:center; justify-content:space-between; gap:10px; cursor:pointer;">
              <div style="display:flex; align-items:center; gap:10px;">
                <input type="checkbox" id="mtp-chk-${t.id}" name="teacherIds" value="${t.id}" ${selectedSet.has(t.id) ? 'checked' : ''} style="width:18px; height:18px; accent-color:var(--primary);" />
                ${getAvatarHtml(t.photo, t.name)}
                <div>
                  <div class="item-title" style="font-size:0.88rem;">${escapeHTML(t.name)}</div>
                  <div class="item-meta">${escapeHTML(t.subject)}</div>
                </div>
              </div>
              <span class="badge ${selectedSet.has(t.id) ? 'badge-success' : 'badge-muted'}">${curMins > 0 ? '⏱ ' + formatMinutesText(curMins) : (selectedSet.has(t.id) ? 'محدد' : 'اختيار')}</span>
            </label>
            <div class="inline-dur-row">
              <span class="inline-dur-lbl">⏱ مدة المحاضرة:</span>
              <select class="select inline-dur-select" onchange="onInlineDurSelectChange(this, 'mtp-min-${t.id}', 'mtp-chk-${t.id}')">
                <option value="0" ${curMins === 0 ? 'selected' : ''}>بدون تحديد</option>
                <option value="30" ${curMins === 30 ? 'selected' : ''}>30 دقيقة</option>
                <option value="45" ${curMins === 45 ? 'selected' : ''}>45 دقيقة</option>
                <option value="60" ${curMins === 60 ? 'selected' : ''}>1 ساعة (60 د)</option>
                <option value="75" ${curMins === 75 ? 'selected' : ''}>ساعة وربع (75 د)</option>
                <option value="90" ${curMins === 90 ? 'selected' : ''}>ساعة ونصف (90 د)</option>
                <option value="120" ${curMins === 120 ? 'selected' : ''}>ساعتان (120 د)</option>
                <option value="150" ${curMins === 150 ? 'selected' : ''}>ساعتان ونصف (150 د)</option>
                <option value="180" ${curMins === 180 ? 'selected' : ''}>3 ساعات (180 د)</option>
                ${!isPreset && curMins > 0 ? `<option value="${curMins}" selected>مخصص (${curMins} د)</option>` : ''}
              </select>
              <input id="mtp-min-${t.id}" name="dur_${t.id}" type="number" min="0" max="600" step="5" class="input inline-dur-input" placeholder="دقيقة" value="${curMins > 0 ? curMins : ''}" oninput="if(Number(this.value)>0){ const c=document.getElementById('mtp-chk-${t.id}'); if(c) c.checked=true; }" />
              <input type="hidden" name="start_${t.id}" value="${escapeHTML(curRec?.startTime || '')}" />
              <input type="hidden" name="end_${t.id}" value="${escapeHTML(curRec?.endTime || '')}" />
              <input type="hidden" name="note_${t.id}" value="${escapeHTML(curRec?.note || '')}" />
            </div>
          </div>
        `;
      }).join('');

  openModal(
    `المدرسون ومدة المحاضرة: ${s.name}`,
    `
    <div class="item-meta" style="margin-bottom:8px;">التاريخ: <strong>${dateStr}</strong> • حدد المدرسين وسجل مدة المحاضرة لكل مدرس (بالدقائق أو الساعات)</div>
    <div style="display:flex; gap:8px; margin-bottom:10px;">
      <button type="button" class="btn btn-sm btn-primary" style="flex:1;" onclick="document.querySelectorAll('#multi-teacher-form input[name=teacherIds]').forEach(c=>c.checked=true)">تحديد كل المدرسين</button>
      <button type="button" class="btn btn-sm btn-secondary" style="flex:1;" onclick="document.querySelectorAll('#multi-teacher-form input[name=teacherIds]').forEach(c=>c.checked=false)">إلغاء الكل</button>
    </div>
    <form id="multi-teacher-form" onsubmit="saveStudentTeachersPickerForm(event, '${s.id}', '${dateStr}', '${cid}')">
      ${rows}
      ${state.teachers.length > 0 ? '<button type="submit" class="btn btn-primary btn-block" style="margin-top:10px;">حفظ المدرسين ومدد المحاضرات</button>' : ''}
    </form>
    `
  );
}

function onInlineDurSelectChange(selectEl, numInputId, checkboxId) {
  const v = Number(selectEl.value || 0);
  const inp = document.getElementById(numInputId);
  if (inp) inp.value = v > 0 ? String(v) : '';
  if (v > 0 && checkboxId) {
    const chk = document.getElementById(checkboxId);
    if (chk) chk.checked = true;
  }
}

function saveStudentTeachersPickerForm(e, studentId, dateStr, classId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const checked = Array.from(e.target.querySelectorAll('input[name="teacherIds"]:checked')).map((c) => c.value);
  const durationsByTeacher = {};
  checked.forEach((tid) => {
    durationsByTeacher[tid] = {
      minutes: Number(fd.get(`dur_${tid}`)) || 0,
      startTime: String(fd.get(`start_${tid}`) || '').trim(),
      endTime: String(fd.get(`end_${tid}`) || '').trim(),
      note: String(fd.get(`note_${tid}`) || '').trim()
    };
  });
  closeModal();
  saveStudentTakenByList(studentId, checked, dateStr, classId, false, durationsByTeacher);
}

function renderTakenByMultiHtml(studentId, dateStr, classId, titleLabel = 'من أخذ الطالب:') {
  const ids = getEffectiveTakenByTeacherIds(dateStr, classId, studentId);
  const totalMins = getStudentDailyLectureTotalMinutes(dateStr, classId, studentId);
  const chips = ids.length > 0
    ? ids.map((tid) => {
        const t = state.teachers.find((x) => x.id === tid);
        if (!t) return '';
        const durRec = getLectureDurationRec(dateStr, classId, studentId, tid);
        const mins = durRec?.minutes || 0;
        const rangeTxt = formatLectureTimeRange(durRec);
        const durBtnLabel = mins > 0 ? `⏱ ${formatMinutesText(mins)}${rangeTxt ? ` (${rangeTxt})` : ''}` : '+ المدة';
        return `<span class="taken-by-chip">${escapeHTML(t.name)} <button type="button" class="dur-chip-btn ${mins > 0 ? 'has-val' : ''}" title="تعديل مدة المحاضرة" onclick="openLectureDurationModal('${studentId}', '${tid}', '${dateStr}', '${classId}')">${durBtnLabel}</button> <button type="button" class="taken-by-chip-x" title="إزالة" onclick="removeTeacherFromStudent('${studentId}', '${tid}', '${dateStr}', '${classId}')">×</button></span>`;
      }).join('')
    : `<span class="taken-by-empty">لم يُحدَّد مدرس بعد</span>`;
  const allBtn = state.teachers.length > 0
    ? `<button type="button" class="taken-by-mini-btn all" onclick="assignAllTeachersToStudent('${studentId}', '${dateStr}', '${classId}')">الكل (${state.teachers.length})</button>`
    : '';
  const totalPill = totalMins > 0
    ? `<span class="dur-total-pill">⏱ المجموع: ${formatMinutesText(totalMins)}</span>`
    : '';
  return `
    <div class="taken-by-multi">
      <div class="taken-by-multi-head">
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <span class="taken-by-label">${titleLabel} (${ids.length})</span>
          ${totalPill}
        </div>
        <div style="display:flex; gap:5px;">
          <button type="button" class="taken-by-mini-btn" onclick="openStudentTeachersPickerModal('${studentId}', '${dateStr}', '${classId}')">+ المدرسين والمدة</button>
          ${allBtn}
        </div>
      </div>
      <div class="taken-by-chips">${chips}</div>
    </div>
  `;
}

function getEffectiveTeacherDailyStudents(teacherId, dateStr = todayISO(), log = null) {
  const live = getTeacherDailyStudentDetails(teacherId, dateStr);
  const savedDurs = Array.isArray(log?.studentsDurations) ? log.studentsDurations : [];
  const savedNames = Array.isArray(log?.studentsNames) ? log.studentsNames : [];
  const savedCount = log?.studentsCount !== undefined ? Number(log.studentsCount) : null;
  if (live.count > 0) return live;
  if (savedDurs.length > 0) {
    const tot = savedDurs.reduce((acc, x) => acc + (Number(x.minutes) || 0), 0);
    return {
      count: Math.max(savedDurs.length, savedCount || 0),
      names: savedDurs.map((x) => x.name),
      students: [],
      items: savedDurs,
      totalLectureMinutes: log?.totalLectureMinutes || tot
    };
  }
  if (savedNames.length > 0) {
    return {
      count: Math.max(savedNames.length, savedCount || 0),
      names: savedNames,
      students: [],
      items: savedNames.map((n) => ({ name: n, minutes: 0 })),
      totalLectureMinutes: Number(log?.totalLectureMinutes) || 0
    };
  }
  if (savedCount !== null && savedCount > 0) {
    return { count: savedCount, names: [], students: [], items: [], totalLectureMinutes: Number(log?.totalLectureMinutes) || 0 };
  }
  return live;
}

function getTeacherDailyStudents(teacherId, dateStr = todayISO()) {
  return getTeacherDailyStudentDetails(teacherId, dateStr).count;
}

function renderDailyStudentsBoxHtml(teacherId, dateStr, info, logId = '') {
  const items = Array.isArray(info.items) && info.items.length > 0
    ? info.items
    : (info.names || []).map((n) => ({ name: n, minutes: 0 }));
  const totalMins = Number(info.totalLectureMinutes) || items.reduce((a, x) => a + (Number(x.minutes) || 0), 0);
  const chips = items.length > 0
    ? `<div class="student-name-chips">${items.map((it, i) => {
        const mins = Number(it.minutes) || 0;
        const durTag = mins > 0 ? ` • ⏱ ${formatMinutesText(mins)}` : ' • + المدة';
        if (it.studentId) {
          return `<button type="button" class="student-name-chip clickable" onclick="openLectureDurationModal('${it.studentId}', '${teacherId}', '${dateStr}', '${it.classId || ''}')" title="اضغط لتحديد مدة المحاضرة">${i + 1}. ${escapeHTML(it.name)}<span class="chip-dur-tag ${mins > 0 ? 'has-val' : ''}">${durTag}</span></button>`;
        }
        return `<span class="student-name-chip">${i + 1}. ${escapeHTML(it.name)}${mins > 0 ? ` • ⏱ ${formatMinutesText(mins)}` : ''}</span>`;
      }).join('')}</div>`
    : `<div class="item-meta">لم يُسجَّل حضور طلاب لهذا اليوم بعد</div>`;
  const totalTxt = totalMins > 0 ? ` • ⏱ ${formatMinutesText(totalMins)}` : '';
  return `
    <div class="daily-students-box">
      <div class="daily-students-title">
        <span>الطلاب المأخوذون يومياً (${info.count} طالب${totalTxt})</span>
        <button class="btn btn-sm btn-secondary" style="padding:3px 8px; font-size:0.7rem;" onclick="openTeacherDailyStudentsModal('${teacherId}', '${dateStr}', '${logId}')">${info.count > 0 ? 'تعديل الأسماء والمدة' : '+ تحديد الطلاب والمدة'}</button>
      </div>
      ${chips}
    </div>
  `;
}

function openTeacherDailyStudentsModal(teacherId, dateStr = todayISO(), logId = '') {
  const t = state.teachers.find((x) => x.id === teacherId);
  if (!t) return;
  const teacherStudents = state.students;
  const presetOpts = [0, 30, 45, 60, 75, 90, 120, 150, 180];

  const checkboxes = teacherStudents.length === 0
    ? '<div class="empty-state">لا يوجد طلاب مسجلون بعد.</div>'
    : teacherStudents.map((s) => {
        const cls = state.classes.find((c) => c.id === s.classId);
        const rec = state.attendance?.[`${dateStr}::${s.classId}`] || {};
        const effTeachers = getEffectiveTakenByTeacherIds(dateStr, s.classId, s.id);
        const checked = rec[s.id] === 'present' && effTeachers.includes(teacherId);
        const curRec = getLectureDurationRec(dateStr, s.classId, s.id, teacherId);
        const curMins = curRec?.minutes || 0;
        const isPreset = presetOpts.includes(curMins);
        return `
          <div class="att-row" style="margin-bottom:8px; flex-direction:column; align-items:stretch; gap:8px;">
            <label style="display:flex; align-items:center; justify-content:space-between; gap:10px; cursor:pointer;">
              <div style="display:flex; align-items:center; gap:10px;">
                <input type="checkbox" id="tds-chk-${s.id}" name="stuIds" value="${s.id}" data-class="${s.classId}" ${checked ? 'checked' : ''} style="width:18px; height:18px; accent-color:var(--primary);" />
                <div>
                  <div class="item-title" style="font-size:0.88rem;">${escapeHTML(s.name)}</div>
                  <div class="item-meta">${escapeHTML(cls?.name || '')}</div>
                </div>
              </div>
              <span class="badge ${checked ? 'badge-success' : 'badge-muted'}">${curMins > 0 ? '⏱ ' + formatMinutesText(curMins) : (checked ? 'حاضر' : 'غير حاضر')}</span>
            </label>
            <div class="inline-dur-row">
              <span class="inline-dur-lbl">⏱ مدة المحاضرة:</span>
              <select class="select inline-dur-select" onchange="onInlineDurSelectChange(this, 'tds-min-${s.id}', 'tds-chk-${s.id}')">
                <option value="0" ${curMins === 0 ? 'selected' : ''}>بدون تحديد</option>
                <option value="30" ${curMins === 30 ? 'selected' : ''}>30 دقيقة</option>
                <option value="45" ${curMins === 45 ? 'selected' : ''}>45 دقيقة</option>
                <option value="60" ${curMins === 60 ? 'selected' : ''}>1 ساعة (60 د)</option>
                <option value="75" ${curMins === 75 ? 'selected' : ''}>ساعة وربع (75 د)</option>
                <option value="90" ${curMins === 90 ? 'selected' : ''}>ساعة ونصف (90 د)</option>
                <option value="120" ${curMins === 120 ? 'selected' : ''}>ساعتان (120 د)</option>
                <option value="150" ${curMins === 150 ? 'selected' : ''}>ساعتان ونصف (150 د)</option>
                <option value="180" ${curMins === 180 ? 'selected' : ''}>3 ساعات (180 د)</option>
                ${!isPreset && curMins > 0 ? `<option value="${curMins}" selected>مخصص (${curMins} د)</option>` : ''}
              </select>
              <input id="tds-min-${s.id}" name="dur_${s.id}" type="number" min="0" max="600" step="5" class="input inline-dur-input" placeholder="دقيقة" value="${curMins > 0 ? curMins : ''}" oninput="if(Number(this.value)>0){ const c=document.getElementById('tds-chk-${s.id}'); if(c) c.checked=true; }" />
              <input type="hidden" name="start_${s.id}" value="${escapeHTML(curRec?.startTime || '')}" />
              <input type="hidden" name="end_${s.id}" value="${escapeHTML(curRec?.endTime || '')}" />
              <input type="hidden" name="note_${s.id}" value="${escapeHTML(curRec?.note || '')}" />
            </div>
          </div>
        `;
      }).join('');

  openModal(
    `الطلاب المأخوذون ومدد المحاضرات — ${t.name}`,
    `
    <div class="item-meta" style="margin-bottom:8px;">التاريخ: <strong>${dateStr}</strong> • حدد الطلاب الذين أخذهم الأستاذ وسجّل مدة المحاضرة لكل طالب</div>
    <form onsubmit="saveTeacherDailyStudentsForm(event, '${teacherId}', '${dateStr}', '${logId}')">
      ${checkboxes}
      ${teacherStudents.length > 0 ? '<button type="submit" class="btn btn-primary btn-block" style="margin-top:10px;">حفظ الطلاب ومدد المحاضرات</button>' : ''}
    </form>
    `
  );
}

function saveTeacherDailyStudentsForm(e, teacherId, dateStr, logId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const checkedBoxes = Array.from(e.target.querySelectorAll('input[name="stuIds"]'));
  const presentNames = [];
  const presentDurations = [];
  let presentCount = 0;
  let totalLectureMinutes = 0;

  checkedBoxes.forEach((cb) => {
    const sid = cb.value;
    const cid = cb.dataset.class;
    const key = `${dateStr}::${cid}`;
    if (!state.attendance[key]) state.attendance[key] = {};
    if (!state.attendanceTeachers) state.attendanceTeachers = {};
    if (!state.attendanceTeachers[key]) state.attendanceTeachers[key] = {};
    if (!state.attendanceDurations) state.attendanceDurations = {};
    if (!state.attendanceDurations[key]) state.attendanceDurations[key] = {};
    if (!state.attendanceDurations[key][sid]) state.attendanceDurations[key][sid] = {};
    const curList = getEffectiveTakenByTeacherIds(dateStr, cid, sid);
    if (cb.checked) {
      state.attendance[key][sid] = 'present';
      state.attendanceTeachers[key][sid] = Array.from(new Set([...curList, teacherId]));
      const mins = Math.max(0, Math.round(Number(fd.get(`dur_${sid}`)) || 0));
      const startTime = String(fd.get(`start_${sid}`) || '').trim();
      const endTime = String(fd.get(`end_${sid}`) || '').trim();
      const note = String(fd.get(`note_${sid}`) || '').trim();
      if (mins > 0 || startTime || endTime || note) {
        state.attendanceDurations[key][sid][teacherId] = { minutes: mins, startTime, endTime, note };
      } else {
        delete state.attendanceDurations[key][sid][teacherId];
      }
      const s = state.students.find((x) => x.id === sid);
      if (s) {
        presentNames.push(s.name);
        presentDurations.push({ studentId: sid, classId: cid, name: s.name, minutes: mins, startTime, endTime });
      }
      totalLectureMinutes += mins;
      presentCount += 1;
    } else if (curList.includes(teacherId)) {
      const nextList = curList.filter((id) => id !== teacherId);
      state.attendanceTeachers[key][sid] = nextList;
      delete state.attendanceDurations[key][sid][teacherId];
      if (nextList.length === 0 && state.attendance[key][sid] === 'present') {
        state.attendance[key][sid] = 'absent';
      }
    }
  });

  // Also sync snapshot onto matching staffLog(s) for that day
  (state.staffLogs || []).forEach((l) => {
    if ((logId && l.id === logId) || (l.teacherId === teacherId && l.date === dateStr)) {
      l.studentsCount = presentCount;
      l.studentsNames = presentNames;
      l.studentsDurations = presentDurations;
      l.totalLectureMinutes = totalLectureMinutes;
      const t = state.teachers.find((x) => x.id === teacherId);
      if (t) {
        l.dailyEarning = calculateTeacherStats(t, dateStr).dailyEstimatedPay;
      }
    }
  });

  saveState();
  closeModal();
  const durMsg = totalLectureMinutes > 0 ? ` • إجمالي المدة: ${formatMinutesText(totalLectureMinutes)}` : '';
  showToast(`تم حفظ ${presentCount} طالب${durMsg} بنجاح`, 'success');
  renderCurrentView();
}

function getStudentInstallmentInfo(student) {
  const totalFee = Number(student.totalFee) || 0;
  const paidAmount = Number(student.paidAmount) || 0;
  const remaining = Math.max(0, totalFee - paidAmount);
  const months = Math.max(1, Number(student.installmentsCount || state.settings.academicMonths) || 1);
  const monthlyAmount = totalFee > 0 ? Math.ceil(totalFee / months) : 0;
  const firstDueDate = student.firstDueDate || student.enrollDate || state.settings.academicStartDate || todayISO();

  if (remaining <= 0 || totalFee <= 0) {
    return { months, monthlyAmount, remaining: 0, paidCount: months, nextInstallmentNo: null, nextDueDate: null, daysUntilDue: null, status: 'paid' };
  }

  const paidCount = monthlyAmount > 0 ? Math.min(months - 1, Math.floor(paidAmount / monthlyAmount)) : 0;
  const nextInstallmentNo = paidCount + 1;
  const nextDueDate = addMonthsISO(firstDueDate, paidCount);
  const daysUntilDue = daysBetweenISO(todayISO(), nextDueDate);
  const alertDays = Math.max(1, Number(state.settings.installmentAlertDays) || 7);

  let status = 'upcoming';
  if (daysUntilDue < 0) status = 'overdue';
  else if (daysUntilDue <= alertDays) status = 'due_soon';

  return { months, monthlyAmount, remaining, paidCount, nextInstallmentNo, nextDueDate, daysUntilDue, status };
}

function getDueInstallmentAlerts() {
  return state.students
    .map((s) => ({ student: s, info: getStudentInstallmentInfo(s) }))
    .filter((x) => x.info.status === 'overdue' || x.info.status === 'due_soon')
    .sort((a, b) => a.info.daysUntilDue - b.info.daysUntilDue);
}

// Default Demo Data
function getDefaultState() {
  const today = todayISO();
  return {
    settings: {
      instituteName: 'معهد النخبة للتدريس الخصوصي',
      instituteLogo: '',
      currency: 'د.ع',
      salaryBasis: 'paid', // 'paid' | 'total'
      shiftStart: '15:00', // 3:00 م
      shiftEnd: '20:30',   // 8:30 م
      adminPhone: '',
      academicYearName: '2026 - 2027',
      academicStartDate: '2026-09-01',
      academicEndDate: '2027-06-30',
      academicMonths: 10,
      registrationOpenDate: '2026-08-01',
      registrationCloseDate: '2027-02-01',
      installmentAlertDays: 7,
      autoWhatsAppOnCheckout: true,
      pinCode: '' // فارغ = بدون قفل
    },
    teachers: [
      {
        id: 't1',
        name: 'أ. مهند العبيدي',
        subject: 'الرياضيات',
        phone: '07701234567',
        barcode: 'TCH-1001',
        salaryMode: 'percent',
        salaryValue: 60
      },
      {
        id: 't2',
        name: 'أ. سارة الجبوري',
        subject: 'الكيمياء',
        phone: '07809876543',
        barcode: 'TCH-1002',
        salaryMode: 'percent',
        salaryValue: 55
      },
      {
        id: 't3',
        name: 'أ. علي الدليمي',
        subject: 'الفيزياء',
        phone: '07715554433',
        barcode: 'TCH-1003',
        salaryMode: 'per_student',
        salaryValue: 150000
      }
    ],
    classes: [
      {
        id: 'c1',
        name: 'كروب أ - السادس العلمي',
        subject: 'الرياضيات',
        teacherId: 't1',
        schedule: 'السبت والاثنين والأربعاء 4:00 م',
        room: 'قاعة 1',
        defaultFee: 500000
      },
      {
        id: 'c2',
        name: 'كروب ب - السادس العلمي',
        subject: 'الكيمياء',
        teacherId: 't2',
        schedule: 'الأحد والثلاثاء 5:30 م',
        room: 'قاعة 2',
        defaultFee: 450000
      },
      {
        id: 'c3',
        name: 'الثالث المتوسط - المتميزين',
        subject: 'الفيزياء',
        teacherId: 't3',
        schedule: 'الخميس والجمعة 3:00 م',
        room: 'قاعة 3',
        defaultFee: 300000
      }
    ],
    students: [
      {
        id: 's1',
        name: 'مصطفى أحمد كريم',
        classId: 'c1',
        barcode: 'STD-1001',
        guardianPhone: '07701112233',
        enrollDate: '2026-09-01',
        enrollEndDate: '2027-06-30',
        firstDueDate: '2026-09-01',
        installmentsCount: 10,
        totalFee: 500000,
        paidAmount: 350000,
        notes: 'ملتزم ومستوى ممتاز'
      },
      {
        id: 's2',
        name: 'زهراء حسين علي',
        classId: 'c1',
        barcode: 'STD-1002',
        guardianPhone: '07802223344',
        enrollDate: '2026-09-01',
        enrollEndDate: '2027-06-30',
        firstDueDate: '2026-09-01',
        installmentsCount: 10,
        totalFee: 500000,
        paidAmount: 500000,
        notes: 'سددت القسط بالكامل'
      },
      {
        id: 's3',
        name: 'حيدر محمد جاسم',
        classId: 'c2',
        barcode: 'STD-1003',
        guardianPhone: '07713334455',
        enrollDate: '2026-09-01',
        enrollEndDate: '2027-06-30',
        firstDueDate: '2026-09-01',
        installmentsCount: 10,
        totalFee: 450000,
        paidAmount: 200000,
        notes: 'متبقي قسط ثاني'
      },
      {
        id: 's4',
        name: 'نور الهدى سعد',
        classId: 'c2',
        barcode: 'STD-1004',
        guardianPhone: '07814445566',
        enrollDate: '2026-09-01',
        enrollEndDate: '2027-06-30',
        firstDueDate: '2026-09-01',
        installmentsCount: 10,
        totalFee: 450000,
        paidAmount: 450000,
        notes: ''
      },
      {
        id: 's5',
        name: 'يوسف طارق محمود',
        classId: 'c3',
        barcode: 'STD-1005',
        guardianPhone: '07725556677',
        enrollDate: '2026-09-01',
        enrollEndDate: '2027-06-30',
        firstDueDate: '2026-09-01',
        installmentsCount: 10,
        totalFee: 300000,
        paidAmount: 150000,
        notes: ''
      }
    ],
    payments: [
      { id: 'p1', receiptNo: '1001', studentId: 's1', amount: 350000, date: today, note: 'الدفعة الأولى' },
      { id: 'p2', receiptNo: '1002', studentId: 's2', amount: 500000, date: today, note: 'القسط الكامل' },
      { id: 'p3', receiptNo: '1003', studentId: 's3', amount: 200000, date: today, note: 'دفعة أولى' }
    ],
    expenses: [
      { id: 'ex1', title: 'اشتراك مولدة وكهرباء', category: 'كهرباء ومولدة', amount: 120000, date: today },
      { id: 'ex2', title: 'قرطاسية وملازم', category: 'قرطاسية', amount: 45000, date: today }
    ],
    teacherPayouts: [
      { id: 'tp1', teacherId: 't1', amount: 200000, type: 'سلفة', date: today, note: 'سلفة منتصف الشهر' }
    ],
    attendance: {
      [`${today}::c1`]: { s1: 'present', s2: 'present' }
    },
    attendanceTeachers: {},
    attendanceDurations: {},
    attendanceTimes: {
      [`${today}::c1`]: { s1: { checkIn: '15:05', checkOut: null }, s2: { checkIn: '15:00', checkOut: null } }
    },
    exams: [
      {
        id: 'e1',
        title: 'امتحان الفصل الأول',
        type: 'شهري',
        classId: 'c1',
        date: today,
        maxScore: 100,
        scores: { s1: 94, s2: 98 }
      }
    ],
    manualPayments: [],
    teacherAdjustments: [],
    notifications: [],
    staffLogs: [
      {
        id: 'l1',
        teacherId: 't1',
        date: today,
        checkIn: '15:50',
        checkOut: null
      }
    ]
  };
}

let state = loadState();
let currentView = 'home';
let classesSubTab = 'classes'; // 'classes' | 'students'
let attSubTab = 'attendance'; // 'attendance' | 'exams'
let staffSubTab = 'attendance'; // 'attendance' | 'salaries' | 'list'
let financeSubTab = 'payments'; // 'payments' | 'expenses'
let selectedAttClassId = state.classes[0]?.id || '';
let selectedAttDate = todayISO();
let selectedStaffLogDate = todayISO();
let selectedSalaryDate = todayISO();
let selectedFinanceMonth = 'all'; // 'all' | 'YYYY-MM'
let studentSearch = '';
let studentClassFilter = 'all';
let studentStatusFilter = 'all'; // 'all' | 'debtors' | 'paid'
let html5QrInstance = null;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultState();
    const parsed = JSON.parse(raw);
    const def = getDefaultState();
    const students = (parsed.students || []).map((s, i) => ({
      ...s,
      barcode: s.barcode || `STD-${1001 + i}`,
      installmentsCount: s.installmentsCount || parsed.settings?.academicMonths || def.settings.academicMonths,
      enrollDate: s.enrollDate || parsed.settings?.academicStartDate || todayISO(),
      enrollEndDate: s.enrollEndDate || parsed.settings?.academicEndDate || def.settings.academicEndDate,
      firstDueDate: s.firstDueDate || s.enrollDate || parsed.settings?.academicStartDate || todayISO()
    }));
    const expenses = (parsed.expenses || []).map((ex, i) => ({
      ...ex,
      voucherNo: ex.voucherNo || String(2001 + i)
    }));
    return {
      ...def,
      ...parsed,
      settings: { ...def.settings, ...(parsed.settings || {}) },
      students,
      expenses,
      teacherPayouts: parsed.teacherPayouts || [],
      teacherAdjustments: parsed.teacherAdjustments || [],
      manualPayments: parsed.manualPayments || [],
      notifications: parsed.notifications || [],
      attendanceTimes: parsed.attendanceTimes || {},
      attendanceTeachers: parsed.attendanceTeachers || {},
      attendanceDurations: parsed.attendanceDurations || {}
    };
  } catch {
    return getDefaultState();
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (typeof scheduleCloudPush === 'function') scheduleCloudPush();
}

// Toast
function showToast(msg, type = 'default') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3000);
}

// Modal helpers
function openModal(title, htmlContent) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = htmlContent;
  document.getElementById('modal-overlay').hidden = false;
}

function closeModal() {
  stopQrScanner();
  document.getElementById('modal-overlay').hidden = true;
  document.getElementById('modal-body').innerHTML = '';
}

// Salary Calculation Engine (Supports daily_fixed, per_daily_student, lecture_hourly, hourly, daily_students_percent, percent, per_student)
function calculateTeacherStats(teacher, refDate = todayISO()) {
  const teacherClasses = state.classes.filter((c) => c.teacherId === teacher.id);
  const classIds = new Set(teacherClasses.map((c) => c.id));
  const monthPrefix = String(refDate).slice(0, 7);
  const todayStr = todayISO();
  const nowHHMM = new Date().toTimeString().slice(0, 5);

  const shiftMetricsBase = calcShiftMetrics(state.settings.shiftStart, state.settings.shiftEnd);
  const shiftDurationMinutes = shiftMetricsBase.shiftDuration;

  const teacherLogsMonth = (state.staffLogs || []).filter(
    (l) => l.teacherId === teacher.id && String(l.date || '').startsWith(monthPrefix)
  );
  const todayLogs = (state.staffLogs || []).filter(
    (l) => l.teacherId === teacher.id && l.date === refDate
  );

  // Exact students & lecture durations taken by this teacher on refDate
  const dailyStuDetails = getTeacherDailyStudentDetails(teacher.id, refDate);
  const maxLogStudentsToday = todayLogs.reduce((m, l) => Math.max(m, Number(l.studentsCount) || 0), 0);
  const dailyStudentCount = dailyStuDetails.count > 0 ? dailyStuDetails.count : maxLogStudentsToday;
  const maxLogLectureMinsToday = todayLogs.reduce((m, l) => Math.max(m, Number(l.totalLectureMinutes) || 0), 0);
  const dailyLectureMinutes = dailyStuDetails.totalLectureMinutes > 0 ? dailyStuDetails.totalLectureMinutes : maxLogLectureMinsToday;

  // Scan attendance across ALL classes so teachers who take students from shared classes are fully credited
  let attendanceStudentVisitsMonth = 0;
  const allTakenStudentIds = new Set();
  const monthlyTakenDates = new Set();
  const lectureMinutesByDateMonth = new Map();
  const monthlyVisitFees = [];

  Object.entries(state.attendance || {}).forEach(([key, rec]) => {
    const [dStr, cid] = key.split('::');
    const inMonth = String(dStr || '').startsWith(monthPrefix);
    Object.entries(rec || {}).forEach(([sid, st]) => {
      if (st !== 'present') return;
      if (!getEffectiveTakenByTeacherIds(dStr, cid, sid).includes(teacher.id)) return;
      allTakenStudentIds.add(sid);
      if (inMonth) {
        attendanceStudentVisitsMonth += 1;
        monthlyTakenDates.add(dStr);
        const sObj = state.students.find((x) => x.id === sid);
        monthlyVisitFees.push(Number(sObj?.totalFee) || 0);
        const lecMins = getLectureDurationMinutes(dStr, cid, sid, teacher.id);
        if (lecMins > 0) {
          lectureMinutesByDateMonth.set(dStr, (lectureMinutesByDateMonth.get(dStr) || 0) + lecMins);
        }
      }
    });
  });

  // Effective students = students in teacher's own classes UNION students taken by this teacher in any class
  const effectiveStudents = state.students.filter(
    (s) => classIds.has(s.classId) || allTakenStudentIds.has(s.id)
  );

  let totalFees = 0;
  let totalPaid = 0;
  effectiveStudents.forEach((s) => {
    totalFees += Number(s.totalFee) || 0;
    totalPaid += Number(s.paidAmount) || 0;
  });

  // Fallback average fee across effective students, then institute-wide students
  const effPositiveFees = effectiveStudents.map((s) => Number(s.totalFee) || 0).filter((v) => v > 0);
  const instPositiveFees = state.students.map((s) => Number(s.totalFee) || 0).filter((v) => v > 0);
  const avgFee = effPositiveFees.length
    ? effPositiveFees.reduce((a, b) => a + b, 0) / effPositiveFees.length
    : instPositiveFees.length
      ? instPositiveFees.reduce((a, b) => a + b, 0) / instPositiveFees.length
      : 0;

  // Shift worked minutes across month (including live elapsed minutes if currently checked in today!)
  let workedMinutesMonth = 0;
  let lateMinutesMonth = 0;
  let monthlyPresentStudentVisits = 0;
  let liveShiftActive = false;
  const workedDaysSet = new Set();
  const shiftMinutesByDateMonth = new Map();

  teacherLogsMonth.forEach((l) => {
    workedDaysSet.add(l.date);
    const m = calcShiftMetrics(l.checkIn, l.checkOut);
    let mins = 0;
    if (l.checkOut) {
      mins = Number(l.workedMinutes ?? m.workedMinutes) || 0;
    } else if (l.date === todayStr && l.checkIn) {
      mins = calcWorkedMinutes(l.checkIn, nowHHMM);
      liveShiftActive = true;
    }
    workedMinutesMonth += mins;
    shiftMinutesByDateMonth.set(l.date, (shiftMinutesByDateMonth.get(l.date) || 0) + mins);
    lateMinutesMonth += Number(l.lateMinutes ?? m.lateMinutes) || 0;
    const sc = l.studentsCount !== undefined ? Number(l.studentsCount) : getTeacherDailyStudents(teacher.id, l.date);
    monthlyPresentStudentVisits += sc || 0;
    if (Number(l.totalLectureMinutes) > 0 && !lectureMinutesByDateMonth.has(l.date)) {
      lectureMinutesByDateMonth.set(l.date, Number(l.totalLectureMinutes));
    }
  });

  let workedMinutesToday = shiftMinutesByDateMonth.get(refDate) || 0;
  if (workedMinutesToday === 0 && todayLogs.length > 0 && !String(refDate).startsWith(monthPrefix)) {
    todayLogs.forEach((l) => {
      const m = calcShiftMetrics(l.checkIn, l.checkOut);
      if (l.checkOut) workedMinutesToday += Number(l.workedMinutes ?? m.workedMinutes) || 0;
      else if (l.date === todayStr && l.checkIn) {
        workedMinutesToday += calcWorkedMinutes(l.checkIn, nowHHMM);
        liveShiftActive = true;
      }
    });
  }

  const effectiveMonthlyVisits = Math.max(monthlyPresentStudentVisits, attendanceStudentVisitsMonth);
  const allMonthWorkDates = new Set([...workedDaysSet, ...monthlyTakenDates]);
  const daysWorkedMonth = allMonthWorkDates.size;
  const workedToday = todayLogs.length > 0 || dailyStudentCount > 0 || dailyLectureMinutes > 0;

  let monthlyLectureMinutes = 0;
  lectureMinutesByDateMonth.forEach((v) => {
    monthlyLectureMinutes += v;
  });

  // Effective hourly minutes: per day prefer shift minutes if checked in/out, otherwise fall back to recorded lecture durations
  let effectiveHourlyMinutesMonth = 0;
  allMonthWorkDates.forEach((d) => {
    const sh = shiftMinutesByDateMonth.get(d) || 0;
    const lc = lectureMinutesByDateMonth.get(d) || 0;
    effectiveHourlyMinutesMonth += sh > 0 ? sh : lc;
  });
  const effectiveHourlyMinutesToday = workedMinutesToday > 0 ? workedMinutesToday : dailyLectureMinutes;

  const workedHoursMonth = +(workedMinutesMonth / 60).toFixed(2);
  const basisAmount = state.settings.salaryBasis === 'total' ? totalFees : totalPaid;
  const rate = Number(teacher.salaryValue) || 0;
  const academicMonths = Math.max(1, Number(state.settings.academicMonths) || 10);
  const mode = teacher.salaryMode || 'percent';

  // Exact sum of tuition fees for students taken on refDate (fallback avgFee per student)
  const dailyFeesSum =
    dailyStuDetails.students.length > 0
      ? dailyStuDetails.students.reduce((sum, s) => sum + (Number(s.totalFee) || avgFee), 0)
      : dailyStudentCount * avgFee;

  let salary = 0;
  let dailyEstimatedPay = 0;
  let dailyPayNote = '';

  if (mode === 'daily_fixed') {
    salary = Math.round(daysWorkedMonth * rate);
    dailyEstimatedPay = workedToday ? Math.round(rate) : 0;
    dailyPayNote = workedToday
      ? `يومية ثابتة (${formatMoney(rate)})`
      : 'لم يُسجَّل حضور أو طلاب لهذا اليوم';
  } else if (mode === 'per_daily_student') {
    salary = Math.round(effectiveMonthlyVisits * rate);
    dailyEstimatedPay = Math.round(dailyStudentCount * rate);
    dailyPayNote = dailyStudentCount > 0
      ? `${dailyStudentCount} طالب × ${formatMoney(rate)}`
      : 'لا يوجد طلاب مسجّلون لهذا اليوم';
  } else if (mode === 'lecture_hourly') {
    salary = Math.round((monthlyLectureMinutes / 60) * rate);
    dailyEstimatedPay = Math.round((dailyLectureMinutes / 60) * rate);
    dailyPayNote = dailyLectureMinutes > 0
      ? `${formatMinutesText(dailyLectureMinutes)} محاضرات × ${formatMoney(rate)}/ساعة`
      : 'حدّد مدة المحاضرات للطلاب ليُحسب الراتب اليومي';
  } else if (mode === 'hourly') {
    salary = Math.round((effectiveHourlyMinutesMonth / 60) * rate);
    dailyEstimatedPay = Math.round((effectiveHourlyMinutesToday / 60) * rate);
    if (workedMinutesToday > 0) {
      dailyPayNote = `${formatMinutesText(workedMinutesToday)} دوام${liveShiftActive && refDate === todayStr ? ' (حي الآن)' : ''} × ${formatMoney(rate)}/ساعة`;
    } else if (dailyLectureMinutes > 0) {
      dailyPayNote = `${formatMinutesText(dailyLectureMinutes)} محاضرات × ${formatMoney(rate)}/ساعة`;
    } else if (todayLogs.length > 0) {
      dailyPayNote = 'تم الدخول للتو — يُحسب تلقائياً مع مرور الدقائق';
    } else {
      dailyPayNote = 'لم يُسجَّل دخول باركود أو مدة محاضرة لهذا اليوم';
    }
  } else if (mode === 'per_student') {
    salary = Math.round(Math.max(effectiveStudents.length, dailyStudentCount) * rate);
    dailyEstimatedPay = Math.round(dailyStudentCount * rate);
    dailyPayNote = dailyStudentCount > 0
      ? `${dailyStudentCount} طالب اليوم × ${formatMoney(rate)}`
      : 'لا يوجد طلاب مسجّلون لهذا اليوم';
  } else if (mode === 'daily_students_percent') {
    const monthlyFeesSum =
      monthlyVisitFees.reduce((acc, f) => acc + (f || avgFee), 0) +
      Math.max(0, effectiveMonthlyVisits - monthlyVisitFees.length) * avgFee;
    salary = Math.round(((monthlyFeesSum / 24) * rate) / 100);
    dailyEstimatedPay = Math.round(((dailyFeesSum / 24) * rate) / 100);
    dailyPayNote = dailyStudentCount > 0
      ? (dailyFeesSum > 0 ? `نسبة ${rate}% من حصة ${dailyStudentCount} طالب اليوم` : 'أقساط الطلاب = 0 (أضف قسط الطالب)')
      : 'لا يوجد طلاب مسجّلون لهذا اليوم';
  } else {
    // 'percent' (default)
    salary = Math.round((basisAmount * rate) / 100);
    const sessionsPerYear = academicMonths * 12;
    if (dailyStudentCount > 0 && dailyFeesSum > 0) {
      dailyEstimatedPay = Math.round(((dailyFeesSum / sessionsPerYear) * rate) / 100);
      dailyPayNote = `نسبة ${rate}% من حصة محاضرة ${dailyStudentCount} طالب اليوم`;
    } else if (todayLogs.length > 0 && salary > 0) {
      dailyEstimatedPay = Math.round(salary / Math.max(1, academicMonths * 20));
      dailyPayNote = `حصة يوم دوام من إجمالي النسبة (${rate}%)`;
    } else {
      dailyEstimatedPay = 0;
      dailyPayNote = dailyStudentCount > 0 ? 'أقساط الطلاب = 0 (أضف قسط الطالب)' : 'لا يوجد طلاب أو دوام مسجّل لهذا اليوم';
    }
  }

  const isMonthlyMode = ['daily_fixed', 'per_daily_student', 'lecture_hourly', 'hourly', 'daily_students_percent'].includes(mode);
  const allAdj = (state.teacherAdjustments || []).filter((a) => a.teacherId === teacher.id);
  const monthAdj = allAdj.filter((a) => String(a.date || '').startsWith(monthPrefix));
  const totalBonuses = allAdj.filter((a) => a.type === 'bonus').reduce((acc, a) => acc + (Number(a.amount) || 0), 0);
  const totalDeductions = allAdj.filter((a) => a.type === 'deduction').reduce((acc, a) => acc + (Number(a.amount) || 0), 0);
  const monthBonuses = monthAdj.filter((a) => a.type === 'bonus').reduce((acc, a) => acc + (Number(a.amount) || 0), 0);
  const monthDeductions = monthAdj.filter((a) => a.type === 'deduction').reduce((acc, a) => acc + (Number(a.amount) || 0), 0);

  const baseSalary = salary;
  const appliedBonuses = isMonthlyMode ? monthBonuses : totalBonuses;
  const appliedDeductions = isMonthlyMode ? monthDeductions : totalDeductions;
  salary = Math.max(0, Math.round(baseSalary + appliedBonuses - appliedDeductions));

  const teacherPayoutsAll = (state.teacherPayouts || []).filter((p) => p.teacherId === teacher.id);
  const paidOut = teacherPayoutsAll.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  const monthPaidOut = teacherPayoutsAll
    .filter((p) => String(p.date || '').startsWith(monthPrefix))
    .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  const effectivePaidOut = isMonthlyMode ? monthPaidOut : paidOut;

  return {
    classCount: teacherClasses.length,
    studentCount: effectiveStudents.length,
    dailyStudentCount,
    dailyLectureMinutes,
    monthlyLectureMinutes,
    monthlyPresentStudentVisits: effectiveMonthlyVisits,
    workedMinutesToday,
    workedMinutesMonth,
    effectiveHourlyMinutesToday,
    effectiveHourlyMinutesMonth,
    workedHoursMonth,
    daysWorkedMonth,
    workedToday,
    liveShiftActive,
    lateMinutesMonth,
    shiftDurationMinutes,
    dailyEstimatedPay,
    dailyPayNote,
    totalFees,
    totalPaid,
    remaining: Math.max(0, totalFees - totalPaid),
    baseSalary,
    monthBonuses,
    monthDeductions,
    appliedBonuses,
    appliedDeductions,
    isMonthlyMode,
    salary,
    paidOut,
    monthPaidOut,
    effectivePaidOut,
    remainingSalary: Math.max(0, salary - effectivePaidOut),
    classes: teacherClasses
  };
}

function getAllFinanceSummary(refDate = todayISO()) {
  let totalExpected = 0;
  let totalCollected = 0;
  state.students.forEach((s) => {
    totalExpected += Number(s.totalFee) || 0;
    totalCollected += Number(s.paidAmount) || 0;
  });
  let totalSalaries = 0;
  let totalSalariesPaidOut = 0;
  let totalDailySalaries = 0;
  state.teachers.forEach((t) => {
    const st = calculateTeacherStats(t, refDate);
    totalSalaries += st.salary;
    totalSalariesPaidOut += st.effectivePaidOut;
    totalDailySalaries += st.dailyEstimatedPay;
  });
  const manualCollected = (state.manualPayments || []).reduce((acc, m) => acc + (Number(m.amount) || 0), 0);
  totalCollected += manualCollected;
  const totalExpenses = (state.expenses || []).reduce((acc, e) => acc + (Number(e.amount) || 0), 0);

  return {
    totalExpected,
    totalCollected,
    totalRemaining: Math.max(0, totalExpected - totalCollected),
    totalSalaries,
    totalSalariesPaidOut,
    totalDailySalaries,
    totalExpenses,
    netInstitute: totalCollected - totalSalaries - totalExpenses
  };
}

function getFinanceSummaryForMonth(monthFilter = 'all') {
  if (!monthFilter || monthFilter === 'all') {
    const fin = getAllFinanceSummary();
    return {
      isFiltered: false,
      monthLabel: 'كامل السجل',
      payments: state.payments || [],
      manualPayments: state.manualPayments || [],
      expenses: state.expenses || [],
      teacherPayouts: state.teacherPayouts || [],
      totalCollected: fin.totalCollected,
      totalExpected: fin.totalExpected,
      totalExpenses: fin.totalExpenses,
      totalSalaries: fin.totalSalaries,
      totalSalariesPaidOut: (state.teacherPayouts || []).reduce((a, p) => a + (Number(p.amount) || 0), 0),
      netInstitute: fin.netInstitute
    };
  }

  const payments = (state.payments || []).filter((p) => String(p.date || '').startsWith(monthFilter));
  const manualPayments = (state.manualPayments || []).filter((m) => String(m.date || '').startsWith(monthFilter));
  const expenses = (state.expenses || []).filter((e) => String(e.date || '').startsWith(monthFilter));
  const teacherPayouts = (state.teacherPayouts || []).filter((tp) => String(tp.date || '').startsWith(monthFilter));

  const studentCollected = payments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  const manualCollected = manualPayments.reduce((acc, m) => acc + (Number(m.amount) || 0), 0);
  const totalCollected = studentCollected + manualCollected;
  const totalExpenses = expenses.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
  const totalSalariesPaidOut = teacherPayouts.reduce((acc, tp) => acc + (Number(tp.amount) || 0), 0);

  const refDate = `${monthFilter}-15`;
  const academicMonths = Math.max(1, Number(state.settings.academicMonths) || 10);
  let totalSalaries = 0;
  state.teachers.forEach((t) => {
    const st = calculateTeacherStats(t, refDate);
    if (st.isMonthlyMode) {
      totalSalaries += st.salary;
    } else {
      totalSalaries += Math.max(0, Math.round(st.baseSalary / academicMonths + st.monthBonuses - st.monthDeductions));
    }
  });

  // Monthly cash net = collected in month - payouts delivered in month - expenses in month
  const netInstitute = totalCollected - totalSalariesPaidOut - totalExpenses;

  return {
    isFiltered: true,
    monthLabel: monthFilter,
    payments,
    manualPayments,
    expenses,
    teacherPayouts,
    totalCollected,
    totalExpected: 0,
    totalExpenses,
    totalSalaries,
    totalSalariesPaidOut,
    netInstitute
  };
}

// Navigation
function switchView(viewName) {
  currentView = viewName;
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.getElementById(`view-${viewName}`).classList.add('active');
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  renderCurrentView();
}

function playNotifChime() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const now = ctx.currentTime;
    [587.33, 880].forEach((freq, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, now + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.14, now + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.32);
      o.connect(g); g.connect(ctx.destination);
      o.start(now + i * 0.12); o.stop(now + i * 0.12 + 0.35);
    });
  } catch {}
}

function updateNotifBadge() {
  const badge = document.getElementById('notif-badge');
  if (!badge) return;
  const unread = (state.notifications || []).filter((n) => !n.read).length;
  if (unread > 0) {
    badge.textContent = unread > 99 ? '99+' : String(unread);
    badge.hidden = false;
  } else {
    badge.hidden = true;
  }
}

function pushNotification(title, body, type = 'info') {
  if (!state.notifications) state.notifications = [];
  state.notifications.unshift({
    id: uid('ntf'),
    title,
    body,
    type,
    date: todayISO(),
    time: new Date().toTimeString().slice(0, 5),
    read: false
  });
  if (state.notifications.length > 80) state.notifications = state.notifications.slice(0, 80);
  saveState();
  updateNotifBadge();
  playNotifChime();
  if ('Notification' in window && Notification.permission === 'granted') {
    try { new Notification(title, { body }); } catch {}
  }
}

function enableBrowserNotifications() {
  if (!('Notification' in window)) {
    showToast('هذا المتصفح لا يدعم إشعارات النظام', 'error');
    return;
  }
  Notification.requestPermission().then((perm) => {
    if (perm === 'granted') {
      showToast('تم تفعيل إشعارات الدخول والخروج بنجاح', 'success');
      new Notification(state.settings.instituteName, { body: 'ستصلك إشعارات الدخول والخروج هنا.' });
    } else {
      showToast('لم يتم منح إذن الإشعارات', 'error');
    }
  });
}

function openNotificationsModal() {
  (state.notifications || []).forEach((n) => { n.read = true; });
  saveState();
  updateNotifBadge();

  const items = state.notifications || [];
  const notifBtn = ('Notification' in window && Notification.permission !== 'granted')
    ? `<button class="btn btn-sm btn-primary" onclick="enableBrowserNotifications()">تفعيل إشعارات الهاتف</button>`
    : `<span class="badge badge-success">إشعارات المتصفح مفعّلة</span>`;

  openModal(
    'إشعارات الدخول والخروج',
    `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; gap:8px;">
      ${notifBtn}
      ${items.length ? `<button class="btn btn-sm btn-danger" onclick="state.notifications=[]; saveState(); updateNotifBadge(); openNotificationsModal();">مسح السجل</button>` : ''}
    </div>
    ${
      items.length === 0
        ? '<div class="empty-state">لا توجد إشعارات حالياً. عند مسح باركود الحائط أو تسجيل دخول/خروج مدرس أو طالب سيظهر الإشعار هنا فوراً.</div>'
        : items.map((n) => `
            <div class="item-card" style="padding:10px 12px; margin-bottom:8px;">
              <div class="item-top" style="margin-bottom:4px;">
                <strong style="font-size:0.86rem; color:${n.type === 'in' ? 'var(--success)' : n.type === 'out' ? 'var(--danger)' : 'var(--primary)'};">${escapeHTML(n.title)}</strong>
                <span class="item-meta">${escapeHTML(n.date)} • ${formatTime12h(n.time)}</span>
              </div>
              <div class="item-meta" style="color:var(--text);">${escapeHTML(n.body)}</div>
            </div>
          `).join('')
    }
    `
  );
}

function renderHeader() {
  document.getElementById('header-institute-name').textContent = state.settings.instituteName;
  const logoEl = document.getElementById('header-brand-logo');
  if (logoEl) logoEl.innerHTML = getInstituteLogoHtml(24);
  const pinLogo = document.getElementById('pin-brand-logo');
  if (pinLogo && state.settings.instituteLogo) pinLogo.innerHTML = getInstituteLogoHtml(26);
  const shiftStr = `الدوام: ${formatTime12h(state.settings.shiftStart)} - ${formatTime12h(state.settings.shiftEnd)}`;
  document.getElementById('header-date').textContent = `${state.settings.academicYearName || ''} • ${shiftStr}`;
  updateNotifBadge();
  if (typeof updateCloudBadgeUI === 'function') updateCloudBadgeUI();
}

function renderCurrentView() {
  renderHeader();
  if (currentView === 'home') renderHome();
  else if (currentView === 'classes') renderClassesView();
  else if (currentView === 'attendance') renderAttendanceView();
  else if (currentView === 'staff') renderStaffView();
  else if (currentView === 'finance') renderFinanceView();
}

/* ==========================================================================
   1. HOME VIEW
   ========================================================================== */
function sendAdminInstallmentsAlert() {
  const alerts = getDueInstallmentAlerts();
  const phone = state.settings.adminPhone;
  if (!phone) {
    showToast('يرجى إدخال رقم واتساب إدارة المعهد في الإعدادات أولاً', 'error');
    openSettingsModal();
    return;
  }
  if (alerts.length === 0) {
    showToast('لا توجد أقساط مستحقة أو متأخرة حالياً', 'success');
    return;
  }
  const lines = alerts.slice(0, 15).map((a, idx) => {
    const cls = state.classes.find((c) => c.id === a.student.classId);
    const statusTxt = a.info.daysUntilDue < 0 ? `متأخر ${Math.abs(a.info.daysUntilDue)} يوم` : `مستحق خلال ${a.info.daysUntilDue} يوم`;
    return `${idx + 1}. ${a.student.name} (${cls?.name || ''})\n   القسط #${a.info.nextInstallmentNo}: ${formatMoney(a.info.monthlyAmount)} • ${statusTxt} (${a.info.nextDueDate})`;
  });
  const msg = `تنبيه أقساط - ${state.settings.instituteName}\nالتاريخ: ${todayISO()}\nعدد الطلبة المستحقين: ${alerts.length}\n\n${lines.join('\n')}\n\nيرجى المتابعة مع أولياء الأمور.`;
  openWhatsApp(phone, msg);
}

function renderHome() {
  const fin = getAllFinanceSummary();
  const today = todayISO();
  const presentStaff = state.staffLogs.filter((l) => l.date === today && !l.checkOut).length;
  const debtors = state.students.filter((s) => (Number(s.totalFee) || 0) > (Number(s.paidAmount) || 0));
  const alerts = getDueInstallmentAlerts();
  const overdueCount = alerts.filter((a) => a.info.status === 'overdue').length;

  const el = document.getElementById('view-home');
  el.innerHTML = `
    <div class="card-hero">
      <div class="hero-label">إجمالي الأقساط المحصلة • السنة ${escapeHTML(state.settings.academicYearName || '')}</div>
      <div class="hero-value">${formatMoney(fin.totalCollected)}</div>
      <div class="hero-row">
        <div>
          <div class="hero-mini-label">المتبقي بذمة الطلاب</div>
          <div class="hero-mini-val">${formatMoney(fin.totalRemaining)}</div>
        </div>
        <div>
          <div class="hero-mini-label">صافي ربح المعهد</div>
          <div class="hero-mini-val">${formatMoney(fin.netInstitute)}</div>
        </div>
      </div>
    </div>

    ${
      alerts.length > 0
        ? `
        <div class="alert-banner ${overdueCount > 0 ? 'danger' : ''}">
          <div class="alert-banner-top">
            <strong style="font-size:0.88rem;">🔔 تنبيه الأقساط (${alerts.length}) ${overdueCount > 0 ? `• متأخر: ${overdueCount}` : ''}</strong>
            <button class="btn btn-sm btn-whatsapp" onclick="sendAdminInstallmentsAlert()">تنبيه الإدارة</button>
          </div>
          <div style="font-size:0.78rem; line-height:1.5;">
            ${alerts.slice(0, 2).map((a) => `• <strong>${escapeHTML(a.student.name)}</strong> — قسط ${formatMoney(a.info.monthlyAmount)} (${a.info.daysUntilDue < 0 ? `متأخر ${Math.abs(a.info.daysUntilDue)} يوم` : `بعد ${a.info.daysUntilDue} يوم`})`).join('<br/>')}
          </div>
        </div>
        `
        : ''
    }

    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">إجمالي الطلاب</div>
        <div class="stat-value">${state.students.length}</div>
        <div class="stat-sub">في ${state.classes.length} صفوف/كروبات</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">الكادر التدريسي</div>
        <div class="stat-value">${state.teachers.length}</div>
        <div class="stat-sub">${presentStaff} متواجد • ${formatTime12h(state.settings.shiftStart)}-${formatTime12h(state.settings.shiftEnd)}</div>
      </div>
    </div>

    <div class="section-header">
      <h2 class="section-title">إجراءات سريعة</h2>
    </div>
    <div class="quick-actions">
      <button class="action-tile" onclick="openQrScannerModal()">
        <span class="action-icon bg-teal">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h7v7h-7z"/></svg>
        </span>
        <span>مسح باركود دخول/خروج</span>
      </button>
      <button class="action-tile" onclick="openStudentModal()">
        <span class="action-icon bg-amber">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>
        </span>
        <span>استمارة تسجيل طالب</span>
      </button>
      <button class="action-tile" onclick="switchView('attendance')">
        <span class="action-icon bg-green">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
        </span>
        <span>دوام وحضور الطلاب</span>
      </button>
      <button class="action-tile" onclick="financeSubTab='payments'; switchView('finance'); openNewPaymentReceiptModal()">
        <span class="action-icon bg-teal">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
        </span>
        <span>المدفوعات (وصل قبض)</span>
      </button>
      <button class="action-tile" onclick="openExpenseModal()">
        <span class="action-icon bg-red">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
        </span>
        <span>تسجيل مصروفات</span>
      </button>
      <button class="action-tile" onclick="openInstituteQrCard()">
        <span class="action-icon bg-amber">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><rect x="7" y="7" width="4" height="4"/><rect x="13" y="7" width="4" height="4"/><rect x="7" y="13" width="4" height="4"/><path d="M13 13h4v4h-4z"/></svg>
        </span>
        <span>ملصق باركود الحائط</span>
      </button>
    </div>

    <div class="section-header">
      <h2 class="section-title">متابعة الأقساط المتبقية (${debtors.length})</h2>
      <button class="btn btn-sm btn-secondary" onclick="classesSubTab='students'; studentStatusFilter='debtors'; switchView('classes')">عرض الكل</button>
    </div>
    ${
      debtors.length === 0
        ? '<div class="empty-state">جميع الطلاب مسددون للأقساط بالكامل</div>'
        : debtors
            .slice(0, 4)
            .map((s) => {
              const cls = state.classes.find((c) => c.id === s.classId);
              const inst = getStudentInstallmentInfo(s);
              return `
                <div class="item-card">
                  <div class="item-top">
                    <div>
                      <h3 class="item-title">${escapeHTML(s.name)}</h3>
                      <div class="item-meta">${escapeHTML(cls?.name || 'بدون صف')} • القسط الشهري: ${formatMoney(inst.monthlyAmount)}${inst.nextDueDate ? ` • الموعد: ${inst.nextDueDate}` : ''}</div>
                    </div>
                    <span class="badge ${inst.status === 'overdue' ? 'badge-danger' : 'badge-warning'}">باقي ${formatMoney(inst.remaining)}</span>
                  </div>
                  <div class="item-actions">
                    <button class="btn btn-sm btn-primary" onclick="openPaymentModal('${s.id}')">وصل استلام / قبض</button>
                    <button class="btn btn-sm btn-whatsapp" onclick="sendFeeWhatsApp('${s.id}')">تبليغ واتساب</button>
                  </div>
                </div>
              `;
            })
            .join('')
    }
  `;
}

/* ==========================================================================
   2. CLASSES & STUDENTS VIEW
   ========================================================================== */
function renderClassesView() {
  const el = document.getElementById('view-classes');
  el.innerHTML = `
    <div class="segmented">
      <button class="seg-btn ${classesSubTab === 'classes' ? 'active' : ''}" onclick="classesSubTab='classes'; renderClassesView()">الصفوف والكروبات (${state.classes.length})</button>
      <button class="seg-btn ${classesSubTab === 'students' ? 'active' : ''}" onclick="classesSubTab='students'; renderClassesView()">الطلاب والأقساط (${state.students.length})</button>
    </div>
    <div id="classes-sub-content"></div>
  `;

  if (classesSubTab === 'classes') renderClassesList();
  else renderStudentsList();
}

function renderClassesList() {
  const container = document.getElementById('classes-sub-content');
  const header = `
    <div class="section-header">
      <h2 class="section-title">الصفوف والكروبات</h2>
      <button class="btn btn-sm btn-primary" onclick="openClassModal()">+ صف جديد</button>
    </div>
  `;

  if (state.classes.length === 0) {
    container.innerHTML = header + '<div class="empty-state">لا توجد صفوف بعد. اضغط على "+ صف جديد" للبدء.</div>';
    return;
  }

  const cards = state.classes
    .map((c) => {
      const teacher = state.teachers.find((t) => t.id === c.teacherId);
      const classStudents = state.students.filter((s) => s.classId === c.id);
      const paidSum = classStudents.reduce((acc, s) => acc + (Number(s.paidAmount) || 0), 0);
      const totalSum = classStudents.reduce((acc, s) => acc + (Number(s.totalFee) || 0), 0);
      const remSum = Math.max(0, totalSum - paidSum);

      return `
        <div class="item-card">
          <div class="item-top">
            <div>
              <h3 class="item-title">${escapeHTML(c.name)}</h3>
              <div class="item-meta">${escapeHTML(c.subject)} • ${escapeHTML(teacher?.name || 'غير محدد')}</div>
              <div class="item-meta">${escapeHTML(c.schedule)} • ${escapeHTML(c.room)}</div>
            </div>
            <span class="badge badge-teal">${classStudents.length} طالب</span>
          </div>
          <div class="item-stats">
            <div>
              <div class="mini-stat-label">المحصل</div>
              <div class="mini-stat-val" style="color:var(--success)">${formatMoney(paidSum)}</div>
            </div>
            <div>
              <div class="mini-stat-label">المتبقي</div>
              <div class="mini-stat-val" style="color:var(--accent)">${formatMoney(remSum)}</div>
            </div>
            <div>
              <div class="mini-stat-label">القسط الافتراضي</div>
              <div class="mini-stat-val">${formatMoney(c.defaultFee)}</div>
            </div>
          </div>
          <div class="item-actions">
            <button class="btn btn-sm btn-primary" onclick="studentClassFilter='${c.id}'; classesSubTab='students'; renderClassesView()">عرض الطلاب</button>
            <button class="btn btn-sm btn-secondary" onclick="openClassModal('${c.id}')">تعديل</button>
            <button class="btn btn-sm btn-danger" onclick="deleteClass('${c.id}')">حذف</button>
          </div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = header + cards;
}

function renderStudentsList() {
  const container = document.getElementById('classes-sub-content');
  const filtered = state.students.filter((s) => {
    const matchClass = studentClassFilter === 'all' || s.classId === studentClassFilter;
    const q = studentSearch.trim().toLowerCase();
    const matchSearch = !q || s.name.toLowerCase().includes(q) || (s.guardianPhone || '').includes(q);
    const rem = (Number(s.totalFee) || 0) - (Number(s.paidAmount) || 0);
    const matchStatus =
      studentStatusFilter === 'all' ||
      (studentStatusFilter === 'debtors' && rem > 0) ||
      (studentStatusFilter === 'paid' && rem <= 0);
    return matchClass && matchSearch && matchStatus;
  });

  const classOptions = state.classes
    .map((c) => `<option value="${c.id}" ${studentClassFilter === c.id ? 'selected' : ''}>${escapeHTML(c.name)}</option>`)
    .join('');

  container.innerHTML = `
    <div class="section-header">
      <h2 class="section-title">سجل الطلاب</h2>
      <div style="display:flex; gap:6px;">
        <button class="btn btn-sm btn-secondary" onclick="exportStudentsCSV()">تصدير Excel</button>
        <button class="btn btn-sm btn-primary" onclick="openStudentModal()">+ طالب</button>
      </div>
    </div>
    <div class="toolbar">
      <input type="search" class="input" placeholder="ابحث باسم الطالب أو رقم ولي الأمر..." value="${escapeHTML(studentSearch)}" oninput="studentSearch=this.value; renderStudentsList()" />
      <select class="select" style="max-width:140px" onchange="studentClassFilter=this.value; renderStudentsList()">
        <option value="all">كل الصفوف</option>
        ${classOptions}
      </select>
    </div>
    <div class="chip-row">
      <button class="chip ${studentStatusFilter === 'all' ? 'active' : ''}" onclick="studentStatusFilter='all'; renderStudentsList()">الكل (${state.students.length})</button>
      <button class="chip ${studentStatusFilter === 'debtors' ? 'active' : ''}" onclick="studentStatusFilter='debtors'; renderStudentsList()">المتأخرين بالأقساط</button>
      <button class="chip ${studentStatusFilter === 'paid' ? 'active' : ''}" onclick="studentStatusFilter='paid'; renderStudentsList()">المسددين بالكامل</button>
    </div>
    ${
      filtered.length === 0
        ? '<div class="empty-state">لا يوجد طلاب مطابقون للبحث.</div>'
        : filtered
            .map((s) => {
              const cls = state.classes.find((c) => c.id === s.classId);
              const total = Number(s.totalFee) || 0;
              const paid = Number(s.paidAmount) || 0;
              const rem = Math.max(0, total - paid);
              const badge = rem === 0 ? '<span class="badge badge-success">خالص</span>' : `<span class="badge badge-warning">باقي ${formatMoney(rem)}</span>`;

              return `
                <div class="item-card">
                  <div class="item-top">
                    <div style="flex:1; min-width:0;">
                      <h3 class="item-title">${escapeHTML(s.name)}</h3>
                      <div class="item-meta">${escapeHTML(cls?.name || 'بدون صف')} • ولي الأمر: ${escapeHTML(s.guardianPhone)} • كود: <strong>${escapeHTML(s.barcode || '')}</strong></div>
                    </div>
                    ${badge}
                  </div>
                  ${renderTakenByMultiHtml(s.id, todayISO(), s.classId, 'أخذ الطالب اليوم:')}
                  <div class="item-stats">
                    <div>
                      <div class="mini-stat-label">القسط الكلي</div>
                      <div class="mini-stat-val">${formatMoney(total)}</div>
                    </div>
                    <div>
                      <div class="mini-stat-label">المدفوع</div>
                      <div class="mini-stat-val" style="color:var(--success)">${formatMoney(paid)}</div>
                    </div>
                    <div>
                      <div class="mini-stat-label">القسط الشهري (${getStudentInstallmentInfo(s).months} شهر)</div>
                      <div class="mini-stat-val" style="color:${rem > 0 ? 'var(--primary)' : 'var(--success)'}">${formatMoney(getStudentInstallmentInfo(s).monthlyAmount)}</div>
                    </div>
                  </div>
                  ${(() => {
                    const inst = getStudentInstallmentInfo(s);
                    if (inst.status === 'paid') return '';
                    const lbl = inst.status === 'overdue'
                      ? `متأخر ${Math.abs(inst.daysUntilDue)} يوم (${inst.nextDueDate})`
                      : `القسط #${inst.nextInstallmentNo} يستحق: ${inst.nextDueDate}`;
                    return `<div class="item-meta" style="margin-bottom:8px; color:${inst.status === 'overdue' ? 'var(--danger)' : 'var(--accent)'}; font-weight:700;">📅 ${lbl}</div>`;
                  })()}
                  <div class="item-actions">
                    <button class="btn btn-sm btn-primary" onclick="openPaymentModal('${s.id}')">وصل قبض</button>
                    <button class="btn btn-sm btn-amber" onclick="openStudentReportCardModal('${s.id}')">📄 تقرير ولي الأمر</button>
                    <button class="btn btn-sm btn-secondary" onclick="openStudentLecturesHistoryModal('${s.id}')">⏱ المحاضرات</button>
                    <button class="btn btn-sm btn-secondary" onclick="openStudentRegistrationForm('${s.id}')">الاستمارة</button>
                    <button class="btn btn-sm btn-secondary" onclick="openStudentQrCard('${s.id}')">باركود</button>
                    <button class="btn btn-sm btn-whatsapp" onclick="sendFeeWhatsApp('${s.id}')">واتساب</button>
                    <button class="btn btn-sm btn-secondary" onclick="openStudentModal('${s.id}')">تعديل</button>
                    <button class="btn btn-sm btn-danger" onclick="deleteStudent('${s.id}')">حذف</button>
                  </div>
                </div>
              `;
            })
            .join('')
    }
  `;
}

function exportStudentsCSV() {
  const headers = ['اسم الطالب', 'الصف', 'هاتف ولي الأمر', 'القسط الكلي', 'المدفوع', 'المتبقي'];
  const rows = state.students.map((s) => {
    const cls = state.classes.find((c) => c.id === s.classId);
    const rem = Math.max(0, (Number(s.totalFee) || 0) - (Number(s.paidAmount) || 0));
    return [s.name, cls?.name || '', s.guardianPhone, s.totalFee, s.paidAmount, rem];
  });
  const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `students-${todayISO()}.csv`;
  a.click();
  showToast('تم تصدير كشف الطلاب بنجاح', 'success');
}

function buildStudentReportCardData(studentId, monthFilter = todayISO().slice(0, 7)) {
  const s = state.students.find((x) => x.id === studentId);
  if (!s) return null;
  const cls = state.classes.find((c) => c.id === s.classId);
  const isAll = !monthFilter || monthFilter === 'all';

  // 1. Attendance & Lectures
  let presentDays = 0;
  let absentDays = 0;
  let excusedDays = 0;
  const lectures = [];
  let totalLectureMinutes = 0;
  const byTeacher = new Map();

  Object.entries(state.attendance || {}).forEach(([key, rec]) => {
    const [dStr, cid] = key.split('::');
    if (!isAll && !String(dStr || '').startsWith(monthFilter)) return;
    const status = rec?.[studentId];
    if (!status) return;
    if (status === 'present') {
      presentDays += 1;
      const tIds = getEffectiveTakenByTeacherIds(dStr, cid, studentId);
      tIds.forEach((tid) => {
        const t = state.teachers.find((x) => x.id === tid);
        const durRec = getLectureDurationRec(dStr, cid, studentId, tid);
        const mins = durRec?.minutes || 0;
        totalLectureMinutes += mins;
        const tName = t?.name || 'أستاذ';
        const prev = byTeacher.get(tid) || { name: tName, subject: t?.subject || '', count: 0, minutes: 0 };
        prev.count += 1;
        prev.minutes += mins;
        byTeacher.set(tid, prev);
        lectures.push({
          date: dStr,
          teacherName: tName,
          subject: t?.subject || '',
          minutes: mins,
          startTime: durRec?.startTime || '',
          endTime: durRec?.endTime || '',
          note: durRec?.note || ''
        });
      });
    } else if (status === 'absent') {
      absentDays += 1;
    } else if (status === 'excused') {
      excusedDays += 1;
    }
  });

  const totalAttDays = presentDays + absentDays + excusedDays;
  const attendanceRate = totalAttDays > 0 ? Math.round((presentDays / totalAttDays) * 100) : 100;

  // 2. Exams & Grades
  const examRows = [];
  let scorePctSum = 0;
  (state.exams || []).forEach((ex) => {
    if (!isAll && !String(ex.date || '').startsWith(monthFilter)) return;
    const rawScore = ex.scores?.[studentId];
    if (rawScore === undefined || rawScore === '' || rawScore === null) return;
    const score = Number(rawScore);
    const maxScore = Math.max(1, Number(ex.maxScore) || 100);
    const pct = Math.round((score / maxScore) * 100);
    scorePctSum += pct;
    const grade = pct >= 90 ? 'امتياز' : pct >= 80 ? 'جيد جداً' : pct >= 70 ? 'جيد' : pct >= 60 ? 'متوسط' : pct >= 50 ? 'مقبول' : 'يحتاج متابعة';
    examRows.push({ title: ex.title, type: ex.type || '', date: ex.date, score, maxScore, pct, grade });
  });
  examRows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const avgExamPct = examRows.length > 0 ? Math.round(scorePctSum / examRows.length) : null;

  // 3. Financial Status & Period Payments
  const totalFee = Number(s.totalFee) || 0;
  const paidAmount = Number(s.paidAmount) || 0;
  const remaining = Math.max(0, totalFee - paidAmount);
  const periodPayments = (state.payments || []).filter(
    (p) => p.studentId === studentId && (isAll || String(p.date || '').startsWith(monthFilter))
  );
  const periodPaidSum = periodPayments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  const instInfo = getStudentInstallmentInfo(s);

  return {
    student: s,
    cls,
    periodLabel: isAll ? 'السنة الدراسية كاملة' : `شهر ${monthFilter}`,
    monthFilter: isAll ? 'all' : monthFilter,
    presentDays,
    absentDays,
    excusedDays,
    totalAttDays,
    attendanceRate,
    lecturesCount: lectures.length,
    totalLectureMinutes,
    teachersSummary: Array.from(byTeacher.values()),
    examRows,
    avgExamPct,
    totalFee,
    paidAmount,
    remaining,
    periodPayments,
    periodPaidSum,
    instInfo
  };
}

function openStudentReportCardModal(studentId, monthFilter = '') {
  const curMonth = todayISO().slice(0, 7);
  const targetFilter = monthFilter || curMonth;
  const r = buildStudentReportCardData(studentId, targetFilter);
  if (!r) return;
  const s = r.student;
  const attBadgeCls = r.attendanceRate >= 85 ? 'badge-success' : r.attendanceRate >= 65 ? 'badge-warning' : 'badge-danger';

  openModal(
    `التقرير الشامل لولي الأمر — ${s.name}`,
    `
    <div class="finance-filter-bar no-print" style="margin-bottom:10px;">
      <div class="chip-row" style="margin:0; flex:1;">
        <button type="button" class="chip ${r.monthFilter === curMonth ? 'active' : ''}" onclick="openStudentReportCardModal('${s.id}', '${curMonth}')">هذا الشهر</button>
        <button type="button" class="chip ${r.monthFilter === 'all' ? 'active' : ''}" onclick="openStudentReportCardModal('${s.id}', 'all')">كل السنة</button>
      </div>
      <input type="month" class="input" style="max-width:172px;" value="${r.monthFilter === 'all' ? curMonth : r.monthFilter}" onchange="openStudentReportCardModal('${s.id}', this.value || 'all')" />
    </div>

    <div class="official-doc">
      <div class="doc-header">
        <div class="doc-brand">
          <div class="doc-logo">${getInstituteLogoHtml(26)}</div>
          <div>
            <div style="font-weight:800; font-size:0.96rem; color:var(--primary);">${escapeHTML(state.settings.instituteName)}</div>
            <div style="font-size:0.72rem; color:var(--text-muted);">تقرير متابعة الطالب • ${escapeHTML(r.periodLabel)}</div>
          </div>
        </div>
        <span class="doc-title-badge">تقرير ولي الأمر</span>
      </div>

      <div class="doc-grid" style="margin-bottom:10px;">
        <div class="doc-field"><div class="doc-field-label">اسم الطالب</div><div class="doc-field-val">${escapeHTML(s.name)}</div></div>
        <div class="doc-field"><div class="doc-field-label">الصف / الكروب</div><div class="doc-field-val">${escapeHTML(r.cls?.name || '-')}</div></div>
        <div class="doc-field"><div class="doc-field-label">السنة الدراسية</div><div class="doc-field-val">${escapeHTML(state.settings.academicYearName || '-')}</div></div>
        <div class="doc-field"><div class="doc-field-label">تاريخ التقرير</div><div class="doc-field-val">${todayISO()}</div></div>
      </div>

      <div style="font-size:0.78rem; font-weight:800; color:var(--primary); margin:8px 0 5px;">1. الحضور والالتزام والمحاضرات</div>
      <div class="report-kpi-grid">
        <div class="report-kpi"><div class="mini-stat-label">أيام الحضور</div><strong style="color:var(--success)">${r.presentDays}</strong></div>
        <div class="report-kpi"><div class="mini-stat-label">أيام الغياب</div><strong style="color:var(--danger)">${r.absentDays}</strong></div>
        <div class="report-kpi"><div class="mini-stat-label">نسبة الالتزام</div><span class="badge ${attBadgeCls}">${r.attendanceRate}%</span></div>
        <div class="report-kpi"><div class="mini-stat-label">المحاضرات / المدة</div><strong style="color:var(--primary)">${r.lecturesCount}${r.totalLectureMinutes > 0 ? ` (${formatMinutesText(r.totalLectureMinutes)})` : ''}</strong></div>
      </div>

      ${
        r.teachersSummary.length > 0
          ? `
            <div style="margin-top:6px; margin-bottom:8px;">
              ${r.teachersSummary.map((ts) => `<div class="item-meta" style="display:flex; justify-content:space-between; padding:2px 0;"><span>👨‍🏫 ${escapeHTML(ts.name)}${ts.subject ? ` (${escapeHTML(ts.subject)})` : ''}</span><strong>${ts.count} محاضرة${ts.minutes > 0 ? ` • ${formatMinutesText(ts.minutes)}` : ''}</strong></div>`).join('')}
            </div>
          `
          : ''
      }

      <div style="font-size:0.78rem; font-weight:800; color:var(--primary); margin:10px 0 5px;">2. الامتحانات والدرجات ${r.avgExamPct !== null ? `(المعدل: ${r.avgExamPct}%)` : ''}</div>
      ${
        r.examRows.length === 0
          ? '<div class="item-meta" style="text-align:center; padding:8px; border:1px dashed var(--border); border-radius:8px;">لا توجد امتحانات مسجّلة خلال هذه الفترة.</div>'
          : `
            <table class="report-table">
              <thead>
                <tr>
                  <th>الامتحان</th>
                  <th>التاريخ</th>
                  <th>الدرجة</th>
                  <th>التقدير</th>
                </tr>
              </thead>
              <tbody>
                ${r.examRows.map((ex) => `
                  <tr>
                    <td>${escapeHTML(ex.title)}</td>
                    <td>${escapeHTML(ex.date.slice(5))}</td>
                    <td><strong>${ex.score} / ${ex.maxScore}</strong></td>
                    <td>${escapeHTML(ex.grade)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `
      }

      <div style="font-size:0.78rem; font-weight:800; color:var(--primary); margin:10px 0 5px;">3. الموقف المالي والأقساط</div>
      <div class="doc-grid">
        <div class="doc-field"><div class="doc-field-label">القسط الكلي</div><div class="doc-field-val">${formatMoney(r.totalFee)}</div></div>
        <div class="doc-field"><div class="doc-field-label">إجمالي المدفوع</div><div class="doc-field-val" style="color:var(--success)">${formatMoney(r.paidAmount)}</div></div>
        <div class="doc-field"><div class="doc-field-label">المبلغ المتبقي</div><div class="doc-field-val" style="color:${r.remaining > 0 ? 'var(--danger)' : 'var(--success)'}">${r.remaining > 0 ? formatMoney(r.remaining) : 'خالص ✓'}</div></div>
        <div class="doc-field"><div class="doc-field-label">${r.monthFilter === 'all' ? 'القسط الشهري' : `المدفوع في ${r.monthFilter}`}</div><div class="doc-field-val">${r.monthFilter === 'all' ? formatMoney(r.instInfo.monthlyAmount) : formatMoney(r.periodPaidSum)}</div></div>
      </div>

      <div class="doc-signatures">
        <div>إدارة المعهد<div class="sig-line">الختم والتوقيع</div></div>
        <div>اطلاع ولي الأمر<div class="sig-line">التوقيع</div></div>
      </div>
    </div>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;" class="no-print">
      <button type="button" class="btn btn-primary" onclick="window.print()">طباعة / حفظ PDF</button>
      <button type="button" class="btn btn-whatsapp" onclick="sendStudentReportCardWhatsApp('${s.id}', '${escapeHTML(r.monthFilter)}')">إرسال التقرير واتساب</button>
    </div>
  `
  );
}

function sendStudentReportCardWhatsApp(studentId, monthFilter = '') {
  const r = buildStudentReportCardData(studentId, monthFilter || todayISO().slice(0, 7));
  if (!r) return;
  const s = r.student;
  const examsBlock = r.examRows.length > 0
    ? `\n📝 الامتحانات (المعدل ${r.avgExamPct}%):\n${r.examRows.map((ex, i) => `  ${i + 1}. ${ex.title}: ${ex.score}/${ex.maxScore} (${ex.grade})`).join('\n')}`
    : '\n📝 الامتحانات: لا توجد امتحانات مسجّلة في هذه الفترة';
  const lecBlock = r.teachersSummary.length > 0
    ? `\n⏱ المحاضرات (${r.lecturesCount}${r.totalLectureMinutes > 0 ? ` • المجموع: ${formatMinutesText(r.totalLectureMinutes)}` : ''}):\n${r.teachersSummary.map((ts) => `  - ${ts.name}: ${ts.count} محاضرة${ts.minutes > 0 ? ` (${formatMinutesText(ts.minutes)})` : ''}`).join('\n')}`
    : '';
  const msg = `تقرير متابعة الطالب - ${state.settings.instituteName}\nالفترة: ${r.periodLabel}\nالطالب: ${s.name}\nالصف: ${r.cls?.name || '-'}\n\n📅 الحضور والالتزام:\n- أيام الحضور: ${r.presentDays} | الغياب: ${r.absentDays} | الإجازة: ${r.excusedDays}\n- نسبة الالتزام: ${r.attendanceRate}%${lecBlock}${examsBlock}\n\n💰 الموقف المالي:\n- القسط الكلي: ${formatMoney(r.totalFee)}\n- المدفوع: ${formatMoney(r.paidAmount)}\n- المتبقي: ${r.remaining > 0 ? formatMoney(r.remaining) : 'مسدد بالكامل ✓'}\n\nمع تمنياتنا بالتوفيق والتفوق!`;
  openWhatsApp(s.guardianPhone, msg);
}

function openClassModal(classId = null) {
  const cls = classId ? state.classes.find((c) => c.id === classId) : null;
  const teacherOpts = state.teachers
    .map((t) => `<option value="${t.id}" ${cls?.teacherId === t.id ? 'selected' : ''}>${escapeHTML(t.name)} (${escapeHTML(t.subject)})</option>`)
    .join('');

  openModal(
    cls ? 'تعديل الصف / الكروب' : 'إنشاء صف / كروب جديد',
    `
    <form onsubmit="saveClassForm(event, '${classId || ''}')">
      <div class="form-group">
        <label class="form-label">اسم الصف / الكروب</label>
        <input required name="name" class="input" placeholder="مثال: كروب أ - السادس العلمي" value="${escapeHTML(cls?.name || '')}" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">المادة</label>
          <input required name="subject" class="input" placeholder="مثال: الرياضيات" value="${escapeHTML(cls?.subject || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">القسط الافتراضي (د.ع)</label>
          <input required type="number" min="0" name="defaultFee" class="input" value="${cls?.defaultFee ?? 500000}" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">الأستاذ المسؤول</label>
        <select name="teacherId" class="select">
          <option value="">-- اختر الأستاذ --</option>
          ${teacherOpts}
        </select>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">المواعيد</label>
          <input name="schedule" class="input" placeholder="السبت والاثنين 4:00 م" value="${escapeHTML(cls?.schedule || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">القاعة</label>
          <input name="room" class="input" placeholder="قاعة 1" value="${escapeHTML(cls?.room || '')}" />
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block">${cls ? 'حفظ التعديلات' : 'إنشاء الصف'}</button>
    </form>
  `
  );
}

function saveClassForm(e, classId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const data = {
    id: classId || uid('c'),
    name: fd.get('name').trim(),
    subject: fd.get('subject').trim(),
    defaultFee: Number(fd.get('defaultFee')) || 0,
    teacherId: fd.get('teacherId'),
    schedule: fd.get('schedule').trim(),
    room: fd.get('room').trim()
  };

  if (classId) {
    const idx = state.classes.findIndex((c) => c.id === classId);
    if (idx !== -1) state.classes[idx] = data;
    showToast('تم تحديث بيانات الصف', 'success');
  } else {
    state.classes.push(data);
    if (!selectedAttClassId) selectedAttClassId = data.id;
    showToast('تم إنشاء الصف بنجاح', 'success');
  }
  saveState();
  closeModal();
  renderCurrentView();
}

function deleteClass(classId) {
  if (!confirm('هل أنت متأكد من حذف هذا الصف؟')) return;
  state.classes = state.classes.filter((c) => c.id !== classId);
  saveState();
  showToast('تم حذف الصف');
  renderCurrentView();
}

function openStudentModal(studentId = null) {
  const st = studentId ? state.students.find((s) => s.id === studentId) : null;
  const defaultClass = st?.classId || state.classes[0]?.id || '';
  const defaultFee = st?.totalFee ?? state.classes.find((c) => c.id === defaultClass)?.defaultFee ?? 500000;
  const autoCode = `STD-${Math.floor(1000 + Math.random() * 9000)}`;
  const defStart = st?.enrollDate || state.settings.academicStartDate || todayISO();
  const defEnd = st?.enrollEndDate || state.settings.academicEndDate || addMonthsISO(defStart, 10);
  const defMonths = st?.installmentsCount || state.settings.academicMonths || monthsBetweenISO(defStart, defEnd);

  const classOpts = state.classes
    .map((c) => `<option value="${c.id}" data-fee="${c.defaultFee}" ${defaultClass === c.id ? 'selected' : ''}>${escapeHTML(c.name)}</option>`)
    .join('');

  openModal(
    st ? 'تعديل استمارة الطالب' : 'استمارة تسجيل طالب جديد',
    `
    <form onsubmit="saveStudentForm(event, '${studentId || ''}')">
      <div class="form-group">
        <label class="form-label">اسم الطالب الثلاثي</label>
        <input required name="name" class="input" placeholder="مثال: علي حسن كاظم" value="${escapeHTML(st?.name || '')}" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">الصف / الكروب</label>
          <select required name="classId" class="select" onchange="if(!'${studentId || ''}'){ const opt=this.options[this.selectedIndex]; if(opt.dataset.fee) this.form.totalFee.value=opt.dataset.fee; }">
            ${classOpts || '<option value="">يرجى إنشاء صف أولاً</option>'}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">كود باركود الطالب</label>
          <input required name="barcode" class="input" value="${escapeHTML(st?.barcode || autoCode)}" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">اسم ولي الأمر</label>
          <input name="guardianName" class="input" placeholder="مثال: حسن كاظم" value="${escapeHTML(st?.guardianName || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">هاتف ولي الأمر (واتساب)</label>
          <input required type="tel" name="guardianPhone" class="input" placeholder="0770xxxxxxx" value="${escapeHTML(st?.guardianPhone || '')}" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">المدرسة</label>
          <input name="school" class="input" placeholder="اسم المدرسة" value="${escapeHTML(st?.school || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">عنوان السكن</label>
          <input name="address" class="input" placeholder="المنطقة / الحي" value="${escapeHTML(st?.address || '')}" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">تاريخ بدء التسجيل</label>
          <input type="date" name="enrollDate" class="input" value="${escapeHTML(defStart)}" />
        </div>
        <div class="form-group">
          <label class="form-label">انتهاء السنة الدراسية</label>
          <input type="date" name="enrollEndDate" class="input" value="${escapeHTML(defEnd)}" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">القسط الكلي (د.ع)</label>
          <input required type="number" min="0" name="totalFee" class="input" value="${defaultFee}" />
        </div>
        <div class="form-group">
          <label class="form-label">الواصل / المدفوع (د.ع)</label>
          <input required type="number" min="0" name="paidAmount" class="input" value="${st?.paidAmount ?? 0}" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">عدد الأقساط (الأشهر)</label>
          <input required type="number" min="1" max="24" name="installmentsCount" class="input" value="${defMonths}" />
        </div>
        <div class="form-group">
          <label class="form-label">موعد استحقاق أول قسط</label>
          <input type="date" name="firstDueDate" class="input" value="${escapeHTML(st?.firstDueDate || defStart)}" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">ملاحظات</label>
        <input name="notes" class="input" placeholder="اختياري..." value="${escapeHTML(st?.notes || '')}" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">${st ? 'حفظ التعديلات' : 'حفظ وفتح استمارة الطالب'}</button>
    </form>
  `
  );
}

function saveStudentForm(e, studentId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const existing = studentId ? state.students.find((s) => s.id === studentId) : null;
  const data = {
    ...(existing || {}),
    id: studentId || uid('s'),
    name: fd.get('name').trim(),
    classId: fd.get('classId'),
    barcode: fd.get('barcode').trim(),
    guardianName: fd.get('guardianName').trim(),
    guardianPhone: fd.get('guardianPhone').trim(),
    school: fd.get('school').trim(),
    address: fd.get('address').trim(),
    enrollDate: fd.get('enrollDate'),
    enrollEndDate: fd.get('enrollEndDate'),
    totalFee: Number(fd.get('totalFee')) || 0,
    paidAmount: Number(fd.get('paidAmount')) || 0,
    installmentsCount: Math.max(1, Number(fd.get('installmentsCount')) || state.settings.academicMonths || 10),
    firstDueDate: fd.get('firstDueDate') || fd.get('enrollDate'),
    notes: fd.get('notes').trim()
  };

  if (studentId) {
    const idx = state.students.findIndex((s) => s.id === studentId);
    if (idx !== -1) state.students[idx] = data;
    showToast('تم تحديث بيانات الطالب', 'success');
    saveState();
    closeModal();
    renderCurrentView();
  } else {
    state.students.push(data);
    if (data.paidAmount > 0) {
      state.payments.unshift({
        id: uid('p'),
        receiptNo: String(1001 + state.payments.length),
        studentId: data.id,
        amount: data.paidAmount,
        date: todayISO(),
        time: new Date().toTimeString().slice(0, 5),
        paymentMethod: 'نقدي',
        note: 'دفعة عند التسجيل'
      });
    }
    saveState();
    showToast('تم تسجيل الطالب بنجاح', 'success');
    renderCurrentView();
    openStudentRegistrationForm(data.id);
  }
}

function openStudentRegistrationForm(studentId) {
  const s = state.students.find((x) => x.id === studentId);
  if (!s) return;
  const cls = state.classes.find((c) => c.id === s.classId);
  const teacher = state.teachers.find((t) => t.id === cls?.teacherId);
  const inst = getStudentInstallmentInfo(s);
  const qrPayload = buildDeepLinkUrl('student_checkin', s.barcode || s.id);
  const qrHtml = createQrSvgHtml(qrPayload);

  openModal(
    'استمارة تسجيل طالب',
    `
    <div class="official-doc">
      <div class="doc-header">
        <div class="doc-brand">
          <div class="doc-logo">${getInstituteLogoHtml(26)}</div>
          <div>
            <div style="font-weight:800; font-size:0.98rem; color:var(--primary);">${escapeHTML(state.settings.instituteName)}</div>
            <div style="font-size:0.72rem; color:var(--text-muted);">السنة الدراسية: ${escapeHTML(state.settings.academicYearName || '')}</div>
          </div>
        </div>
        <span class="doc-title-badge">استمارة تسجيل طالب</span>
      </div>
      <div class="doc-grid">
        <div class="doc-field full"><div class="doc-field-label">اسم الطالب الثلاثي</div><div class="doc-field-val">${escapeHTML(s.name)}</div></div>
        <div class="doc-field"><div class="doc-field-label">الصف / الكروب</div><div class="doc-field-val">${escapeHTML(cls?.name || '-')}</div></div>
        <div class="doc-field"><div class="doc-field-label">الأستاذ / المادة</div><div class="doc-field-val">${escapeHTML(teacher?.name || cls?.subject || '-')}</div></div>
        <div class="doc-field"><div class="doc-field-label">اسم ولي الأمر</div><div class="doc-field-val">${escapeHTML(s.guardianName || '-')}</div></div>
        <div class="doc-field"><div class="doc-field-label">هاتف ولي الأمر</div><div class="doc-field-val">${escapeHTML(s.guardianPhone)}</div></div>
        <div class="doc-field"><div class="doc-field-label">المدرسة</div><div class="doc-field-val">${escapeHTML(s.school || '-')}</div></div>
        <div class="doc-field"><div class="doc-field-label">العنوان</div><div class="doc-field-val">${escapeHTML(s.address || '-')}</div></div>
        <div class="doc-field"><div class="doc-field-label">تاريخ بدء التسجيل</div><div class="doc-field-val">${escapeHTML(s.enrollDate || state.settings.academicStartDate)}</div></div>
        <div class="doc-field"><div class="doc-field-label">نهاية السنة / الدورة</div><div class="doc-field-val">${escapeHTML(s.enrollEndDate || state.settings.academicEndDate)}</div></div>
        <div class="doc-field"><div class="doc-field-label">القسط الكلي</div><div class="doc-field-val">${formatMoney(s.totalFee)}</div></div>
        <div class="doc-field"><div class="doc-field-label">الواصل / المتبقي</div><div class="doc-field-val">${formatMoney(s.paidAmount)} / ${formatMoney(inst.remaining)}</div></div>
        <div class="doc-field"><div class="doc-field-label">عدد الأقساط الشهرية</div><div class="doc-field-val">${inst.months} شهر × ${formatMoney(inst.monthlyAmount)}</div></div>
        <div class="doc-field"><div class="doc-field-label">أول موعد قسط</div><div class="doc-field-val">${escapeHTML(s.firstDueDate || s.enrollDate || '-')}</div></div>
        ${s.notes ? `<div class="doc-field full"><div class="doc-field-label">ملاحظات</div><div class="doc-field-val">${escapeHTML(s.notes)}</div></div>` : ''}
      </div>
      <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; border:1px dashed var(--border); border-radius:10px; padding:8px 12px; margin-top:8px;">
        <div style="font-size:0.74rem; color:var(--text-muted);">
          <div>كود الطالب للدوام اليومي: <strong style="color:#0f172a; font-family:monospace;">${escapeHTML(s.barcode || '-')}</strong></div>
          <div>أوقات الدوام: ${formatTime12h(state.settings.shiftStart)} – ${formatTime12h(state.settings.shiftEnd)}</div>
        </div>
        <div style="width:74px; flex-shrink:0;" class="qr-mini">${qrHtml}</div>
      </div>
      <div class="doc-signatures">
        <div>توقيع ولي الأمر<div class="sig-line">الاسم والتوقيع</div></div>
        <div>إدارة المعهد<div class="sig-line">الختم والتوقيع</div></div>
      </div>
    </div>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;" class="no-print">
      <button class="btn btn-primary" onclick="window.print()">طباعة الاستمارة</button>
      <button class="btn btn-whatsapp" onclick="sendFeeWhatsApp('${s.id}')">إرسال ملخص واتساب</button>
    </div>
  `
  );
}

function openStudentQrCard(studentId) {
  const s = state.students.find((x) => x.id === studentId);
  if (!s) return;
  const cls = state.classes.find((c) => c.id === s.classId);
  const qrPayload = buildDeepLinkUrl('student_checkin', s.barcode || s.id);
  const qrHtml = createQrSvgHtml(qrPayload);

  openModal(
    'بطاقة باركود الطالب',
    `
    <div class="id-card-preview">
      <div class="id-card-banner">
        <div class="id-card-logo">${getInstituteLogoHtml(22)}</div>
        <div style="text-align:right;">
          <div style="font-weight:800; font-size:0.9rem;">${escapeHTML(state.settings.instituteName)}</div>
          <div style="font-size:0.7rem; opacity:0.9;">بطاقة طالب • ${escapeHTML(state.settings.academicYearName || '')}</div>
        </div>
      </div>
      <div class="id-card-body">
        <h3 style="margin:6px 0 2px; font-size:1.1rem;">${escapeHTML(s.name)}</h3>
        <div style="font-size:0.84rem; color:var(--primary); font-weight:700;">${escapeHTML(cls?.name || '-')}</div>
        <div class="id-card-shift">الدوام: ${formatTime12h(state.settings.shiftStart)} - ${formatTime12h(state.settings.shiftEnd)}</div>
        <div class="qr-box">${qrHtml}</div>
        <div style="font-family:monospace; font-weight:800; font-size:0.92rem;">${escapeHTML(s.barcode || s.id)}</div>
      </div>
    </div>
    <button class="btn btn-primary btn-block no-print" onclick="window.print()">طباعة بطاقة الطالب</button>
  `
  );
}

function deleteStudent(studentId) {
  if (!confirm('هل أنت متأكد من حذف هذا الطالب؟')) return;
  state.students = state.students.filter((s) => s.id !== studentId);
  saveState();
  showToast('تم حذف الطالب');
  renderCurrentView();
}

function openPaymentModal(studentId) {
  const s = state.students.find((st) => st.id === studentId);
  if (!s) return;
  const inst = getStudentInstallmentInfo(s);
  const rem = inst.remaining;
  const suggest = rem > 0 ? Math.min(rem, inst.monthlyAmount || rem) : 0;

  openModal(
    `وصل استلام وقبض: ${s.name}`,
    `
    <div class="card" style="background:var(--surface-muted)">
      <div class="item-meta">القسط الكلي: <strong>${formatMoney(s.totalFee)}</strong> • المدفوع: ${formatMoney(s.paidAmount)} • المتبقي: <strong style="color:var(--danger)">${formatMoney(rem)}</strong></div>
      <div class="item-meta" style="margin-top:4px;">القسط الشهري: <strong>${formatMoney(inst.monthlyAmount)}</strong> (${inst.months} شهر) ${inst.nextDueDate ? `• موعد القسط #${inst.nextInstallmentNo}: <strong>${inst.nextDueDate}</strong>` : ''}</div>
    </div>
    <form onsubmit="savePaymentForm(event, '${s.id}')">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">مبلغ الدفعة (د.ع)</label>
          <input required type="number" min="1" name="amount" class="input" value="${suggest}" />
        </div>
        <div class="form-group">
          <label class="form-label">طريقة الدفع</label>
          <select name="paymentMethod" class="select">
            <option value="نقدي">نقدي</option>
            <option value="زين كاش">زين كاش</option>
            <option value="تحويل مصرفي">تحويل مصرفي</option>
            <option value="أخرى">أخرى</option>
          </select>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">البيان / ملاحظة الوصل</label>
        <input name="note" class="input" value="${inst.nextInstallmentNo ? `القسط رقم ${inst.nextInstallmentNo}` : 'دفعة قسط دراسي'}" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">تأكيد القبض وإصدار الوصل</button>
    </form>
  `
  );
}

function savePaymentForm(e, studentId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const amount = Number(fd.get('amount')) || 0;
  const note = fd.get('note').trim() || 'دفعة قسط';
  const s = state.students.find((st) => st.id === studentId);
  if (!s || amount <= 0) return;

  s.paidAmount = (Number(s.paidAmount) || 0) + amount;
  const payment = {
    id: uid('p'),
    receiptNo: String(1001 + state.payments.length),
    studentId: s.id,
    amount,
    date: todayISO(),
    time: new Date().toTimeString().slice(0, 5),
    paymentMethod: fd.get('paymentMethod') || 'نقدي',
    note
  };
  state.payments.unshift(payment);
  saveState();
  showToast(`تم استلام ${formatMoney(amount)} وإصدار وصل القبض`, 'success');
  renderCurrentView();
  openReceiptModal(payment.id);
}

function openReceiptModal(paymentId) {
  const p = state.payments.find((x) => x.id === paymentId);
  if (!p) return;
  const s = state.students.find((st) => st.id === p.studentId);
  const cls = state.classes.find((c) => c.id === s?.classId);
  const rem = s ? Math.max(0, (Number(s.totalFee) || 0) - (Number(s.paidAmount) || 0)) : 0;

  openModal(
    'وصل استلام وقبض رسمي',
    `
    <div class="official-doc">
      <div class="doc-header">
        <div class="doc-brand">
          <div class="doc-logo">${getInstituteLogoHtml(26)}</div>
          <div>
            <div style="font-weight:800; font-size:0.98rem; color:var(--primary);">${escapeHTML(state.settings.instituteName)}</div>
            <div style="font-size:0.72rem; color:var(--text-muted);">رقم الوصل: #${escapeHTML(p.receiptNo || p.id.slice(-4))} • ${escapeHTML(p.date)} ${p.time ? `(${formatTime12h(p.time)})` : ''}</div>
          </div>
        </div>
        <span class="doc-title-badge">وصل استلام / قبض</span>
      </div>
      <div class="doc-amount-box">
        <span style="font-size:0.84rem; font-weight:700;">المبلغ المستلم</span>
        <strong style="font-size:1.25rem; color:var(--success);">${formatMoney(p.amount)}</strong>
      </div>
      <div class="doc-grid">
        <div class="doc-field full"><div class="doc-field-label">استلمنا من السيد / الطالب</div><div class="doc-field-val">${escapeHTML(s?.name || '-')}</div></div>
        <div class="doc-field"><div class="doc-field-label">الصف / الكروب</div><div class="doc-field-val">${escapeHTML(cls?.name || '-')}</div></div>
        <div class="doc-field"><div class="doc-field-label">طريقة الدفع</div><div class="doc-field-val">${escapeHTML(p.paymentMethod || 'نقدي')}</div></div>
        <div class="doc-field"><div class="doc-field-label">المتبقي بذمة الطالب</div><div class="doc-field-val" style="color:${rem > 0 ? 'var(--danger)' : 'var(--success)'}">${formatMoney(rem)}</div></div>
        <div class="doc-field"><div class="doc-field-label">وذلك عن</div><div class="doc-field-val">${escapeHTML(p.note || 'دفعة قسط دراسي')}</div></div>
      </div>
      <div class="doc-signatures">
        <div>توقيع المستلم (المعهد)<div class="sig-line">الختم والتوقيع</div></div>
        <div>توقيع الدافع / ولي الأمر<div class="sig-line">الاسم والتوقيع</div></div>
      </div>
    </div>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;" class="no-print">
      <button class="btn btn-primary" onclick="window.print()">طباعة الوصل</button>
      <button class="btn btn-whatsapp" onclick="sendReceiptWhatsApp('${p.id}')">إرسال واتساب</button>
    </div>
  `
  );
}

function sendReceiptWhatsApp(paymentId) {
  const p = state.payments.find((x) => x.id === paymentId);
  const s = state.students.find((st) => st.id === p?.studentId);
  const cls = state.classes.find((c) => c.id === s?.classId);
  if (!p || !s) return;
  const rem = Math.max(0, (Number(s.totalFee) || 0) - (Number(s.paidAmount) || 0));
  const msg = `وصل استلام وقبض رسمي - ${state.settings.instituteName}\nرقم الوصل: #${p.receiptNo || p.id.slice(-4)}\nالطالب: ${s.name}\nالصف: ${cls?.name || ''}\nالمبلغ المستلم: ${formatMoney(p.amount)}\nطريقة الدفع: ${p.paymentMethod || 'نقدي'}\nالمتبقي: ${formatMoney(rem)}\nالبيان: ${p.note || ''}\nالتاريخ: ${p.date}\nشكراً لكم.`;
  openWhatsApp(s.guardianPhone, msg);
}

function sendFeeWhatsApp(studentId) {
  const s = state.students.find((st) => st.id === studentId);
  if (!s) return;
  const cls = state.classes.find((c) => c.id === s.classId);
  const inst = getStudentInstallmentInfo(s);
  const dueLine = inst.nextDueDate ? `\n- القسط الشهري (${inst.months} شهر): ${formatMoney(inst.monthlyAmount)}\n- موعد القسط #${inst.nextInstallmentNo}: ${inst.nextDueDate}` : '';
  const msg = `السلام عليكم ولي أمر الطالب (${s.name}) المحترم.\nنود تذكيركم من ${state.settings.instituteName} بخصوص قسط مادة (${cls?.name || ''}):\n- القسط الكلي: ${formatMoney(s.totalFee)}\n- المدفوع: ${formatMoney(s.paidAmount)}\n- المتبقي: ${formatMoney(inst.remaining)}${dueLine}\nشكراً لتعاونكم.`;
  openWhatsApp(s.guardianPhone, msg);
}

/* ==========================================================================
   3. ATTENDANCE & GRADES VIEW
   ========================================================================== */
function renderAttendanceView() {
  const el = document.getElementById('view-attendance');
  el.innerHTML = `
    <div class="segmented">
      <button class="seg-btn ${attSubTab === 'attendance' ? 'active' : ''}" onclick="attSubTab='attendance'; renderAttendanceView()">الحضور والغياب</button>
      <button class="seg-btn ${attSubTab === 'exams' ? 'active' : ''}" onclick="attSubTab='exams'; renderAttendanceView()">الدرجات والامتحانات (${state.exams.length})</button>
    </div>
    <div id="att-sub-content"></div>
  `;

  if (attSubTab === 'attendance') renderAttendanceDaily();
  else renderExamsList();
}

function getStudentAttTime(dateStr, classId, studentId) {
  const key = `${dateStr}::${classId}`;
  return state.attendanceTimes?.[key]?.[studentId] || { checkIn: null, checkOut: null };
}

function setStudentAttTime(studentId, field, value = null) {
  const key = `${selectedAttDate}::${selectedAttClassId}`;
  if (!state.attendance[key]) state.attendance[key] = {};
  if (!state.attendanceTimes[key]) state.attendanceTimes[key] = {};
  if (!state.attendanceTimes[key][studentId]) state.attendanceTimes[key][studentId] = { checkIn: null, checkOut: null };
  const tVal = value !== null ? value : new Date().toTimeString().slice(0, 5);
  state.attendanceTimes[key][studentId][field] = tVal || null;
  if (field === 'checkIn' && tVal) {
    state.attendance[key][studentId] = 'present';
  }
  saveState();
  renderAttendanceDaily();
  if (value === null) {
    const s = state.students.find((x) => x.id === studentId);
    const label = field === 'checkIn' ? 'دخول' : 'خروج';
    showToast(`تم تسجيل ${label} ${s?.name || ''} الساعة ${formatTime12h(tVal)}`, 'success');
  }
}

function processStudentBarcode(code) {
  const clean = String(code || '').trim().toLowerCase();
  const s = state.students.find((x) => String(x.barcode || '').toLowerCase() === clean);
  if (!s) {
    showToast(`باركود الطالب غير معروف: ${code}`, 'error');
    return false;
  }
  const today = todayISO();
  const nowTime = new Date().toTimeString().slice(0, 5);
  const key = `${today}::${s.classId}`;
  if (!state.attendance[key]) state.attendance[key] = {};
  if (!state.attendanceTimes[key]) state.attendanceTimes[key] = {};
  const rec = state.attendanceTimes[key][s.id] || { checkIn: null, checkOut: null };

  let action = 'checkIn';
  if (rec.checkIn && !rec.checkOut) {
    rec.checkOut = nowTime;
    action = 'checkOut';
  } else {
    rec.checkIn = nowTime;
    rec.checkOut = null;
    action = 'checkIn';
  }
  state.attendance[key][s.id] = 'present';
  state.attendanceTimes[key][s.id] = rec;
  saveState();
  selectedAttDate = today;
  selectedAttClassId = s.classId;
  renderCurrentView();

  const dur = rec.checkOut ? calcDurationText(rec.checkIn, rec.checkOut) : 'متواجد بالمعهد';
  pushNotification(action === 'checkOut' ? `خروج طالب: ${s.name}` : `دخول طالب: ${s.name}`, `الساعة ${formatTime12h(nowTime)} • ${dur}`, action === 'checkOut' ? 'out' : 'in');
  if (typeof publishCloudCheckinEvent === 'function') publishCloudCheckinEvent('student', action === 'checkOut' ? 'out' : 'in', s, { date: today, time: nowTime });
  showToast(
    action === 'checkOut'
      ? `تم تسجيل خروج الطالب ${s.name} الساعة ${formatTime12h(nowTime)}`
      : `تم تسجيل دخول الطالب ${s.name} الساعة ${formatTime12h(nowTime)}`,
    'success'
  );

  openModal(
    action === 'checkOut' ? 'تم تسجيل خروج الطالب' : 'تم تسجيل دخول الطالب',
    `
    <div class="official-doc" style="text-align:center;">
      <div style="font-size:0.82rem; color:var(--text-muted);">${escapeHTML(state.settings.instituteName)}</div>
      <h3 style="margin:6px 0;">${escapeHTML(s.name)}</h3>
      <div class="doc-grid">
        <div class="doc-field"><div class="doc-field-label">الدخول</div><div class="doc-field-val" style="color:var(--success)">${formatTime12h(rec.checkIn)}</div></div>
        <div class="doc-field"><div class="doc-field-label">الخروج</div><div class="doc-field-val" style="color:var(--danger)">${formatTime12h(rec.checkOut)}</div></div>
        <div class="doc-field full"><div class="doc-field-label">مدة التواجد بالمعهد</div><div class="doc-field-val">${dur}</div></div>
      </div>
    </div>
    <div style="display:flex; flex-direction:column; gap:8px;">
      <button class="btn btn-whatsapp btn-block" onclick="sendStudentTimeWhatsApp('${s.id}', '${today}', '${s.classId}')">إرسال تنبيه وقت الدوام لولي الأمر (واتساب)</button>
      ${state.settings.adminPhone ? `<button class="btn btn-secondary btn-block" onclick="sendStudentTimeWhatsApp('${s.id}', '${today}', '${s.classId}', true)">إرسال تنبيه لإدارة المعهد</button>` : ''}
    </div>
    `
  );
  return true;
}

function sendStudentTimeWhatsApp(studentId, dateStr = selectedAttDate, classId = selectedAttClassId, toAdmin = false) {
  const s = state.students.find((x) => x.id === studentId);
  if (!s) return;
  const cls = state.classes.find((c) => c.id === classId);
  const rec = getStudentAttTime(dateStr, classId, studentId);
  const targetPhone = toAdmin ? state.settings.adminPhone : s.guardianPhone;
  if (!targetPhone) {
    showToast(toAdmin ? 'يرجى إضافة رقم إدارة المعهد في الإعدادات' : 'رقم ولي الأمر غير مسجل', 'error');
    return;
  }
  const dur = rec.checkIn && rec.checkOut ? calcDurationText(rec.checkIn, rec.checkOut) : 'متواجد بالمعهد';
  const teacherIds = getEffectiveTakenByTeacherIds(dateStr, classId, studentId);
  const lecParts = teacherIds.map((tid) => {
    const t = state.teachers.find((x) => x.id === tid);
    if (!t) return '';
    const dRec = getLectureDurationRec(dateStr, classId, studentId, tid);
    const dTxt = dRec?.minutes > 0 ? ` (${formatMinutesText(dRec.minutes)})` : '';
    return `${t.name}${dTxt}`;
  }).filter(Boolean);
  const totalLecMins = getStudentDailyLectureTotalMinutes(dateStr, classId, studentId);
  const lecBlock = lecParts.length
    ? `\n- المحاضرات والمدة: ${lecParts.join('، ')}${totalLecMins > 0 ? `\n- إجمالي وقت المحاضرات: ${formatMinutesText(totalLecMins)}` : ''}`
    : '';
  const greeting = toAdmin
    ? `تنبيه دوام طالب لإدارة ${state.settings.instituteName}:`
    : `السلام عليكم ولي أمر الطالب (${s.name}) المحترم.\nتنبيه دوام من ${state.settings.instituteName}:`;
  const msg = `${greeting}\n- الطالب: ${s.name}\n- الصف: ${cls?.name || ''}\n- التاريخ: ${dateStr}\n- وقت الدخول: ${formatTime12h(rec.checkIn)}\n- وقت الخروج: ${formatTime12h(rec.checkOut)}\n- مدة التواجد: ${dur}${lecBlock}\nمع التحية.`;
  openWhatsApp(targetPhone, msg);
}

function sendAdminDailyAttendanceAlert() {
  const phone = state.settings.adminPhone;
  if (!phone) {
    showToast('يرجى إدخال رقم واتساب إدارة المعهد في الإعدادات أولاً', 'error');
    openSettingsModal();
    return;
  }
  const cls = state.classes.find((c) => c.id === selectedAttClassId);
  const students = state.students.filter((s) => s.classId === selectedAttClassId);
  const key = `${selectedAttDate}::${selectedAttClassId}`;
  const dayRec = state.attendance[key] || {};
  const lines = students.map((s, i) => {
    const st = dayRec[s.id];
    const tRec = getStudentAttTime(selectedAttDate, selectedAttClassId, s.id);
    const stTxt = st === 'present' ? 'حاضر' : st === 'absent' ? 'غائب' : st === 'excused' ? 'مجاز' : 'غير مسجل';
    const totMins = getStudentDailyLectureTotalMinutes(selectedAttDate, selectedAttClassId, s.id);
    const lecTxt = st === 'present' && totMins > 0 ? ` • مدة المحاضرة: ${formatMinutesText(totMins)}` : '';
    const tm = st === 'present' ? ` | دخول: ${formatTime12h(tRec.checkIn)} • خروج: ${formatTime12h(tRec.checkOut)}${lecTxt}` : '';
    return `${i + 1}. ${s.name}: ${stTxt}${tm}`;
  });
  const msg = `تقرير دوام الطلاب اليومي - ${state.settings.instituteName}\nالصف: ${cls?.name || ''}\nالتاريخ: ${selectedAttDate}\n\n${lines.join('\n')}`;
  openWhatsApp(phone, msg);
}

function renderAttendanceDaily() {
  const container = document.getElementById('att-sub-content');
  if (!selectedAttClassId && state.classes.length) selectedAttClassId = state.classes[0].id;

  const classOpts = state.classes
    .map((c) => `<option value="${c.id}" ${selectedAttClassId === c.id ? 'selected' : ''}>${escapeHTML(c.name)}</option>`)
    .join('');

  const students = state.students.filter((s) => s.classId === selectedAttClassId);
  const key = `${selectedAttDate}::${selectedAttClassId}`;
  const dayRecord = state.attendance[key] || {};
  const absentStudents = students.filter((s) => dayRecord[s.id] === 'absent');
  const presentStudents = students.filter((s) => dayRecord[s.id] === 'present');

  container.innerHTML = `
    <div class="toolbar">
      <select class="select" onchange="selectedAttClassId=this.value; renderAttendanceDaily()">
        ${classOpts || '<option value="">لا توجد صفوف</option>'}
      </select>
      <input type="date" class="input" style="max-width:155px" value="${selectedAttDate}" onchange="selectedAttDate=this.value; renderAttendanceDaily()" />
    </div>

    ${
      students.length === 0
        ? '<div class="empty-state">لا يوجد طلاب في هذا الصف بعد.</div>'
        : `
          <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:6px; margin-bottom:10px;">
            <span class="item-meta">الطلاب: ${students.length} • حضور: ${presentStudents.length} • غياب: ${absentStudents.length}</span>
            <div style="display:flex; gap:6px;">
              <button class="btn btn-sm btn-secondary" onclick="markAllPresent()">تحضير الكل</button>
              <button class="btn btn-sm btn-whatsapp" onclick="sendAdminDailyAttendanceAlert()">تنبيه الإدارة</button>
            </div>
          </div>
          ${students
            .map((s) => {
              const st = dayRecord[s.id] || '';
              const tRec = getStudentAttTime(selectedAttDate, selectedAttClassId, s.id);
              return `
                <div class="att-card">
                  <div class="att-card-top">
                    <div style="min-width:0">
                      <div class="item-title" style="font-size:0.9rem">${escapeHTML(s.name)}</div>
                      <div class="item-meta">${escapeHTML(s.guardianPhone)}</div>
                    </div>
                    <div style="display:flex; align-items:center; gap:6px;">
                      <div class="att-controls">
                        <button class="att-btn present ${st === 'present' ? 'active' : ''}" onclick="setStudentAtt('${s.id}', 'present')">حاضر</button>
                        <button class="att-btn absent ${st === 'absent' ? 'active' : ''}" onclick="setStudentAtt('${s.id}', 'absent')">غائب</button>
                        <button class="att-btn excused ${st === 'excused' ? 'active' : ''}" onclick="setStudentAtt('${s.id}', 'excused')">مجاز</button>
                      </div>
                      ${
                        st === 'absent'
                          ? `<button class="btn btn-sm btn-whatsapp" title="تبليغ ولي الأمر" onclick="sendAbsenceWhatsApp('${s.id}')">غياب</button>`
                          : ''
                      }
                    </div>
                  </div>
                  ${renderTakenByMultiHtml(s.id, selectedAttDate, selectedAttClassId, 'المدرسون (من أخذ الطالب):')}
                  <div class="att-times-bar">
                    <span class="time-chip in">دخول: ${formatTime12h(tRec.checkIn)}</span>
                    <span class="time-chip out">خروج: ${formatTime12h(tRec.checkOut)}</span>
                    <button class="btn btn-sm btn-secondary" style="padding:4px 8px; font-size:0.72rem;" onclick="setStudentAttTime('${s.id}', 'checkIn')">دخول الآن</button>
                    <button class="btn btn-sm btn-amber" style="padding:4px 8px; font-size:0.72rem;" onclick="setStudentAttTime('${s.id}', 'checkOut')">خروج الآن</button>
                    <button class="btn btn-sm btn-secondary" style="padding:4px 8px; font-size:0.72rem;" onclick="openStudentLecturesHistoryModal('${s.id}')">⏱ السجل</button>
                    <button class="btn btn-sm btn-secondary" style="padding:4px 8px; font-size:0.72rem;" onclick="openStudentReportCardModal('${s.id}')">📄 تقرير</button>
                    <button class="btn btn-sm btn-whatsapp" style="padding:4px 8px; font-size:0.72rem;" onclick="sendStudentTimeWhatsApp('${s.id}')">واتساب الوقت</button>
                  </div>
                </div>
              `;
            })
            .join('')}
        `
    }
  `;
}

function setStudentAtt(studentId, status) {
  const key = `${selectedAttDate}::${selectedAttClassId}`;
  if (!state.attendance[key]) state.attendance[key] = {};
  state.attendance[key][studentId] = status;
  if (status === 'present') {
    if (!state.attendanceTimes[key]) state.attendanceTimes[key] = {};
    if (!state.attendanceTimes[key][studentId]?.checkIn) {
      state.attendanceTimes[key][studentId] = { checkIn: new Date().toTimeString().slice(0, 5), checkOut: null };
    }
  }
  saveState();
  renderAttendanceDaily();
}

function markAllPresent() {
  const key = `${selectedAttDate}::${selectedAttClassId}`;
  if (!state.attendance[key]) state.attendance[key] = {};
  if (!state.attendanceTimes[key]) state.attendanceTimes[key] = {};
  const nowTime = new Date().toTimeString().slice(0, 5);
  state.students
    .filter((s) => s.classId === selectedAttClassId)
    .forEach((s) => {
      state.attendance[key][s.id] = 'present';
      if (!state.attendanceTimes[key][s.id]?.checkIn) {
        state.attendanceTimes[key][s.id] = { checkIn: nowTime, checkOut: null };
      }
    });
  saveState();
  showToast('تم تحضير جميع طلاب الصف مع وقت الدخول', 'success');
  renderAttendanceDaily();
}

function sendAbsenceWhatsApp(studentId) {
  const s = state.students.find((st) => st.id === studentId);
  const cls = state.classes.find((c) => c.id === s?.classId);
  if (!s) return;
  const msg = `السلام عليكم ولي أمر الطالب (${s.name}) المحترم.\nنود إبلاغكم من ${state.settings.instituteName} بأن الطالب تغيب اليوم (${selectedAttDate}) عن محاضرة (${cls?.name || ''}).\nيرجى المتابعة ولكم جزيل الشكر.`;
  openWhatsApp(s.guardianPhone, msg);
}

function renderExamsList() {
  const container = document.getElementById('att-sub-content');
  const header = `
    <div class="section-header">
      <h2 class="section-title">الامتحانات والدرجات</h2>
      <button class="btn btn-sm btn-primary" onclick="openExamModal()">+ امتحان جديد</button>
    </div>
  `;

  if (state.exams.length === 0) {
    container.innerHTML = header + '<div class="empty-state">لا توجد امتحانات مسجلة بعد.</div>';
    return;
  }

  const list = state.exams
    .map((ex) => {
      const cls = state.classes.find((c) => c.id === ex.classId);
      const scores = Object.values(ex.scores || {}).map(Number);
      const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
      return `
        <div class="item-card">
          <div class="item-top">
            <div>
              <h3 class="item-title">${escapeHTML(ex.title)}</h3>
              <div class="item-meta">${escapeHTML(cls?.name || '')} • ${escapeHTML(ex.type)} • ${ex.date}</div>
            </div>
            <span class="badge badge-teal">من ${ex.maxScore}</span>
          </div>
          <div class="item-stats" style="grid-template-columns: repeat(2, 1fr);">
            <div>
              <div class="mini-stat-label">عدد الممتحنين</div>
              <div class="mini-stat-val">${scores.length}</div>
            </div>
            <div>
              <div class="mini-stat-label">معدل الدرجات</div>
              <div class="mini-stat-val">${avg} / ${ex.maxScore}</div>
            </div>
          </div>
          <div class="item-actions">
            <button class="btn btn-sm btn-primary" onclick="openExamScoresModal('${ex.id}')">رصد الدرجات وإرسالها</button>
            <button class="btn btn-sm btn-danger" onclick="deleteExam('${ex.id}')">حذف</button>
          </div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = header + list;
}

function openExamModal() {
  const classOpts = state.classes.map((c) => `<option value="${c.id}">${escapeHTML(c.name)}</option>`).join('');
  openModal(
    'إضافة امتحان جديد',
    `
    <form onsubmit="saveExamForm(event)">
      <div class="form-group">
        <label class="form-label">عنوان الامتحان</label>
        <input required name="title" class="input" placeholder="مثال: امتحان الفصل الثاني" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">النوع</label>
          <select name="type" class="select">
            <option value="يومي">يومي</option>
            <option value="شهري" selected>شهري</option>
            <option value="نهائي">نهائي</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">الدرجة العظمى</label>
          <input required type="number" min="1" name="maxScore" class="input" value="100" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">الصف / الكروب</label>
          <select required name="classId" class="select">${classOpts}</select>
        </div>
        <div class="form-group">
          <label class="form-label">التاريخ</label>
          <input required type="date" name="date" class="input" value="${todayISO()}" />
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block">حفظ الامتحان</button>
    </form>
  `
  );
}

function saveExamForm(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  state.exams.unshift({
    id: uid('e'),
    title: fd.get('title').trim(),
    type: fd.get('type'),
    classId: fd.get('classId'),
    date: fd.get('date'),
    maxScore: Number(fd.get('maxScore')) || 100,
    scores: {}
  });
  saveState();
  closeModal();
  showToast('تم إضافة الامتحان', 'success');
  renderExamsList();
}

function openExamScoresModal(examId) {
  const ex = state.exams.find((x) => x.id === examId);
  if (!ex) return;
  const students = state.students.filter((s) => s.classId === ex.classId);

  openModal(
    `درجات: ${ex.title}`,
    students.length === 0
      ? '<div class="empty-state">لا يوجد طلاب في هذا الصف.</div>'
      : `
        <form onsubmit="saveExamScores(event, '${ex.id}')">
          ${students
            .map((s) => {
              const val = ex.scores?.[s.id] ?? '';
              return `
                <div class="att-row">
                  <div>
                    <div class="item-title" style="font-size:0.88rem">${escapeHTML(s.name)}</div>
                    <div class="item-meta">من ${ex.maxScore}</div>
                  </div>
                  <div style="display:flex; align-items:center; gap:6px;">
                    <input type="number" min="0" max="${ex.maxScore}" name="score_${s.id}" class="input" style="width:80px; text-align:center;" value="${val}" placeholder="-" />
                    <button type="button" class="btn btn-sm btn-whatsapp" onclick="sendGradeWhatsApp('${ex.id}', '${s.id}')">واتساب</button>
                  </div>
                </div>
              `;
            })
            .join('')}
          <button type="submit" class="btn btn-primary btn-block" style="margin-top:12px;">حفظ الدرجات</button>
        </form>
      `
  );
}

function saveExamScores(e, examId) {
  e.preventDefault();
  const ex = state.exams.find((x) => x.id === examId);
  if (!ex) return;
  const fd = new FormData(e.target);
  if (!ex.scores) ex.scores = {};
  for (const [k, v] of fd.entries()) {
    if (k.startsWith('score_') && v !== '') {
      ex.scores[k.replace('score_', '')] = Number(v);
    }
  }
  saveState();
  closeModal();
  showToast('تم حفظ الدرجات بنجاح', 'success');
  renderExamsList();
}

function sendGradeWhatsApp(examId, studentId) {
  const ex = state.exams.find((x) => x.id === examId);
  const s = state.students.find((st) => st.id === studentId);
  if (!ex || !s) return;
  const input = document.querySelector(`input[name="score_${studentId}"]`);
  const score = input ? input.value : ex.scores?.[studentId];
  if (score === '' || score === undefined) {
    showToast('يرجى إدخال درجة الطالب أولاً', 'error');
    return;
  }
  const msg = `السلام عليكم ولي أمر الطالب (${s.name}) المحترم.\nنود إبلاغكم بدرجة الطالب في (${ex.title} - ${ex.type}) بتاريخ ${ex.date}:\nالدرجة: ${score} من ${ex.maxScore}.\nمع تحيات ${state.settings.instituteName}.`;
  openWhatsApp(s.guardianPhone, msg);
}

function deleteExam(examId) {
  if (!confirm('حذف هذا الامتحان؟')) return;
  state.exams = state.exams.filter((x) => x.id !== examId);
  saveState();
  renderExamsList();
}

/* ==========================================================================
   4. STAFF, PHOTO BARCODE CARDS, SHIFT HOURS & SALARIES VIEW
   ========================================================================== */
function sendTeacherDailyWhatsApp(logId) {
  const log = state.staffLogs.find((l) => l.id === logId);
  if (!log) return;
  const t = state.teachers.find((x) => x.id === log.teacherId);
  if (!t) return;
  const m = calcShiftMetrics(log.checkIn, log.checkOut);
  const stuInfo = getEffectiveTeacherDailyStudents(t.id, log.date, log);
  const studentsCount = stuInfo.count;
  const items = Array.isArray(stuInfo.items) && stuInfo.items.length > 0
    ? stuInfo.items
    : (stuInfo.names || []).map((n) => ({ name: n, minutes: 0 }));
  const totalLecMins = Number(stuInfo.totalLectureMinutes) || items.reduce((acc, x) => acc + (Number(x.minutes) || 0), 0);
  const namesBlock = items.length > 0
    ? `\n- الطلاب ومدد المحاضرات:\n${items.map((it, i) => `  ${i + 1}. ${it.name}${Number(it.minutes) > 0 ? ` (${formatMinutesText(it.minutes)})` : ''}`).join('\n')}${totalLecMins > 0 ? `\n- إجمالي مدة محاضرات الطلاب: ${formatMinutesText(totalLecMins)}` : ''}`
    : `\n- أسماء الطلاب: لم تُسجَّل بعد`;
  const st = calculateTeacherStats(t, log.date);
  const dailyPay = st.dailyEstimatedPay > 0 ? st.dailyEstimatedPay : (Number(log.dailyEarning) || 0);
  const payNote = st.dailyPayNote ? ` (${st.dailyPayNote})` : '';
  const lateNote = m.lateMinutes > 0 ? `\n- التأخير عن بدء الدوام: ${formatMinutesText(m.lateMinutes)}` : '';
  const msg = `تقرير دوام يومي - ${state.settings.instituteName}\nالأستاذ: ${t.name} (${t.subject})\nالتاريخ: ${log.date}\n- وقت الدوام الرسمي: ${formatTime12h(state.settings.shiftStart)} إلى ${formatTime12h(state.settings.shiftEnd)}\n- وقت الدخول: ${formatTime12h(log.checkIn)}\n- وقت الخروج: ${formatTime12h(log.checkOut)}\n- مدة التواجد: ${calcDurationText(log.checkIn, log.checkOut)}${lateNote}\n- عدد الطلاب المأخوذين يومياً: ${studentsCount} طالب${namesBlock}\n- الراتب اليومي: ${formatMoney(dailyPay)}${payNote}\nشكراً لجهودكم!`;
  openWhatsApp(t.phone, msg);
}

function sendTeacherDailyDirectWhatsApp(teacherId, dateStr = todayISO()) {
  const t = state.teachers.find((x) => x.id === teacherId);
  if (!t) return;
  const stuInfo = getTeacherDailyStudentDetails(t.id, dateStr);
  const st = calculateTeacherStats(t, dateStr);
  const items = stuInfo.items || [];
  const namesBlock = items.length > 0
    ? `\n- الطلاب ومدد المحاضرات:\n${items.map((it, i) => `  ${i + 1}. ${it.name}${Number(it.minutes) > 0 ? ` (${formatMinutesText(it.minutes)})` : ''}`).join('\n')}${stuInfo.totalLectureMinutes > 0 ? `\n- إجمالي مدة المحاضرات: ${formatMinutesText(stuInfo.totalLectureMinutes)}` : ''}`
    : '';
  const payNote = st.dailyPayNote ? ` (${st.dailyPayNote})` : '';
  const msg = `تقرير يومي - ${state.settings.instituteName}\nالأستاذ: ${t.name} (${t.subject})\nالتاريخ: ${dateStr}\n- عدد الطلاب المأخوذين اليوم: ${st.dailyStudentCount} طالب${namesBlock}\n- الراتب اليومي: ${formatMoney(st.dailyEstimatedPay)}${payNote}\nشكراً لجهودكم!`;
  openWhatsApp(t.phone, msg);
}

function renderStaffView() {
  const el = document.getElementById('view-staff');
  el.innerHTML = `
    <div class="card" style="background:var(--primary-soft); border-color:transparent;">
      <div style="margin-bottom:10px;">
        <div class="item-title" style="color:var(--primary-text)">تسجيل دخول / خروج الكادر والطلبة بالباركود</div>
        <div class="item-meta" style="color:var(--primary-text)">أوقات الدوام: ${formatTime12h(state.settings.shiftStart)} إلى ${formatTime12h(state.settings.shiftEnd)} • إشعار واتساب تلقائي بعد الخروج</div>
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:8px;">
        <button class="btn btn-primary" style="flex:1;" onclick="openQrScannerModal()">مسح الباركود</button>
        <button class="btn btn-secondary" style="flex:1;" onclick="openInstituteQrCard()">باركود المعهد للطباعة</button>
      </div>
    </div>

    <div class="segmented">
      <button class="seg-btn ${staffSubTab === 'attendance' ? 'active' : ''}" onclick="staffSubTab='attendance'; renderStaffView()">سجل الدوام</button>
      <button class="seg-btn ${staffSubTab === 'salaries' ? 'active' : ''}" onclick="staffSubTab='salaries'; renderStaffView()">الرواتب والنسب</button>
      <button class="seg-btn ${staffSubTab === 'list' ? 'active' : ''}" onclick="staffSubTab='list'; renderStaffView()">الكادر (${state.teachers.length})</button>
    </div>
    <div id="staff-sub-content"></div>
  `;

  if (staffSubTab === 'attendance') renderStaffAttendanceLog();
  else if (staffSubTab === 'salaries') renderStaffSalaries();
  else renderTeachersList();
}

function renderWallQrSyncStatusBanner() {
  const cfg = typeof getCloudConfig === 'function' ? getCloudConfig() : { enabled: false };
  const cStatus = typeof cloudStatus !== 'undefined' ? cloudStatus : 'off';
  const chkErr = typeof cloudCheckinsError !== 'undefined' ? cloudCheckinsError : '';

  if (!cfg.enabled || !cfg.projectId || !cfg.apiKey) {
    return `
      <div class="alert-banner" style="background:#fffbeb; border-color:#fcd34d; color:#92400e; margin-bottom:10px;">
        <div class="alert-banner-top" style="margin-bottom:4px;">
          <strong style="font-size:0.8rem;">⚠️ حضور باركود الحائط يعمل حالياً محلياً فقط</strong>
          <button type="button" class="btn btn-sm btn-primary" style="padding:3px 9px; font-size:0.72rem;" onclick="openCloudSettingsModal()">تفعيل السحابة</button>
        </div>
        <div style="font-size:0.74rem; line-height:1.55;">لوصول تسجيل دخول وخروج الكادر من موبايلاتهم تلقائياً إلى جهازك، فعّل <strong>الربط السحابي (Firebase)</strong> ثم أعد طباعة <strong>ملصق باركود الحائط</strong>.</div>
      </div>
    `;
  }

  if (chkErr || cStatus === 'auth_needed' || cStatus === 'error') {
    return `
      <div class="alert-banner danger" style="margin-bottom:10px;">
        <div class="alert-banner-top" style="margin-bottom:4px;">
          <strong style="font-size:0.8rem;">⚠️ تعذر استقبال تسجيلات باركود الحائط</strong>
          <button type="button" class="btn btn-sm btn-danger" style="padding:3px 9px; font-size:0.72rem;" onclick="openCloudSettingsModal()">إصلاح الربط</button>
        </div>
        <div style="font-size:0.74rem; line-height:1.55;">${escapeHTML(chkErr || (typeof cloudLastError !== 'undefined' ? cloudLastError : '') || 'يرجى تسجيل دخول الإدارة في إعدادات السحابة أو تحديث قواعد Firestore Rules.')}</div>
      </div>
    `;
  }

  return `
    <div class="alert-banner" style="background:#f0fdf4; border-color:#86efac; color:#166534; margin-bottom:10px; padding:8px 11px;">
      <div class="alert-banner-top" style="margin:0;">
        <span style="font-size:0.76rem; font-weight:700;">☁️ الاستقبال السحابي من باركود الحائط مفعّل</span>
        <button type="button" class="btn btn-sm btn-secondary" style="padding:3px 9px; font-size:0.72rem;" onclick="if(typeof pullPendingCloudCheckins==='function') pullPendingCloudCheckins(true)">🔄 تحديث الآن</button>
      </div>
    </div>
  `;
}

function renderStaffAttendanceLog() {
  const container = document.getElementById('staff-sub-content');
  const logs = state.staffLogs.filter((l) => l.date === selectedStaffLogDate);
  const loggedTeacherIds = new Set(logs.map((l) => l.teacherId));

  // Also detect teachers who taught students on selectedStaffLogDate even without scanning barcode
  const activeNoLogTeachers = state.teachers
    .filter((t) => !loggedTeacherIds.has(t.id))
    .map((t) => ({ teacher: t, stuInfo: getTeacherDailyStudentDetails(t.id, selectedStaffLogDate), st: calculateTeacherStats(t, selectedStaffLogDate) }))
    .filter((x) => x.stuInfo.count > 0 || x.stuInfo.totalLectureMinutes > 0);

  // Total daily payroll across all active teachers on selectedStaffLogDate
  const seenPayrollIds = new Set();
  let totalDayPay = 0;
  logs.forEach((log) => {
    if (seenPayrollIds.has(log.teacherId)) return;
    seenPayrollIds.add(log.teacherId);
    const t = state.teachers.find((x) => x.id === log.teacherId);
    if (t) totalDayPay += calculateTeacherStats(t, log.date).dailyEstimatedPay;
  });
  activeNoLogTeachers.forEach((x) => {
    if (seenPayrollIds.has(x.teacher.id)) return;
    seenPayrollIds.add(x.teacher.id);
    totalDayPay += x.st.dailyEstimatedPay;
  });

  const activeCount = seenPayrollIds.size;
  const dailySummaryStrip = activeCount > 0
    ? `
      <div class="daily-pay-strip">
        <div>
          <div class="daily-pay-strip-label">إجمالي الرواتب اليومية (${selectedStaffLogDate})</div>
          <div class="daily-pay-strip-sub">الكادر العامل بهذا اليوم: ${activeCount} أستاذ</div>
        </div>
        <div class="daily-pay-strip-val">${formatMoney(totalDayPay)}</div>
      </div>
    `
    : '';

  const logsHtml = logs
    .map((log) => {
      const t = state.teachers.find((x) => x.id === log.teacherId);
      const isIn = !log.checkOut;
      const m = calcShiftMetrics(log.checkIn, log.checkOut);
      const dur = calcDurationText(log.checkIn, log.checkOut);
      const stuInfo = t ? getEffectiveTeacherDailyStudents(t.id, log.date, log) : { count: log.studentsCount || 0, names: log.studentsNames || [], items: log.studentsDurations || [], totalLectureMinutes: log.totalLectureMinutes || 0 };
      const sc = stuInfo.count;
      const st = t ? calculateTeacherStats(t, log.date) : null;
      const dailyPay = st ? st.dailyEstimatedPay : (Number(log.dailyEarning) || 0);
      return `
        <div class="item-card">
          <div class="item-top">
            <div style="display:flex; align-items:center; gap:10px;">
              ${getAvatarHtml(t?.photo, t?.name)}
              <div>
                <h3 class="item-title">${escapeHTML(t?.name || 'أستاذ')}</h3>
                <div class="item-meta">${escapeHTML(t?.subject || '')} • ${t ? escapeHTML(getSalaryModeLabel(t)) : ''}</div>
              </div>
            </div>
            <span class="badge ${isIn ? 'badge-success' : 'badge-muted'}">${isIn ? 'متواجد الآن' : 'انصرف'}</span>
          </div>
          <div class="item-stats">
            <div>
              <div class="mini-stat-label">الدخول</div>
              <div class="mini-stat-val" style="color:var(--success)">${formatTime12h(log.checkIn)}</div>
            </div>
            <div>
              <div class="mini-stat-label">الخروج</div>
              <div class="mini-stat-val" style="color:var(--danger)">${formatTime12h(log.checkOut)}</div>
            </div>
            <div>
              <div class="mini-stat-label">المدة / الطلاب</div>
              <div class="mini-stat-val">${dur} • ${sc} طالب</div>
            </div>
          </div>
          <div class="daily-pay-card-box">
            <div>
              <div class="daily-pay-label">💰 الراتب اليومي</div>
              <div class="daily-pay-note">${escapeHTML(st?.dailyPayNote || '')}</div>
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
              <strong class="daily-pay-amount">${formatMoney(dailyPay)}</strong>
              ${t ? `<button type="button" class="taken-by-mini-btn" onclick="openTeacherModal('${t.id}')">تعديل النظام</button>` : ''}
            </div>
          </div>
          ${m.lateMinutes > 0 ? `<div class="item-meta" style="color:var(--danger); font-weight:700; margin-bottom:6px;">⏱ متأخر عن ${formatTime12h(state.settings.shiftStart)} بـ ${formatMinutesText(m.lateMinutes)}</div>` : ''}
          ${log.note ? `<div class="item-meta" style="margin-bottom:6px;">📝 ${escapeHTML(log.note)}</div>` : ''}
          ${t ? renderDailyStudentsBoxHtml(t.id, log.date, stuInfo, log.id) : ''}
          <div class="item-actions">
            ${isIn && t ? `<button class="btn btn-sm btn-amber" onclick="processTeacherBarcode('${t.barcode}')">تسجيل خروج الآن</button>` : ''}
            <button class="btn btn-sm btn-secondary" onclick="openStaffLogModal('${log.id}')">تعديل الوقت</button>
            <button class="btn btn-sm btn-whatsapp" onclick="sendTeacherDailyWhatsApp('${log.id}')">واتساب</button>
            <button class="btn btn-sm btn-danger" onclick="deleteStaffLog('${log.id}')">حذف</button>
          </div>
        </div>
      `;
    })
    .join('');

  const noLogCardsHtml = activeNoLogTeachers.length
    ? `
      <div class="section-header" style="margin-top:12px;">
        <h3 class="section-title" style="font-size:0.86rem;">مدرسون أخذوا طلاباً بدون تسجيل باركود (${activeNoLogTeachers.length})</h3>
      </div>
      ${activeNoLogTeachers
        .map(({ teacher: t, stuInfo, st }) => `
          <div class="item-card">
            <div class="item-top">
              <div style="display:flex; align-items:center; gap:10px;">
                ${getAvatarHtml(t.photo, t.name)}
                <div>
                  <h3 class="item-title">${escapeHTML(t.name)}</h3>
                  <div class="item-meta">${escapeHTML(t.subject)} • ${escapeHTML(getSalaryModeLabel(t))}</div>
                </div>
              </div>
              <span class="badge badge-warning">بدون باركود</span>
            </div>
            <div class="daily-pay-card-box">
              <div>
                <div class="daily-pay-label">💰 الراتب اليومي</div>
                <div class="daily-pay-note">${escapeHTML(st.dailyPayNote || '')}</div>
              </div>
              <div style="display:flex; align-items:center; gap:6px;">
                <strong class="daily-pay-amount">${formatMoney(st.dailyEstimatedPay)}</strong>
                <button type="button" class="taken-by-mini-btn" onclick="openTeacherModal('${t.id}')">تعديل النظام</button>
              </div>
            </div>
            ${renderDailyStudentsBoxHtml(t.id, selectedStaffLogDate, stuInfo)}
            <div class="item-actions">
              <button class="btn btn-sm btn-primary" onclick="openStaffLogModal(null, '${t.id}', '${selectedStaffLogDate}')">+ تسجيل دوام يدوي</button>
              <button class="btn btn-sm btn-amber" onclick="processTeacherBarcode('${t.barcode}')">دخول باركود</button>
              <button class="btn btn-sm btn-whatsapp" onclick="sendTeacherDailyDirectWhatsApp('${t.id}', '${selectedStaffLogDate}')">واتساب</button>
            </div>
          </div>
        `)
        .join('')}
    `
    : '';

  container.innerHTML = `
    ${renderWallQrSyncStatusBanner()}
    <div class="section-header">
      <h2 class="section-title">سجل دوام الكادر</h2>
      <div style="display:flex; align-items:center; gap:6px;">
        <button type="button" class="btn btn-sm btn-primary" onclick="openStaffLogModal(null, '', '${selectedStaffLogDate}')">+ دوام يدوي</button>
        <input type="date" class="input" style="max-width:142px" value="${selectedStaffLogDate}" onchange="selectedStaffLogDate=this.value; renderStaffAttendanceLog()" />
      </div>
    </div>
    ${dailySummaryStrip}
    ${
      logs.length === 0 && activeNoLogTeachers.length === 0
        ? `<div class="empty-state">لا يوجد سجل دوام أو طلاب مسجّلون بتاريخ ${selectedStaffLogDate}.<br/><button type="button" class="btn btn-sm btn-primary" style="margin-top:8px;" onclick="openStaffLogModal(null, '', '${selectedStaffLogDate}')">+ إضافة دوام يدوي لهذا اليوم</button></div>`
        : `${logsHtml}${noLogCardsHtml}`
    }
  `;
}

function openStaffLogModal(logId = null, prefillTeacherId = '', prefillDate = selectedStaffLogDate) {
  if (!state.teachers || state.teachers.length === 0) {
    showToast('أضف أستاذاً واحداً على الأقل أولاً', 'error');
    return;
  }
  const log = logId ? (state.staffLogs || []).find((l) => l.id === logId) : null;
  const chosenTeacherId = log?.teacherId || prefillTeacherId || state.teachers[0].id;
  const chosenDate = log?.date || prefillDate || todayISO();
  const chosenIn = log?.checkIn || state.settings.shiftStart || '15:00';
  const chosenOut = log?.checkOut || '';

  openModal(
    log ? 'تعديل سجل دوام المدرس' : 'إضافة سجل دوام يدوي',
    `
    <form onsubmit="saveStaffLogForm(event, '${log?.id || ''}')">
      <div class="form-group">
        <label class="form-label">الأستاذ</label>
        <select required name="teacherId" class="select">
          ${state.teachers.map((t) => `<option value="${t.id}" ${t.id === chosenTeacherId ? 'selected' : ''}>${escapeHTML(t.name)} (${escapeHTML(t.subject || '')})</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">التاريخ</label>
        <input required type="date" name="date" class="input" value="${escapeHTML(chosenDate)}" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">وقت الدخول</label>
          <input required type="time" name="checkIn" class="input" value="${escapeHTML(chosenIn)}" />
        </div>
        <div class="form-group">
          <label class="form-label">وقت الخروج (اتركه فارغاً إذا ما زال متواجداً)</label>
          <input type="time" name="checkOut" class="input" value="${escapeHTML(chosenOut)}" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">ملاحظة (اختياري)</label>
        <input name="note" class="input" placeholder="مثال: تعديل خروج يدوي / تعويض محاضرة" value="${escapeHTML(log?.note || '')}" />
      </div>
      <div style="display:flex; gap:8px;">
        <button type="submit" class="btn btn-primary" style="flex:1;">${log ? 'حفظ تعديل الوقت' : 'حفظ الدوام اليدوي'}</button>
        ${log ? `<button type="button" class="btn btn-danger" onclick="deleteStaffLog('${log.id}', true)">حذف</button>` : ''}
      </div>
    </form>
  `
  );
}

function saveStaffLogForm(e, logId = '') {
  e.preventDefault();
  const fd = new FormData(e.target);
  const teacherId = fd.get('teacherId');
  const dateStr = fd.get('date') || todayISO();
  const checkIn = String(fd.get('checkIn') || '').trim();
  const checkOutRaw = String(fd.get('checkOut') || '').trim();
  const checkOut = checkOutRaw || null;
  const note = String(fd.get('note') || '').trim();

  if (!teacherId || !checkIn) return;
  if (checkOut && timeToMinutes(checkOut) < timeToMinutes(checkIn)) {
    showToast('وقت الخروج يجب أن يكون بعد وقت الدخول', 'error');
    return;
  }

  const m = calcShiftMetrics(checkIn, checkOut);
  const stuDetails = getTeacherDailyStudentDetails(teacherId, dateStr);
  const stuDurs = stuDetails.items.map((it) => ({
    studentId: it.studentId,
    classId: it.classId,
    name: it.name,
    minutes: it.minutes,
    startTime: it.startTime,
    endTime: it.endTime
  }));

  if (!state.staffLogs) state.staffLogs = [];
  let targetLog = logId ? state.staffLogs.find((l) => l.id === logId) : null;
  if (targetLog) {
    targetLog.teacherId = teacherId;
    targetLog.date = dateStr;
    targetLog.checkIn = checkIn;
    targetLog.checkOut = checkOut;
    targetLog.workedMinutes = checkOut ? m.workedMinutes : 0;
    targetLog.lateMinutes = m.lateMinutes;
    targetLog.studentsCount = stuDetails.count;
    targetLog.studentsNames = stuDetails.names;
    targetLog.studentsDurations = stuDurs;
    targetLog.totalLectureMinutes = stuDetails.totalLectureMinutes || 0;
    targetLog.note = note;
  } else {
    targetLog = {
      id: uid('log'),
      teacherId,
      date: dateStr,
      checkIn,
      checkOut,
      workedMinutes: checkOut ? m.workedMinutes : 0,
      lateMinutes: m.lateMinutes,
      studentsCount: stuDetails.count,
      studentsNames: stuDetails.names,
      studentsDurations: stuDurs,
      totalLectureMinutes: stuDetails.totalLectureMinutes || 0,
      note,
      manual: true
    };
    state.staffLogs.unshift(targetLog);
  }

  const t = state.teachers.find((x) => x.id === teacherId);
  if (t) {
    targetLog.dailyEarning = calculateTeacherStats(t, dateStr).dailyEstimatedPay;
  }

  selectedStaffLogDate = dateStr;
  saveState();
  closeModal();
  showToast(logId ? 'تم تحديث سجل الدوام وإعادة حساب الراتب اليومي ✓' : 'تمت إضافة سجل الدوام اليدوي بنجاح ✓', 'success');
  renderCurrentView();
}

function deleteStaffLog(logId, fromModal = false) {
  if (!confirm('هل تريد حذف سجل الدوام هذا؟ سيتم تحديث حساب الساعات والراتب تلقائياً.')) return;
  state.staffLogs = (state.staffLogs || []).filter((l) => l.id !== logId);
  saveState();
  if (fromModal) closeModal();
  showToast('تم حذف سجل الدوام', 'success');
  renderCurrentView();
}

function getSalaryModeLabel(t) {
  if (t.salaryMode === 'daily_fixed') return `يومية ثابتة ${formatMoney(t.salaryValue)} / يوم`;
  if (t.salaryMode === 'per_daily_student') return `${formatMoney(t.salaryValue)} لكل طالب يومياً`;
  if (t.salaryMode === 'lecture_hourly') return `${formatMoney(t.salaryValue)} لكل ساعة محاضرة`;
  if (t.salaryMode === 'hourly') return `${formatMoney(t.salaryValue)} لكل ساعة دوام`;
  if (t.salaryMode === 'per_student') return `${formatMoney(t.salaryValue)} لكل طالب`;
  if (t.salaryMode === 'daily_students_percent') return `نسبة ${t.salaryValue}% من حضور الطلاب اليومي`;
  return `نسبة ${t.salaryValue}% من أقساط طلابه`;
}

function getSalaryModeHint(mode) {
  if (mode === 'daily_fixed') return 'يُحسب المبلغ تلقائياً كراتب يومي ثابت لكل يوم يداوم فيه المدرس (باركود أو أخذ طلاب)، والمجموع الشهري = عدد أيام الدوام × اليومية.';
  if (mode === 'per_daily_student') return 'الراتب اليومي = عدد الطلاب الذين أخذهم المدرس باليوم × المبلغ، والمجموع الشهري = مجموع حصص الطلاب طوال الشهر × المبلغ.';
  if (mode === 'lecture_hourly') return 'الراتب اليومي = مجموع ساعات المحاضرات المسجّلة لطلابه باليوم × أجر الساعة، والشهري = مجموع ساعات محاضرات الشهر × أجر الساعة.';
  if (mode === 'hourly') return 'الراتب اليومي = ساعات الدوام المسجّلة بالباركود (أو ساعات المحاضرات إذا لم يسجّل باركود) × أجر الساعة.';
  if (mode === 'daily_students_percent') return 'يُحسب من نسبة % من حصة كل طالب يأخذه المدرس يومياً استناداً إلى قسط الطالب (حتى لو من صفوف أخرى).';
  if (mode === 'per_student') return 'الراتب اليومي = عدد طلاب اليوم × المبلغ، والإجمالي = مجموع طلابه (من صفوفه والطلاب الذين يأخذهم) × المبلغ.';
  return 'الإجمالي = نسبة % من أقساط طلابه (صفوفه + الطلاب الذين يأخذهم)، والراتب اليومي = حصة محاضرة كل طالب حاضر معه اليوم.';
}

function renderStaffSalaries() {
  const container = document.getElementById('staff-sub-content');
  const fin = getAllFinanceSummary(selectedSalaryDate);
  const salaryMonth = String(selectedSalaryDate || todayISO()).slice(0, 7);

  container.innerHTML = `
    <div class="card-hero" style="padding:14px 16px;">
      <div class="hero-label">إجمالي رواتب الكادر المستحقة • شهر ${salaryMonth}</div>
      <div class="hero-value" style="margin-bottom:6px">${formatMoney(fin.totalSalaries)}</div>
      <div class="hero-row" style="grid-template-columns:repeat(3, 1fr);">
        <div>
          <div class="hero-mini-label">رواتب اليوم (${selectedSalaryDate.slice(5)})</div>
          <div class="hero-mini-val" style="color:#fde68a;">${formatMoney(fin.totalDailySalaries)}</div>
        </div>
        <div>
          <div class="hero-mini-label">المدفوع / السلف</div>
          <div class="hero-mini-val">${formatMoney(fin.totalSalariesPaidOut)}</div>
        </div>
        <div>
          <div class="hero-mini-label">المتبقي للكادر</div>
          <div class="hero-mini-val">${formatMoney(Math.max(0, fin.totalSalaries - fin.totalSalariesPaidOut))}</div>
        </div>
      </div>
    </div>

    <div class="section-header">
      <h2 class="section-title">تفصيل راتب وساعات كل أستاذ</h2>
      <input type="date" class="input" style="max-width:155px" value="${selectedSalaryDate}" onchange="selectedSalaryDate=this.value; renderStaffSalaries()" />
    </div>
    ${state.teachers
      .map((t) => {
        const st = calculateTeacherStats(t, selectedSalaryDate);
        const ruleText = getSalaryModeLabel(t);
        const monthHoursMins = t.salaryMode === 'lecture_hourly' ? st.monthlyLectureMinutes : st.effectiveHourlyMinutesMonth;
        const adjBadges = [
          st.appliedBonuses > 0 ? `<span class="badge badge-success">+ مكافآت ${formatMoney(st.appliedBonuses)}</span>` : '',
          st.appliedDeductions > 0 ? `<span class="badge badge-danger">- خصومات ${formatMoney(st.appliedDeductions)}</span>` : ''
        ].filter(Boolean).join(' ');
        return `
          <div class="item-card">
            <div class="item-top">
              <div style="display:flex; align-items:center; gap:10px;">
                ${getAvatarHtml(t.photo, t.name)}
                <div>
                  <h3 class="item-title">${escapeHTML(t.name)}</h3>
                  <div class="item-meta">${escapeHTML(t.subject)} • ${ruleText}</div>
                </div>
              </div>
              <span class="badge badge-teal">${formatMoney(st.salary)}</span>
            </div>
            <div class="daily-pay-card-box">
              <div>
                <div class="daily-pay-label">💰 الراتب اليومي (${selectedSalaryDate})</div>
                <div class="daily-pay-note">${escapeHTML(st.dailyPayNote || '')}</div>
              </div>
              <strong class="daily-pay-amount">${formatMoney(st.dailyEstimatedPay)}</strong>
            </div>
            ${adjBadges ? `<div style="display:flex; flex-wrap:wrap; gap:5px; margin-bottom:6px;">${adjBadges}</div>` : ''}
            <div class="item-stats">
              <div>
                <div class="mini-stat-label">طلاب اليوم / الكل</div>
                <div class="mini-stat-val">${st.dailyStudentCount} / ${st.studentCount}</div>
              </div>
              <div>
                <div class="mini-stat-label">ساعات الشهر</div>
                <div class="mini-stat-val">${formatMinutesText(monthHoursMins)}</div>
              </div>
              <div>
                <div class="mini-stat-label">المتبقي له</div>
                <div class="mini-stat-val" style="color:var(--accent)">${formatMoney(st.remainingSalary)}</div>
              </div>
            </div>
            <div class="item-meta" style="margin-bottom:6px;">
              حضور طلابه بالشهر: <strong>${st.monthlyPresentStudentVisits}</strong>${st.monthlyLectureMinutes > 0 ? ` • محاضرات الشهر: <strong>${formatMinutesText(st.monthlyLectureMinutes)}</strong>` : ''} • أيام الدوام: <strong>${st.daysWorkedMonth}</strong>
            </div>
            ${renderDailyStudentsBoxHtml(t.id, selectedSalaryDate, getTeacherDailyStudentDetails(t.id, selectedSalaryDate))}
            <div class="item-actions">
              <button class="btn btn-sm btn-primary" onclick="openTeacherPayoutModal('${t.id}')">تسليم راتب</button>
              <button class="btn btn-sm btn-amber" onclick="openTeacherMonthlySlipModal('${t.id}', '${salaryMonth}')">📄 كشف شهري</button>
              <button class="btn btn-sm btn-secondary" onclick="openTeacherAdjustmentModal('${t.id}')">± مكافأة / خصم</button>
              <button class="btn btn-sm btn-secondary" onclick="openTeacherModal('${t.id}')">تعديل النظام</button>
            </div>
          </div>
        `;
      })
      .join('')}
  `;
}

function openTeacherAdjustmentModal(teacherId) {
  const t = state.teachers.find((x) => x.id === teacherId);
  if (!t) return;
  const list = (state.teacherAdjustments || [])
    .filter((a) => a.teacherId === teacherId)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const st = calculateTeacherStats(t, selectedSalaryDate);

  openModal(
    `المكافآت والخصومات: ${t.name}`,
    `
    <div class="card" style="background:var(--surface-muted); margin-bottom:10px;">
      <div class="item-meta">الراتب الأساسي: <strong>${formatMoney(st.baseSalary)}</strong> • المكافآت: <strong style="color:var(--success)">+ ${formatMoney(st.appliedBonuses)}</strong> • الخصومات: <strong style="color:var(--danger)">- ${formatMoney(st.appliedDeductions)}</strong> • الصافي: <strong style="color:var(--primary)">${formatMoney(st.salary)}</strong></div>
    </div>

    <form onsubmit="saveTeacherAdjustmentForm(event, '${t.id}')" style="margin-bottom:14px;">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">النوع</label>
          <select name="type" class="select">
            <option value="bonus">مكافأة / حافز (+)</option>
            <option value="deduction">خصم / استقطاع (-)</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">المبلغ (د.ع)</label>
          <input required type="number" min="1" name="amount" class="input" placeholder="مثال: 10000" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">التاريخ</label>
          <input required type="date" name="date" class="input" value="${escapeHTML(selectedSalaryDate || todayISO())}" />
        </div>
        <div class="form-group">
          <label class="form-label">السبب / البيان</label>
          <input required name="note" class="input" placeholder="مثال: التزام / تأخير / حصة إضافية" />
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block">حفظ الإضافة وتحديث الراتب</button>
    </form>

    <div class="section-header" style="margin-top:8px;">
      <h3 class="section-title" style="font-size:0.86rem;">سجل المكافآت والخصومات (${list.length})</h3>
    </div>
    ${
      list.length === 0
        ? '<div class="empty-state" style="padding:14px;">لا توجد مكافآت أو خصومات مسجّلة لهذا الأستاذ.</div>'
        : list
            .map((a) => `
              <div class="att-row">
                <div>
                  <div class="item-title" style="font-size:0.85rem;">${escapeHTML(a.note || (a.type === 'bonus' ? 'مكافأة' : 'خصم'))}</div>
                  <div class="item-meta">${escapeHTML(a.date)} • ${a.type === 'bonus' ? 'مكافأة / حافز' : 'خصم / استقطاع'}</div>
                </div>
                <div style="display:flex; align-items:center; gap:6px;">
                  <span class="badge ${a.type === 'bonus' ? 'badge-success' : 'badge-danger'}">${a.type === 'bonus' ? '+' : '-'} ${formatMoney(a.amount)}</span>
                  <button type="button" class="btn btn-sm btn-danger" onclick="deleteTeacherAdjustment('${a.id}', '${t.id}')">حذف</button>
                </div>
              </div>
            `)
            .join('')
    }
  `
  );
}

function saveTeacherAdjustmentForm(e, teacherId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const type = fd.get('type') === 'deduction' ? 'deduction' : 'bonus';
  const amount = Math.max(0, Math.round(Number(fd.get('amount')) || 0));
  const date = fd.get('date') || todayISO();
  const note = String(fd.get('note') || '').trim();
  if (amount <= 0) return;

  if (!state.teacherAdjustments) state.teacherAdjustments = [];
  state.teacherAdjustments.unshift({
    id: uid('adj'),
    teacherId,
    type,
    amount,
    date,
    note
  });
  saveState();
  showToast(type === 'bonus' ? `تمت إضافة مكافأة ${formatMoney(amount)} ✓` : `تم تسجيل خصم ${formatMoney(amount)} ✓`, 'success');
  renderCurrentView();
  openTeacherAdjustmentModal(teacherId);
}

function deleteTeacherAdjustment(adjId, teacherId) {
  if (!confirm('حذف هذه المكافأة / الخصم؟')) return;
  state.teacherAdjustments = (state.teacherAdjustments || []).filter((a) => a.id !== adjId);
  saveState();
  showToast('تم الحذف وتحديث صافي الراتب');
  renderCurrentView();
  if (teacherId) openTeacherAdjustmentModal(teacherId);
}

function buildTeacherMonthlyDaysBreakdown(teacher, monthStr) {
  const datesSet = new Set();
  (state.staffLogs || []).forEach((l) => {
    if (l.teacherId === teacher.id && String(l.date || '').startsWith(monthStr)) {
      datesSet.add(l.date);
    }
  });
  Object.entries(state.attendance || {}).forEach(([key, rec]) => {
    const [dStr, cid] = key.split('::');
    if (!String(dStr || '').startsWith(monthStr)) return;
    Object.entries(rec || {}).forEach(([sid, status]) => {
      if (status === 'present' && getEffectiveTakenByTeacherIds(dStr, cid, sid).includes(teacher.id)) {
        datesSet.add(dStr);
      }
    });
  });

  const sortedDates = Array.from(datesSet).sort();
  return sortedDates.map((d) => {
    const dayLogs = (state.staffLogs || []).filter((l) => l.teacherId === teacher.id && l.date === d);
    const stuDet = getTeacherDailyStudentDetails(teacher.id, d);
    const stDay = calculateTeacherStats(teacher, d);
    const firstLog = dayLogs[0] || null;
    const timeText = firstLog
      ? `${formatTime12h(firstLog.checkIn)} – ${firstLog.checkOut ? formatTime12h(firstLog.checkOut) : 'متواجد'}`
      : 'بدون باركود';
    return {
      date: d,
      timeText,
      studentsCount: stDay.dailyStudentCount,
      lectureMinutes: stDay.dailyLectureMinutes,
      workedMinutes: stDay.workedMinutesToday,
      dailyPay: stDay.dailyEstimatedPay
    };
  });
}

function openTeacherMonthlySlipModal(teacherId, monthStr = '') {
  const t = state.teachers.find((x) => x.id === teacherId);
  if (!t) return;
  const targetMonth = monthStr || String(selectedSalaryDate || todayISO()).slice(0, 7);
  const refDate = `${targetMonth}-15`;
  const st = calculateTeacherStats(t, refDate);
  const daysRows = buildTeacherMonthlyDaysBreakdown(t, targetMonth);
  const monthAdj = (state.teacherAdjustments || []).filter(
    (a) => a.teacherId === t.id && String(a.date || '').startsWith(targetMonth)
  );
  const monthPayouts = (state.teacherPayouts || []).filter(
    (p) => p.teacherId === t.id && String(p.date || '').startsWith(targetMonth)
  );
  const hoursTotalMins = t.salaryMode === 'lecture_hourly' ? st.monthlyLectureMinutes : st.effectiveHourlyMinutesMonth;

  openModal(
    `كشف راتب شهري — ${t.name}`,
    `
    <div class="toolbar no-print" style="margin-bottom:10px; align-items:center;">
      <label class="form-label" style="margin:0; white-space:nowrap;">اختر الشهر:</label>
      <input type="month" class="input" value="${escapeHTML(targetMonth)}" onchange="openTeacherMonthlySlipModal('${t.id}', this.value)" />
    </div>

    <div class="official-doc">
      <div class="doc-header">
        <div class="doc-brand">
          <div class="doc-logo">${getInstituteLogoHtml(26)}</div>
          <div>
            <div style="font-weight:800; font-size:0.96rem; color:var(--primary);">${escapeHTML(state.settings.instituteName)}</div>
            <div style="font-size:0.72rem; color:var(--text-muted);">كشف راتب شهري • شهر ${escapeHTML(targetMonth)}</div>
          </div>
        </div>
        <span class="doc-title-badge">كشف راتب</span>
      </div>

      <div class="doc-grid" style="margin-bottom:10px;">
        <div class="doc-field"><div class="doc-field-label">الأستاذ</div><div class="doc-field-val">${escapeHTML(t.name)}</div></div>
        <div class="doc-field"><div class="doc-field-label">المادة</div><div class="doc-field-val">${escapeHTML(t.subject || '-')}</div></div>
        <div class="doc-field full"><div class="doc-field-label">نظام الحساب</div><div class="doc-field-val">${escapeHTML(getSalaryModeLabel(t))}</div></div>
        <div class="doc-field"><div class="doc-field-label">أيام الدوام</div><div class="doc-field-val">${st.daysWorkedMonth} يوم</div></div>
        <div class="doc-field"><div class="doc-field-label">ساعات الدوام / المحاضرات</div><div class="doc-field-val">${formatMinutesText(hoursTotalMins)}</div></div>
        <div class="doc-field"><div class="doc-field-label">الراتب الأساسي</div><div class="doc-field-val">${formatMoney(st.baseSalary)}</div></div>
        <div class="doc-field"><div class="doc-field-label">المكافآت / الخصومات</div><div class="doc-field-val"><span style="color:var(--success)">+${formatMoney(st.monthBonuses)}</span> / <span style="color:var(--danger)">-${formatMoney(st.monthDeductions)}</span></div></div>
        <div class="doc-field"><div class="doc-field-label">المستلم / السلف (${targetMonth})</div><div class="doc-field-val">${formatMoney(st.monthPaidOut)}</div></div>
        <div class="doc-field"><div class="doc-field-label">الصافي المستحق المتبقي</div><div class="doc-field-val" style="color:var(--primary); font-size:0.95rem;">${formatMoney(st.remainingSalary)}</div></div>
      </div>

      <div style="font-size:0.78rem; font-weight:800; color:var(--primary); margin-bottom:5px;">تفصيل الأيام خلال شهر ${escapeHTML(targetMonth)} (${daysRows.length} يوم)</div>
      ${
        daysRows.length === 0
          ? '<div class="item-meta" style="text-align:center; padding:8px; border:1px dashed var(--border); border-radius:8px;">لا توجد أيام دوام أو طلاب مسجّلون في هذا الشهر.</div>'
          : `
            <table class="report-table">
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>الدوام</th>
                  <th>الطلاب / المدة</th>
                  <th>اليومية</th>
                </tr>
              </thead>
              <tbody>
                ${daysRows.map((r) => `
                  <tr>
                    <td>${escapeHTML(r.date.slice(5))}</td>
                    <td>${escapeHTML(r.timeText)}</td>
                    <td>${r.studentsCount} ط${r.lectureMinutes > 0 ? ` • ${formatMinutesText(r.lectureMinutes)}` : ''}</td>
                    <td><strong>${formatMoney(r.dailyPay)}</strong></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `
      }

      ${
        monthAdj.length > 0
          ? `
            <div style="font-size:0.76rem; font-weight:800; color:var(--primary); margin:10px 0 4px;">المكافآت والخصومات</div>
            ${monthAdj.map((a) => `<div class="item-meta" style="display:flex; justify-content:space-between; padding:2px 0;"><span>${escapeHTML(a.date)} • ${escapeHTML(a.note)}</span><strong style="color:${a.type === 'bonus' ? 'var(--success)' : 'var(--danger)'}">${a.type === 'bonus' ? '+' : '-'} ${formatMoney(a.amount)}</strong></div>`).join('')}
          `
          : ''
      }

      ${
        monthPayouts.length > 0
          ? `
            <div style="font-size:0.76rem; font-weight:800; color:var(--primary); margin:10px 0 4px;">الدفعات والسلف المسلمة</div>
            ${monthPayouts.map((p) => `<div class="item-meta" style="display:flex; justify-content:space-between; padding:2px 0;"><span>${escapeHTML(p.date)} • ${escapeHTML(p.type)} (${escapeHTML(p.note || p.paymentMethod)})</span><strong>${formatMoney(p.amount)}</strong></div>`).join('')}
          `
          : ''
      }

      <div class="doc-signatures">
        <div>توقيع الأستاذ<div class="sig-line">الاسم والتوقيع</div></div>
        <div>إدارة المعهد<div class="sig-line">الختم والتوقيع</div></div>
      </div>
    </div>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;" class="no-print">
      <button type="button" class="btn btn-primary" onclick="window.print()">طباعة كشف الراتب</button>
      <button type="button" class="btn btn-whatsapp" onclick="sendTeacherMonthlySlipWhatsApp('${t.id}', '${escapeHTML(targetMonth)}')">إرسال واتساب</button>
    </div>
    <button type="button" class="btn btn-secondary btn-block no-print" style="margin-top:8px;" onclick="openTeacherAdjustmentModal('${t.id}')">± إضافة مكافأة أو خصم</button>
  `
  );
}

function sendTeacherMonthlySlipWhatsApp(teacherId, monthStr) {
  const t = state.teachers.find((x) => x.id === teacherId);
  if (!t) return;
  const targetMonth = monthStr || todayISO().slice(0, 7);
  const st = calculateTeacherStats(t, `${targetMonth}-15`);
  const hoursTotalMins = t.salaryMode === 'lecture_hourly' ? st.monthlyLectureMinutes : st.effectiveHourlyMinutesMonth;
  const msg = `كشف راتب شهري - ${state.settings.instituteName}\nالأستاذ: ${t.name} (${t.subject})\nالشهر: ${targetMonth}\n- نظام الحساب: ${getSalaryModeLabel(t)}\n- أيام الدوام: ${st.daysWorkedMonth} يوم\n- مجموع الساعات: ${formatMinutesText(hoursTotalMins)}\n- حضور الطلاب بالشهر: ${st.monthlyPresentStudentVisits}\n- الراتب الأساسي: ${formatMoney(st.baseSalary)}${st.monthBonuses > 0 ? `\n- المكافآت: + ${formatMoney(st.monthBonuses)}` : ''}${st.monthDeductions > 0 ? `\n- الخصومات: - ${formatMoney(st.monthDeductions)}` : ''}\n- صافي الراتب المستحق: ${formatMoney(st.salary)}\n- المستلم / السلف: ${formatMoney(st.effectivePaidOut)}\n- المتبقي الصافي: ${formatMoney(st.remainingSalary)}\nمع التقدير لجهودكم!`;
  openWhatsApp(t.phone, msg);
}

function openTeacherPayoutModal(teacherId) {
  const t = state.teachers.find((x) => x.id === teacherId);
  if (!t) return;
  const st = calculateTeacherStats(t, selectedSalaryDate);
  openModal(
    `تسليم راتب / سلفة: ${t.name}`,
    `
    <div class="card" style="background:var(--surface-muted)">
      <div class="item-meta">الأساسي: <strong>${formatMoney(st.baseSalary)}</strong>${st.appliedBonuses > 0 ? ` • مكافآت: <strong style="color:var(--success)">+${formatMoney(st.appliedBonuses)}</strong>` : ''}${st.appliedDeductions > 0 ? ` • خصومات: <strong style="color:var(--danger)">-${formatMoney(st.appliedDeductions)}</strong>` : ''}<br/>الصافي المستحق: <strong>${formatMoney(st.salary)}</strong> • المستلم سابقاً: ${formatMoney(st.effectivePaidOut)} • المتبقي: <strong style="color:var(--primary)">${formatMoney(st.remainingSalary)}</strong></div>
    </div>
    <form onsubmit="saveTeacherPayoutForm(event, '${t.id}')">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">النوع</label>
          <select name="type" class="select">
            <option value="راتب">راتب</option>
            <option value="سلفة">سلفة</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">المبلغ (د.ع)</label>
          <input required type="number" min="1" name="amount" class="input" value="${st.remainingSalary > 0 ? st.remainingSalary : 0}" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">طريقة الدفع</label>
        <select name="paymentMethod" class="select">
          <option value="نقدي">نقدي</option>
          <option value="زين كاش">زين كاش</option>
          <option value="تحويل مصرفي">تحويل مصرفي</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">ملاحظة</label>
        <input name="note" class="input" placeholder="مثال: دفعة راتب شهر كانون الأول" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">تأكيد التسليم وإصدار وصل صرف</button>
    </form>
  `
  );
}

function saveTeacherPayoutForm(e, teacherId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const amount = Number(fd.get('amount')) || 0;
  if (amount <= 0) return;
  const payout = {
    id: uid('tp'),
    voucherNo: String(3001 + (state.teacherPayouts || []).length),
    teacherId,
    type: fd.get('type'),
    paymentMethod: fd.get('paymentMethod') || 'نقدي',
    amount,
    date: todayISO(),
    time: new Date().toTimeString().slice(0, 5),
    note: fd.get('note').trim()
  };
  state.teacherPayouts.unshift(payout);
  saveState();
  showToast(`تم تسجيل ${payout.type} بمبلغ ${formatMoney(amount)}`, 'success');
  renderStaffSalaries();
  openTeacherPayoutVoucherModal(payout.id);
}

function openTeacherPayoutVoucherModal(payoutId) {
  const p = (state.teacherPayouts || []).find((x) => x.id === payoutId);
  if (!p) return;
  const t = state.teachers.find((x) => x.id === p.teacherId);
  openModal(
    'سند صرف / وصل استلام راتب',
    `
    <div class="official-doc">
      <div class="doc-header">
        <div class="doc-brand">
          <div class="doc-logo">${getInstituteLogoHtml(26)}</div>
          <div>
            <div style="font-weight:800; font-size:0.98rem; color:var(--primary);">${escapeHTML(state.settings.instituteName)}</div>
            <div style="font-size:0.72rem; color:var(--text-muted);">رقم السند: #${escapeHTML(p.voucherNo || p.id.slice(-4))} • ${escapeHTML(p.date)} ${p.time ? `(${formatTime12h(p.time)})` : ''}</div>
          </div>
        </div>
        <span class="doc-title-badge payout">وصل ${escapeHTML(p.type)}</span>
      </div>
      <div class="doc-amount-box payout">
        <span style="font-size:0.84rem; font-weight:700;">المبلغ المدفوع</span>
        <strong style="font-size:1.25rem; color:var(--danger);">${formatMoney(p.amount)}</strong>
      </div>
      <div class="doc-grid">
        <div class="doc-field full"><div class="doc-field-label">صُرف إلى الأستاذ</div><div class="doc-field-val">${escapeHTML(t?.name || '-')} (${escapeHTML(t?.subject || '')})</div></div>
        <div class="doc-field"><div class="doc-field-label">طريقة الدفع</div><div class="doc-field-val">${escapeHTML(p.paymentMethod || 'نقدي')}</div></div>
        <div class="doc-field"><div class="doc-field-label">البيان</div><div class="doc-field-val">${escapeHTML(p.note || p.type)}</div></div>
      </div>
      <div class="doc-signatures">
        <div>توقيع المستلم (الأستاذ)<div class="sig-line">الاسم والتوقيع</div></div>
        <div>إدارة المعهد<div class="sig-line">الختم والتوقيع</div></div>
      </div>
    </div>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;" class="no-print">
      <button class="btn btn-primary" onclick="window.print()">طباعة السند</button>
      <button class="btn btn-whatsapp" onclick="openWhatsApp('${escapeHTML(t?.phone || '')}', 'تم صرف ${escapeHTML(p.type)} بمبلغ ${formatMoney(p.amount)} من ${escapeHTML(state.settings.instituteName)} بتاريخ ${p.date}. رقم السند: #${escapeHTML(p.voucherNo || '-')}')">إشعار واتساب</button>
    </div>
    `
  );
}

function renderTeachersList() {
  const container = document.getElementById('staff-sub-content');
  const header = `
    <div class="section-header">
      <h2 class="section-title">الكادر التدريسي</h2>
      <button class="btn btn-sm btn-primary" onclick="openTeacherModal()">+ استمارة كادر</button>
    </div>
  `;

  if (state.teachers.length === 0) {
    container.innerHTML = header + '<div class="empty-state">لا يوجد أساتذة مسجلون بعد.</div>';
    return;
  }

  const cards = state.teachers
    .map((t) => {
      const st = calculateTeacherStats(t);
      return `
        <div class="item-card">
          <div class="item-top">
            <div style="display:flex; align-items:center; gap:10px;">
              ${getAvatarHtml(t.photo, t.name)}
              <div>
                <h3 class="item-title">${escapeHTML(t.name)}</h3>
                <div class="item-meta">${escapeHTML(t.subject)} • ${escapeHTML(t.phone)} • كود: <strong>${escapeHTML(t.barcode)}</strong></div>
              </div>
            </div>
            <span class="badge badge-teal">اليوم: ${st.dailyStudentCount} / ${st.studentCount}</span>
          </div>
          <div class="item-actions">
            <button class="btn btn-sm btn-primary" onclick="openTeacherQrCard('${t.id}')">هوية وباركود</button>
            <button class="btn btn-sm btn-secondary" onclick="openTeacherRegistrationForm('${t.id}')">الاستمارة</button>
            <button class="btn btn-sm btn-amber" onclick="processTeacherBarcode('${t.barcode}')">دخول/خروج</button>
            <button class="btn btn-sm btn-secondary" onclick="openTeacherModal('${t.id}')">تعديل</button>
            <button class="btn btn-sm btn-danger" onclick="deleteTeacher('${t.id}')">حذف</button>
          </div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = header + cards;
}

let tempTeacherPhotoData = null;

async function handleTeacherPhotoInput(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const dataUrl = await compressImageToDataUrl(file, 260, 0.82);
    tempTeacherPhotoData = dataUrl;
    const prev = document.getElementById('teacher-photo-preview');
    if (prev) prev.innerHTML = `<img src="${dataUrl}" alt="صورة المدرس" />`;
    showToast('تم تحميل صورة المدرس', 'success');
  } catch {
    showToast('تعذر قراءة الصورة، اختر ملف صورة صالح', 'error');
  }
}

function openTeacherModal(teacherId = null) {
  const t = teacherId ? state.teachers.find((x) => x.id === teacherId) : null;
  tempTeacherPhotoData = t?.photo || '';
  const autoCode = `TCH-${Math.floor(1000 + Math.random() * 9000)}`;

  openModal(
    t ? 'تعديل استمارة المدرس' : 'استمارة تسجيل كادر تدريسي',
    `
    <form onsubmit="saveTeacherForm(event, '${teacherId || ''}')">
      <div class="form-group">
        <label class="form-label">صورة المدرس (تظهر على بطاقة الباركود والاستمارة)</label>
        <div class="logo-upload-row">
          <div id="teacher-photo-preview" class="logo-upload-preview" style="border-radius:50%;">
            ${t?.photo ? `<img src="${t.photo}" alt="صورة المدرس" />` : `<span style="font-size:1.3rem;">👤</span>`}
          </div>
          <div style="display:flex; flex-direction:column; gap:6px; flex:1;">
            <label class="btn btn-sm btn-secondary" style="cursor:pointer;">
              رفع صورة المدرس
              <input type="file" accept="image/*" hidden onchange="handleTeacherPhotoInput(event)" />
            </label>
            ${t?.photo ? `<button type="button" class="btn btn-sm btn-danger" onclick="tempTeacherPhotoData=''; document.getElementById('teacher-photo-preview').innerHTML='👤';">إزالة الصورة</button>` : ''}
          </div>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">اسم الأستاذ الثلاثي</label>
        <input required name="name" class="input" placeholder="مثال: أ. مصطفى البياتي" value="${escapeHTML(t?.name || '')}" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">المادة / الاختصاص</label>
          <input required name="subject" class="input" placeholder="الرياضيات" value="${escapeHTML(t?.subject || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">رقم الهاتف (واتساب)</label>
          <input required name="phone" class="input" placeholder="0770xxxxxxx" value="${escapeHTML(t?.phone || '')}" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">المؤهل العلمي / الخبرة</label>
          <input name="qualification" class="input" placeholder="مثال: بكالوريوس / ماجستير" value="${escapeHTML(t?.qualification || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">تاريخ المباشرة</label>
          <input type="date" name="hireDate" class="input" value="${escapeHTML(t?.hireDate || todayISO())}" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">العنوان</label>
        <input name="address" class="input" placeholder="المنطقة / الحي" value="${escapeHTML(t?.address || '')}" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">طريقة حساب الراتب</label>
          <select name="salaryMode" class="select" onchange="const h=document.getElementById('salary-mode-hint'); if(h) h.textContent=getSalaryModeHint(this.value);">
            <option value="daily_fixed" ${t?.salaryMode === 'daily_fixed' ? 'selected' : ''}>أجر يومي ثابت / يومية (د.ع/يوم)</option>
            <option value="per_daily_student" ${t?.salaryMode === 'per_daily_student' ? 'selected' : ''}>مبلغ ثابت لكل طالب باليوم / المحاضرة (د.ع/طالب)</option>
            <option value="lecture_hourly" ${t?.salaryMode === 'lecture_hourly' ? 'selected' : ''}>حسب ساعات محاضرات الطلاب (د.ع/ساعة)</option>
            <option value="hourly" ${t?.salaryMode === 'hourly' ? 'selected' : ''}>حسب ساعات الدوام اليومية (د.ع/ساعة)</option>
            <option value="daily_students_percent" ${t?.salaryMode === 'daily_students_percent' ? 'selected' : ''}>نسبة % من عدد الطلاب اليومي</option>
            <option value="percent" ${(!t?.salaryMode || t?.salaryMode === 'percent') ? 'selected' : ''}>نسبة % من الأقساط</option>
            <option value="per_student" ${t?.salaryMode === 'per_student' ? 'selected' : ''}>مبلغ ثابت لكل طالب (إجمالي)</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">النسبة (%) أو المبلغ (د.ع)</label>
          <input required type="number" min="0" name="salaryValue" class="input" value="${t?.salaryValue ?? 50}" />
        </div>
      </div>
      <div id="salary-mode-hint" class="item-meta" style="background:var(--surface-muted); border:1px solid var(--border); border-radius:10px; padding:7px 10px; margin:-4px 0 10px; line-height:1.55;">
        ${escapeHTML(getSalaryModeHint(t?.salaryMode || 'percent'))}
      </div>
      <div class="form-group">
        <label class="form-label">كود الباركود الخاص بالأستاذ</label>
        <input required name="barcode" class="input" value="${escapeHTML(t?.barcode || autoCode)}" />
      </div>
      <div class="form-group">
        <label class="form-label">ملاحظات</label>
        <input name="notes" class="input" placeholder="اختياري..." value="${escapeHTML(t?.notes || '')}" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">${t ? 'حفظ التعديلات' : 'حفظ وفتح استمارة المدرس'}</button>
    </form>
  `
  );
}

function saveTeacherForm(e, teacherId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const existing = teacherId ? state.teachers.find((x) => x.id === teacherId) : null;
  const data = {
    ...(existing || {}),
    id: teacherId || uid('t'),
    name: fd.get('name').trim(),
    subject: fd.get('subject').trim(),
    phone: fd.get('phone').trim(),
    qualification: fd.get('qualification').trim(),
    hireDate: fd.get('hireDate'),
    address: fd.get('address').trim(),
    salaryMode: fd.get('salaryMode'),
    salaryValue: Number(fd.get('salaryValue')) || 0,
    barcode: fd.get('barcode').trim(),
    photo: tempTeacherPhotoData !== null ? tempTeacherPhotoData : (existing?.photo || ''),
    notes: fd.get('notes').trim()
  };

  if (teacherId) {
    const idx = state.teachers.findIndex((x) => x.id === teacherId);
    if (idx !== -1) state.teachers[idx] = data;
    showToast('تم تحديث بيانات الأستاذ', 'success');
    saveState();
    closeModal();
    renderCurrentView();
  } else {
    state.teachers.push(data);
    showToast('تم تسجيل الأستاذ بنجاح', 'success');
    saveState();
    renderCurrentView();
    openTeacherRegistrationForm(data.id);
  }
}

function openTeacherRegistrationForm(teacherId) {
  const t = state.teachers.find((x) => x.id === teacherId);
  if (!t) return;
  const qrPayload = buildDeepLinkUrl('checkin', t.barcode);
  const qrHtml = createQrSvgHtml(qrPayload);

  openModal(
    'استمارة تسجيل كادر تدريسي',
    `
    <div class="official-doc">
      <div class="doc-header">
        <div class="doc-brand">
          <div class="doc-logo">${getInstituteLogoHtml(26)}</div>
          <div>
            <div style="font-weight:800; font-size:0.98rem; color:var(--primary);">${escapeHTML(state.settings.instituteName)}</div>
            <div style="font-size:0.72rem; color:var(--text-muted);">السنة الدراسية: ${escapeHTML(state.settings.academicYearName || '')}</div>
          </div>
        </div>
        <span class="doc-title-badge">استمارة كادر تدريسي</span>
      </div>
      <div style="display:flex; align-items:center; gap:12px; margin-bottom:10px;">
        ${getAvatarHtml(t.photo, t.name, 'id-card-photo')}
        <div>
          <div style="font-size:1.05rem; font-weight:800;">${escapeHTML(t.name)}</div>
          <div style="font-size:0.84rem; color:var(--primary); font-weight:700;">${escapeHTML(t.subject)}</div>
          <div style="font-size:0.74rem; color:var(--text-muted);">كود الدوام: <strong style="font-family:monospace;">${escapeHTML(t.barcode)}</strong></div>
        </div>
      </div>
      <div class="doc-grid">
        <div class="doc-field"><div class="doc-field-label">رقم الهاتف</div><div class="doc-field-val">${escapeHTML(t.phone || '-')}</div></div>
        <div class="doc-field"><div class="doc-field-label">تاريخ المباشرة</div><div class="doc-field-val">${escapeHTML(t.hireDate || todayISO())}</div></div>
        <div class="doc-field"><div class="doc-field-label">المؤهل العلمي</div><div class="doc-field-val">${escapeHTML(t.qualification || '-')}</div></div>
        <div class="doc-field"><div class="doc-field-label">العنوان</div><div class="doc-field-val">${escapeHTML(t.address || '-')}</div></div>
        <div class="doc-field"><div class="doc-field-label">أوقات الدوام الرسمي</div><div class="doc-field-val">${formatTime12h(state.settings.shiftStart)} – ${formatTime12h(state.settings.shiftEnd)}</div></div>
        <div class="doc-field"><div class="doc-field-label">نظام الراتب</div><div class="doc-field-val">${escapeHTML(getSalaryModeLabel(t))}</div></div>
        ${t.notes ? `<div class="doc-field full"><div class="doc-field-label">ملاحظات</div><div class="doc-field-val">${escapeHTML(t.notes)}</div></div>` : ''}
      </div>
      <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; border:1px dashed var(--border); border-radius:10px; padding:8px 12px;">
        <div style="font-size:0.74rem; color:var(--text-muted);">امسح هذا الباركود لتسجيل الدخول والخروج اليومي وتلقّي تقرير واتساب تلقائياً.</div>
        <div style="width:74px; flex-shrink:0;" class="qr-mini">${qrHtml}</div>
      </div>
      <div class="doc-signatures">
        <div>توقيع المدرس<div class="sig-line">الاسم والتوقيع</div></div>
        <div>إدارة المعهد<div class="sig-line">الختم والتوقيع</div></div>
      </div>
    </div>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;" class="no-print">
      <button class="btn btn-primary" onclick="window.print()">طباعة الاستمارة</button>
      <button class="btn btn-secondary" onclick="openTeacherQrCard('${t.id}')">فتح بطاقة الهوية</button>
    </div>
  `
  );
}

function deleteTeacher(teacherId) {
  if (!confirm('هل أنت متأكد من حذف هذا الأستاذ؟')) return;
  state.teachers = state.teachers.filter((t) => t.id !== teacherId);
  saveState();
  showToast('تم حذف الأستاذ');
  renderCurrentView();
}

function createQrSvgHtml(text) {
  if (typeof window.qrcode === 'function') {
    const ecLevel = String(text || '').length > 260 ? 'L' : 'M';
    const qr = window.qrcode(0, ecLevel);
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ scalable: true, margin: 2 });
  }
  return `<div style="padding:16px; border:2px solid #0f172a; font-family:monospace; font-size:1.1rem; font-weight:800; letter-spacing:2px;">${escapeHTML(text)}</div>`;
}

const INSTITUTE_QR_CODE = 'INSTITUTE-CHECKIN';
const SELF_TEACHER_KEY = 'institute_self_teacher_id';

function copyWallQrLink() {
  const url = buildWallQrUrl();
  if (navigator.clipboard && url.startsWith('http')) {
    navigator.clipboard.writeText(url)
      .then(() => showToast('تم نسخ رابط باركود الحائط بنجاح', 'success'))
      .catch(() => showToast('تعذر النسخ التلقائي', 'error'));
  } else {
    showToast('الرابط يعمل عند فتح التطبيق عبر الإنترنت', 'default');
  }
}

function openInstituteQrCard() {
  if (typeof syncPublicRosterToCloud === 'function' && typeof getCloudConfig === 'function') {
    syncPublicRosterToCloud(getCloudConfig());
  }
  const qrPayload = buildWallQrUrl();
  const qrHtml = createQrSvgHtml(qrPayload);
  const hasCloud = Boolean(typeof getCompactCloudLinkParams === 'function' && getCompactCloudLinkParams());
  const statusBanner = hasCloud
    ? `<div class="kiosk-sync-note ok no-print" style="margin:0 0 10px;">✓ الباركود مربوط سحابياً — عند مسحه من موبايل المدرس تظهر أسماء كادرك الحقيقية وتُرسل سجلات الدخول والخروج لجهاز الإدارة تلقائياً!</div>`
    : `<div class="kiosk-sync-note warn no-print" style="margin:0 0 10px;">⚠️ <strong>الوضع المحلي:</strong> تم تضمين أسماء مدرسيك (${state.teachers.length}) داخل هذا الباركود حتى لا تظهر أسماء تجريبية للمدرسين. لوصول تسجيلات الدخول والخروج <strong>تلقائياً</strong> إلى جهازك عند مسح المدرس من موبايله، فعّل <button type="button" style="border:none;background:none;color:var(--primary);font-weight:800;text-decoration:underline;cursor:pointer;padding:0;font-family:inherit;" onclick="openCloudSettingsModal()">الربط السحابي (Firebase)</button> ثم أعد طباعة الملصق.</div>`;

  openModal(
    'ملصق باركود الحائط (للمدرسين)',
    `
    ${statusBanner}
    <div class="wall-poster">
      <div class="wall-poster-head">
        <div style="width:60px; height:60px; border-radius:16px; background:rgba(255,255,255,0.18); margin:0 auto 8px; overflow:hidden; display:grid; place-items:center;">
          ${getInstituteLogoHtml(34)}
        </div>
        <div style="font-size:1.15rem; font-weight:800;">${escapeHTML(state.settings.instituteName)}</div>
        <div style="font-size:0.82rem; opacity:0.92; margin-top:2px;">تسجيل حضور وانصراف الكادر التدريسي</div>
      </div>
      <div class="wall-poster-steps">
        <div class="wall-step">1. صوّر الباركود بكاميرا هاتفك</div>
        <div class="wall-step">2. اضغط على اسمك وصورتك</div>
        <div class="wall-step">3. يُسجَّل الوقت ويصل إشعار</div>
      </div>
      <div style="padding:10px 14px 16px;">
        <div class="id-card-shift">أوقات الدوام الرسمي: ${formatTime12h(state.settings.shiftStart)} إلى ${formatTime12h(state.settings.shiftEnd)}</div>
        <div class="qr-box" style="display:flex; justify-content:center; margin:10px auto; width:fit-content; max-width:100%; padding:12px; border:2px solid #0f172a;">${qrHtml}</div>
        <div style="font-family:monospace; font-weight:800; font-size:0.92rem; color:#0f172a;">${INSTITUTE_QR_CODE}</div>
        <div class="item-meta" style="margin-top:6px;">ثبّت هذه الورقة عند مدخل المعهد — يمسحها المدرس بكاميرا موبايله عند الدخول والخروج</div>
      </div>
    </div>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;" class="no-print">
      <button class="btn btn-primary" onclick="window.print()">طباعة الملصق للحائط</button>
      <button class="btn btn-amber" onclick="openWallCheckinModal()">تجربة شاشة المسح</button>
    </div>
    <button type="button" class="btn btn-secondary btn-block no-print" style="margin-top:8px;" onclick="copyWallQrLink()">نسخ رابط شاشة المسح للمدرسين</button>
  `
  );
}

function openWallCheckinModal() {
  const today = todayISO();
  const cards = state.teachers.map((t) => {
    const openLog = state.staffLogs.find((l) => l.teacherId === t.id && l.date === today && !l.checkOut);
    const isIn = Boolean(openLog);
    return `
      <button class="teacher-pick-card ${isIn ? 'in-now' : ''}" onclick="processTeacherBarcode('${escapeHTML(t.barcode)}')">
        ${getAvatarHtml(t.photo, t.name, 'id-card-photo')}
        <strong style="font-size:0.86rem; color:var(--text);">${escapeHTML(t.name)}</strong>
        <span class="item-meta">${escapeHTML(t.subject)}${isIn ? ` • دخل ${formatTime12h(openLog.checkIn)}` : ''}</span>
        <span class="badge ${isIn ? 'badge-danger' : 'badge-success'}">${isIn ? 'اضغط لتسجيل الخروج' : 'اضغط لتسجيل الدخول'}</span>
      </button>
    `;
  }).join('');

  openModal(
    'تسجيل الدخول والخروج السريع',
    `
    <div style="text-align:center; margin-bottom:10px;">
      <div style="font-weight:800; color:var(--primary);">${escapeHTML(state.settings.instituteName)}</div>
      <div class="item-meta">اضغط على اسمك لتسجيل الوقت وإرسال الإشعار فوراً</div>
    </div>
    <div class="teacher-pick-grid">${cards || '<div class="empty-state">لا يوجد أساتذة مسجلون بعد.</div>'}</div>
    `
  );
}

function openTeacherQrCard(teacherId) {
  const t = state.teachers.find((x) => x.id === teacherId);
  if (!t) return;
  const qrPayload = buildTeacherQrUrl(t);
  const qrHtml = createQrSvgHtml(qrPayload);

  openModal(
    'هوية وباركود الأستاذ',
    `
    <div class="id-card-preview">
      <div class="id-card-banner">
        <div class="id-card-logo">${getInstituteLogoHtml(22)}</div>
        <div style="text-align:right;">
          <div style="font-weight:800; font-size:0.9rem;">${escapeHTML(state.settings.instituteName)}</div>
          <div style="font-size:0.7rem; opacity:0.9;">هوية كادر تدريسي • ${escapeHTML(state.settings.academicYearName || '')}</div>
        </div>
      </div>
      <div class="id-card-photo-wrap">
        ${getAvatarHtml(t.photo, t.name, 'id-card-photo')}
      </div>
      <div class="id-card-body">
        <h3 style="margin:6px 0 2px; font-size:1.15rem;">${escapeHTML(t.name)}</h3>
        <div style="font-size:0.86rem; color:var(--primary); font-weight:700;">${escapeHTML(t.subject)}</div>
        <div class="id-card-shift">الدوام: ${formatTime12h(state.settings.shiftStart)} - ${formatTime12h(state.settings.shiftEnd)}</div>
        <div class="qr-box">${qrHtml}</div>
        <div style="font-family:monospace; font-weight:800; font-size:0.95rem;">${escapeHTML(t.barcode)}</div>
        <div class="item-meta" style="margin-top:6px;">امسح الباركود بكاميرا الهاتف لتسجيل الدخول/الخروج مباشرة</div>
      </div>
    </div>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;" class="no-print">
      <button class="btn btn-primary" onclick="window.print()">طباعة الهوية</button>
      <button class="btn btn-secondary" onclick="openTeacherRegistrationForm('${t.id}')">استمارة المدرس</button>
    </div>
    <div class="item-meta no-print" style="margin-top:8px; text-align:center;">
      ملاحظة: يفتح الباركود رابط التسجيل السريع على الجهاز الذي يتم المسح منه، ولمزامنة الأجهزة المختلفة عن بُعد يُنصح بربط قاعدة بيانات سحابية.
    </div>
  `
  );
}

function processTeacherBarcode(rawCode, selectedTeacherBarcode = null) {
  const parsed = extractBarcodePayload(rawCode);
  if (parsed.type === 'student') {
    return processStudentBarcode(parsed.code);
  }
  const cleanCode = parsed.code;
  let teacher = null;

  if (cleanCode.toUpperCase() === INSTITUTE_QR_CODE) {
    const selCode =
      selectedTeacherBarcode ||
      document.getElementById('self-teacher-select')?.value ||
      localStorage.getItem(SELF_TEACHER_KEY);
    teacher = state.teachers.find((t) => t.barcode.toLowerCase() === String(selCode || '').toLowerCase());
    if (!teacher) {
      showToast('يرجى اختيار اسم المدرس أولاً قبل مسح باركود المعهد', 'error');
      return false;
    }
  } else {
    teacher = state.teachers.find((t) => t.barcode.toLowerCase() === cleanCode.toLowerCase());
  }

  if (!teacher) {
    showToast(`الباركود غير معروف: ${cleanCode}`, 'error');
    return false;
  }

  localStorage.setItem(SELF_TEACHER_KEY, teacher.barcode);
  const today = todayISO();
  const nowTime = new Date().toTimeString().slice(0, 5);
  const openLog = state.staffLogs.find((l) => l.teacherId === teacher.id && l.date === today && !l.checkOut);

  if (openLog) {
    openLog.checkOut = nowTime;
    const m = calcShiftMetrics(openLog.checkIn, openLog.checkOut);
    const stuDetails = getTeacherDailyStudentDetails(teacher.id, today);
    const studentsCount = stuDetails.count;
    const studentsNames = stuDetails.names;
    const studentsDurations = stuDetails.items.map((it) => ({
      studentId: it.studentId,
      classId: it.classId,
      name: it.name,
      minutes: it.minutes,
      startTime: it.startTime,
      endTime: it.endTime
    }));
    const totalLectureMinutes = stuDetails.totalLectureMinutes || 0;
    openLog.workedMinutes = m.workedMinutes;
    openLog.lateMinutes = m.lateMinutes;
    openLog.studentsCount = studentsCount;
    openLog.studentsNames = studentsNames;
    openLog.studentsDurations = studentsDurations;
    openLog.totalLectureMinutes = totalLectureMinutes;
    const stAfter = calculateTeacherStats(teacher, today);
    openLog.dailyEarning = stAfter.dailyEstimatedPay;

    saveState();
    renderCurrentView();
    const namesWithDur = stuDetails.items.map((it) => `${it.name}${it.minutes > 0 ? ` (${formatMinutesText(it.minutes)})` : ''}`);
    const namesInline = namesWithDur.length ? ` (${namesWithDur.join('، ')})` : '';
    pushNotification(`خروج مدرس: ${teacher.name}`, `الساعة ${formatTime12h(nowTime)} • المدة: ${formatMinutesText(m.workedMinutes)} • طلاب اليوم: ${studentsCount}${namesInline}`, 'out');
    if (typeof publishCloudCheckinEvent === 'function') publishCloudCheckinEvent('teacher', 'out', teacher, { date: today, time: nowTime, studentsCount, studentsNames, workedMinutes: m.workedMinutes });
    showToast(`تم تسجيل خروج ${teacher.name} الساعة ${formatTime12h(nowTime)} • الطلاب: ${studentsCount}`, 'success');

    const mText = formatMinutesText(m.workedMinutes);
    openModal(
      'ملخص الخروج وإشعار الواتساب',
      `
      <div class="official-doc" style="text-align:center;">
        <div style="display:flex; justify-content:center; margin-bottom:6px;">${getAvatarHtml(teacher.photo, teacher.name, 'id-card-photo')}</div>
        <h3 style="margin:4px 0;">${escapeHTML(teacher.name)}</h3>
        <div class="item-meta">${escapeHTML(teacher.subject)} • ${today}</div>
        <div class="doc-grid" style="margin-top:10px;">
          <div class="doc-field"><div class="doc-field-label">الدخول</div><div class="doc-field-val" style="color:var(--success)">${formatTime12h(openLog.checkIn)}</div></div>
          <div class="doc-field"><div class="doc-field-label">الخروج</div><div class="doc-field-val" style="color:var(--danger)">${formatTime12h(openLog.checkOut)}</div></div>
          <div class="doc-field"><div class="doc-field-label">مدة التواجد</div><div class="doc-field-val">${mText}</div></div>
          <div class="doc-field"><div class="doc-field-label">طلاب اليوم</div><div class="doc-field-val">${studentsCount} طالب${totalLectureMinutes > 0 ? ` • ${formatMinutesText(totalLectureMinutes)}` : ''}</div></div>
          <div class="doc-field full"><div class="doc-field-label">أسماء الطلاب ومدد المحاضرات</div><div class="doc-field-val">${namesWithDur.length ? namesWithDur.map((n, i) => `${i + 1}. ${escapeHTML(n)}`).join(' • ') : 'لم تُسجَّل أسماء بعد'}</div></div>
          <div class="doc-field full"><div class="doc-field-label">التقدير اليومي من الراتب</div><div class="doc-field-val" style="color:var(--primary)">${formatMoney(openLog.dailyEarning)}</div></div>
        </div>
      </div>
      <div style="display:flex; flex-direction:column; gap:8px;">
        <button class="btn btn-whatsapp btn-block" onclick="sendTeacherDailyWhatsApp('${openLog.id}')">إرسال ملخص اليوم للمدرس (واتساب)</button>
        ${state.settings.adminPhone ? `<button class="btn btn-secondary btn-block" onclick="openWhatsApp('${escapeHTML(state.settings.adminPhone)}', 'إشعار خروج مدرس - ${escapeHTML(state.settings.instituteName)}\\nالأستاذ: ${escapeHTML(teacher.name)}\\nالدخول: ${formatTime12h(openLog.checkIn)} | الخروج: ${formatTime12h(openLog.checkOut)}\\nالمدة: ${escapeHTML(mText)}\\nطلاب اليوم: ${studentsCount}${namesWithDur.length ? '\\nالطلاب والمدة: ' + escapeHTML(namesWithDur.join('، ')) : ''}')">إرسال إشعار الخروج لإدارة المعهد (واتساب)</button>` : ''}
      </div>
      `
    );

    if (state.settings.autoWhatsAppOnCheckout && teacher.phone) {
      setTimeout(() => sendTeacherDailyWhatsApp(openLog.id), 350);
    }
  } else {
    const mIn = calcShiftMetrics(nowTime, null);
    const inStu = getTeacherDailyStudentDetails(teacher.id, today);
    state.staffLogs.unshift({
      id: uid('log'),
      teacherId: teacher.id,
      date: today,
      checkIn: nowTime,
      checkOut: null,
      lateMinutes: mIn.lateMinutes,
      studentsCount: inStu.count,
      studentsNames: inStu.names,
      studentsDurations: inStu.items.map((it) => ({
        studentId: it.studentId,
        classId: it.classId,
        name: it.name,
        minutes: it.minutes,
        startTime: it.startTime,
        endTime: it.endTime
      })),
      totalLectureMinutes: inStu.totalLectureMinutes || 0
    });
    saveState();
    renderCurrentView();
    const lateTxt = mIn.lateMinutes > 0 ? ` (تأخير ${formatMinutesText(mIn.lateMinutes)})` : '';
    pushNotification(`دخول مدرس: ${teacher.name}`, `الساعة ${formatTime12h(nowTime)}${lateTxt} • طلاب اليوم: ${inStu.count}${inStu.names.length ? ` (${inStu.names.join('، ')})` : ''}`, 'in');
    if (typeof publishCloudCheckinEvent === 'function') publishCloudCheckinEvent('teacher', 'in', teacher, { date: today, time: nowTime, studentsCount: inStu.count, studentsNames: inStu.names });
    showToast(`تم تسجيل دخول ${teacher.name} الساعة ${formatTime12h(nowTime)}${lateTxt}`, 'success');

    openModal(
      'تم تسجيل الدخول ✓',
      `<div class="official-doc" style="text-align:center;">
        <div style="display:flex; justify-content:center; margin-bottom:6px;">${getAvatarHtml(teacher.photo, teacher.name, 'id-card-photo')}</div>
        <h3 style="margin:4px 0;">${escapeHTML(teacher.name)}</h3>
        <div class="item-meta">${escapeHTML(teacher.subject)} • ${today}</div>
        <div class="doc-grid" style="margin-top:8px;">
          <div class="doc-field"><div class="doc-field-label">وقت الدخول</div><div class="doc-field-val" style="color:var(--success)">${formatTime12h(nowTime)}</div></div>
          <div class="doc-field"><div class="doc-field-label">الحالة</div><div class="doc-field-val">${mIn.lateMinutes > 0 ? `تأخير ${formatMinutesText(mIn.lateMinutes)}` : 'في الوقت'}</div></div>
        </div>
        <div class="item-meta" style="margin-top:8px;">تم تسجيل الدخول وإشعار البرنامج بنجاح 🔔</div>
      </div>
      <div style="display:flex; flex-direction:column; gap:8px;">
        ${state.settings.adminPhone ? `<button class="btn btn-whatsapp btn-block" onclick="openWhatsApp('${escapeHTML(state.settings.adminPhone)}', 'إشعار دخول مدرس - ${escapeHTML(state.settings.instituteName)}\\nالأستاذ: ${escapeHTML(teacher.name)} (${escapeHTML(teacher.subject)})\\nوقت الدخول: ${formatTime12h(nowTime)}${lateTxt}')">إرسال إشعار الدخول لإدارة المعهد (واتساب)</button>` : ''}
        <button class="btn btn-secondary btn-block" onclick="closeModal()">إغلاق</button>
      </div>`
    );
  }

  return true;
}

function stopQrScanner() {
  if (html5QrInstance) {
    try {
      html5QrInstance.stop().catch(() => {});
    } catch {}
    html5QrInstance = null;
  }
}

function openQrScannerModal() {
  const savedBarcode = localStorage.getItem(SELF_TEACHER_KEY) || state.teachers[0]?.barcode || '';
  const teacherOpts = state.teachers
    .map((t) => `<option value="${escapeHTML(t.barcode)}" ${t.barcode === savedBarcode ? 'selected' : ''}>${escapeHTML(t.name)} (${escapeHTML(t.subject)})</option>`)
    .join('');

  openModal(
    'مسح باركود (مدرس / طالب)',
    `
    <div class="form-group">
      <label class="form-label">اختر اسم المدرس (عند مسح باركود المعهد):</label>
      <select id="self-teacher-select" class="select" onchange="localStorage.setItem('${SELF_TEACHER_KEY}', this.value)">
        ${teacherOpts}
      </select>
    </div>
    <div id="qr-reader"></div>
    <div id="qr-camera-status" class="item-meta" style="text-align:center; margin-bottom:10px;">جاري تشغيل الكاميرا...</div>
    <div class="card" style="background:var(--surface-muted);">
      <label class="form-label">أو إدخال يدوي (كود معهد / مدرس / طالب):</label>
      <div class="toolbar" style="margin-bottom:8px;">
        <input id="manual-barcode-input" class="input" placeholder="مثال: TCH-1001 أو STD-1001" />
        <button class="btn btn-primary" onclick="processTeacherBarcode(document.getElementById('manual-barcode-input').value)">تأكيد</button>
      </div>
      <button class="btn btn-amber btn-block" onclick="processTeacherBarcode('${INSTITUTE_QR_CODE}', document.getElementById('self-teacher-select').value)">تسجيل دخول / خروج للمدرس المختار</button>
    </div>
  `
  );

  if (typeof window.Html5Qrcode !== 'undefined') {
    try {
      html5QrInstance = new window.Html5Qrcode('qr-reader');
      html5QrInstance
        .start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            stopQrScanner();
            processTeacherBarcode(decodedText);
          },
          () => {}
        )
        .then(() => {
          const st = document.getElementById('qr-camera-status');
          if (st) st.textContent = 'وجّه الكاميرا نحو باركود المعهد أو هوية المدرس أو بطاقة الطالب';
        })
        .catch(() => {
          const st = document.getElementById('qr-camera-status');
          if (st) st.textContent = 'تعذر الوصول للكاميرا — يمكنك استخدام التسجيل اليدوي أدناه';
        });
    } catch {
      const st = document.getElementById('qr-camera-status');
      if (st) st.textContent = 'الماسح بالكاميرا غير متاح — استخدم التسجيل اليدوي أدناه';
    }
  } else {
    const st = document.getElementById('qr-camera-status');
    if (st) st.textContent = 'استخدم التسجيل اليدوي أدناه';
  }
}

/* ==========================================================================
   5. FINANCE: المدفوعات (وصولات الاستلام والقبض) + المصروفات (منفصلة)
   ========================================================================== */
function renderFinanceView() {
  const fin = getFinanceSummaryForMonth(selectedFinanceMonth);
  const alerts = getDueInstallmentAlerts();
  const totalPaymentsCount = fin.payments.length + fin.manualPayments.length;
  const curMonth = todayISO().slice(0, 7);
  const el = document.getElementById('view-finance');

  el.innerHTML = `
    <div class="finance-filter-bar">
      <div class="chip-row" style="margin:0; flex:1;">
        <button type="button" class="chip ${selectedFinanceMonth === 'all' ? 'active' : ''}" onclick="selectedFinanceMonth='all'; renderFinanceView()">كل السجل</button>
        <button type="button" class="chip ${selectedFinanceMonth === curMonth ? 'active' : ''}" onclick="selectedFinanceMonth='${curMonth}'; renderFinanceView()">هذا الشهر</button>
      </div>
      <input type="month" class="input" style="max-width:172px;" value="${selectedFinanceMonth === 'all' ? curMonth : selectedFinanceMonth}" onchange="selectedFinanceMonth=this.value || 'all'; renderFinanceView()" />
    </div>

    <div class="card-hero">
      <div class="hero-label">${fin.isFiltered ? `صافي شهر ${fin.monthLabel} (الوارد - الرواتب المسلمة - المصروفات)` : 'صافي ربح المعهد (المدفوعات المحصلة - الرواتب - المصروفات)'}</div>
      <div class="hero-value">${formatMoney(fin.netInstitute)}</div>
      <div class="hero-row">
        <div>
          <div class="hero-mini-label">${fin.isFiltered ? `وارد شهر ${fin.monthLabel}` : 'إجمالي المدفوعات (الوارد)'}</div>
          <div class="hero-mini-val">${formatMoney(fin.totalCollected)}</div>
        </div>
        <div>
          <div class="hero-mini-label">${fin.isFiltered ? 'المصروف للكوادر (سندات)' : 'نسبة التحصيل'}</div>
          <div class="hero-mini-val">${fin.isFiltered ? formatMoney(fin.totalSalariesPaidOut) : `${fin.totalExpected ? Math.round((fin.totalCollected / fin.totalExpected) * 100) : 0}%`}</div>
        </div>
      </div>
    </div>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:10px;">
      <button type="button" class="btn btn-sm btn-primary" onclick="openFinanceMonthlyReportModal()">📄 تقرير مالي للطباعة</button>
      <button type="button" class="btn btn-sm btn-secondary" onclick="exportFinanceCSV()">📥 تصدير Excel (CSV)</button>
    </div>

    ${
      alerts.length > 0
        ? `
        <div class="alert-banner">
          <div class="alert-banner-top">
            <strong style="font-size:0.86rem;">📅 أقساط مستحقة / متأخرة (${alerts.length})</strong>
            <button class="btn btn-sm btn-whatsapp" onclick="sendAdminInstallmentsAlert()">تنبيه إدارة المعهد</button>
          </div>
          <div style="font-size:0.76rem;">انقر لإرسال قائمة الطلبة المستحقين لإدارة المعهد عبر الواتساب</div>
        </div>
        `
        : ''
    }

    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">${fin.isFiltered ? `رواتب الكادر (${fin.monthLabel})` : 'رواتب الكادر'}</div>
        <div class="stat-value" style="color:var(--primary)">${formatMoney(fin.totalSalaries)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">${fin.isFiltered ? `المصروفات (${fin.monthLabel})` : 'المصروفات'}</div>
        <div class="stat-value" style="color:var(--danger)">${formatMoney(fin.totalExpenses)}</div>
      </div>
    </div>

    <div class="segmented">
      <button class="seg-btn ${financeSubTab === 'payments' ? 'active' : ''}" onclick="financeSubTab='payments'; renderFinanceView()">المدفوعات (${totalPaymentsCount})</button>
      <button class="seg-btn ${financeSubTab === 'expenses' ? 'active' : ''}" onclick="financeSubTab='expenses'; renderFinanceView()">المصروفات (${fin.expenses.length})</button>
    </div>

    <div id="finance-sub-content"></div>
  `;

  const sub = document.getElementById('finance-sub-content');
  if (financeSubTab === 'payments') {
    const manualList = fin.manualPayments;
    const payList = fin.payments;
    sub.innerHTML = `
      <div class="section-header">
        <h2 class="section-title">المدفوعات (${fin.monthLabel})</h2>
        <button class="btn btn-sm btn-primary" onclick="openNewPaymentReceiptModal()">+ وصل استلام / قبض</button>
      </div>
      ${
        manualList.length === 0 && payList.length === 0
          ? `<div class="empty-state">لا توجد مدفوعات أو وصولات قبض مسجّلة ${fin.isFiltered ? `في شهر ${fin.monthLabel}` : 'بعد'}.</div>`
          : `
            ${manualList.map((m) => `
              <div class="att-row">
                <div>
                  <div class="item-title" style="font-size:0.88rem">${escapeHTML(m.payerName)}</div>
                  <div class="item-meta">#${escapeHTML(m.receiptNo || '-')} • ${m.date} • ${escapeHTML(m.paymentMethod || 'نقدي')} • ${escapeHTML(m.note || '')}</div>
                </div>
                <div style="display:flex; align-items:center; gap:6px;">
                  <span class="badge badge-success">+ ${formatMoney(m.amount)}</span>
                  <button class="btn btn-sm btn-secondary" onclick="openManualReceiptModal('${m.id}')">الوصل</button>
                  <button class="btn btn-sm btn-danger" onclick="deleteManualPayment('${m.id}')">حذف</button>
                </div>
              </div>
            `).join('')}
            ${payList.slice(0, 50).map((p) => {
              const s = state.students.find((st) => st.id === p.studentId);
              return `
                <div class="att-row">
                  <div>
                    <div class="item-title" style="font-size:0.88rem">${escapeHTML(s?.name || 'طالب محذوف')}</div>
                    <div class="item-meta">#${escapeHTML(p.receiptNo || '-')} • ${p.date} • ${escapeHTML(p.paymentMethod || 'نقدي')} • ${escapeHTML(p.note || '')}</div>
                  </div>
                  <div style="display:flex; align-items:center; gap:6px;">
                    <span class="badge badge-success">+ ${formatMoney(p.amount)}</span>
                    <button class="btn btn-sm btn-secondary" onclick="openReceiptModal('${p.id}')">وصل القبض</button>
                  </div>
                </div>
              `;
            }).join('')}
          `
      }
      ${
        fin.teacherPayouts.length > 0
          ? `
          <div class="section-header" style="margin-top:16px;">
            <h2 class="section-title">سندات رواتب وسلف الكادر (${fin.teacherPayouts.length})</h2>
          </div>
          ${fin.teacherPayouts.slice(0, 30).map((tp) => {
            const t = state.teachers.find((x) => x.id === tp.teacherId);
            return `
              <div class="att-row">
                <div>
                  <div class="item-title" style="font-size:0.88rem">${escapeHTML(t?.name || 'أستاذ')} (${escapeHTML(tp.type)})</div>
                  <div class="item-meta">#${escapeHTML(tp.voucherNo || tp.id.slice(-4))} • ${tp.date} • ${escapeHTML(tp.note || '')}</div>
                </div>
                <div style="display:flex; align-items:center; gap:6px;">
                  <span class="badge badge-warning">${formatMoney(tp.amount)}</span>
                  <button class="btn btn-sm btn-secondary" onclick="openTeacherPayoutVoucherModal('${tp.id}')">السند</button>
                </div>
              </div>
            `;
          }).join('')}
          `
          : ''
      }
    `;
  } else {
    sub.innerHTML = `
      <div class="section-header">
        <h2 class="section-title">المصروفات (${fin.monthLabel})</h2>
        <button class="btn btn-sm btn-primary" onclick="openExpenseModal()">+ مصروف جديد</button>
      </div>
      ${
        fin.expenses.length === 0
          ? `<div class="empty-state">لا توجد مصروفات مسجّلة ${fin.isFiltered ? `في شهر ${fin.monthLabel}` : ''}.</div>`
          : fin.expenses
              .map((ex) => `
                <div class="att-row">
                  <div>
                    <div class="item-title" style="font-size:0.88rem">${escapeHTML(ex.title)}</div>
                    <div class="item-meta">#${escapeHTML(ex.voucherNo || '-')} • ${escapeHTML(ex.category)} • ${ex.date}${ex.recipient ? ` • ${escapeHTML(ex.recipient)}` : ''}</div>
                  </div>
                  <div style="display:flex; align-items:center; gap:6px;">
                    <span class="badge badge-danger">- ${formatMoney(ex.amount)}</span>
                    <button class="btn btn-sm btn-secondary" onclick="openExpenseVoucherModal('${ex.id}')">الوصل</button>
                    <button class="btn btn-sm btn-danger" onclick="deleteExpense('${ex.id}')">حذف</button>
                  </div>
                </div>
              `)
              .join('')
      }
    `;
  }
}

function exportFinanceCSV() {
  const fin = getFinanceSummaryForMonth(selectedFinanceMonth);
  const headers = ['النوع', 'التاريخ', 'رقم الوصل/السند', 'الاسم / الجهة', 'طريقة الدفع / التصنيف', 'البيان', 'المبلغ (د.ع)'];
  const rows = [];
  fin.payments.forEach((p) => {
    const s = state.students.find((x) => x.id === p.studentId);
    rows.push(['وارد - قسط طالب', p.date, p.receiptNo || '', s?.name || 'طالب', p.paymentMethod || 'نقدي', p.note || '', Number(p.amount) || 0]);
  });
  fin.manualPayments.forEach((m) => {
    rows.push(['وارد - دفعة عامة', m.date, m.receiptNo || '', m.payerName || '', m.paymentMethod || 'نقدي', m.note || '', Number(m.amount) || 0]);
  });
  fin.teacherPayouts.forEach((tp) => {
    const t = state.teachers.find((x) => x.id === tp.teacherId);
    rows.push([`صرف - ${tp.type}`, tp.date, tp.voucherNo || '', t?.name || 'أستاذ', tp.paymentMethod || 'نقدي', tp.note || '', -(Number(tp.amount) || 0)]);
  });
  fin.expenses.forEach((ex) => {
    rows.push(['مصروف معهد', ex.date, ex.voucherNo || '', ex.recipient || ex.title, ex.category || '', ex.title || '', -(Number(ex.amount) || 0)]);
  });
  rows.sort((a, b) => String(b[1] || '').localeCompare(String(a[1] || '')));
  rows.push(['الإجمالي الصافي', fin.monthLabel, '', '', '', `الوارد: ${fin.totalCollected} | المصروفات: ${fin.totalExpenses} | رواتب مسلمة: ${fin.totalSalariesPaidOut}`, fin.netInstitute]);

  const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `finance-${selectedFinanceMonth === 'all' ? todayISO() : selectedFinanceMonth}.csv`;
  a.click();
  showToast('تم تصدير الكشف المالي بنجاح ✓', 'success');
}

function openFinanceMonthlyReportModal() {
  const fin = getFinanceSummaryForMonth(selectedFinanceMonth);
  const targetMonth = selectedFinanceMonth === 'all' ? todayISO().slice(0, 7) : selectedFinanceMonth;
  const teacherRows = state.teachers.map((t) => {
    const st = calculateTeacherStats(t, `${targetMonth}-15`);
    return { name: t.name, subject: t.subject, salary: st.salary, paid: st.effectivePaidOut, rem: st.remainingSalary };
  });

  openModal(
    `التقرير المالي — ${fin.monthLabel}`,
    `
    <div class="official-doc">
      <div class="doc-header">
        <div class="doc-brand">
          <div class="doc-logo">${getInstituteLogoHtml(26)}</div>
          <div>
            <div style="font-weight:800; font-size:0.96rem; color:var(--primary);">${escapeHTML(state.settings.instituteName)}</div>
            <div style="font-size:0.72rem; color:var(--text-muted);">التقرير المالي الشامل • الفترة: ${escapeHTML(fin.monthLabel)}</div>
          </div>
        </div>
        <span class="doc-title-badge">تقرير مالي</span>
      </div>

      <div class="doc-grid" style="margin-bottom:10px;">
        <div class="doc-field"><div class="doc-field-label">إجمالي الوارد (${fin.payments.length + fin.manualPayments.length} وصل)</div><div class="doc-field-val" style="color:var(--success)">${formatMoney(fin.totalCollected)}</div></div>
        <div class="doc-field"><div class="doc-field-label">المصروفات (${fin.expenses.length} قيد)</div><div class="doc-field-val" style="color:var(--danger)">${formatMoney(fin.totalExpenses)}</div></div>
        <div class="doc-field"><div class="doc-field-label">الرواتب والسلف المسلمة (${fin.teacherPayouts.length})</div><div class="doc-field-val">${formatMoney(fin.totalSalariesPaidOut)}</div></div>
        <div class="doc-field"><div class="doc-field-label">رواتب الكادر المستحقة</div><div class="doc-field-val">${formatMoney(fin.totalSalaries)}</div></div>
        <div class="doc-field full"><div class="doc-field-label">الصافي المالي للفترة</div><div class="doc-field-val" style="color:var(--primary); font-size:1.05rem;">${formatMoney(fin.netInstitute)}</div></div>
      </div>

      ${
        teacherRows.length > 0
          ? `
            <div style="font-size:0.78rem; font-weight:800; color:var(--primary); margin-bottom:5px;">ملخص رواتب الكادر (${escapeHTML(targetMonth)})</div>
            <table class="report-table">
              <thead>
                <tr>
                  <th>الأستاذ</th>
                  <th>المستحق</th>
                  <th>المستلم</th>
                  <th>المتبقي</th>
                </tr>
              </thead>
              <tbody>
                ${teacherRows.map((r) => `
                  <tr>
                    <td>${escapeHTML(r.name)}</td>
                    <td>${formatMoney(r.salary)}</td>
                    <td>${formatMoney(r.paid)}</td>
                    <td><strong>${formatMoney(r.rem)}</strong></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `
          : ''
      }

      <div class="doc-signatures">
        <div>المحاسبة / الإدارة<div class="sig-line">الختم والتوقيع</div></div>
        <div>تاريخ التقرير<div class="sig-line">${todayISO()}</div></div>
      </div>
    </div>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;" class="no-print">
      <button type="button" class="btn btn-primary" onclick="window.print()">طباعة التقرير</button>
      <button type="button" class="btn btn-secondary" onclick="exportFinanceCSV()">تصدير Excel</button>
    </div>
  `
  );
}

function openNewPaymentReceiptModal() {
  const stuOpts = state.students.map((s) => `<option value="${s.id}">${escapeHTML(s.name)}</option>`).join('');
  openModal(
    'إصدار وصل استلام وقبض جديد',
    `
    <form onsubmit="saveNewPaymentReceiptForm(event)">
      <div class="form-group">
        <label class="form-label">نوع الوصل</label>
        <select name="studentId" class="select" onchange="document.getElementById('manual-payer-wrap').style.display = this.value ? 'none' : 'block';">
          <option value="">-- دفعة عامة (غير مرتبطة بطالب) --</option>
          ${stuOpts}
        </select>
      </div>
      <div id="manual-payer-wrap" class="form-group">
        <label class="form-label">اسم الدافع / الجهة</label>
        <input name="payerName" class="input" placeholder="مثال: ولي أمر / رسوم ملازم / اشتراك" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">رقم الهاتف (اختياري للواتساب)</label>
          <input type="tel" name="phone" class="input" placeholder="0770xxxxxxx" />
        </div>
        <div class="form-group">
          <label class="form-label">المبلغ (د.ع)</label>
          <input required type="number" min="1" name="amount" class="input" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">طريقة الدفع</label>
          <select name="paymentMethod" class="select">
            <option value="نقدي">نقدي</option>
            <option value="زين كاش">زين كاش</option>
            <option value="تحويل مصرفي">تحويل مصرفي</option>
            <option value="أخرى">أخرى</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">التاريخ</label>
          <input required type="date" name="date" class="input" value="${todayISO()}" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">البيان / الغرض من الدفع</label>
        <input required name="note" class="input" placeholder="مثال: قسط دراسي / رسوم تسجيل / ملازم" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">تأكيد وإصدار وصل الاستلام / القبض</button>
    </form>
    `
  );
}

function saveNewPaymentReceiptForm(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const studentId = fd.get('studentId');
  const amount = Number(fd.get('amount')) || 0;
  if (amount <= 0) return;

  if (studentId) {
    const s = state.students.find((x) => x.id === studentId);
    if (!s) return;
    s.paidAmount = (Number(s.paidAmount) || 0) + amount;
    const payment = {
      id: uid('p'),
      receiptNo: String(1001 + state.payments.length),
      studentId: s.id,
      amount,
      date: fd.get('date') || todayISO(),
      time: new Date().toTimeString().slice(0, 5),
      paymentMethod: fd.get('paymentMethod') || 'نقدي',
      note: fd.get('note').trim() || 'دفعة قسط'
    };
    state.payments.unshift(payment);
    saveState();
    renderCurrentView();
    showToast(`تم استلام ${formatMoney(amount)} من ${s.name}`, 'success');
    openReceiptModal(payment.id);
  } else {
    const payerName = fd.get('payerName').trim() || 'عميل / دافع';
    const item = {
      id: uid('mp'),
      receiptNo: String(4001 + (state.manualPayments || []).length),
      payerName,
      phone: fd.get('phone').trim(),
      amount,
      date: fd.get('date') || todayISO(),
      time: new Date().toTimeString().slice(0, 5),
      paymentMethod: fd.get('paymentMethod') || 'نقدي',
      note: fd.get('note').trim()
    };
    if (!state.manualPayments) state.manualPayments = [];
    state.manualPayments.unshift(item);
    saveState();
    renderCurrentView();
    showToast(`تم إصدار وصل استلام بمبلغ ${formatMoney(amount)}`, 'success');
    openManualReceiptModal(item.id);
  }
}

function openManualReceiptModal(id) {
  const m = (state.manualPayments || []).find((x) => x.id === id);
  if (!m) return;
  openModal(
    'وصل استلام وقبض رسمي',
    `
    <div class="official-doc">
      <div class="doc-header">
        <div class="doc-brand">
          <div class="doc-logo">${getInstituteLogoHtml(26)}</div>
          <div>
            <div style="font-weight:800; font-size:0.98rem; color:var(--primary);">${escapeHTML(state.settings.instituteName)}</div>
            <div style="font-size:0.72rem; color:var(--text-muted);">رقم الوصل: #${escapeHTML(m.receiptNo || '-')} • ${escapeHTML(m.date)} ${m.time ? `(${formatTime12h(m.time)})` : ''}</div>
          </div>
        </div>
        <span class="doc-title-badge">وصل استلام / قبض</span>
      </div>
      <div class="doc-amount-box">
        <span style="font-size:0.84rem; font-weight:700;">المبلغ المستلم</span>
        <strong style="font-size:1.25rem; color:var(--success);">${formatMoney(m.amount)}</strong>
      </div>
      <div class="doc-grid">
        <div class="doc-field full"><div class="doc-field-label">استلمنا من السيد / الجهة</div><div class="doc-field-val">${escapeHTML(m.payerName)}</div></div>
        <div class="doc-field"><div class="doc-field-label">طريقة الدفع</div><div class="doc-field-val">${escapeHTML(m.paymentMethod || 'نقدي')}</div></div>
        <div class="doc-field"><div class="doc-field-label">التاريخ</div><div class="doc-field-val">${escapeHTML(m.date)}</div></div>
        <div class="doc-field full"><div class="doc-field-label">وذلك عن</div><div class="doc-field-val">${escapeHTML(m.note || '-')}</div></div>
      </div>
      <div class="doc-signatures">
        <div>توقيع المستلم (المعهد)<div class="sig-line">الختم والتوقيع</div></div>
        <div>توقيع الدافع<div class="sig-line">الاسم والتوقيع</div></div>
      </div>
    </div>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;" class="no-print">
      <button class="btn btn-primary" onclick="window.print()">طباعة الوصل</button>
      <button class="btn btn-whatsapp" onclick="openWhatsApp('${escapeHTML(m.phone || '')}', 'وصل استلام وقبض رسمي - ${escapeHTML(state.settings.instituteName)}\\nرقم الوصل: #${escapeHTML(m.receiptNo || '-')}\\nالاسم: ${escapeHTML(m.payerName)}\\nالمبلغ: ${formatMoney(m.amount)}\\nالبيان: ${escapeHTML(m.note || '')}\\nالتاريخ: ${m.date}')">إرسال واتساب</button>
    </div>
    `
  );
}

function deleteManualPayment(id) {
  if (!confirm('حذف وصل الاستلام هذا؟')) return;
  state.manualPayments = (state.manualPayments || []).filter((x) => x.id !== id);
  saveState();
  renderFinanceView();
}

function openExpenseModal() {
  openModal(
    'تسجيل مصروفات المعهد',
    `
    <form onsubmit="saveExpenseForm(event)">
      <div class="form-group">
        <label class="form-label">بيان المصروف</label>
        <input required name="title" class="input" placeholder="مثال: فاتورة كهرباء / إيجار / قرطاسية" />
      </div>
      <div class="form-group">
        <label class="form-label">المستلم / الجهة</label>
        <input name="recipient" class="input" placeholder="اختياري..." />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">التصنيف</label>
          <select name="category" class="select">
            <option value="إيجار">إيجار</option>
            <option value="كهرباء ومولدة">كهرباء ومولدة</option>
            <option value="قرطاسية">قرطاسية</option>
            <option value="خدمات وتنظيف">خدمات وتنظيف</option>
            <option value="أخرى">أخرى</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">المبلغ (د.ع)</label>
          <input required type="number" min="1" name="amount" class="input" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">طريقة الدفع</label>
          <select name="paymentMethod" class="select">
            <option value="نقدي">نقدي</option>
            <option value="زين كاش">زين كاش</option>
            <option value="تحويل مصرفي">تحويل مصرفي</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">التاريخ</label>
          <input required type="date" name="date" class="input" value="${todayISO()}" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">ملاحظات إضافية</label>
        <input name="note" class="input" placeholder="اختياري..." />
      </div>
      <button type="submit" class="btn btn-primary btn-block">حفظ المصروف وإصدار الوصل</button>
    </form>
  `
  );
}

function saveExpenseForm(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const item = {
    id: uid('ex'),
    voucherNo: String(2001 + state.expenses.length),
    title: fd.get('title').trim(),
    recipient: fd.get('recipient').trim(),
    category: fd.get('category'),
    paymentMethod: fd.get('paymentMethod') || 'نقدي',
    amount: Number(fd.get('amount')) || 0,
    date: fd.get('date'),
    time: new Date().toTimeString().slice(0, 5),
    note: fd.get('note').trim()
  };
  state.expenses.unshift(item);
  saveState();
  showToast('تم تسجيل المصروف بنجاح', 'success');
  renderCurrentView();
  openExpenseVoucherModal(item.id);
}

function openExpenseVoucherModal(expenseId) {
  const ex = state.expenses.find((x) => x.id === expenseId);
  if (!ex) return;
  openModal(
    'وصل صرف مصروفات',
    `
    <div class="official-doc">
      <div class="doc-header">
        <div class="doc-brand">
          <div class="doc-logo">${getInstituteLogoHtml(26)}</div>
          <div>
            <div style="font-weight:800; font-size:0.98rem; color:var(--primary);">${escapeHTML(state.settings.instituteName)}</div>
            <div style="font-size:0.72rem; color:var(--text-muted);">رقم السند: #${escapeHTML(ex.voucherNo || ex.id.slice(-4))} • ${escapeHTML(ex.date)} ${ex.time ? `(${formatTime12h(ex.time)})` : ''}</div>
          </div>
        </div>
        <span class="doc-title-badge payout">وصل مصروفات</span>
      </div>
      <div class="doc-amount-box payout">
        <span style="font-size:0.84rem; font-weight:700;">مبلغ المصروف</span>
        <strong style="font-size:1.25rem; color:var(--danger);">${formatMoney(ex.amount)}</strong>
      </div>
      <div class="doc-grid">
        <div class="doc-field full"><div class="doc-field-label">بيان المصروف</div><div class="doc-field-val">${escapeHTML(ex.title)}</div></div>
        <div class="doc-field"><div class="doc-field-label">المستلم</div><div class="doc-field-val">${escapeHTML(ex.recipient || '-')}</div></div>
        <div class="doc-field"><div class="doc-field-label">التصنيف</div><div class="doc-field-val">${escapeHTML(ex.category)}</div></div>
        <div class="doc-field"><div class="doc-field-label">طريقة الدفع</div><div class="doc-field-val">${escapeHTML(ex.paymentMethod || 'نقدي')}</div></div>
        <div class="doc-field"><div class="doc-field-label">ملاحظات</div><div class="doc-field-val">${escapeHTML(ex.note || '-')}</div></div>
      </div>
      <div class="doc-signatures">
        <div>توقيع المستلم<div class="sig-line">الاسم والتوقيع</div></div>
        <div>إدارة المعهد<div class="sig-line">الختم والتوقيع</div></div>
      </div>
    </div>
    <button class="btn btn-primary btn-block no-print" onclick="window.print()">طباعة وصل المصروف</button>
    `
  );
}

function deleteExpense(expenseId) {
  if (!confirm('حذف هذا المصروف؟')) return;
  state.expenses = state.expenses.filter((x) => x.id !== expenseId);
  saveState();
  renderFinanceView();
}

/* ==========================================================================
   SETTINGS (LOGO, SHIFT HOURS, ACADEMIC YEAR, ADMIN PHONE), PIN & BACKUP
   ========================================================================== */
let tempInstituteLogoData = null;

async function handleInstituteLogoInput(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const dataUrl = await compressImageToDataUrl(file, 240, 0.85);
    tempInstituteLogoData = dataUrl;
    const prev = document.getElementById('logo-upload-preview');
    if (prev) prev.innerHTML = `<img src="${dataUrl}" alt="شعار المعهد" />`;
    showToast('تم تحميل شعار المعهد — اضغط حفظ الإعدادات للتطبيق', 'success');
  } catch {
    showToast('تعذر قراءة الشعار، اختر صورة صالحة', 'error');
  }
}

function resetInstituteLogoTemp() {
  tempInstituteLogoData = '';
  const prev = document.getElementById('logo-upload-preview');
  if (prev) prev.innerHTML = defaultGradCapSvg(26);
}

function openSettingsModal() {
  const s = state.settings;
  tempInstituteLogoData = s.instituteLogo || '';
  openModal(
    'الإعدادات والنسخ الاحتياطي',
    `
    <form onsubmit="saveSettingsForm(event)">
      <div class="form-group">
        <label class="form-label">شعار المعهد (يظهر بالواجهة والوصولات والاستمارات والهويات)</label>
        <div class="logo-upload-row">
          <div id="logo-upload-preview" class="logo-upload-preview">${getInstituteLogoHtml(26)}</div>
          <div style="display:flex; flex-direction:column; gap:6px; flex:1;">
            <label class="btn btn-sm btn-secondary" style="cursor:pointer;">
              رفع / تغيير الشعار
              <input type="file" accept="image/*" hidden onchange="handleInstituteLogoInput(event)" />
            </label>
            <button type="button" class="btn btn-sm btn-danger" onclick="resetInstituteLogoTemp()">إعادة الشعار الافتراضي</button>
          </div>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">اسم المعهد</label>
        <input required name="instituteName" class="input" value="${escapeHTML(s.instituteName)}" />
      </div>

      <div class="form-group">
        <label class="form-label">رقم واتساب إدارة المعهد (لتنبيهات الأقساط والدوام)</label>
        <input type="tel" name="adminPhone" class="input" placeholder="0770xxxxxxx" value="${escapeHTML(s.adminPhone || '')}" />
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">بداية الدوام الرسمي</label>
          <input required type="time" name="shiftStart" class="input" value="${escapeHTML(s.shiftStart || '15:00')}" />
        </div>
        <div class="form-group">
          <label class="form-label">نهاية الدوام الرسمي</label>
          <input required type="time" name="shiftEnd" class="input" value="${escapeHTML(s.shiftEnd || '20:30')}" />
        </div>
      </div>

      <hr style="border:none; border-top:1px dashed var(--border); margin:12px 0;" />
      <div class="item-meta" style="font-weight:800; color:var(--primary); margin-bottom:8px;">مواعيد السنة الدراسية والتسجيل</div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">العام الدراسي</label>
          <input name="academicYearName" class="input" placeholder="2026 - 2027" value="${escapeHTML(s.academicYearName || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">عدد أشهر السنة</label>
          <input required type="number" min="1" max="24" name="academicMonths" class="input" value="${s.academicMonths || 10}" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">بداية السنة الدراسية</label>
          <input type="date" name="academicStartDate" class="input" value="${escapeHTML(s.academicStartDate || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">نهاية السنة الدراسية</label>
          <input type="date" name="academicEndDate" class="input" value="${escapeHTML(s.academicEndDate || '')}" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">بدء استقبال التسجيل</label>
          <input type="date" name="registrationOpenDate" class="input" value="${escapeHTML(s.registrationOpenDate || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">إغلاق التسجيل</label>
          <input type="date" name="registrationCloseDate" class="input" value="${escapeHTML(s.registrationCloseDate || '')}" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">تنبيه القسط قبل (أيام)</label>
          <input type="number" min="1" max="30" name="installmentAlertDays" class="input" value="${s.installmentAlertDays || 7}" />
        </div>
        <div class="form-group">
          <label class="form-label">أساس نسبة الراتب</label>
          <select name="salaryBasis" class="select">
            <option value="paid" ${s.salaryBasis === 'paid' ? 'selected' : ''}>الأقساط المدفوعة</option>
            <option value="total" ${s.salaryBasis === 'total' ? 'selected' : ''}>إجمالي الأقساط</option>
          </select>
        </div>
      </div>
      <div class="form-group" style="display:flex; align-items:center; gap:8px;">
        <input type="checkbox" id="chk-auto-wa" name="autoWhatsAppOnCheckout" ${s.autoWhatsAppOnCheckout !== false ? 'checked' : ''} />
        <label for="chk-auto-wa" style="font-size:0.84rem; font-weight:700;">فتح تنبيه الواتساب تلقائياً للمدرس بعد تسجيل الخروج</label>
      </div>
      <div class="form-group">
        <label class="form-label">رمز قفل الأمان (PIN) — اتركه فارغاً لإلغاء القفل</label>
        <input type="password" inputmode="numeric" maxlength="6" name="pinCode" class="input" placeholder="مثال: 1234" value="${escapeHTML(s.pinCode || '')}" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">حفظ الإعدادات</button>
    </form>

    <hr style="border:none; border-top:1px solid var(--border); margin:16px 0;" />
    <div style="display:flex; flex-direction:column; gap:8px;">
      <button class="btn btn-primary btn-block" onclick="openCloudSettingsModal()">☁ الربط السحابي والمزامنة (Firebase)</button>
      <button class="btn btn-secondary btn-block" onclick="exportBackup()">تصدير نسخة احتياطية (JSON)</button>
      <label class="btn btn-secondary btn-block" style="cursor:pointer;">
        استيراد نسخة احتياطية
        <input type="file" accept=".json" hidden onchange="importBackup(event)" />
      </label>
      <button class="btn btn-amber btn-block" onclick="forceRefreshApp()">تحديث التطبيق (جلب آخر نسخة)</button>
      <button class="btn btn-danger btn-block" onclick="clearAllData()">تصفير البرنامج بالكامل (حذف كل البيانات)</button>
      <button class="btn btn-secondary btn-block" onclick="resetDemoData()">استرجاع البيانات التجريبية</button>
    </div>
  `
  );
}

function saveSettingsForm(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const startD = fd.get('academicStartDate');
  const endD = fd.get('academicEndDate');
  const monthsVal = Number(fd.get('academicMonths')) || (startD && endD ? monthsBetweenISO(startD, endD) : 10);

  state.settings.instituteName = fd.get('instituteName').trim();
  if (tempInstituteLogoData !== null) {
    state.settings.instituteLogo = tempInstituteLogoData;
  }
  state.settings.adminPhone = fd.get('adminPhone').trim();
  state.settings.shiftStart = fd.get('shiftStart') || '15:00';
  state.settings.shiftEnd = fd.get('shiftEnd') || '20:30';
  state.settings.academicYearName = fd.get('academicYearName').trim();
  state.settings.academicStartDate = startD;
  state.settings.academicEndDate = endD;
  state.settings.academicMonths = Math.max(1, monthsVal);
  state.settings.registrationOpenDate = fd.get('registrationOpenDate');
  state.settings.registrationCloseDate = fd.get('registrationCloseDate');
  state.settings.installmentAlertDays = Math.max(1, Number(fd.get('installmentAlertDays')) || 7);
  state.settings.salaryBasis = fd.get('salaryBasis');
  state.settings.autoWhatsAppOnCheckout = Boolean(fd.get('autoWhatsAppOnCheckout'));
  state.settings.pinCode = fd.get('pinCode').trim();

  saveState();
  closeModal();
  showToast('تم حفظ الإعدادات وتحديث الشعار ومواعيد الدوام', 'success');
  renderCurrentView();
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `institute-backup-${todayISO()}.json`;
  a.click();
  showToast('تم تنزيل النسخة الاحتياطية', 'success');
}

function importBackup(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      const def = getDefaultState();
      state = {
        ...def,
        ...parsed,
        settings: { ...def.settings, ...(parsed.settings || {}) },
        teacherAdjustments: parsed.teacherAdjustments || [],
        attendanceTimes: parsed.attendanceTimes || {},
        attendanceTeachers: parsed.attendanceTeachers || {},
        attendanceDurations: parsed.attendanceDurations || {}
      };
      saveState();
      closeModal();
      showToast('تم استيراد البيانات بنجاح', 'success');
      renderCurrentView();
    } catch {
      showToast('ملف النسخة الاحتياطية غير صالح', 'error');
    }
  };
  reader.readAsText(file);
}

function clearAllData() {
  if (!confirm('تحذير: سيتم مسح جميع الطلاب والصفوف والأساتذة والأقساط والحضور والدرجات ليصبح البرنامج فارغاً تماماً. هل أنت متأكد؟')) return;
  state = {
    settings: { ...state.settings },
    teachers: [],
    classes: [],
    students: [],
    payments: [],
    expenses: [],
    manualPayments: [],
    notifications: [],
    teacherPayouts: [],
    teacherAdjustments: [],
    attendance: {},
    attendanceTimes: {},
    attendanceTeachers: {},
    attendanceDurations: {},
    exams: [],
    staffLogs: []
  };
  selectedAttClassId = '';
  try {
    localStorage.setItem('institute_checkins_cleared_at', String(Date.now()));
    localStorage.removeItem('institute_processed_checkins_v1');
  } catch {}
  saveState();
  closeModal();
  showToast('تم تصفير البرنامج بالكامل، يمكنك الآن إضافة بياناتك', 'success');
  renderCurrentView();
}

function forceRefreshApp() {
  if ('caches' in window) {
    caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).finally(() => {
      window.location.reload();
    });
  } else {
    window.location.reload();
  }
}

function resetDemoData() {
  if (!confirm('هل تريد استرجاع البيانات التجريبية الافتراضية؟')) return;
  state = getDefaultState();
  saveState();
  closeModal();
  showToast('تمت إعادة ضبط البيانات التجريبية', 'success');
  renderCurrentView();
}

function initPinLock() {
  const pin = state.settings.pinCode;
  const overlay = document.getElementById('pin-lock-overlay');
  if (!pin) {
    overlay.hidden = true;
    return;
  }
  overlay.hidden = false;
  const input = document.getElementById('pin-lock-input');
  const submit = document.getElementById('pin-lock-submit');
  const tryUnlock = () => {
    if (input.value === pin) {
      overlay.hidden = true;
      input.value = '';
    } else {
      showToast('رمز PIN غير صحيح', 'error');
      input.value = '';
    }
  };
  submit.onclick = tryUnlock;
  input.onkeydown = (e) => {
    if (e.key === 'Enter') tryUnlock();
  };
}

/* ==========================================================================
   DEDICATED WALL QR TEACHER CHECK-IN KIOSK & DEEP-LINK HANDLER
   ========================================================================== */
const KIOSK_LAST_QR_KEY = 'institute_kiosk_last_qr_v1';
const KIOSK_DAILY_KEY = 'institute_kiosk_daily_v1';

let wallKioskState = null;

function getKioskDailyStore() {
  try {
    const raw = localStorage.getItem(KIOSK_DAILY_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveKioskDailyStore(store) {
  try {
    localStorage.setItem(KIOSK_DAILY_KEY, JSON.stringify(store));
  } catch {}
}

function getKioskScopeKey(kiosk) {
  const today = todayISO();
  const scope = kiosk.fb?.c || kiosk.instituteName || 'default';
  return `${today}::${scope}`;
}

function getKioskOpenEntry(kiosk, teacher) {
  const today = todayISO();
  // Prefer live cloud openTeachers map if available for today
  if (kiosk.cloudOpenTeachers && kiosk.cloudOpenDate === today) {
    const live = kiosk.cloudOpenTeachers[teacher.id];
    if (live && live.checkIn) return { checkIn: live.checkIn, source: 'cloud' };
  }
  const store = getKioskDailyStore();
  const dayMap = store[getKioskScopeKey(kiosk)] || {};
  const localRec = dayMap[teacher.id] || dayMap[teacher.barcode];
  if (localRec && localRec.checkIn && !localRec.checkOut) {
    return { checkIn: localRec.checkIn, source: 'local' };
  }
  return null;
}

function setKioskLocalEntry(kiosk, teacher, entry) {
  const store = getKioskDailyStore();
  const scopeKey = getKioskScopeKey(kiosk);
  if (!store[scopeKey]) store[scopeKey] = {};
  store[scopeKey][teacher.id] = entry;
  if (teacher.barcode) store[scopeKey][teacher.barcode] = entry;
  // Prune old dates (keep last 7 keys)
  const keys = Object.keys(store);
  if (keys.length > 7) {
    keys.slice(0, keys.length - 7).forEach((k) => delete store[k]);
  }
  saveKioskDailyStore(store);
}

function parseCompactRosterObj(wObj) {
  if (!wObj || typeof wObj !== 'object') return null;
  const teachers = Array.isArray(wObj.t)
    ? wObj.t
        .filter((row) => Array.isArray(row) && row.length >= 2)
        .map((row, idx) => ({
          id: String(row[0] || `t_${idx + 1}`),
          name: String(row[1] || ''),
          subject: String(row[2] || ''),
          barcode: String(row[3] || `TCH-${1001 + idx}`)
        }))
    : [];
  return {
    instituteName: String(wObj.i || ''),
    shiftStart: String(wObj.s || '15:00'),
    shiftEnd: String(wObj.e || '20:30'),
    adminPhone: String(wObj.a || ''),
    teachers
  };
}

function isThisDeviceAdminForQr(fbParams, compactRoster) {
  const hasSavedAdminData = Boolean(localStorage.getItem(STORAGE_KEY));
  if (!hasSavedAdminData) return false;

  const localCloud = typeof getCloudConfig === 'function' ? getCloudConfig() : null;
  if (fbParams && fbParams.p && localCloud?.enabled && localCloud.projectId === fbParams.p) {
    return true;
  }
  if (compactRoster && compactRoster.teachers?.length) {
    const localBarcodes = new Set((state.teachers || []).map((t) => `${t.name}::${t.barcode}`));
    const matches = compactRoster.teachers.some((t) => localBarcodes.has(`${t.name}::${t.barcode}`));
    if (matches) return true;
  }
  if (!fbParams && !compactRoster) {
    return true;
  }
  return false;
}

function closeWallKiosk() {
  const overlay = document.getElementById('wall-kiosk-overlay');
  if (overlay) overlay.hidden = true;
  wallKioskState = null;
}

function renderWallKiosk() {
  const overlay = document.getElementById('wall-kiosk-overlay');
  const container = document.getElementById('wall-kiosk-content');
  if (!overlay || !container || !wallKioskState) return;
  overlay.hidden = false;

  const k = wallKioskState;
  const hasAdminHere = Boolean(localStorage.getItem(STORAGE_KEY));

  // Case 1: Old printed wall QR scanned on a fresh teacher phone
  if (k.mode === 'legacy_missing') {
    container.innerHTML = `
      <div class="kiosk-hero">
        <div style="width:54px; height:54px; border-radius:16px; background:rgba(255,255,255,0.18); margin:0 auto 8px; display:grid; place-items:center;">
          ${defaultGradCapSvg(30)}
        </div>
        <h1 class="kiosk-hero-title">بوابة تسجيل حضور الكادر</h1>
        <div class="kiosk-hero-sub">باركود الحائط يحتاج تحديثاً من جهاز الإدارة</div>
      </div>
      <div class="kiosk-result-card">
        <div style="font-size:2rem; margin-bottom:6px;">⚠️</div>
        <h2 style="margin:0 0 8px; font-size:1rem; color:var(--text);">ملصق الباركود هذا قديم ولا يحتوي على أسماء مدرسي معهدك</h2>
        <p class="item-meta" style="font-size:0.84rem; line-height:1.7; margin:0 0 14px;">
          لتجنب ظهور أسماء تجريبية، يرجى من إدارة المعهد فتح التطبيق بعد التحديث والذهاب إلى:
          <br/><strong>الكادر ← ملصق باركود الحائط</strong>
          <br/>ثم طباعة الملصق الجديد (ويُفضّل تفعيل الربط السحابي Firebase لتصل التسجيلات تلقائياً لجهاز الإدارة).
        </p>
        <button type="button" class="btn btn-primary btn-block" onclick="window.location.reload()">إعادة المحاولة</button>
      </div>
    `;
    return;
  }

  const cloudPillHtml = k.cloudLive
    ? `<span class="kiosk-pill cloud-ok">● متصل بسحابة الإدارة</span>`
    : k.fb
      ? `<span class="kiosk-pill cloud-ok">● جاهز للإرسال السحابي</span>`
      : `<span class="kiosk-pill local-warn">○ وضع محلي / واتساب</span>`;

  const headerHtml = `
    <div class="kiosk-hero">
      <div style="width:54px; height:54px; border-radius:16px; background:rgba(255,255,255,0.18); margin:0 auto 8px; display:grid; place-items:center;">
        ${defaultGradCapSvg(30)}
      </div>
      <h1 class="kiosk-hero-title">${escapeHTML(k.instituteName || 'بوابة المعهد')}</h1>
      <div class="kiosk-hero-sub">تسجيل الدخول والخروج • الدوام: ${formatTime12h(k.shiftStart)} - ${formatTime12h(k.shiftEnd)}</div>
      <div class="kiosk-status-row">
        ${cloudPillHtml}
        <span class="kiosk-pill">${todayISO()}</span>
      </div>
    </div>
  `;

  // Case 2: Result screen after teacher tapped their card
  if (k.lastResult) {
    const r = k.lastResult;
    const isOut = r.action === 'out';
    const waText = isOut
      ? `إشعار خروج مدرس - ${k.instituteName}\nالأستاذ: ${r.teacher.name} (${r.teacher.subject})\nالتاريخ: ${r.date}\nالدخول: ${formatTime12h(r.checkIn)} | الخروج: ${formatTime12h(r.checkOut)}\nمدة التواجد: ${r.durationText}`
      : `إشعار دخول مدرس - ${k.instituteName}\nالأستاذ: ${r.teacher.name} (${r.teacher.subject})\nالتاريخ: ${r.date}\nوقت الدخول: ${formatTime12h(r.checkIn)}`;
    const waSafe = waText.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n');

    let syncNoteHtml = '';
    if (r.syncStatus === 'sending') {
      syncNoteHtml = `<div class="kiosk-sync-note warn">⏳ جاري إرسال السجل إلى جهاز الإدارة عبر السحابة...</div>`;
    } else if (r.syncStatus === 'sent') {
      syncNoteHtml = `<div class="kiosk-sync-note ok">☁️ تم إرسال تسجيل ${isOut ? 'الخروج' : 'الدخول'} والإشعار إلى جهاز الإدارة بنجاح ✓</div>`;
    } else if (r.syncStatus === 'error') {
      syncNoteHtml = `<div class="kiosk-sync-note err">⚠️ تم الحفظ على هاتفك، لكن تعذر الإرسال السحابي (${escapeHTML(r.syncError || 'تحقق من الإنترنت')}). يمكنك الإرسال بالواتساب أدناه.</div>`;
    } else {
      syncNoteHtml = `<div class="kiosk-sync-note warn">تم تسجيل الوقت على هاتفك.${k.adminPhone ? ' اضغط الزر الأخضر أدناه لإرسال الإشعار للإدارة عبر واتساب.' : ' لتسجيل الحضور تلقائياً على جهاز الإدارة، يُرجى تفعيل الربط السحابي (Firebase) في جهاز الإدارة.'}</div>`;
    }

    container.innerHTML = `
      ${headerHtml}
      <div class="kiosk-result-card">
        <div class="kiosk-result-badge ${isOut ? 'out' : 'in'}">
          ${isOut ? '✓ تم تسجيل الخروج بنجاح' : '✓ تم تسجيل الدخول بنجاح'}
        </div>
        <div style="display:flex; justify-content:center; margin:4px 0 8px;">
          ${getAvatarHtml('', r.teacher.name, 'id-card-photo')}
        </div>
        <h2 style="margin:0; font-size:1.15rem;">${escapeHTML(r.teacher.name)}</h2>
        <div class="item-meta" style="margin-bottom:10px;">${escapeHTML(r.teacher.subject)} • ${escapeHTML(r.date)}</div>

        <div class="doc-grid">
          <div class="doc-field">
            <div class="doc-field-label">وقت الدخول</div>
            <div class="doc-field-val" style="color:var(--success)">${formatTime12h(r.checkIn)}</div>
          </div>
          <div class="doc-field">
            <div class="doc-field-label">وقت الخروج</div>
            <div class="doc-field-val" style="color:var(--danger)">${r.checkOut ? formatTime12h(r.checkOut) : 'متواجد الآن'}</div>
          </div>
          ${isOut ? `<div class="doc-field full"><div class="doc-field-label">مدة التواجد بالمعهد</div><div class="doc-field-val">${escapeHTML(r.durationText)}</div></div>` : ''}
        </div>

        ${syncNoteHtml}

        <div style="display:flex; flex-direction:column; gap:8px; margin-top:12px;">
          ${k.adminPhone ? `<button type="button" class="btn btn-whatsapp btn-block" onclick="openWhatsApp('${escapeHTML(k.adminPhone)}', '${waSafe}')">إرسال إشعار ${isOut ? 'الخروج' : 'الدخول'} للإدارة (واتساب)</button>` : ''}
          <button type="button" class="btn btn-secondary btn-block" onclick="wallKioskState.lastResult = null; renderWallKiosk()">العودة لقائمة المدرسين</button>
        </div>
      </div>
    `;
    return;
  }

  // Case 3: Teacher selection grid
  const loadingHtml = k.loadingCloud
    ? `<div class="kiosk-sync-note warn" style="margin:0;">⏳ جاري تحديث قائمة المدرسين وحالة الدوام من سحابة المعهد...</div>`
    : '';

  const savedSelfCode = localStorage.getItem(SELF_TEACHER_KEY) || '';
  const pinnedTeacher = k.teachers.find((t) => t.barcode && t.barcode.toLowerCase() === savedSelfCode.toLowerCase());

  let pinnedHtml = '';
  if (pinnedTeacher) {
    const openRec = getKioskOpenEntry(k, pinnedTeacher);
    const isIn = Boolean(openRec);
    pinnedHtml = `
      <div class="kiosk-pinned-box">
        <div class="item-meta" style="font-weight:800; color:var(--primary); margin-bottom:8px;">⭐ بطاقتك السريعة</div>
        <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
          <div style="display:flex; align-items:center; gap:10px; min-width:0;">
            ${getAvatarHtml('', pinnedTeacher.name, 'avatar-circle')}
            <div style="min-width:0;">
              <div style="font-weight:800; font-size:0.95rem;">${escapeHTML(pinnedTeacher.name)}</div>
              <div class="item-meta">${escapeHTML(pinnedTeacher.subject)}${isIn ? ` • دخل ${formatTime12h(openRec.checkIn)}` : ''}</div>
            </div>
          </div>
          <button type="button" class="btn ${isIn ? 'btn-danger' : 'btn-primary'}" onclick="handleKioskTeacherSelect('${escapeHTML(pinnedTeacher.id)}')">
            ${isIn ? 'تسجيل خروج' : 'تسجيل دخول'}
          </button>
        </div>
      </div>
    `;
  }

  const cardsHtml = k.teachers.map((t) => {
    const openRec = getKioskOpenEntry(k, t);
    const isIn = Boolean(openRec);
    return `
      <button type="button" class="teacher-pick-card ${isIn ? 'in-now' : ''}" onclick="handleKioskTeacherSelect('${escapeHTML(t.id)}')">
        ${getAvatarHtml('', t.name, 'id-card-photo')}
        <strong style="font-size:0.88rem; color:var(--text);">${escapeHTML(t.name)}</strong>
        <span class="item-meta">${escapeHTML(t.subject)}${isIn ? ` • دخل ${formatTime12h(openRec.checkIn)}` : ''}</span>
        <span class="badge ${isIn ? 'badge-danger' : 'badge-success'}">${isIn ? 'اضغط لتسجيل الخروج' : 'اضغط لتسجيل الدخول'}</span>
      </button>
    `;
  }).join('');

  let emptyFallbackHtml = '';
  if (!cardsHtml) {
    if (k.loadingCloud) {
      emptyFallbackHtml = '<div class="empty-state" style="grid-column:1/-1;">⏳ جاري تحميل أسماء المدرسين من سحابة المعهد...</div>';
    } else if (k.cloudErrorReason === 'permission-denied') {
      emptyFallbackHtml = '<div class="empty-state" style="grid-column:1/-1;">تعذر قراءة قائمة المدرسين من السحابة بسبب قواعد الحماية.<br/>من جهاز الإدارة: افتح <strong>الإعدادات ← الربط السحابي</strong>، انسخ قواعد الحماية المحدّثة إلى Firestore Rules، ثم أعد طباعة ملصق الحائط.</div>';
    } else if (k.cloudErrorReason === 'not_found') {
      emptyFallbackHtml = '<div class="empty-state" style="grid-column:1/-1;">لم تُرفع قائمة المدرسين إلى السحابة بعد.<br/>من جهاز الإدارة: اضغط <strong>↑ رفع البيانات للسحابة</strong> ثم أعد المحاولة.</div>';
    } else if (k.cloudErrorReason === 'timeout' || k.cloudErrorReason === 'network_error') {
      emptyFallbackHtml = '<div class="empty-state" style="grid-column:1/-1;">تعذر الاتصال بالسحابة حالياً — تحقق من الإنترنت وأعد المحاولة.<br/><button type="button" class="btn btn-sm btn-primary" style="margin-top:8px;" onclick="window.location.reload()">إعادة المحاولة</button></div>';
    } else {
      emptyFallbackHtml = '<div class="empty-state" style="grid-column:1/-1;">لم يتم العثور على أسماء مدرسين. تأكد من إضافة المدرسين في جهاز الإدارة وإعادة طباعة الملصق.</div>';
    }
  }

  container.innerHTML = `
    ${headerHtml}
    ${loadingHtml}
    ${pinnedHtml}
    <div class="card" style="margin:0;">
      <div style="text-align:center; margin-bottom:8px;">
        <strong style="font-size:0.94rem; color:var(--text);">اختر اسمك لتسجيل الدخول أو الخروج</strong>
        <div class="item-meta">يُحسب الوقت تلقائياً عند الضغط على بطاقتك</div>
      </div>
      <div class="teacher-pick-grid">
        ${cardsHtml || emptyFallbackHtml}
      </div>
    </div>
    ${hasAdminHere ? `<div class="kiosk-footer-actions"><button type="button" class="btn btn-sm btn-secondary" onclick="closeWallKiosk()">فتح لوحة الإدارة</button></div>` : ''}
  `;
}

async function handleKioskTeacherSelect(teacherId, forcedAction = null) {
  if (!wallKioskState) return;
  const k = wallKioskState;
  const teacher = k.teachers.find((t) => t.id === teacherId || String(t.barcode).toLowerCase() === String(teacherId).toLowerCase());
  if (!teacher) {
    showToast('لم يتم العثور على بيانات المدرس', 'error');
    return;
  }

  localStorage.setItem(SELF_TEACHER_KEY, teacher.barcode || teacher.id);
  const today = todayISO();
  const nowTime = new Date().toTimeString().slice(0, 5);
  const openRec = getKioskOpenEntry(k, teacher);
  const action = forcedAction || (openRec ? 'out' : 'in');

  let checkInTime = nowTime;
  let checkOutTime = null;
  let workedMinutes = 0;

  if (action === 'out') {
    checkInTime = openRec?.checkIn || nowTime;
    checkOutTime = nowTime;
    workedMinutes = calcWorkedMinutes(checkInTime, checkOutTime);
    setKioskLocalEntry(k, teacher, { checkIn: checkInTime, checkOut: checkOutTime });
    if (k.cloudOpenTeachers && k.cloudOpenTeachers[teacher.id]) {
      delete k.cloudOpenTeachers[teacher.id];
    }
  } else {
    checkInTime = nowTime;
    checkOutTime = null;
    setKioskLocalEntry(k, teacher, { checkIn: checkInTime, checkOut: null });
    if (k.cloudOpenTeachers) {
      k.cloudOpenTeachers[teacher.id] = { checkIn: checkInTime };
      k.cloudOpenDate = today;
    }
  }

  playNotifChime();
  k.lastResult = {
    action,
    teacher,
    date: today,
    checkIn: checkInTime,
    checkOut: checkOutTime,
    workedMinutes,
    durationText: checkOutTime ? formatMinutesText(workedMinutes) : 'متواجد الآن',
    syncStatus: k.fb ? 'sending' : 'local',
    syncError: ''
  };
  renderWallKiosk();

  if (k.fb && typeof publishKioskCloudCheckin === 'function') {
    const res = await publishKioskCloudCheckin(k.fb, 'teacher', action, teacher, {
      date: today,
      time: nowTime,
      workedMinutes
    });
    if (wallKioskState && wallKioskState.lastResult) {
      wallKioskState.lastResult.syncStatus = res.ok ? 'sent' : 'error';
      wallKioskState.lastResult.syncError = res.error || '';
      renderWallKiosk();
    }
    if (res.ok) {
      showToast(`تم تسجيل ${action === 'out' ? 'خروج' : 'دخول'} ${teacher.name} وإرساله للإدارة`, 'success');
    } else {
      showToast(`تعذر الإرسال السحابي: ${res.error || 'خطأ في الاتصال'}`, 'error');
    }
  } else {
    showToast(`تم تسجيل ${action === 'out' ? 'خروج' : 'دخول'} ${teacher.name} الساعة ${formatTime12h(nowTime)}`, 'success');
  }
}

async function openWallKioskView({ fbParams, compactRoster, autoTeacherCode = null }) {
  // Hide PIN lock overlay while in teacher wall kiosk mode
  const pinOverlay = document.getElementById('pin-lock-overlay');
  if (pinOverlay) pinOverlay.hidden = true;

  wallKioskState = {
    mode: 'kiosk',
    fb: fbParams || null,
    cloudLive: false,
    loadingCloud: Boolean(fbParams),
    cloudErrorReason: '',
    instituteName: compactRoster?.instituteName || 'بوابة المعهد',
    shiftStart: compactRoster?.shiftStart || '15:00',
    shiftEnd: compactRoster?.shiftEnd || '20:30',
    adminPhone: compactRoster?.adminPhone || '',
    teachers: compactRoster?.teachers ? [...compactRoster.teachers] : [],
    cloudOpenTeachers: null,
    cloudOpenDate: null,
    lastResult: null
  };
  renderWallKiosk();

  if (fbParams && typeof fetchKioskPublicRoster === 'function') {
    const res = await fetchKioskPublicRoster(fbParams);
    if (wallKioskState) {
      wallKioskState.loadingCloud = false;
      if (res.ok && res.data) {
        wallKioskState.cloudLive = true;
        wallKioskState.cloudErrorReason = '';
        if (res.data.instituteName) wallKioskState.instituteName = res.data.instituteName;
        if (res.data.shiftStart) wallKioskState.shiftStart = res.data.shiftStart;
        if (res.data.shiftEnd) wallKioskState.shiftEnd = res.data.shiftEnd;
        if (res.data.adminPhone !== undefined) wallKioskState.adminPhone = res.data.adminPhone;
        if (Array.isArray(res.data.teachers) && res.data.teachers.length > 0) {
          wallKioskState.teachers = res.data.teachers;
        }
        if (res.data.openTeachers && res.data.today === todayISO()) {
          wallKioskState.cloudOpenTeachers = { ...res.data.openTeachers };
          wallKioskState.cloudOpenDate = res.data.today;
        }
      } else {
        wallKioskState.cloudErrorReason = res.reason || 'network_error';
      }
      renderWallKiosk();
    }
  }

  // If teacher scanned their personal QR card, automatically process check-in/out for them
  if (autoTeacherCode && wallKioskState && wallKioskState.teachers.length) {
    const target = wallKioskState.teachers.find(
      (t) => String(t.barcode || '').toLowerCase() === String(autoTeacherCode).toLowerCase()
    );
    if (target) {
      await handleKioskTeacherSelect(target.id);
    }
  }
}

function handleUrlCheckin() {
  try {
    const params = new URLSearchParams(window.location.search);
    const teacherCode = params.get('checkin');
    const studentCode = params.get('student_checkin');
    const fbRaw = params.get('fb');
    const wRaw = params.get('w');

    if (teacherCode) {
      let fbParams = fbRaw ? decodeQrPayloadObj(fbRaw) : null;
      let compactRoster = wRaw ? parseCompactRosterObj(decodeQrPayloadObj(wRaw)) : null;

      // Remember latest valid wall QR payload on teacher phone for convenience
      if (fbParams || compactRoster) {
        try {
          localStorage.setItem(KIOSK_LAST_QR_KEY, JSON.stringify({ fb: fbParams, w: compactRoster, savedAt: Date.now() }));
        } catch {}
      }

      const isWallCode = teacherCode.toUpperCase() === INSTITUTE_QR_CODE;
      const isAdminDevice = isThisDeviceAdminForQr(fbParams, compactRoster);

      if (isAdminDevice) {
        window.history.replaceState({}, document.title, window.location.pathname);
        setTimeout(() => {
          switchView('staff');
          if (isWallCode) {
            openWallCheckinModal();
          } else {
            processTeacherBarcode(teacherCode);
          }
        }, 250);
        return 'admin';
      }

      // External teacher phone scanning QR!
      if (!fbParams && !compactRoster) {
        // Check if this phone previously scanned an updated QR
        try {
          const cached = JSON.parse(localStorage.getItem(KIOSK_LAST_QR_KEY) || 'null');
          if (cached && (cached.fb || cached.w)) {
            fbParams = cached.fb || null;
            compactRoster = cached.w || null;
          }
        } catch {}
      }

      if (!fbParams && (!compactRoster || !compactRoster.teachers?.length)) {
        // Old wall QR on a fresh teacher phone: NEVER show fake demo teachers!
        wallKioskState = { mode: 'legacy_missing' };
        renderWallKiosk();
        return 'kiosk';
      }

      openWallKioskView({
        fbParams,
        compactRoster,
        autoTeacherCode: isWallCode ? null : teacherCode
      });
      return 'kiosk';
    } else if (studentCode) {
      window.history.replaceState({}, document.title, window.location.pathname);
      setTimeout(() => {
        switchView('attendance');
        processStudentBarcode(studentCode);
      }, 250);
      return 'admin';
    }
  } catch (err) {
    console.error('handleUrlCheckin error:', err);
  }
  return '';
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.getElementById('btn-notifications')?.addEventListener('click', openNotificationsModal);
  document.getElementById('btn-quick-scan').addEventListener('click', openQrScannerModal);
  document.getElementById('btn-settings').addEventListener('click', openSettingsModal);

  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('modal-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'modal-overlay') closeModal();
  });

  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.update().catch(() => {});
    }).catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Never reload on first-time SW claim or while teacher kiosk is open
      if (hadController && !wallKioskState) {
        window.location.reload();
      }
    });
  }

  const urlMode = handleUrlCheckin();
  if (urlMode !== 'kiosk') {
    initPinLock();
    renderCurrentView();
    if (typeof initCloudSync === 'function') initCloudSync();
  }
});
