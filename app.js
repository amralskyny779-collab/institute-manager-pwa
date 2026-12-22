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
    showToast('رقم ولي الأمر غير صالح', 'error');
    return;
  }
  const url = `https://wa.me/${formatted}?text=${encodeURIComponent(message)}`;
  window.open(url, '_blank', 'noopener');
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

function calcDurationText(checkIn, checkOut) {
  if (!checkIn || !checkOut) return 'مستمر';
  const [h1, m1] = checkIn.split(':').map(Number);
  const [h2, m2] = checkOut.split(':').map(Number);
  const mins = h2 * 60 + m2 - (h1 * 60 + m1);
  if (mins <= 0) return '-';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h} س ${m} د` : `${m} دقيقة`;
}

// Default Demo Data
function getDefaultState() {
  const today = todayISO();
  return {
    settings: {
      instituteName: 'معهد النخبة للتدريس الخصوصي',
      currency: 'د.ع',
      salaryBasis: 'paid', // 'paid' | 'total'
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
        guardianPhone: '07701112233',
        totalFee: 500000,
        paidAmount: 350000,
        notes: 'ملتزم ومستوى ممتاز'
      },
      {
        id: 's2',
        name: 'زهراء حسين علي',
        classId: 'c1',
        guardianPhone: '07802223344',
        totalFee: 500000,
        paidAmount: 500000,
        notes: 'سددت القسط بالكامل'
      },
      {
        id: 's3',
        name: 'حيدر محمد جاسم',
        classId: 'c2',
        guardianPhone: '07713334455',
        totalFee: 450000,
        paidAmount: 200000,
        notes: 'متبقي قسط ثاني'
      },
      {
        id: 's4',
        name: 'نور الهدى سعد',
        classId: 'c2',
        guardianPhone: '07814445566',
        totalFee: 450000,
        paidAmount: 450000,
        notes: ''
      },
      {
        id: 's5',
        name: 'يوسف طارق محمود',
        classId: 'c3',
        guardianPhone: '07725556677',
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
let financeSubTab = 'summary'; // 'summary' | 'expenses'
let selectedAttClassId = state.classes[0]?.id || '';
let selectedAttDate = todayISO();
let selectedStaffLogDate = todayISO();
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
    return {
      ...def,
      ...parsed,
      settings: { ...def.settings, ...(parsed.settings || {}) },
      expenses: parsed.expenses || [],
      teacherPayouts: parsed.teacherPayouts || []
    };
  } catch {
    return getDefaultState();
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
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

// Salary Calculation Engine
function calculateTeacherStats(teacher) {
  const teacherClasses = state.classes.filter((c) => c.teacherId === teacher.id);
  const classIds = new Set(teacherClasses.map((c) => c.id));
  const teacherStudents = state.students.filter((s) => classIds.has(s.classId));

  let totalFees = 0;
  let totalPaid = 0;
  teacherStudents.forEach((s) => {
    totalFees += Number(s.totalFee) || 0;
    totalPaid += Number(s.paidAmount) || 0;
  });

  const basisAmount = state.settings.salaryBasis === 'total' ? totalFees : totalPaid;
  let salary = 0;
  if (teacher.salaryMode === 'percent') {
    salary = Math.round((basisAmount * (Number(teacher.salaryValue) || 0)) / 100);
  } else {
    salary = teacherStudents.length * (Number(teacher.salaryValue) || 0);
  }

  const paidOut = (state.teacherPayouts || [])
    .filter((p) => p.teacherId === teacher.id)
    .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);

  return {
    classCount: teacherClasses.length,
    studentCount: teacherStudents.length,
    totalFees,
    totalPaid,
    remaining: Math.max(0, totalFees - totalPaid),
    salary,
    paidOut,
    remainingSalary: Math.max(0, salary - paidOut),
    classes: teacherClasses
  };
}

function getAllFinanceSummary() {
  let totalExpected = 0;
  let totalCollected = 0;
  state.students.forEach((s) => {
    totalExpected += Number(s.totalFee) || 0;
    totalCollected += Number(s.paidAmount) || 0;
  });
  let totalSalaries = 0;
  let totalSalariesPaidOut = 0;
  state.teachers.forEach((t) => {
    const st = calculateTeacherStats(t);
    totalSalaries += st.salary;
    totalSalariesPaidOut += st.paidOut;
  });
  const totalExpenses = (state.expenses || []).reduce((acc, e) => acc + (Number(e.amount) || 0), 0);

  return {
    totalExpected,
    totalCollected,
    totalRemaining: Math.max(0, totalExpected - totalCollected),
    totalSalaries,
    totalSalariesPaidOut,
    totalExpenses,
    netInstitute: totalCollected - totalSalaries - totalExpenses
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

function renderHeader() {
  document.getElementById('header-institute-name').textContent = state.settings.instituteName;
  const now = new Date();
  const dateStr = now.toLocaleDateString('ar-IQ', {
    weekday: 'long',
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
  document.getElementById('header-date').textContent = dateStr;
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
function renderHome() {
  const fin = getAllFinanceSummary();
  const today = todayISO();
  const presentStaff = state.staffLogs.filter((l) => l.date === today && !l.checkOut).length;
  const debtors = state.students.filter((s) => (Number(s.totalFee) || 0) > (Number(s.paidAmount) || 0));

  const el = document.getElementById('view-home');
  el.innerHTML = `
    <div class="card-hero">
      <div class="hero-label">إجمالي الأقساط المحصلة</div>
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

    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">إجمالي الطلاب</div>
        <div class="stat-value">${state.students.length}</div>
        <div class="stat-sub">في ${state.classes.length} صفوف/كروبات</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">الكادر التدريسي</div>
        <div class="stat-value">${state.teachers.length}</div>
        <div class="stat-sub">${presentStaff} متواجد الآن بالمعهد</div>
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
        <span>مسح باركود أستاذ</span>
      </button>
      <button class="action-tile" onclick="openStudentModal()">
        <span class="action-icon bg-amber">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>
        </span>
        <span>تسجيل طالب جديد</span>
      </button>
      <button class="action-tile" onclick="switchView('attendance')">
        <span class="action-icon bg-green">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
        </span>
        <span>تسجيل الحضور اليومي</span>
      </button>
      <button class="action-tile" onclick="openExpenseModal()">
        <span class="action-icon bg-red">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
        </span>
        <span>تسجيل مصروفات</span>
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
              const rem = (Number(s.totalFee) || 0) - (Number(s.paidAmount) || 0);
              return `
                <div class="item-card">
                  <div class="item-top">
                    <div>
                      <h3 class="item-title">${escapeHTML(s.name)}</h3>
                      <div class="item-meta">${escapeHTML(cls?.name || 'بدون صف')} • ولي الأمر: ${escapeHTML(s.guardianPhone)}</div>
                    </div>
                    <span class="badge badge-warning">باقي ${formatMoney(rem)}</span>
                  </div>
                  <div class="item-actions">
                    <button class="btn btn-sm btn-primary" onclick="openPaymentModal('${s.id}')">استلام دفعة</button>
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
                    <div>
                      <h3 class="item-title">${escapeHTML(s.name)}</h3>
                      <div class="item-meta">${escapeHTML(cls?.name || 'بدون صف')} • ولي الأمر: ${escapeHTML(s.guardianPhone)}</div>
                    </div>
                    ${badge}
                  </div>
                  <div class="item-stats">
                    <div>
                      <div class="mini-stat-label">القسط الكلي</div>
                      <div class="mini-stat-val">${formatMoney(total)}</div>
                    </div>
                    <div>
                      <div class="mini-stat-label">شكد دافع</div>
                      <div class="mini-stat-val" style="color:var(--success)">${formatMoney(paid)}</div>
                    </div>
                    <div>
                      <div class="mini-stat-label">شكد باقي</div>
                      <div class="mini-stat-val" style="color:${rem > 0 ? 'var(--danger)' : 'var(--success)'}">${formatMoney(rem)}</div>
                    </div>
                  </div>
                  <div class="item-actions">
                    <button class="btn btn-sm btn-primary" onclick="openPaymentModal('${s.id}')">استلام قسط</button>
                    <button class="btn btn-sm btn-whatsapp" onclick="sendFeeWhatsApp('${s.id}')">تبليغ واتساب</button>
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

  const classOpts = state.classes
    .map((c) => `<option value="${c.id}" data-fee="${c.defaultFee}" ${defaultClass === c.id ? 'selected' : ''}>${escapeHTML(c.name)}</option>`)
    .join('');

  openModal(
    st ? 'تعديل بيانات الطالب' : 'تسجيل طالب جديد',
    `
    <form onsubmit="saveStudentForm(event, '${studentId || ''}')">
      <div class="form-group">
        <label class="form-label">اسم الطالب الثلاثي</label>
        <input required name="name" class="input" placeholder="مثال: علي حسن كاظم" value="${escapeHTML(st?.name || '')}" />
      </div>
      <div class="form-group">
        <label class="form-label">الصف / الكروب</label>
        <select required name="classId" class="select" onchange="if(!'${studentId || ''}'){ const opt=this.options[this.selectedIndex]; if(opt.dataset.fee) this.form.totalFee.value=opt.dataset.fee; }">
          ${classOpts || '<option value="">يرجى إنشاء صف أولاً</option>'}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">رقم هاتف ولي الأمر (للتبليغات والواتساب)</label>
        <input required type="tel" name="guardianPhone" class="input" placeholder="0770xxxxxxx" value="${escapeHTML(st?.guardianPhone || '')}" />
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
      <div class="form-group">
        <label class="form-label">ملاحظات</label>
        <input name="notes" class="input" placeholder="اختياري..." value="${escapeHTML(st?.notes || '')}" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">${st ? 'حفظ التعديلات' : 'إضافة الطالب'}</button>
    </form>
  `
  );
}

function saveStudentForm(e, studentId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const data = {
    id: studentId || uid('s'),
    name: fd.get('name').trim(),
    classId: fd.get('classId'),
    guardianPhone: fd.get('guardianPhone').trim(),
    totalFee: Number(fd.get('totalFee')) || 0,
    paidAmount: Number(fd.get('paidAmount')) || 0,
    notes: fd.get('notes').trim()
  };

  if (studentId) {
    const idx = state.students.findIndex((s) => s.id === studentId);
    if (idx !== -1) state.students[idx] = data;
    showToast('تم تحديث بيانات الطالب', 'success');
  } else {
    state.students.push(data);
    if (data.paidAmount > 0) {
      state.payments.unshift({
        id: uid('p'),
        receiptNo: String(1000 + state.payments.length + 1),
        studentId: data.id,
        amount: data.paidAmount,
        date: todayISO(),
        note: 'دفعة عند التسجيل'
      });
    }
    showToast('تم تسجيل الطالب بنجاح', 'success');
  }
  saveState();
  closeModal();
  renderCurrentView();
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
  const rem = Math.max(0, (Number(s.totalFee) || 0) - (Number(s.paidAmount) || 0));

  openModal(
    'استلام دفعة / قسط',
    `
    <div class="card" style="background:var(--surface-muted)">
      <div class="item-title">${escapeHTML(s.name)}</div>
      <div class="item-meta">المدفوع حالياً: ${formatMoney(s.paidAmount)} • المتبقي: <strong>${formatMoney(rem)}</strong></div>
    </div>
    <form onsubmit="savePaymentForm(event, '${s.id}')">
      <div class="form-group">
        <label class="form-label">مبلغ الدفعة (د.ع)</label>
        <input required type="number" min="1" name="amount" class="input" value="${rem > 0 ? rem : 0}" />
      </div>
      <div class="form-group">
        <label class="form-label">ملاحظة / تفاصيل</label>
        <input name="note" class="input" placeholder="مثال: القسط الثاني" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">تأكيد وإصدار وصل قبض</button>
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
    receiptNo: String(1000 + state.payments.length + 1),
    studentId: s.id,
    amount,
    date: todayISO(),
    note
  };
  state.payments.unshift(payment);
  saveState();
  showToast(`تم استلام ${formatMoney(amount)} بنجاح`, 'success');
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
    'وصل قبض رسمي',
    `
    <div class="receipt-box">
      <div class="receipt-header">
        <div style="font-weight:800; font-size:1rem; color:var(--primary);">${escapeHTML(state.settings.instituteName)}</div>
        <div style="font-size:0.8rem; color:var(--text-muted);">وصل قبض قسط دراسي • رقم #${escapeHTML(p.receiptNo || p.id.slice(-4))}</div>
      </div>
      <div class="receipt-row"><span>التاريخ</span><strong>${p.date}</strong></div>
      <div class="receipt-row"><span>اسم الطالب</span><strong>${escapeHTML(s?.name || '-')}</strong></div>
      <div class="receipt-row"><span>الصف / الكروب</span><strong>${escapeHTML(cls?.name || '-')}</strong></div>
      <div class="receipt-row"><span>المبلغ المستلم</span><strong style="color:var(--success)">${formatMoney(p.amount)}</strong></div>
      <div class="receipt-row"><span>المتبقي من القسط</span><strong style="color:${rem > 0 ? 'var(--danger)' : 'var(--success)'}">${formatMoney(rem)}</strong></div>
      <div class="receipt-row"><span>التفاصيل</span><span>${escapeHTML(p.note)}</span></div>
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
  const msg = `وصل قبض رسمي من ${state.settings.instituteName}\nرقم الوصل: #${p.receiptNo || p.id.slice(-4)}\nالطالب: ${s.name}\nالصف: ${cls?.name || ''}\nالمبلغ المدفوع: ${formatMoney(p.amount)}\nالمتبقي: ${formatMoney(rem)}\nالتاريخ: ${p.date}\nشكراً لكم.`;
  openWhatsApp(s.guardianPhone, msg);
}

function sendFeeWhatsApp(studentId) {
  const s = state.students.find((st) => st.id === studentId);
  if (!s) return;
  const cls = state.classes.find((c) => c.id === s.classId);
  const rem = Math.max(0, (Number(s.totalFee) || 0) - (Number(s.paidAmount) || 0));
  const msg = `السلام عليكم ولي أمر الطالب (${s.name}) المحترم.\nنود تذكيركم من ${state.settings.instituteName} بخصوص قسط مادة (${cls?.name || ''}):\n- القسط الكلي: ${formatMoney(s.totalFee)}\n- المدفوع: ${formatMoney(s.paidAmount)}\n- المتبقي: ${formatMoney(rem)}\nشكراً لتعاونكم.`;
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
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
            <span class="item-meta">عدد الطلاب: ${students.length} • الغياب: ${absentStudents.length}</span>
            <button class="btn btn-sm btn-secondary" onclick="markAllPresent()">تحضير الكل</button>
          </div>
          ${students
            .map((s) => {
              const st = dayRecord[s.id] || '';
              return `
                <div class="att-row">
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
                        ? `<button class="btn btn-sm btn-whatsapp" title="تبليغ ولي الأمر" onclick="sendAbsenceWhatsApp('${s.id}')">واتساب</button>`
                        : ''
                    }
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
  saveState();
  renderAttendanceDaily();
}

function markAllPresent() {
  const key = `${selectedAttDate}::${selectedAttClassId}`;
  if (!state.attendance[key]) state.attendance[key] = {};
  state.students
    .filter((s) => s.classId === selectedAttClassId)
    .forEach((s) => {
      state.attendance[key][s.id] = 'present';
    });
  saveState();
  showToast('تم تحضير جميع طلاب الصف', 'success');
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
   4. STAFF, BARCODE ATTENDANCE & SALARIES VIEW
   ========================================================================== */
function renderStaffView() {
  const el = document.getElementById('view-staff');
  el.innerHTML = `
    <div class="card" style="background:var(--primary-soft); border-color:transparent;">
      <div style="margin-bottom:10px;">
        <div class="item-title" style="color:var(--primary-text)">تسجيل دخول / خروج المدرس بالباركود</div>
        <div class="item-meta" style="color:var(--primary-text)">يمسح المدرس باركود المعهد بهاتفه عند الدخول والخروج</div>
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:8px;">
        <button class="btn btn-primary" style="flex:1;" onclick="openQrScannerModal()">مسح الباركود (المدرس)</button>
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

function renderStaffAttendanceLog() {
  const container = document.getElementById('staff-sub-content');
  const logs = state.staffLogs.filter((l) => l.date === selectedStaffLogDate);

  container.innerHTML = `
    <div class="section-header">
      <h2 class="section-title">سجل دوام الكادر</h2>
      <input type="date" class="input" style="max-width:155px" value="${selectedStaffLogDate}" onchange="selectedStaffLogDate=this.value; renderStaffAttendanceLog()" />
    </div>
    ${
      logs.length === 0
        ? `<div class="empty-state">لا يوجد سجل دوام بتاريخ ${selectedStaffLogDate}.</div>`
        : logs
            .map((log) => {
              const t = state.teachers.find((x) => x.id === log.teacherId);
              const isIn = !log.checkOut;
              const dur = calcDurationText(log.checkIn, log.checkOut);
              return `
                <div class="item-card">
                  <div class="item-top">
                    <div>
                      <h3 class="item-title">${escapeHTML(t?.name || 'أستاذ')}</h3>
                      <div class="item-meta">${escapeHTML(t?.subject || '')} • كود: ${escapeHTML(t?.barcode || '')}</div>
                    </div>
                    <span class="badge ${isIn ? 'badge-success' : 'badge-muted'}">${isIn ? 'متواجد الآن' : 'انصرف'}</span>
                  </div>
                  <div class="item-stats">
                    <div>
                      <div class="mini-stat-label">الدخول</div>
                      <div class="mini-stat-val" style="color:var(--success)">${log.checkIn || '-'}</div>
                    </div>
                    <div>
                      <div class="mini-stat-label">الخروج</div>
                      <div class="mini-stat-val" style="color:var(--danger)">${log.checkOut || '-'}</div>
                    </div>
                    <div>
                      <div class="mini-stat-label">مدة التواجد</div>
                      <div class="mini-stat-val">${dur}</div>
                    </div>
                  </div>
                </div>
              `;
            })
            .join('')
    }
  `;
}

function renderStaffSalaries() {
  const container = document.getElementById('staff-sub-content');
  const fin = getAllFinanceSummary();

  container.innerHTML = `
    <div class="card-hero" style="padding:14px 16px;">
      <div class="hero-label">إجمالي رواتب الكادر المستحقة</div>
      <div class="hero-value" style="margin-bottom:6px">${formatMoney(fin.totalSalaries)}</div>
      <div class="hero-row">
        <div>
          <div class="hero-mini-label">المصروف / السلف المسلمة</div>
          <div class="hero-mini-val">${formatMoney(fin.totalSalariesPaidOut)}</div>
        </div>
        <div>
          <div class="hero-mini-label">المتبقي للكادر</div>
          <div class="hero-mini-val">${formatMoney(Math.max(0, fin.totalSalaries - fin.totalSalariesPaidOut))}</div>
        </div>
      </div>
    </div>

    <div class="section-header">
      <h2 class="section-title">تفصيل راتب كل أستاذ</h2>
    </div>
    ${state.teachers
      .map((t) => {
        const st = calculateTeacherStats(t);
        const ruleText = t.salaryMode === 'percent' ? `نسبة ${t.salaryValue}% من أقساط طلابه` : `${formatMoney(t.salaryValue)} لكل طالب`;
        return `
          <div class="item-card">
            <div class="item-top">
              <div>
                <h3 class="item-title">${escapeHTML(t.name)}</h3>
                <div class="item-meta">${escapeHTML(t.subject)} • ${st.classCount} صف (${st.studentCount} طالب) • ${ruleText}</div>
              </div>
              <span class="badge badge-teal">المستحق: ${formatMoney(st.salary)}</span>
            </div>
            <div class="item-stats">
              <div>
                <div class="mini-stat-label">المستحق</div>
                <div class="mini-stat-val">${formatMoney(st.salary)}</div>
              </div>
              <div>
                <div class="mini-stat-label">المستلم / سلف</div>
                <div class="mini-stat-val" style="color:var(--success)">${formatMoney(st.paidOut)}</div>
              </div>
              <div>
                <div class="mini-stat-label">المتبقي له</div>
                <div class="mini-stat-val" style="color:var(--accent)">${formatMoney(st.remainingSalary)}</div>
              </div>
            </div>
            <div class="item-actions">
              <button class="btn btn-sm btn-primary" onclick="openTeacherPayoutModal('${t.id}')">تسليم راتب / سلفة</button>
            </div>
          </div>
        `;
      })
      .join('')}
  `;
}

function openTeacherPayoutModal(teacherId) {
  const t = state.teachers.find((x) => x.id === teacherId);
  if (!t) return;
  const st = calculateTeacherStats(t);
  openModal(
    `تسليم راتب / سلفة: ${t.name}`,
    `
    <div class="card" style="background:var(--surface-muted)">
      <div class="item-meta">المستحق الكلي: <strong>${formatMoney(st.salary)}</strong> • المستلم سابقاً: ${formatMoney(st.paidOut)} • المتبقي: <strong style="color:var(--primary)">${formatMoney(st.remainingSalary)}</strong></div>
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
        <label class="form-label">ملاحظة</label>
        <input name="note" class="input" placeholder="مثال: دفعة راتب شهر كانون الأول" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">تأكيد التسليم</button>
    </form>
  `
  );
}

function saveTeacherPayoutForm(e, teacherId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const amount = Number(fd.get('amount')) || 0;
  if (amount <= 0) return;
  state.teacherPayouts.unshift({
    id: uid('tp'),
    teacherId,
    type: fd.get('type'),
    amount,
    date: todayISO(),
    note: fd.get('note').trim()
  });
  saveState();
  closeModal();
  showToast(`تم تسجيل ${fd.get('type')} بمبلغ ${formatMoney(amount)}`, 'success');
  renderStaffSalaries();
}

function renderTeachersList() {
  const container = document.getElementById('staff-sub-content');
  const header = `
    <div class="section-header">
      <h2 class="section-title">الكادر التدريسي</h2>
      <button class="btn btn-sm btn-primary" onclick="openTeacherModal()">+ أستاذ جديد</button>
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
            <div>
              <h3 class="item-title">${escapeHTML(t.name)}</h3>
              <div class="item-meta">${escapeHTML(t.subject)} • ${escapeHTML(t.phone)} • كود: <strong>${escapeHTML(t.barcode)}</strong></div>
            </div>
            <span class="badge badge-teal">${st.studentCount} طالب</span>
          </div>
          <div class="item-actions">
            <button class="btn btn-sm btn-primary" onclick="openTeacherQrCard('${t.id}')">بطاقة الباركود</button>
            <button class="btn btn-sm btn-amber" onclick="processTeacherBarcode('${t.barcode}')">تسجيل دخول/خروج</button>
            <button class="btn btn-sm btn-secondary" onclick="openTeacherModal('${t.id}')">تعديل</button>
            <button class="btn btn-sm btn-danger" onclick="deleteTeacher('${t.id}')">حذف</button>
          </div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = header + cards;
}

function openTeacherModal(teacherId = null) {
  const t = teacherId ? state.teachers.find((x) => x.id === teacherId) : null;
  const autoCode = `TCH-${Math.floor(1000 + Math.random() * 9000)}`;

  openModal(
    t ? 'تعديل بيانات الأستاذ' : 'إضافة أستاذ جديد',
    `
    <form onsubmit="saveTeacherForm(event, '${teacherId || ''}')">
      <div class="form-group">
        <label class="form-label">اسم الأستاذ</label>
        <input required name="name" class="input" placeholder="مثال: أ. مصطفى البياتي" value="${escapeHTML(t?.name || '')}" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">المادة / الاختصاص</label>
          <input required name="subject" class="input" placeholder="الرياضيات" value="${escapeHTML(t?.subject || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">رقم الهاتف</label>
          <input name="phone" class="input" placeholder="0770xxxxxxx" value="${escapeHTML(t?.phone || '')}" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">طريقة حساب الراتب</label>
          <select name="salaryMode" class="select">
            <option value="percent" ${t?.salaryMode !== 'per_student' ? 'selected' : ''}>نسبة مئوية % من الأقساط</option>
            <option value="per_student" ${t?.salaryMode === 'per_student' ? 'selected' : ''}>مبلغ ثابت لكل طالب</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">النسبة (%) أو المبلغ (د.ع)</label>
          <input required type="number" min="0" name="salaryValue" class="input" value="${t?.salaryValue ?? 50}" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">كود الباركود الخاص بالأستاذ</label>
        <input required name="barcode" class="input" value="${escapeHTML(t?.barcode || autoCode)}" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">${t ? 'حفظ التعديلات' : 'إضافة الأستاذ'}</button>
    </form>
  `
  );
}

function saveTeacherForm(e, teacherId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const data = {
    id: teacherId || uid('t'),
    name: fd.get('name').trim(),
    subject: fd.get('subject').trim(),
    phone: fd.get('phone').trim(),
    salaryMode: fd.get('salaryMode'),
    salaryValue: Number(fd.get('salaryValue')) || 0,
    barcode: fd.get('barcode').trim()
  };

  if (teacherId) {
    const idx = state.teachers.findIndex((x) => x.id === teacherId);
    if (idx !== -1) state.teachers[idx] = data;
    showToast('تم تحديث بيانات الأستاذ', 'success');
  } else {
    state.teachers.push(data);
    showToast('تم إضافة الأستاذ بنجاح', 'success');
  }
  saveState();
  closeModal();
  renderCurrentView();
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
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 5, margin: 2 });
  }
  return `<div style="padding:16px; border:2px solid #0f172a; font-family:monospace; font-size:1.1rem; font-weight:800; letter-spacing:2px;">${escapeHTML(text)}</div>`;
}

const INSTITUTE_QR_CODE = 'INSTITUTE-CHECKIN';
const SELF_TEACHER_KEY = 'institute_self_teacher_id';

function openInstituteQrCard() {
  const qrHtml = createQrSvgHtml(INSTITUTE_QR_CODE);
  openModal(
    'باركود المعهد (لمسح المدرس)',
    `
    <div id="printable-qr-card" class="qr-card-preview">
      <div style="font-size:0.85rem; color:var(--text-muted);">${escapeHTML(state.settings.instituteName)}</div>
      <h3 style="margin:6px 0 4px; font-size:1.15rem; color:var(--primary);">باركود تسجيل حضور وانصراف الكادر</h3>
      <div class="item-meta">على المدرس فتح التطبيق بهاتفه ومسح هذا الباركود عند الدخول والخروج</div>
      <div class="qr-box">${qrHtml}</div>
      <div style="font-family:monospace; font-weight:800; font-size:0.95rem;">${INSTITUTE_QR_CODE}</div>
    </div>
    <button class="btn btn-primary btn-block no-print" onclick="window.print()">طباعة ملصق الباركود</button>
  `
  );
}

function openTeacherQrCard(teacherId) {
  const t = state.teachers.find((x) => x.id === teacherId);
  if (!t) return;
  const qrHtml = createQrSvgHtml(t.barcode);

  openModal(
    'بطاقة باركود الأستاذ',
    `
    <div id="printable-qr-card" class="qr-card-preview">
      <div style="font-size:0.8rem; color:var(--text-muted);">${escapeHTML(state.settings.instituteName)}</div>
      <h3 style="margin:4px 0; font-size:1.15rem;">${escapeHTML(t.name)}</h3>
      <div style="font-size:0.85rem; color:var(--primary); font-weight:700;">${escapeHTML(t.subject)}</div>
      <div class="qr-box">${qrHtml}</div>
      <div style="font-family:monospace; font-weight:800; font-size:0.95rem;">${escapeHTML(t.barcode)}</div>
    </div>
    <button class="btn btn-primary btn-block no-print" onclick="window.print()">طباعة البطاقة</button>
  `
  );
}

function processTeacherBarcode(code, selectedTeacherBarcode = null) {
  const cleanCode = String(code || '').trim();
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
    showToast(`تم تسجيل خروج ${teacher.name} الساعة ${nowTime}`, 'success');
  } else {
    state.staffLogs.unshift({
      id: uid('log'),
      teacherId: teacher.id,
      date: today,
      checkIn: nowTime,
      checkOut: null
    });
    showToast(`تم تسجيل دخول ${teacher.name} الساعة ${nowTime}`, 'success');
  }

  saveState();
  renderCurrentView();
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
    'مسح باركود المعهد (دخول / خروج المدرس)',
    `
    <div class="form-group">
      <label class="form-label">اختر اسم المدرس (يُحفظ تلقائياً على جهازك):</label>
      <select id="self-teacher-select" class="select" onchange="localStorage.setItem('${SELF_TEACHER_KEY}', this.value)">
        ${teacherOpts}
      </select>
    </div>
    <div id="qr-reader"></div>
    <div id="qr-camera-status" class="item-meta" style="text-align:center; margin-bottom:10px;">جاري تشغيل الكاميرا...</div>
    <div class="card" style="background:var(--surface-muted);">
      <label class="form-label">أو إدخال يدوي / تسجيل مباشر:</label>
      <div class="toolbar" style="margin-bottom:8px;">
        <input id="manual-barcode-input" class="input" placeholder="كود المعهد: ${INSTITUTE_QR_CODE} أو كود الأستاذ" />
        <button class="btn btn-primary" onclick="if(processTeacherBarcode(document.getElementById('manual-barcode-input').value)) closeModal()">تأكيد</button>
      </div>
      <button class="btn btn-amber btn-block" onclick="if(processTeacherBarcode('${INSTITUTE_QR_CODE}', document.getElementById('self-teacher-select').value)) closeModal()">تسجيل دخول / خروج للمدرس المختار</button>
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
            if (processTeacherBarcode(decodedText)) {
              closeModal();
            }
          },
          () => {}
        )
        .then(() => {
          const st = document.getElementById('qr-camera-status');
          if (st) st.textContent = 'وجّه الكاميرا نحو باركود المعهد المثبت عند الباب';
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
   5. FINANCE & EXPENSES VIEW
   ========================================================================== */
function renderFinanceView() {
  const fin = getAllFinanceSummary();
  const el = document.getElementById('view-finance');

  el.innerHTML = `
    <div class="card-hero">
      <div class="hero-label">صافي ربح المعهد (المحصل - الرواتب - المصاريف)</div>
      <div class="hero-value">${formatMoney(fin.netInstitute)}</div>
      <div class="hero-row">
        <div>
          <div class="hero-mini-label">إجمالي المحصل</div>
          <div class="hero-mini-val">${formatMoney(fin.totalCollected)}</div>
        </div>
        <div>
          <div class="hero-mini-label">نسبة التحصيل</div>
          <div class="hero-mini-val">${fin.totalExpected ? Math.round((fin.totalCollected / fin.totalExpected) * 100) : 0}%</div>
        </div>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">رواتب الكادر</div>
        <div class="stat-value" style="color:var(--primary)">${formatMoney(fin.totalSalaries)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">مصاريف المعهد</div>
        <div class="stat-value" style="color:var(--danger)">${formatMoney(fin.totalExpenses)}</div>
      </div>
    </div>

    <div class="segmented">
      <button class="seg-btn ${financeSubTab === 'summary' ? 'active' : ''}" onclick="financeSubTab='summary'; renderFinanceView()">الوصولات (${state.payments.length})</button>
      <button class="seg-btn ${financeSubTab === 'expenses' ? 'active' : ''}" onclick="financeSubTab='expenses'; renderFinanceView()">المصاريف (${state.expenses.length})</button>
    </div>

    <div id="finance-sub-content"></div>
  `;

  const sub = document.getElementById('finance-sub-content');
  if (financeSubTab === 'summary') {
    sub.innerHTML = `
      <div class="section-header">
        <h2 class="section-title">آخر الدفعات والوصولات</h2>
      </div>
      ${
        state.payments.length === 0
          ? '<div class="empty-state">لا توجد دفعات مسجلة بعد.</div>'
          : state.payments
              .slice(0, 20)
              .map((p) => {
                const s = state.students.find((st) => st.id === p.studentId);
                return `
                  <div class="att-row">
                    <div>
                      <div class="item-title" style="font-size:0.88rem">${escapeHTML(s?.name || 'طالب محذوف')}</div>
                      <div class="item-meta">#${escapeHTML(p.receiptNo || '-')} • ${p.date} • ${escapeHTML(p.note)}</div>
                    </div>
                    <div style="display:flex; align-items:center; gap:6px;">
                      <span class="badge badge-success">+ ${formatMoney(p.amount)}</span>
                      <button class="btn btn-sm btn-secondary" onclick="openReceiptModal('${p.id}')">الوصل</button>
                    </div>
                  </div>
                `;
              })
              .join('')
      }
    `;
  } else {
    sub.innerHTML = `
      <div class="section-header">
        <h2 class="section-title">مصاريف المعهد</h2>
        <button class="btn btn-sm btn-primary" onclick="openExpenseModal()">+ مصروف جديد</button>
      </div>
      ${
        state.expenses.length === 0
          ? '<div class="empty-state">لا توجد مصاريف مسجلة.</div>'
          : state.expenses
              .map((ex) => `
                <div class="att-row">
                  <div>
                    <div class="item-title" style="font-size:0.88rem">${escapeHTML(ex.title)}</div>
                    <div class="item-meta">${escapeHTML(ex.category)} • ${ex.date}</div>
                  </div>
                  <div style="display:flex; align-items:center; gap:6px;">
                    <span class="badge badge-danger">- ${formatMoney(ex.amount)}</span>
                    <button class="btn btn-sm btn-danger" onclick="deleteExpense('${ex.id}')">حذف</button>
                  </div>
                </div>
              `)
              .join('')
      }
    `;
  }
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
      <div class="form-group">
        <label class="form-label">التاريخ</label>
        <input required type="date" name="date" class="input" value="${todayISO()}" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">حفظ المصروف</button>
    </form>
  `
  );
}

function saveExpenseForm(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  state.expenses.unshift({
    id: uid('ex'),
    title: fd.get('title').trim(),
    category: fd.get('category'),
    amount: Number(fd.get('amount')) || 0,
    date: fd.get('date')
  });
  saveState();
  closeModal();
  showToast('تم تسجيل المصروف', 'success');
  renderCurrentView();
}

function deleteExpense(expenseId) {
  if (!confirm('حذف هذا المصروف؟')) return;
  state.expenses = state.expenses.filter((x) => x.id !== expenseId);
  saveState();
  renderFinanceView();
}

/* ==========================================================================
   SETTINGS, PIN LOCK & BACKUP MODAL
   ========================================================================== */
function openSettingsModal() {
  openModal(
    'الإعدادات والنسخ الاحتياطي',
    `
    <form onsubmit="saveSettingsForm(event)">
      <div class="form-group">
        <label class="form-label">اسم المعهد</label>
        <input required name="instituteName" class="input" value="${escapeHTML(state.settings.instituteName)}" />
      </div>
      <div class="form-group">
        <label class="form-label">أساس حساب نسبة راتب الكادر</label>
        <select name="salaryBasis" class="select">
          <option value="paid" ${state.settings.salaryBasis === 'paid' ? 'selected' : ''}>من الأقساط المدفوعة فعلياً (موصى به)</option>
          <option value="total" ${state.settings.salaryBasis === 'total' ? 'selected' : ''}>من إجمالي الأقساط المقررة</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">رمز قفل الأمان (PIN) — اتركه فارغاً لإلغاء القفل</label>
        <input type="password" inputmode="numeric" maxlength="6" name="pinCode" class="input" placeholder="مثال: 1234" value="${escapeHTML(state.settings.pinCode || '')}" />
      </div>
      <button type="submit" class="btn btn-primary btn-block">حفظ الإعدادات</button>
    </form>

    <hr style="border:none; border-top:1px solid var(--border); margin:16px 0;" />
    <div style="display:flex; flex-direction:column; gap:8px;">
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
  state.settings.instituteName = fd.get('instituteName').trim();
  state.settings.salaryBasis = fd.get('salaryBasis');
  state.settings.pinCode = fd.get('pinCode').trim();
  saveState();
  closeModal();
  showToast('تم حفظ الإعدادات', 'success');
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
      state = { ...getDefaultState(), ...parsed };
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
    teacherPayouts: [],
    attendance: {},
    exams: [],
    staffLogs: []
  };
  selectedAttClassId = '';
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
   INITIALIZATION
   ========================================================================== */
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.getElementById('btn-quick-scan').addEventListener('click', openQrScannerModal);
  document.getElementById('btn-settings').addEventListener('click', openSettingsModal);

  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('modal-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'modal-overlay') closeModal();
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.update().catch(() => {});
    }).catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      window.location.reload();
    });
  }

  initPinLock();
  renderCurrentView();
});
