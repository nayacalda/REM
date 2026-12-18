/* ============================================================================
 * Isabel Transport Cooperative — Shared Core Engine (js/core.js)
 * Complete Merged Supabase Edition:
 *   - Admin Control Center RPCs (Users, Roles, Password Reset, Active Sessions)
 *   - Hardened Auth & Edit/Delete Audit Logging (itc_log_audit)
 *   - Centralized System Settings (Letterhead, Signatories, PMS, Keywords, TTL)
 *   - Safe limit/offset Pagination & Fault-Tolerant IndexedDB Caching
 *   - Direct Supabase Storage Photo Uploads (itc-media bucket)
 *   - Zero HTML edits required on existing pages
 * ============================================================================ */

// --- Supabase Configuration ---
const SUPABASE_URL = "https://caaglkhlojpkullwkefo.supabase.co";
// Paste your Supabase Publishable key (sb_publishable_...) OR legacy anon key (eyJ...) below.
// NEVER paste your service_role / secret key here!
const SUPABASE_KEY = "sb_publishable_wEWsFUgITK-vOw5Nej-D8w_iXCQIQ_x";
const SUPABASE_MEDIA_BUCKET = "itc-media";

const DEFAULT_APP_SETTINGS = {
    coop_name: "ISABEL TRANSPORT COOPERATIVE",
    coop_address: "Pingag 2, Brgy. Matlang, Isabel, Leyte",
    coop_logo_url: "https://i.imghippo.com/files/wqL8436kA.png",
    sig_prepared_role: "Encoder / Staff",
    sig_checked_name: "Marilyn M. Tabucanon",
    sig_checked_role: "Treasurer",
    sig_approved_name: "Abemelic P. Aguilar",
    sig_approved_role: "General Manager",
    pms_km_interval: 5000,
    pms_day_interval: 90,
    non_trip_keywords: ["CASH IN", "CASH OUT", "EXPENSE", "PAYMENT", "SALARY"],
    session_ttl_hours: 8
};

const COL = {
    ID: 0, TIMESTAMP: 1, DATEREC: 2, PLATE: 3, ORNO: 4, TRIPSLIP: 5, DRIVER: 6, ROUTE: 7, REMARK: 8,
    GROSS: 9, DISC: 10, TERMINAL: 11, FUEL: 12, MEALS: 13, REPAIR: 14, OTHERSEXP: 15, SUBTOTAL: 16,
    PAKYAW: 17, MGTFEE: 18, CBU: 19, TIRE: 20, LOAN: 21, OTHERS: 22, TOTALNET: 23, ENCODER: 24,
    ODO: 25, IS_OFFLINE: 26, QUEUE_IDX: 27, IS_ERROR: 28
};

const REMIT_CONFIG = [
    { key: 'gross', label: 'GROSS', type: 'income', group: 'expenses' },
    { key: 'disc', label: 'DISC.', type: 'expense', group: 'expenses' },
    { key: 'terminal', label: 'TERMINAL FEE', type: 'expense', group: 'expenses' },
    { key: 'fuel', label: 'FUEL / DIESEL', type: 'expense', group: 'expenses' },
    { key: 'meals', label: 'MEALS', type: 'expense', group: 'expenses' },
    { key: 'repair', label: 'REPAIR & MAINTENANCE', type: 'expense', group: 'expenses' },
    { key: 'othersexp', label: 'OTHERS EXP.', type: 'expense', group: 'expenses' },
    { key: 'pakyaw', label: 'PAKYAW/RENTAL', type: 'income', group: 'deductions' },
    { key: 'mgtfee', label: 'MGT. FEE', type: 'expense', group: 'deductions' },
    { key: 'cbu', label: 'CBU', type: 'deduction', group: 'deductions' },
    { key: 'tire', label: 'TIRE', type: 'deduction', group: 'deductions' },
    { key: 'loan', label: 'LOAN AMORT.', type: 'deduction', group: 'deductions' },
    { key: 'others', label: 'OTHERS', type: 'deduction', group: 'deductions' }
];

const EXPORT_COLUMNS = [
    { label: "Timestamp", idx: 1, cat: "Identity", hideInGroup: true },
    { label: "Date Rec", idx: 2, cat: "Identity", hideInGroup: true },
    { label: "Plate", idx: 3, cat: "Identity" },
    { label: "OR No.", idx: 4, cat: "Identity", hideInGroup: true },
    { label: "Trip Slip", idx: 5, cat: "Identity" },
    { label: "Driver", idx: 6, cat: "Identity", hideInGroup: true },
    { label: "Route", idx: 7, cat: "Identity", hideInGroup: true },
    { label: "Remark", idx: 8, cat: "Identity" },
    { label: "Gross", idx: 9, key: 'gross', cat: "Income & Exp" },
    { label: "Disc", idx: 10, key: 'disc', cat: "Income & Exp" },
    { label: "Terminal", idx: 11, key: 'terminal', cat: "Income & Exp" },
    { label: "Fuel", idx: 12, key: 'fuel', cat: "Income & Exp" },
    { label: "Meals", idx: 13, key: 'meals', cat: "Income & Exp" },
    { label: "Repair", idx: 14, key: 'repair', cat: "Income & Exp" },
    { label: "Others Exp", idx: 15, key: 'othersexp', cat: "Income & Exp" },
    { label: "Sub Total", idx: 16, key: 'subtotal', cat: "Income & Exp" },
    { label: "Pakyaw", idx: 17, key: 'pakyaw', cat: "Deductions" },
    { label: "Mgt Fee", idx: 18, key: 'mgtfee', cat: "Deductions" },
    { label: "CBU", idx: 19, key: 'cbu', cat: "Deductions" },
    { label: "Tire", idx: 20, key: 'tire', cat: "Deductions" },
    { label: "Loan", idx: 21, key: 'loan', cat: "Deductions" },
    { label: "Others", idx: 22, key: 'others', cat: "Deductions" },
    { label: "Total Net", idx: 23, key: 'totalnet', cat: "Deductions" },
    { label: "Encoder", idx: 24, cat: "Identity", hideInGroup: true }
];

// --- Shared State ---
let currentUser = null;
let plateDriverMap = {};
let offlineQueue = [];
let confirmCallback = null;
let pendingDuplicateData = null;
let plateLastOdoMap = {};
let odoMapLoaded = false;

// --- IndexedDB Wrapper ---
const SimpleDB = {
    dbName: "TransportCoopDB",
    storeName: "appData",
    db: null,
    async init() {
        if (this.db) return;
        return new Promise((r, j) => {
            const q = indexedDB.open(this.dbName, 1);
            q.onupgradeneeded = (e) => {
                const d = e.target.result;
                if (!d.objectStoreNames.contains(this.storeName)) {
                    d.createObjectStore(this.storeName);
                }
            };
            q.onsuccess = (e) => { this.db = e.target.result; r(); };
            q.onerror = (e) => { console.error("DB Error:", e.target.error); j(e.target.error); };
        });
    },
    async get(k) {
        await this.init();
        return new Promise((r) => {
            const t = this.db.transaction([this.storeName], "readonly");
            const s = t.objectStore(this.storeName);
            const q = s.get(k);
            q.onsuccess = () => r(q.result);
            q.onerror = () => r(null);
        });
    },
    async set(k, v) {
        await this.init();
        return new Promise((r, j) => {
            const t = this.db.transaction([this.storeName], "readwrite");
            const s = t.objectStore(this.storeName);
            const q = s.put(v, k);
            q.onsuccess = () => r();
            q.onerror = (e) => j(e);
        });
    },
    async clearCacheOnly() {
        await this.init();
        const savedQueue = (await this.get('offlineQueue')) || [];
        await new Promise((r, j) => {
            const t = this.db.transaction([this.storeName], "readwrite");
            const q = t.objectStore(this.storeName).clear();
            q.onsuccess = () => r();
            q.onerror = (e) => j(e);
        });
        if (Array.isArray(savedQueue) && savedQueue.length > 0) {
            await this.set('offlineQueue', savedQueue);
        }
    }
};

// --- Centralized App Settings Helpers ---
function getAppSettingsLocal() {
    try {
        const parsed = JSON.parse(localStorage.getItem('itc_app_settings') || '{}');
        if (parsed && typeof parsed === 'object') {
            return {
                ...DEFAULT_APP_SETTINGS,
                ...parsed,
                non_trip_keywords: Array.isArray(parsed.non_trip_keywords) && parsed.non_trip_keywords.length > 0
                    ? parsed.non_trip_keywords.map(k => String(k || '').trim().toUpperCase()).filter(Boolean)
                    : [...DEFAULT_APP_SETTINGS.non_trip_keywords]
            };
        }
    } catch (e) {}
    return { ...DEFAULT_APP_SETTINGS, non_trip_keywords: [...DEFAULT_APP_SETTINGS.non_trip_keywords] };
}

function getCoopPrintCfg() {
    const s = getAppSettingsLocal();
    return {
        name: s.coop_name || DEFAULT_APP_SETTINGS.coop_name,
        address: s.coop_address || DEFAULT_APP_SETTINGS.coop_address,
        logo: s.coop_logo_url || DEFAULT_APP_SETTINGS.coop_logo_url,
        prepRole: s.sig_prepared_role || DEFAULT_APP_SETTINGS.sig_prepared_role,
        chkName: s.sig_checked_name || DEFAULT_APP_SETTINGS.sig_checked_name,
        chkRole: s.sig_checked_role || DEFAULT_APP_SETTINGS.sig_checked_role,
        appName: s.sig_approved_name || DEFAULT_APP_SETTINGS.sig_approved_name,
        appRole: s.sig_approved_role || DEFAULT_APP_SETTINGS.sig_approved_role
    };
}

function applyAppSettingsLocal(raw) {
    const merged = {
        ...DEFAULT_APP_SETTINGS,
        ...(raw && typeof raw === 'object' ? raw : {})
    };
    if (!Array.isArray(merged.non_trip_keywords) || merged.non_trip_keywords.length === 0) {
        merged.non_trip_keywords = [...DEFAULT_APP_SETTINGS.non_trip_keywords];
    } else {
        merged.non_trip_keywords = merged.non_trip_keywords.map(k => String(k || '').trim().toUpperCase()).filter(Boolean);
    }
    localStorage.setItem('itc_app_settings', JSON.stringify(merged));
    if (merged.pms_km_interval) localStorage.setItem('itc_pms_km', String(merged.pms_km_interval));
    if (merged.pms_day_interval) localStorage.setItem('itc_pms_days', String(merged.pms_day_interval));
    return merged;
}

async function syncAppSettings() {
    if (!navigator.onLine || !SUPABASE_KEY || SUPABASE_KEY.includes("PASTE_")) return getAppSettingsLocal();
    try {
        const remote = await sbRpc('itc_get_app_settings', {});
        if (remote && typeof remote === 'object') {
            return applyAppSettingsLocal(remote);
        }
    } catch (e) {
        console.warn("App settings sync skipped:", e.message || e);
    }
    return getAppSettingsLocal();
}

function isNonTripSlipText(val) {
    const s = String(val || '').trim().toUpperCase();
    if (!s) return false;
    const kws = getAppSettingsLocal().non_trip_keywords || DEFAULT_APP_SETTINGS.non_trip_keywords;
    return kws.some(kw => kw && s.includes(kw));
}

// --- Theme Logic ---
function applySavedTheme() {
    const savedTheme = localStorage.getItem('itc_app_theme') || 'dark';
    document.documentElement.setAttribute('data-bs-theme', savedTheme);
    if (typeof Chart !== 'undefined') {
        Chart.defaults.color = savedTheme === 'dark' ? '#94a3b8' : '#475569';
        Chart.defaults.borderColor = savedTheme === 'dark' ? '#334155' : '#cbd5e1';
    }
    const tBtn = document.getElementById('themeToggleBtn');
    if (tBtn) tBtn.innerText = savedTheme === 'dark' ? '☀️' : '🌙';
}

function toggleTheme() {
    const html = document.documentElement;
    const isDark = html.getAttribute('data-bs-theme') === 'dark';
    const newTheme = isDark ? 'light' : 'dark';
    html.setAttribute('data-bs-theme', newTheme);
    localStorage.setItem('itc_app_theme', newTheme);

    if (typeof Chart !== 'undefined') {
        Chart.defaults.color = newTheme === 'dark' ? '#94a3b8' : '#475569';
        Chart.defaults.borderColor = newTheme === 'dark' ? '#334155' : '#cbd5e1';
    }
    const btn = document.getElementById('themeToggleBtn');
    if (btn) btn.innerText = newTheme === 'dark' ? '☀️' : '🌙';

    if (typeof window.onThemeChanged === 'function') {
        window.onThemeChanged(newTheme);
    }
}

// --- General Utilities ---
function generateSafeUUID() {
    return (typeof crypto.randomUUID === "function")
        ? crypto.randomUUID()
        : 'id_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 11);
}

async function safeCache(k, d) {
    try {
        await SimpleDB.set(k, d);
    } catch (e) {
        console.error("Storage Error", e);
        showAlert("⚠️ Storage Error: Device storage might be full.");
    }
}

function sanitizeHTML(s) {
    if (s === null || s === undefined) return '';
    const d = document.createElement('div');
    d.textContent = String(s);
    return d.innerHTML;
}

function forceModalCleanup() {
    document.querySelectorAll('.modal.show').forEach(mEl => {
        const inst = bootstrap.Modal.getInstance(mEl);
        if (inst) inst.hide();
    });
    document.querySelectorAll('.modal-backdrop').forEach(e => e.remove());
    document.body.classList.remove('modal-open');
    document.body.style.overflow = '';
    document.body.style.paddingRight = '';
}

function showToast(msg, isError = false) {
    const toastEl = document.getElementById('appToast');
    const toastBody = document.getElementById('toastMessage');
    if (!toastEl) return;

    toastEl.classList.remove('bg-success', 'bg-danger');
    toastEl.classList.add(isError ? 'bg-danger' : 'bg-success');
    toastBody.innerText = msg;

    const toast = new bootstrap.Toast(toastEl, { delay: 3000 });
    toast.show();
}

function showConfirm(m, c) {
    const body = document.getElementById('confirmModalBody');
    const modal = document.getElementById('confirmActionModal');
    if (!body || !modal) {
        if (confirm(m) && c) c();
        return;
    }
    body.innerText = m;
    confirmCallback = c;
    (bootstrap.Modal.getInstance(modal) || new bootstrap.Modal(modal)).show();
}

function showAlert(m) {
    const body = document.getElementById('messageModalBody');
    const modal = document.getElementById('messageModal');
    if (!body || !modal) {
        alert(m);
        return;
    }
    body.innerText = m;
    (bootstrap.Modal.getInstance(modal) || new bootstrap.Modal(modal)).show();
}

function setButtonLoading(b, l) {
    if (!b) return;
    const s = b.querySelector('.spinner-border');
    if (l) {
        b.classList.add('loading');
        if (s) s.classList.remove('d-none');
        b.disabled = true;
    } else {
        b.classList.remove('loading');
        if (s) s.classList.add('d-none');
        b.disabled = false;
    }
}

function fmtCurrency(n) {
    const v = Number(n || 0);
    return v === 0 ? "" : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtPeso(n) {
    const v = Number(n || 0);
    return '₱ ' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function toNumSafe(v) {
    if (v === null || v === undefined || v === '') return 0;
    const n = Number(v);
    return isNaN(n) ? 0 : n;
}

function normalizeMaintRow(r) {
    if (Array.isArray(r)) {
        return {
            id: String(r[0] || ''),
            date: String(r[1] || ''),
            plate: String(r[2] || ''),
            odo: Number(r[3]) || 0,
            type: String(r[4] || ''),
            replaced: String(r[5] || ''),
            cost: Number(r[6]) || 0,
            remarks: String(r[9] || ''),
            orNo: String(r[10] || ''),
            partPhoto: String(r[11] || ''),
            receiptPhoto: String(r[12] || '')
        };
    }
    return {
        id: String(r?.id || ''),
        date: String(r?.date || ''),
        plate: String(r?.plate || ''),
        odo: Number(r?.odo) || 0,
        type: String(r?.type || ''),
        replaced: String(r?.replaced || ''),
        cost: Number(r?.cost) || 0,
        remarks: String(r?.remarks || ''),
        orNo: String(r?.orNo || ''),
        partPhoto: String(r?.partPhoto || ''),
        receiptPhoto: String(r?.receiptPhoto || '')
    };
}

function resolveMaintPhotoSrc(raw) {
    if (!raw) return '';
    const str = String(raw).trim();
    if (!str || str.startsWith('Upload Error')) return '';
    if (str.startsWith('data:image')) return str;

    const driveMatch = str.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (driveMatch && driveMatch[1]) {
        return `https://drive.google.com/thumbnail?id=${driveMatch[1]}&sz=w1200`;
    }
    if (str.startsWith('http://') || str.startsWith('https://')) return str;

    return `data:image/jpeg;base64,${str}`;
}

function compressImage(file) {
    return new Promise((resolve, reject) => {
        if (!file) return resolve(null);
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = event => {
            const img = new Image();
            img.src = event.target.result;
            img.onload = () => {
                const canvas = document.createElement('canvas');
                const MAX_WIDTH = 800;
                const MAX_HEIGHT = 800;
                let width = img.width;
                let height = img.height;

                if (width > height) {
                    if (width > MAX_WIDTH) { height *= MAX_WIDTH / width; width = MAX_WIDTH; }
                } else {
                    if (height > MAX_HEIGHT) { width *= MAX_HEIGHT / height; height = MAX_HEIGHT; }
                }

                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                const dataUrl = canvas.toDataURL('image/jpeg', 0.6);
                resolve(dataUrl.split(',')[1]);
            };
        };
        reader.onerror = error => reject(error);
    });
}

function setupDateConstraints(ids = ['edit-date', 'q-edit-date', 'm-date', 'em-date', 's-bdate', 'ed-bdate', 's-date-hired', 'ed-date-hired', 'vp-vio-date']) {
    const md = new Date().toLocaleDateString('en-CA');
    ids.forEach(id => {
        const e = document.getElementById(id);
        if (e && !e.dataset.dateBound) {
            e.dataset.dateBound = '1';
            e.setAttribute('max', md);
            e.addEventListener('change', function () {
                if (this.value > md) {
                    forceModalCleanup();
                    showAlert("⚠️ Invalid Date! You cannot select a future date.");
                    this.value = md;
                }
            });
        }
    });
}

// --- Shared Navbar & Global Modals Injector ---
function injectSharedChrome(activePage) {
    const isReportPage = ['reports', 'trips', 'maintenance'].includes(activePage);
    const isLogin = activePage === 'login';

    const navHtml = `
<div class="toast-container position-fixed bottom-0 end-0 p-3" style="z-index: 9999">
    <div id="appToast" class="toast align-items-center text-white border-0 shadow-lg" role="alert" aria-live="assertive" aria-atomic="true">
        <div class="d-flex">
            <div class="toast-body fw-bold" id="toastMessage"></div>
            <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button>
        </div>
    </div>
</div>
<div id="bgRefreshIndicator" class="hidden"><div class="spinner-border spinner-border-sm text-info" role="status"></div><span> Refreshing...</span></div>

<nav class="navbar navbar-expand-lg navbar-dark fixed-top">
<div class="container-fluid">
<div class="d-flex align-items-center">
    <img src="https://i.imghippo.com/files/NjI5638I.png" style="max-height:20px;width:auto;" alt="Logo">
    <a class="navbar-brand ms-2" href="${isLogin ? 'index.html' : 'dashboard.html'}">ISABEL TRANSPORT COOPERATIVE</a>
</div>
<div class="d-flex align-items-center">
    <span id="currentUserBadge" class="navbar-text ms-2 user-badge hidden"></span>

    <div id="navSyncContainer" class="d-none align-items-center ms-3 me-2" style="transition: opacity 0.3s;">
        <small id="navSyncText" class="text-white me-2" style="font-size:0.75rem; white-space:nowrap;">Syncing...</small>
        <div class="progress" style="width: 100px; height: 6px; background-color: #334155;">
            <div id="navSyncBar" class="progress-bar bg-info progress-bar-striped progress-bar-animated" role="progressbar" style="width: 0%"></div>
        </div>
    </div>

    <span id="connectionStatus" class="ms-2 text-white small" style="display:none"><div class="status-ind online"></div>Online</span>
    <button id="themeToggleBtn" class="btn btn-sm btn-outline-secondary ms-3" onclick="toggleTheme()" style="border-radius: 50%; width: 32px; height: 32px; padding: 0; display: flex; align-items: center; justify-content: center; font-size: 16px; border-color: var(--group-border); color: #fff; background: rgba(255,255,255,0.1);" title="Toggle Theme">☀️</button>
</div>
${isLogin ? '' : `
<button class="navbar-toggler" type="button" data-bs-toggle="collapse" data-bs-target="#mainNavbarCollapse"><span class="navbar-toggler-icon"></span></button>
<div class="collapse navbar-collapse" id="mainNavbarCollapse">
<ul class="navbar-nav ms-auto" id="navLinks">
    <li class="nav-item"><a class="nav-btn ${activePage === 'dashboard' ? 'active' : ''}" href="dashboard.html">Dashboard</a></li>
    <li class="nav-item"><a class="nav-btn ${activePage === 'remittance' ? 'active' : ''}" href="remittance.html">Remittance Form</a></li>
    <li class="nav-item"><a class="nav-btn ${activePage === 'summary' ? 'active' : ''}" href="summary.html">Summary</a></li>
    <li class="nav-item dropdown">
        <button class="nav-btn dropdown-toggle ${isReportPage ? 'active' : ''}" type="button" data-bs-toggle="dropdown" aria-expanded="false">Report</button>
        <ul class="dropdown-menu dropdown-menu-dark">
            <li><a class="dropdown-item ${activePage === 'reports' ? 'active' : ''}" href="reports.html">Statistic Report</a></li>
            <li><a class="dropdown-item ${activePage === 'trips' ? 'active' : ''}" href="trips.html">Trip Report</a></li>
            <li><a class="dropdown-item ${activePage === 'maintenance' ? 'active' : ''}" href="maintenance.html">Maintenance Report</a></li>
        </ul>
    </li>
    <li class="nav-item"><a class="nav-btn ${activePage === 'vehicles' ? 'active' : ''}" href="vehicles.html">Vehicle</a></li>
    <li class="nav-item"><a class="nav-btn ${activePage === 'staff' ? 'active' : ''}" href="staff.html">Staff</a></li>
    <li class="nav-item admin-only"><a class="nav-btn ${activePage === 'admin' ? 'active' : ''}" href="admin.html">Admin</a></li>
    <li class="nav-item"><button type="button" class="nav-btn" onclick="logout()">Logout</button></li>
</ul>
</div>`}
</div>
</nav>`;

    const modalsHtml = `
<div class="modal fade" id="messageModal" tabindex="-1"><div class="modal-dialog modal-sm modal-dialog-centered"><div class="modal-content bg-dark text-light border-secondary">
<div class="modal-header border-secondary"><h5 class="modal-title">Notification</h5></div><div class="modal-body" id="messageModalBody"></div>
<div class="modal-footer border-secondary"><button class="btn btn-info text-dark" data-bs-dismiss="modal">OK</button></div>
</div></div></div>

<div class="modal fade" id="confirmActionModal" tabindex="-1"><div class="modal-dialog modal-sm modal-dialog-centered"><div class="modal-content bg-dark text-light border-secondary">
<div class="modal-header border-secondary"><h5 class="modal-title">Confirm</h5></div><div class="modal-body" id="confirmModalBody"></div>
<div class="modal-footer border-secondary"><button class="btn btn-outline-secondary text-light" data-bs-dismiss="modal">No</button><button id="confirmBtnYes" class="btn btn-primary">Yes</button></div>
</div></div></div>

<div class="modal fade" id="duplicateWarningModal" tabindex="-1" data-bs-backdrop="static" data-bs-keyboard="false"><div class="modal-dialog modal-dialog-centered"><div class="modal-content" style="background-color: #422006; color: #fde047; border: 1px solid #eab308;">
<div class="modal-header" style="border-bottom: 1px solid #eab308;"><h5 class="modal-title">⚠️ Duplicate Entry Detected</h5></div>
<div class="modal-body"><p class="mb-0">This Trip Slip number already exists in the system.</p><small style="color: #fef08a;">How would you like to proceed?</small></div>
<div class="modal-footer" style="border-top: 1px solid #eab308;"><button type="button" class="btn btn-outline-warning" data-bs-dismiss="modal">Decline (Edit Record)</button><button type="button" class="btn btn-warning text-dark fw-bold" id="btnConfirmDuplicate">Agree (Save Anyway)</button></div>
</div></div></div>

<div class="modal fade" id="syncQueueModal" tabindex="-1"><div class="modal-dialog modal-lg"><div class="modal-content bg-dark text-light border-secondary">
<div class="modal-header border-secondary"><h5 class="modal-title text-warning">Offline Sync Queue</h5><button class="btn-close btn-close-white" data-bs-dismiss="modal"></button></div>
<div class="modal-body p-0">
    <div class="table-area" style="max-height: 400px;">
        <table class="table table-bordered table-dark table-striped table-sm mb-0">
            <thead class="sticky-header">
                <tr><th>Time</th><th>Details</th><th>Status</th><th>Message</th><th>Action</th></tr>
            </thead>
            <tbody id="syncQueueTableBody"></tbody>
        </table>
    </div>
</div>
<div class="modal-footer border-secondary">
    <button class="btn btn-outline-secondary text-light" data-bs-dismiss="modal">Close</button>
    <button class="btn btn-info text-dark" onclick="processSyncQueue()">Retry All Pending</button>
</div>
</div></div></div>

<div class="modal fade" id="editQueueItemModal" tabindex="-1"><div class="modal-dialog modal-xl"><div class="modal-content bg-dark text-light border-secondary">
<div class="modal-header border-secondary"><h5 class="modal-title text-warning">Edit Offline Item</h5><button class="btn-close btn-close-white" data-bs-dismiss="modal"></button></div>
<div class="modal-body">
<input type="hidden" id="queue-edit-index"/>
<div class="row mb-2">
<div class="col-md-3"><input id="q-edit-date" type="date" class="form-control bg-dark text-light border-secondary"/></div>
<div class="col-md-3"><input id="q-edit-plate" class="form-control bg-dark text-light border-secondary" placeholder="Plate"/></div>
<div class="col-md-3"><input id="q-edit-trip-slip" class="form-control bg-dark text-light border-secondary" placeholder="Trip Slip"/></div>
<div class="col-md-3"><input id="q-edit-driver" class="form-control bg-dark text-light border-secondary" placeholder="Driver"/></div>
</div>
<div class="row g-2 mb-2">
<div class="col-md-9"><input id="q-edit-remark" class="form-control bg-dark text-light border-secondary" placeholder="Remark"/></div>
<div class="col-md-3"><input id="q-edit-odo" type="number" min="0" class="form-control bg-dark text-info border-info" placeholder="ODO Reading (Opt.)"/></div>
</div>
<hr class="border-secondary"/>
<div class="row">
<div class="col-md-6"><div id="q-edit-container-expenses"></div><div class="mb-2"><input id="q-edit-sub-total" class="form-control bg-dark border-secondary" readonly/></div></div>
<div class="col-md-6"><div id="q-edit-container-deductions"></div><div class="mb-2"><input id="q-edit-total-net" class="form-control bg-dark border-secondary" readonly/></div></div>
</div>
</div>
<div class="modal-footer border-secondary"><button class="btn btn-danger me-auto" onclick="deleteQueueItemFromModal()">Delete</button><button class="btn btn-primary" onclick="saveQueueItemEdit()">Save &amp; Retry</button></div>
</div></div></div>`;

    document.body.insertAdjacentHTML('afterbegin', navHtml);
    document.body.insertAdjacentHTML('beforeend', modalsHtml);
}

// ============================================================================
// SUPABASE REST, RPC & STORAGE ADAPTER
// ============================================================================

function sbHeaders(extra = {}) {
    const h = { apikey: SUPABASE_KEY, ...extra };
    // Attach Authorization Bearer only for legacy JWT anon keys (eyJ...)
    if (SUPABASE_KEY && SUPABASE_KEY.startsWith('eyJ')) {
        h.Authorization = `Bearer ${SUPABASE_KEY}`;
    }
    return h;
}

async function sbFetch(path, options = {}) {
    const res = await fetch(`${SUPABASE_URL}${path}`, {
        ...options,
        headers: sbHeaders(options.headers || {})
    });
    const text = await res.text();
    let json = null;
    if (text) {
        try { json = JSON.parse(text); } catch (e) { json = text; }
    }
    if (!res.ok) {
        const msg = (json && typeof json === 'object') ? (json.message || json.error || text) : (text || `HTTP ${res.status}`);
        throw new Error(msg);
    }
    return json;
}

async function sbRpc(fnName, params = {}) {
    return sbFetch(`/rest/v1/rpc/${fnName}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
    });
}

function sbLogAudit(action, entity, recordId = '', details = '') {
    const token = localStorage.getItem('token') || '';
    if (!token || !navigator.onLine) return;
    sbRpc('itc_log_audit', {
        p_token: token,
        p_action: String(action || 'INFO'),
        p_entity: String(entity || ''),
        p_record_id: String(recordId || ''),
        p_details: String(details || '')
    }).catch(() => {});
}

async function sbGetAll(pathBase) {
    const all = [];
    const step = 1000;
    let offset = 0;
    const sep = pathBase.includes('?') ? '&' : '?';
    while (true) {
        const batch = await sbFetch(`${pathBase}${sep}limit=${step}&offset=${offset}`, {
            method: 'GET'
        });
        if (!Array.isArray(batch) || batch.length === 0) break;
        all.push(...batch);
        if (batch.length < step) break;
        offset += step;
    }
    return all;
}

async function uploadBase64ToSupabase(base64Str, folder, filename) {
    if (!base64Str) return '';
    const str = String(base64Str).trim();
    if (!str || str.startsWith('http://') || str.startsWith('https://') || str.startsWith('Upload Error') || str === 'Syncing...') {
        return str;
    }
    try {
        const cleanB64 = str.replace(/^data:image\/\w+;base64,/, '');
        const byteChars = atob(cleanB64);
        const byteArray = new Uint8Array(byteChars.length);
        for (let i = 0; i < byteChars.length; i++) {
            byteArray[i] = byteChars.charCodeAt(i);
        }
        const blob = new Blob([byteArray], { type: 'image/jpeg' });
        const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path = `${folder}/${safeName}`;

        const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${SUPABASE_MEDIA_BUCKET}/${path}`, {
            method: 'POST',
            headers: sbHeaders({ 'Content-Type': 'image/jpeg', 'x-upsert': 'true' }),
            body: blob
        });
        if (!res.ok) {
            const errTxt = await res.text();
            throw new Error(`Storage HTTP ${res.status}: ${errTxt}`);
        }
        return `${SUPABASE_URL}/storage/v1/object/public/${SUPABASE_MEDIA_BUCKET}/${path}`;
    } catch (e) {
        console.error("Supabase Photo Upload Error:", e);
        return "Upload Error: " + (e.message || e);
    }
}

async function sbCheckDuplicateSlip(tripSlip, excludeId = null) {
    const s = String(tripSlip || '').trim().toLowerCase();
    if (!s || isNonTripSlipText(s)) return false;
    const rows = await sbFetch(`/rest/v1/remittances?select=id,trip_slip&trip_slip=ilike.${encodeURIComponent(String(tripSlip).trim())}&limit=20`, { method: 'GET' });
    if (!Array.isArray(rows)) return false;
    return rows.some(r =>
        String(r.trip_slip || '').trim().toLowerCase() === s &&
        String(r.id) !== String(excludeId || '')
    );
}

function mapRemitDbToArray(r) {
    return [
        String(r.id || ''),
        r.timestamp || '',
        r.date_rec || '',
        r.plate || '',
        r.or_no || '',
        r.trip_slip || '',
        r.driver || '',
        r.route || '',
        r.remark || '',
        toNumSafe(r.gross),
        toNumSafe(r.disc),
        toNumSafe(r.terminal),
        toNumSafe(r.fuel),
        toNumSafe(r.meals),
        toNumSafe(r.repair),
        toNumSafe(r.othersexp),
        toNumSafe(r.sub_total),
        toNumSafe(r.pakyaw),
        toNumSafe(r.mgtfee),
        toNumSafe(r.cbu),
        toNumSafe(r.tire),
        toNumSafe(r.loan),
        toNumSafe(r.others),
        toNumSafe(r.total_net),
        r.encoder || '',
        r.odo ? toNumSafe(r.odo) : ''
    ];
}

function mapStaffDbToObj(r) {
    return {
        id: String(r.id || ''),
        firstName: String(r.first_name || ''),
        middleName: String(r.middle_name || ''),
        lastName: String(r.last_name || ''),
        suffix: String(r.suffix || ''),
        provCity: String(r.prov_city || ''),
        brgy: String(r.brgy || ''),
        contact: String(r.contact || ''),
        bdate: String(r.bdate || ''),
        age: String(r.age || ''),
        sex: String(r.sex || 'Male'),
        position: String(r.position || ''),
        license: String(r.license || ''),
        dateHired: String(r.date_hired || ''),
        sss: String(r.sss || ''),
        pagibig: String(r.pagibig || ''),
        philhealth: String(r.philhealth || ''),
        tin: String(r.tin || ''),
        photo: String(r.photo || ''),
        silRequests: Array.isArray(r.sil_requests) ? r.sil_requests : [],
        violations: Array.isArray(r.violations) ? r.violations : []
    };
}

function mapMaintDbToObj(r) {
    return {
        id: String(r.id || ''),
        date: String(r.date || ''),
        plate: String(r.plate || ''),
        odo: toNumSafe(r.odo),
        type: String(r.type || ''),
        replaced: String(r.replaced || ''),
        cost: toNumSafe(r.cost),
        encoder: String(r.encoder || ''),
        timestamp: String(r.created_at || ''),
        remarks: String(r.remarks || ''),
        orNo: String(r.or_no || ''),
        partPhoto: String(r.part_photo || ''),
        receiptPhoto: String(r.receipt_photo || '')
    };
}

async function sbVerifyAdmin(token) {
    const ok = await sbRpc('itc_is_admin', { p_token: token || '' });
    return ok === true;
}

async function apiCall(a, p = {}) {
    if (!SUPABASE_URL || !SUPABASE_KEY || SUPABASE_KEY.includes("PASTE_")) {
        return { success: false, message: "Supabase Publishable/Anon key is not configured in js/core.js." };
    }
    if (!navigator.onLine) throw new Error("Offline");

    const token = p.token || localStorage.getItem('token') || '';
    const d = p.data || {};
    const targetId = p.id || d.id;
    const encoderName = (currentUser && currentUser.username) ? currentUser.username : 'Encoder';

    switch (a) {
        // --- AUTH & ADMIN RPCs ---
        case 'login':
            return sbRpc('itc_login', {
                p_username: p.username || '',
                p_password: p.password || '',
                p_device: p.device || navigator.userAgent || ''
            });

        case 'logout':
            return sbRpc('itc_logout', { p_token: token });

        case 'checkSession':
            return sbRpc('itc_check_session', { p_token: token });

        case 'getUsers':
            return sbRpc('itc_get_users', { p_token: token });

        case 'addUser':
            return sbRpc('itc_add_user', {
                p_token: token,
                p_full_name: d.fullName || '',
                p_username: d.username || '',
                p_password: d.password || '',
                p_role: d.role || 'user'
            });

        case 'updateUser':
            return sbRpc('itc_update_user', {
                p_token: token,
                p_target_username: d.username || p.username || '',
                p_full_name: d.fullName || '',
                p_role: d.role || 'user',
                p_is_active: d.isActive !== false
            });

        case 'resetUserPassword':
            return sbRpc('itc_reset_user_password', {
                p_token: token,
                p_target_username: d.username || p.username || '',
                p_new_password: d.newPassword || ''
            });

        case 'deleteUser':
            return sbRpc('itc_delete_user', {
                p_token: token,
                p_target_username: p.username || ''
            });

        case 'getActiveSessions':
            return sbRpc('itc_get_active_sessions', { p_token: token });

        case 'revokeSession':
            return sbRpc('itc_revoke_session', {
                p_token: token,
                p_session_id: p.sessionId || ''
            });

        case 'clearExpiredSessions':
            return sbRpc('itc_clear_expired_sessions', { p_token: token });

        case 'getLoginHistory':
            return sbRpc('itc_get_login_history', {
                p_token: token,
                p_limit: (p.options && p.options.limit) ? Number(p.options.limit) : 500
            });

        case 'getAuditLogs':
            return sbRpc('itc_get_audit_logs', {
                p_token: token,
                p_limit: (p.options && p.options.limit) ? Number(p.options.limit) : 300
            });

        case 'getDbStats':
            return sbRpc('itc_get_db_stats', { p_token: token });

        case 'getAppSettings': {
            const remote = await sbRpc('itc_get_app_settings', {});
            return applyAppSettingsLocal(remote);
        }

        case 'saveAppSettings': {
            const res = await sbRpc('itc_save_app_settings', {
                p_token: token,
                p_settings: d
            });
            if (res && res.success && res.settings) {
                applyAppSettingsLocal(res.settings);
            }
            return res;
        }

        case 'exportFullBackup': {
            if (!(await sbVerifyAdmin(token))) {
                throw new Error("Denied: Admins only.");
            }
            const [remittances, vehicles, staff, maintenance, appSettings] = await Promise.all([
                sbGetAll('/rest/v1/remittances?select=*&order=timestamp.desc,id.asc'),
                sbGetAll('/rest/v1/vehicles?select=*&order=plate.asc'),
                sbGetAll('/rest/v1/staff?select=*&order=last_name.asc'),
                sbGetAll('/rest/v1/maintenance?select=*&order=date.desc'),
                sbRpc('itc_get_app_settings', {})
            ]);
            sbLogAudit('EXPORT', 'backup', 'full_json', `Exported backup (${remittances.length} remits, ${vehicles.length} veh, ${staff.length} staff, ${maintenance.length} maint)`);
            return {
                exportedAt: new Date().toISOString(),
                exportedBy: encoderName,
                projectUrl: SUPABASE_URL,
                counts: {
                    remittances: remittances.length,
                    vehicles: vehicles.length,
                    staff: staff.length,
                    maintenance: maintenance.length
                },
                data: { remittances, vehicles, staff, maintenance, app_settings: appSettings }
            };
        }

        // --- REMITTANCES ---
        case 'getSummary': {
            const opt = p.options || {};
            const page = Math.max(1, parseInt(opt.page) || 1);
            const pageSize = Math.min(1000, parseInt(opt.pageSize) || 1000);
            const offset = (page - 1) * pageSize;

            let q = `/rest/v1/remittances?select=*&order=timestamp.desc,id.asc&limit=${pageSize}&offset=${offset}`;
            if (opt.lastSync) {
                const syncDt = new Date(opt.lastSync);
                if (!isNaN(syncDt.getTime())) {
                    q += `&timestamp=gt.${encodeURIComponent(syncDt.toISOString())}`;
                }
            }
            const rows = await sbFetch(q, { method: 'GET' });
            const formatted = (Array.isArray(rows) ? rows : []).map(mapRemitDbToArray);
            return { rows: formatted, total: formatted.length };
        }

        case 'saveRemittance': {
            if (d.tripSlip && await sbCheckDuplicateSlip(d.tripSlip, d.id)) {
                return { success: false, message: "Duplicate Trip Slip!" };
            }
            const id = d.id || generateSafeUUID();
            const net = toNumSafe(d.subTotal) + toNumSafe(d.pakyaw) + toNumSafe(d.mgtfee) +
                        toNumSafe(d.cbu) + toNumSafe(d.tire) + toNumSafe(d.loan) + toNumSafe(d.others);
            const odoNum = toNumSafe(d.odo);

            await sbFetch('/rest/v1/remittances', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
                body: JSON.stringify({
                    id,
                    timestamp: new Date().toISOString(),
                    date_rec: d.dateRec || new Date().toLocaleDateString('en-CA'),
                    plate: String(d.plate || '').trim(),
                    or_no: String(d.orNo || '').trim(),
                    trip_slip: String(d.tripSlip || '').trim(),
                    driver: String(d.driver || '').trim(),
                    route: String(d.route || '').trim(),
                    remark: String(d.remark || '').trim(),
                    gross: toNumSafe(d.gross),
                    disc: toNumSafe(d.disc),
                    terminal: toNumSafe(d.terminal),
                    fuel: toNumSafe(d.fuel),
                    meals: toNumSafe(d.meals),
                    repair: toNumSafe(d.repair),
                    othersexp: toNumSafe(d.othersexp),
                    sub_total: toNumSafe(d.subTotal),
                    pakyaw: toNumSafe(d.pakyaw),
                    mgtfee: toNumSafe(d.mgtfee),
                    cbu: toNumSafe(d.cbu),
                    tire: toNumSafe(d.tire),
                    loan: toNumSafe(d.loan),
                    others: toNumSafe(d.others),
                    total_net: net,
                    encoder: encoderName,
                    odo: odoNum > 0 ? odoNum : null
                })
            });
            sbLogAudit('CREATE', 'remittances', id, `Slip ${d.tripSlip || '-'} | ${d.plate || '-'} | Net ${net.toFixed(2)}`);
            return { success: true, message: "Saved!", id };
        }

        case 'saveRemittanceUpdate': {
            if (!d.id) return { success: false, message: "Invalid ID" };
            if (d.tripSlip && await sbCheckDuplicateSlip(d.tripSlip, d.id)) {
                return { success: false, message: "Duplicate Trip Slip!" };
            }
            const net = toNumSafe(d.subTotal) + toNumSafe(d.pakyaw) + toNumSafe(d.mgtfee) +
                        toNumSafe(d.cbu) + toNumSafe(d.tire) + toNumSafe(d.loan) + toNumSafe(d.others);
            const odoNum = toNumSafe(d.odo);

            await sbFetch(`/rest/v1/remittances?id=eq.${encodeURIComponent(d.id)}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
                body: JSON.stringify({
                    timestamp: new Date().toISOString(),
                    date_rec: d.dateRec || new Date().toLocaleDateString('en-CA'),
                    plate: String(d.plate || '').trim(),
                    or_no: String(d.orNo || '').trim(),
                    trip_slip: String(d.tripSlip || '').trim(),
                    driver: String(d.driver || '').trim(),
                    route: String(d.route || '').trim(),
                    remark: String(d.remark || '').trim(),
                    gross: toNumSafe(d.gross),
                    disc: toNumSafe(d.disc),
                    terminal: toNumSafe(d.terminal),
                    fuel: toNumSafe(d.fuel),
                    meals: toNumSafe(d.meals),
                    repair: toNumSafe(d.repair),
                    othersexp: toNumSafe(d.othersexp),
                    sub_total: toNumSafe(d.subTotal),
                    pakyaw: toNumSafe(d.pakyaw),
                    mgtfee: toNumSafe(d.mgtfee),
                    cbu: toNumSafe(d.cbu),
                    tire: toNumSafe(d.tire),
                    loan: toNumSafe(d.loan),
                    others: toNumSafe(d.others),
                    total_net: net,
                    encoder: `U-${encoderName}`,
                    odo: odoNum > 0 ? odoNum : null
                })
            });
            sbLogAudit('UPDATE', 'remittances', d.id, `Updated slip ${d.tripSlip || '-'} | ${d.plate || '-'} | Net ${net.toFixed(2)}`);
            return { success: true, message: "Updated!" };
        }

        case 'deleteRemittance': {
            if (!targetId) return { success: false, message: "Missing record ID." };
            if (!(await sbVerifyAdmin(token))) return { success: false, message: "Denied: Admins only." };
            await sbFetch(`/rest/v1/remittances?id=eq.${encodeURIComponent(targetId)}`, {
                method: 'DELETE',
                headers: { Prefer: 'return=minimal' }
            });
            sbLogAudit('DELETE', 'remittances', targetId, 'Deleted remittance record');
            return { success: true, message: "Deleted" };
        }

        // --- VEHICLES ---
        case 'getVehicles': {
            const rows = await sbGetAll('/rest/v1/vehicles?select=*&order=plate.asc');
            const formatted = rows.map(r => [
                String(r.id || ''),
                String(r.plate || '').trim(),
                String(r.driver || '').trim(),
                String(r.type || 'Bus').trim(),
                String(r.date_added || '')
            ]);
            return { rows: formatted, total: formatted.length };
        }

        case 'getPlateMap': {
            const rows = await sbGetAll('/rest/v1/vehicles?select=plate,driver');
            const map = {};
            rows.forEach(r => {
                if (r.plate) map[String(r.plate).trim()] = String(r.driver || '').trim();
            });
            return map;
        }

        case 'saveVehicle': {
            const id = d.id || generateSafeUUID();
            await sbFetch('/rest/v1/vehicles', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
                body: JSON.stringify({
                    id,
                    plate: String(d.plate || '').trim(),
                    driver: String(d.driver || '').trim(),
                    type: String(d.type || 'Bus').trim(),
                    date_added: new Date().toLocaleDateString('en-CA'),
                    updated_at: new Date().toISOString()
                })
            });
            sbLogAudit('CREATE', 'vehicles', id, `Saved vehicle ${d.plate || ''} (${d.type || 'Bus'})`);
            return { success: true, id };
        }

        case 'updateVehicle': {
            if (!d.id) return { success: false, message: "Missing vehicle ID." };
            await sbFetch(`/rest/v1/vehicles?id=eq.${encodeURIComponent(d.id)}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
                body: JSON.stringify({
                    plate: String(d.plate || '').trim(),
                    driver: String(d.driver || '').trim(),
                    type: String(d.type || 'Bus').trim(),
                    updated_at: new Date().toISOString()
                })
            });
            sbLogAudit('UPDATE', 'vehicles', d.id, `Updated vehicle ${d.plate || ''} -> driver ${d.driver || '-'}`);
            return { success: true, message: "Updated" };
        }

        case 'deleteVehicle': {
            if (!targetId) return { success: false, message: "Missing vehicle ID." };
            if (!(await sbVerifyAdmin(token))) return { success: false, message: "Denied: Admins only." };
            await sbFetch(`/rest/v1/vehicles?id=eq.${encodeURIComponent(targetId)}`, {
                method: 'DELETE',
                headers: { Prefer: 'return=minimal' }
            });
            sbLogAudit('DELETE', 'vehicles', targetId, 'Deleted vehicle record');
            return { success: true, message: "Deleted" };
        }

        // --- STAFF ---
        case 'getStaffProfiles':
        case 'getDriverProfiles': {
            const rows = await sbGetAll('/rest/v1/staff?select=*&order=last_name.asc');
            return { rows: rows.map(mapStaffDbToObj) };
        }

        case 'saveStaffProfile':
        case 'saveDriverProfile':
        case 'updateStaffProfile':
        case 'updateDriverProfile': {
            const isUpdate = a.startsWith('update');
            const id = d.id || ('STF_' + Date.now());
            let photoUrl = String(d.photo || '');
            if (photoUrl && !photoUrl.startsWith('http') && !photoUrl.startsWith('Upload Error') && photoUrl !== 'Syncing...') {
                photoUrl = await uploadBase64ToSupabase(
                    photoUrl,
                    'staff',
                    `${id}_${d.lastName || 'staff'}_${Date.now()}.jpg`
                );
            }

            await sbFetch('/rest/v1/staff', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
                body: JSON.stringify({
                    id,
                    updated_at: new Date().toISOString(),
                    first_name: String(d.firstName || ''),
                    middle_name: String(d.middleName || ''),
                    last_name: String(d.lastName || ''),
                    suffix: String(d.suffix || ''),
                    prov_city: String(d.provCity || ''),
                    brgy: String(d.brgy || ''),
                    contact: String(d.contact || ''),
                    bdate: String(d.bdate || ''),
                    age: String(d.age || ''),
                    sex: String(d.sex || 'Male'),
                    position: String(d.position || ''),
                    license: String(d.license || ''),
                    date_hired: String(d.dateHired || ''),
                    sss: String(d.sss || ''),
                    pagibig: String(d.pagibig || ''),
                    philhealth: String(d.philhealth || ''),
                    tin: String(d.tin || ''),
                    photo: photoUrl,
                    sil_requests: Array.isArray(d.silRequests) ? d.silRequests : [],
                    violations: Array.isArray(d.violations) ? d.violations : []
                })
            });
            sbLogAudit(isUpdate ? 'UPDATE' : 'CREATE', 'staff', id, `${d.firstName || ''} ${d.lastName || ''} (${d.position || '-'})`);
            return { success: true, id, photo: photoUrl };
        }

        case 'deleteStaffProfile':
        case 'deleteDriverProfile': {
            if (!targetId) return { success: false, message: "Missing staff ID." };
            if (!(await sbVerifyAdmin(token))) return { success: false, message: "Denied: Admins only." };
            await sbFetch(`/rest/v1/staff?id=eq.${encodeURIComponent(targetId)}`, {
                method: 'DELETE',
                headers: { Prefer: 'return=minimal' }
            });
            sbLogAudit('DELETE', 'staff', targetId, 'Deleted staff profile');
            return { success: true };
        }

        // --- MAINTENANCE ---
        case 'getMaintenance': {
            const rows = await sbGetAll('/rest/v1/maintenance?select=*&order=date.desc');
            return { rows: rows.map(mapMaintDbToObj) };
        }

        case 'saveMaintenance': {
            const isUpdate = !!d.id;
            const id = d.id || ('MNT_' + Date.now());
            const md = d.date || new Date().toLocaleDateString('en-CA');
            const plate = String(d.plate || '').trim();

            const rawPart = String(d.partPhotoBase64 || d.partPhoto || '');
            const rawReceipt = String(d.receiptPhotoBase64 || d.receiptPhoto || '');

            let partPhotoUrl = d.existingPartPhoto || (rawPart.startsWith('http') ? rawPart : '');
            let receiptPhotoUrl = d.existingReceiptPhoto || (rawReceipt.startsWith('http') ? rawReceipt : '');

            if (rawPart && !rawPart.startsWith('http') && !rawPart.startsWith('Upload Error')) {
                partPhotoUrl = await uploadBase64ToSupabase(rawPart, 'maintenance', `${plate}_${md}_Part_${Date.now()}.jpg`);
            }
            if (rawReceipt && !rawReceipt.startsWith('http') && !rawReceipt.startsWith('Upload Error')) {
                receiptPhotoUrl = await uploadBase64ToSupabase(rawReceipt, 'maintenance', `${plate}_${md}_Receipt_${Date.now()}.jpg`);
            }

            await sbFetch('/rest/v1/maintenance', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
                body: JSON.stringify({
                    id,
                    date: md,
                    plate,
                    odo: toNumSafe(d.odo),
                    type: String(d.type || ''),
                    replaced: String(d.replaced || ''),
                    cost: toNumSafe(d.cost),
                    encoder: encoderName,
                    remarks: String(d.remarks || ''),
                    or_no: String(d.orNo || ''),
                    part_photo: partPhotoUrl,
                    receipt_photo: receiptPhotoUrl
                })
            });
            sbLogAudit(isUpdate ? 'UPDATE' : 'CREATE', 'maintenance', id, `${plate} | ${d.type || '-'} | Cost ${toNumSafe(d.cost).toFixed(2)}`);
            return { success: true, message: "Saved", id, partPhoto: partPhotoUrl, receiptPhoto: receiptPhotoUrl };
        }

        case 'deleteMaintenance': {
            if (!targetId) return { success: false, message: "Missing maintenance ID." };
            if (!(await sbVerifyAdmin(token))) return { success: false, message: "Denied: Admins only." };
            await sbFetch(`/rest/v1/maintenance?id=eq.${encodeURIComponent(targetId)}`, {
                method: 'DELETE',
                headers: { Prefer: 'return=minimal' }
            });
            sbLogAudit('DELETE', 'maintenance', targetId, 'Deleted maintenance record');
            return { success: true };
        }

        default:
            return { success: false, message: "Unknown Action: " + a };
    }
}

function logout() {
    const t = localStorage.getItem('token') || '';
    const finish = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('userData');
        currentUser = null;
        window.location.href = 'index.html';
    };
    if (t && navigator.onLine && SUPABASE_KEY && !SUPABASE_KEY.includes("PASTE_")) {
        Promise.race([
            sbRpc('itc_logout', { p_token: t }).catch(() => {}),
            new Promise(res => setTimeout(res, 900))
        ]).finally(finish);
    } else {
        finish();
    }
}

function setupUIForUser(u) {
    const ud = document.getElementById('userDisplay');
    if (ud) ud.innerText = u.fullName || u.username;
    const badge = document.getElementById('currentUserBadge');
    if (badge) {
        badge.innerText = u.fullName || u.username;
        badge.classList.remove('hidden');
    }
    if (u.role !== 'admin') {
        document.querySelectorAll('.admin-only').forEach(e => e.classList.add('hidden'));
    } else {
        document.querySelectorAll('.admin-only').forEach(e => e.classList.remove('hidden'));
    }
}

function updateConnectionStatus() {
    const s = document.getElementById('connectionStatus');
    if (!s) return;
    if (navigator.onLine) {
        s.innerHTML = '<div class="status-ind online"></div>Online';
        s.style.display = 'inline-block';
    } else {
        s.innerHTML = '<div class="status-ind offline"></div>Offline';
        s.style.display = 'inline-block';
    }
}

// --- Shared Data Sync ---
async function prefetchAllData(m = false) {
    if (!navigator.onLine) return;
    const s = document.getElementById('dataStatus');
    const b = document.getElementById('downloadDataBtn');
    const i = document.getElementById('bgRefreshIndicator');
    const navContainer = document.getElementById('navSyncContainer');
    const navBar = document.getElementById('navSyncBar');
    const navText = document.getElementById('navSyncText');

    const k = async (y) => {
        if (m) return true;
        const val = await SimpleDB.get(y);
        if (!val) return true;
        if (Array.isArray(val) && val.length === 0) return true;
        if (typeof val === 'object' && !Array.isArray(val) && Object.keys(val).length === 0) return true;
        return false;
    };

    if (m && b) { b.disabled = true; b.innerText = "Downloading..."; }
    if (i && !m) i.classList.remove('hidden');

    if (navContainer) {
        navContainer.classList.remove('d-none');
        navContainer.classList.add('d-flex');
        navBar.style.width = "0%";
    }

    const u = (pct, msg) => {
        if (s) s.innerText = msg;
        if (navBar) navBar.style.width = pct + "%";
        if (navText) navText.innerText = msg;
    };

    const errors = [];
    const runStep = async (label, fn) => {
        try {
            await fn();
        } catch (err) {
            console.error(`[Sync Error - ${label}]:`, err);
            errors.push(`${label}: ${err.message || err}`);
        }
    };

    try {
        await runStep('Settings', async () => { await syncAppSettings(); });

        if (await k('cachedStaffProfiles')) {
            u(8, "Fetching Staff...");
            await runStep('Staff', async () => {
                const dData = await apiCall('getStaffProfiles', {});
                if (dData && dData.rows) {
                    await safeCache('cachedStaffProfiles', dData.rows);
                    loadRemittanceDriversForDatalist();
                }
            });
        }

        if (await k('cachedVehicles')) {
            u(16, "Fetching Vehicles...");
            await runStep('Vehicles', async () => {
                const v = await apiCall('getVehicles', {});
                if (v && v.rows) await safeCache('cachedVehicles', v.rows);
            });
        }

        if (await k('cachedMaintenance')) {
            u(24, "Fetching Maintenance...");
            await runStep('Maintenance', async () => {
                const mData = await apiCall('getMaintenance', {});
                if (mData && mData.rows) await safeCache('cachedMaintenance', mData.rows);
            });
        }

        if (await k('cachedSummary')) {
            u(32, "Syncing Remittances...");
            await runStep('Remittances', async () => {
                let cache = (await SimpleDB.get('cachedSummary')) || [];
                let lastSync = null;

                if (m) {
                    cache = [];
                    lastSync = null;
                } else if (cache.length > 0) {
                    let maxMs = 0;
                    cache.forEach(row => {
                        const ms = new Date(row[COL.TIMESTAMP]).getTime();
                        if (!isNaN(ms) && ms > maxMs) maxMs = ms;
                    });
                    if (maxMs > 0) lastSync = new Date(maxMs).toISOString();
                }

                let rMap = new Map(cache.map(x => [x[COL.ID], x]));
                let page = 1, fetching = true;
                const CHUNK = 1000;

                while (fetching) {
                    u(35 + Math.min(45, page * 8), `Syncing Remittances (${rMap.size})...`);
                    const r = await apiCall('getSummary', {
                        options: { page: page, pageSize: CHUNK, lastSync: lastSync }
                    });
                    if (r && r.rows && r.rows.length > 0) {
                        r.rows.forEach(x => rMap.set(x[COL.ID], x));
                        if (r.rows.length < CHUNK) fetching = false;
                        else page++;
                    } else {
                        fetching = false;
                    }
                }

                let finalCache = Array.from(rMap.values());
                finalCache.sort((a, b) => new Date(b[COL.TIMESTAMP]).getTime() - new Date(a[COL.TIMESTAMP]).getTime());
                await safeCache('cachedSummary', finalCache);
            });
        }

        if (await k('cachedPlates')) {
            u(85, "Fetching Plates...");
            await runStep('Plates', async () => {
                const pMap = await apiCall('getPlateMap', {});
                if (pMap) await safeCache('cachedPlates', pMap);
            });
        }

        if (currentUser && currentUser.role === 'admin') {
            if (await k('cachedUsers')) {
                await runStep('Users', async () => {
                    const users = await apiCall('getUsers', {});
                    if (Array.isArray(users)) await safeCache('cachedUsers', users);
                });
            }
            if (await k('cachedHistory')) {
                await runStep('LoginHistory', async () => {
                    const hist = await apiCall('getLoginHistory', {});
                    if (Array.isArray(hist)) await safeCache('cachedHistory', hist);
                });
            }
        }

        await buildPlateLastOdoMap();
        if (typeof window.onDataUpdated === 'function') {
            window.onDataUpdated();
        }

        if (errors.length > 0) {
            u(100, "Partial sync");
            if (s) s.innerText = "Partial sync — check console";
            showToast(`⚠️ Sync issue: ${errors[0]}`, true);
        } else {
            u(100, "Done!");
            if (s) s.innerText = m ? "Updated: " + new Date().toLocaleTimeString() : "Ready";
        }
    } finally {
        if (m && b) { b.disabled = false; b.innerText = "⬇️ Refresh Data"; }
        if (i) i.classList.add('hidden');
        if (navContainer) {
            setTimeout(() => {
                navContainer.classList.remove('d-flex');
                navContainer.classList.add('d-none');
            }, 2000);
        }
    }
}

async function triggerBackgroundRefresh() {
    if (!navigator.onLine || !currentUser) return;
    const i = document.getElementById('bgRefreshIndicator');
    if (i) i.classList.remove('hidden');
    try {
        const r = await apiCall('getSummary', { options: { page: 1, pageSize: 1000 } });
        if (r && r.rows && r.rows.length > 0) {
            let cache = (await SimpleDB.get('cachedSummary')) || [];
            let map = new Map(cache.map(x => [x[COL.ID], x]));
            let chg = false;
            r.rows.forEach(x => {
                const l = map.get(x[COL.ID]);
                if (!l || JSON.stringify(l) !== JSON.stringify(x)) {
                    map.set(x[COL.ID], x);
                    chg = true;
                }
            });
            if (chg) {
                const merged = Array.from(map.values());
                merged.sort((a, b) => (new Date(b[COL.TIMESTAMP]).getTime() || 0) - (new Date(a[COL.TIMESTAMP]).getTime() || 0));
                await SimpleDB.set('cachedSummary', merged);
                await buildPlateLastOdoMap();
                if (typeof window.onDataUpdated === 'function') window.onDataUpdated();
            }
        }
    } catch (e) {
        console.warn("Bg sync skip");
    } finally {
        if (i) i.classList.add('hidden');
    }
}

// --- Shared Datalists & Mileage Map ---
async function loadPlates() {
    const c = await SimpleDB.get('cachedPlates');
    if (c) {
        plateDriverMap = c;
        renderPlateDatalist();
    }
}

function renderPlateDatalist() {
    const d1 = document.getElementById('plateList');
    const d2 = document.getElementById('m-plateList');
    if (d1) d1.innerHTML = '';
    if (d2) d2.innerHTML = '';
    Object.keys(plateDriverMap).forEach(p => {
        if (d1) { const o1 = document.createElement('option'); o1.value = p; d1.appendChild(o1); }
        if (d2) { const o2 = document.createElement('option'); o2.value = p; d2.appendChild(o2); }
    });
}

async function loadRemittanceDriversForDatalist() {
    const staffData = (await SimpleDB.get('cachedStaffProfiles')) || [];
    const rList = document.getElementById('remitStaffList');
    const dList = document.getElementById('driverList');

    if (rList) rList.innerHTML = '';
    if (dList) dList.innerHTML = '';

    staffData.sort((a, b) => (a.firstName || '').localeCompare(b.firstName || ''));
    const uniqueNames = new Set();

    staffData.forEach(d => {
        const fName = d.firstName ? d.firstName.trim() : "";
        const lName = d.lastName ? d.lastName.trim() : "";
        const initial = lName.charAt(0) ? lName.charAt(0).toUpperCase() + "." : "";
        const displayName = `${fName} ${initial}`.trim();

        if (displayName && !uniqueNames.has(displayName)) {
            uniqueNames.add(displayName);
            if (rList) { const o1 = document.createElement('option'); o1.value = displayName; rList.appendChild(o1); }
            if (dList) { const o2 = document.createElement('option'); o2.value = displayName; dList.appendChild(o2); }
        }
    });
}

async function buildPlateLastOdoMap() {
    const map = {};
    const recordMax = (plate, odo, source) => {
        const key = String(plate || '').trim().toUpperCase();
        const val = Number(odo) || 0;
        if (!key || val <= 0) return;
        if (!map[key] || val > map[key].odo) {
            map[key] = { odo: val, source };
        }
    };

    const maintRows = ((await SimpleDB.get('cachedMaintenance')) || []).map(normalizeMaintRow);
    maintRows.forEach(r => recordMax(r.plate, r.odo, 'Maintenance'));

    const summaryRows = (await SimpleDB.get('cachedSummary')) || [];
    summaryRows.forEach(r => recordMax(r[COL.PLATE], r[COL.ODO], 'Remittance'));

    (offlineQueue || []).forEach(t => {
        if (!t || !t.data) return;
        if (t.action === 'saveRemittance') recordMax(t.data.plate, t.data.odo, 'Queued Trip');
        if (t.action === 'saveMaintenance') recordMax(t.data.plate, t.data.odo, 'Queued Maint');
    });

    plateLastOdoMap = map;
    odoMapLoaded = true;
    return map;
}

// --- Shared Remittance Form & Queue Helpers ---
function generateRemitForms() {
    const b = (p, ed, isQ) => {
        const e = document.getElementById(`${p}-container-expenses`);
        const d = document.getElementById(`${p}-container-deductions`);
        if (!e || !d) return;
        e.innerHTML = '';
        d.innerHTML = '';
        REMIT_CONFIG.forEach(f => {
            const i = `${p}-${f.key}`;
            const l = ed ? `<label class="small text-secondary">${f.label}</label>` : '';
            const pl = ed ? '' : `placeholder="${f.label}"`;
            const cf = isQ ? 'calculateQueueModalSubTotal()' : 'calculateModalSubTotal()';
            const h = `<div class="mb-2">${l}<input type="number" step="0.01" id="${i}" class="form-control bg-dark text-light border-secondary" ${pl} oninput="${cf}" onwheel="this.blur()" /></div>`;
            if (f.group === 'expenses') e.innerHTML += h;
            else d.innerHTML += h;
        });
    };
    b('edit', true, false);
    b('q-edit', true, true);
}

function calculateGeneric(p) {
    const v = k => Number(document.getElementById(`${p}-${k}`)?.value || 0);
    const s = REMIT_CONFIG.reduce((a, f) => {
        const n = v(f.key);
        if (f.key === 'gross') a.g = n;
        else if (f.key === 'pakyaw') a.r = n;
        else if (f.key === 'mgtfee') a.m = n;
        else if (f.group === 'expenses') a.e += n;
        else if (f.group === 'deductions') a.d += n;
        return a;
    }, { g: 0, r: 0, m: 0, e: 0, d: 0 });

    const sub = s.g - (s.g > 0 ? s.m : 0) - s.e;
    const net = sub + s.r + s.m + s.d;

    const set = (id, n) => {
        const e = document.getElementById(`${p}-${id}`);
        if (e) {
            e.value = n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            e.dataset.raw = n;
        }
    };
    set('sub-total', sub);
    set('total-net', net);
}

function calculateModalSubTotal() { calculateGeneric('edit'); }
function calculateQueueModalSubTotal() { calculateGeneric('q-edit'); }

async function checkDuplicateStrict(tripSlip, currentId = null) {
    const s = String(tripSlip || "").trim().toLowerCase();
    if (!s || isNonTripSlipText(s)) return false;
    const cache = (await SimpleDB.get('cachedSummary')) || [];
    const localDup = cache.find(r => String(r[COL.TRIPSLIP] || "").trim().toLowerCase() === s && String(r[COL.ID]) !== String(currentId));
    return !!localDup;
}

async function insertNewRemittanceToCache(d, s) {
    let c = (await SimpleDB.get('cachedSummary')) || [];
    const n = [
        s || Date.now().toString(), new Date().toISOString(), d.dateRec, d.plate, d.orNo, d.tripSlip, d.driver, d.route, d.remark,
        d.gross, d.disc, d.terminal, d.fuel, d.meals, d.repair, d.othersexp, d.subTotal, d.pakyaw, d.mgtfee, d.cbu, d.tire,
        d.loan, d.others, d.totalNet, currentUser ? currentUser.username : "Encoder", d.odo || ""
    ];
    c.unshift(n);
    await SimpleDB.set('cachedSummary', c);
}

async function saveOffline(a, d) {
    offlineQueue.push({ id: generateSafeUUID(), action: a, data: d, time: Date.now(), status: 'pending' });
    await SimpleDB.set('offlineQueue', offlineQueue);
    updateQueueUI();

    if (['saveRemittanceUpdate', 'deleteRemittance', 'saveStaffProfile', 'updateStaffProfile', 'deleteStaffProfile'].includes(a)) {
        forceModalCleanup();
    }

    showToast("⚠️ Action Queued Securely", true);
    if (typeof window.onDataUpdated === 'function') window.onDataUpdated();
}

function updateQueueUI() {
    const b = document.getElementById('syncStatusContainer');
    const c = document.getElementById('syncCount');
    if (!b || !c) return;
    if (offlineQueue.length > 0) {
        b.classList.remove('hidden');
        c.innerText = offlineQueue.length;
    } else {
        b.classList.add('hidden');
    }
}

async function processSyncQueue() {
    if (!offlineQueue.length || !navigator.onLine) return;
    const b = document.getElementById('dashSyncBtn');
    if (b) setButtonLoading(b, true);

    offlineQueue.sort((x, y) => x.time - y.time);
    let err = false;
    let dupDetected = false;
    const deleteActions = ['deleteRemittance', 'deleteStaffProfile', 'deleteDriverProfile', 'deleteMaintenance', 'deleteVehicle'];

    for (let i = 0; i < offlineQueue.length; i++) {
        let t = offlineQueue[i];

        if (t.status === 'duplicate') {
            dupDetected = true;
            continue;
        }

        if (t.action === 'saveRemittance' && await checkDuplicateStrict(t.data.tripSlip)) {
            t.status = 'duplicate';
            dupDetected = true;
            await SimpleDB.set('offlineQueue', offlineQueue);
            continue;
        }

        try {
            const bodyPayload = deleteActions.includes(t.action) ? { id: t.data.id } : { data: t.data };
            const r = await apiCall(t.action, bodyPayload);
            if (r.success) {
                offlineQueue.splice(i, 1);
                i--;
            } else if (r.message && r.message.includes("Duplicate")) {
                t.status = 'duplicate';
                t.errorMsg = 'Duplicate Trip Slip rejected by server.';
                dupDetected = true;
            } else {
                t.status = 'error';
                t.errorMsg = r.message || 'Server rejected the transaction.';
                err = true;
            }
        } catch (e) {
            t.status = 'error';
            t.errorMsg = 'Network timeout or unreachable server.';
            err = true;
            console.error("Sync Error:", e);
        }
        await SimpleDB.set('offlineQueue', offlineQueue);
    }

    updateQueueUI();
    if (b) setButtonLoading(b, false);

    if (dupDetected) {
        const dupCount = offlineQueue.filter(t => t.status === 'duplicate').length;
        showConfirm(`⚠️ Sync detected ${dupCount} duplicate entry/entries (Trip Slip already exists).\n\nDo you want to delete them from the queue?`, async () => {
            offlineQueue = offlineQueue.filter(t => t.status !== 'duplicate');
            await SimpleDB.set('offlineQueue', offlineQueue);
            updateQueueUI();
            if (typeof window.onDataUpdated === 'function') window.onDataUpdated();
            showToast("✅ Duplicates removed from queue.");
        });
    } else if (err) {
        showAlert("⚠️ Sync Errors detected (Check Queue)");
    } else if (!offlineQueue.length) {
        showToast("✅ All Queue Items Synced!");
        if (typeof window.onDataUpdated === 'function') window.onDataUpdated();
    }
}

async function viewSyncQueue() {
    const queue = (await SimpleDB.get('offlineQueue')) || [];
    const tbody = document.getElementById('syncQueueTableBody');
    if (!tbody) return;

    if (queue.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="text-center text-secondary py-3">Queue is empty.</td></tr>';
    } else {
        let html = '';
        queue.forEach((item, index) => {
            let statusBadge = '';
            if (item.status === 'error') statusBadge = '<span class="badge bg-danger">Error</span>';
            else if (item.status === 'duplicate') statusBadge = '<span class="badge bg-warning text-dark">Duplicate</span>';
            else statusBadge = '<span class="badge bg-secondary">Pending</span>';

            let details = `<strong>${sanitizeHTML(item.action)}</strong>`;
            if (item.data && item.data.tripSlip) details += `<br><small class="text-info">Slip: ${sanitizeHTML(item.data.tripSlip)}</small>`;
            if (item.data && item.data.plate) details += `<br><small class="text-secondary">Plate: ${sanitizeHTML(item.data.plate)}</small>`;

            const canEdit = item.action === 'saveRemittance';
            html += `
                <tr>
                    <td class="small" style="white-space:nowrap;">${new Date(item.time).toLocaleString()}</td>
                    <td>${details}</td>
                    <td>${statusBadge}</td>
                    <td class="text-danger small">${sanitizeHTML(item.errorMsg || '')}</td>
                    <td style="white-space:nowrap;">
                        ${canEdit ? `<button class="btn btn-sm btn-info py-0 px-2" onclick="openEditQueueItem(${index})">Edit</button>` : ''}
                        <button class="btn btn-sm btn-danger py-0 px-2" onclick="deleteQueueItemFromDashboard(${index})">Del</button>
                    </td>
                </tr>`;
        });
        tbody.innerHTML = html;
    }
    const modal = document.getElementById('syncQueueModal');
    (bootstrap.Modal.getInstance(modal) || new bootstrap.Modal(modal)).show();
}

async function deleteQueueItemFromDashboard(i) {
    if (confirm("Remove this offline record permanently?")) {
        offlineQueue.splice(i, 1);
        await SimpleDB.set('offlineQueue', offlineQueue);
        updateQueueUI();
        if (typeof window.onDataUpdated === 'function') window.onDataUpdated();
        viewSyncQueue();
    }
}

function openEditQueueItem(i) {
    const item = offlineQueue[i];
    if (!item || !item.data) return;

    const d = item.data;
    document.getElementById('queue-edit-index').value = i;
    document.getElementById('q-edit-date').value = d.dateRec || '';
    document.getElementById('q-edit-plate').value = d.plate || '';
    document.getElementById('q-edit-trip-slip').value = d.tripSlip || '';
    document.getElementById('q-edit-driver').value = d.driver || '';
    document.getElementById('q-edit-remark').value = d.remark || '';
    const qOdoEl = document.getElementById('q-edit-odo');
    if (qOdoEl) qOdoEl.value = d.odo || '';

    REMIT_CONFIG.forEach(f => {
        const e = document.getElementById(`q-edit-${f.key}`);
        if (e) e.value = d[f.key] || '';
    });

    calculateQueueModalSubTotal();
    const modal = document.getElementById('editQueueItemModal');
    (bootstrap.Modal.getInstance(modal) || new bootstrap.Modal(modal)).show();
}

async function saveQueueItemEdit() {
    const i = document.getElementById('queue-edit-index').value;
    const item = offlineQueue[i];
    if (!item) return;

    item.data.dateRec = document.getElementById('q-edit-date').value;
    item.data.plate = document.getElementById('q-edit-plate').value;
    item.data.tripSlip = document.getElementById('q-edit-trip-slip').value;
    item.data.driver = document.getElementById('q-edit-driver').value;
    item.data.remark = document.getElementById('q-edit-remark').value;
    item.data.odo = Number(document.getElementById('q-edit-odo')?.value) || '';

    REMIT_CONFIG.forEach(f => {
        item.data[f.key] = Number(document.getElementById(`q-edit-${f.key}`).value || 0);
    });

    calculateGeneric('q-edit');
    item.data.subTotal = Number(document.getElementById('q-edit-sub-total').dataset.raw);
    item.data.totalNet = Number(document.getElementById('q-edit-total-net').dataset.raw);

    item.status = 'pending';
    item.errorMsg = '';
    await SimpleDB.set('offlineQueue', offlineQueue);
    forceModalCleanup();

    updateQueueUI();
    await processSyncQueue();
}

function deleteQueueItemFromModal() {
    const i = document.getElementById('queue-edit-index').value;
    forceModalCleanup();
    deleteQueueItem(i);
}

async function deleteQueueItem(i) {
    if (confirm("Remove this offline record permanently?")) {
        offlineQueue.splice(i, 1);
        await SimpleDB.set('offlineQueue', offlineQueue);
        updateQueueUI();
        if (typeof window.onDataUpdated === 'function') window.onDataUpdated();
    }
}

// --- Page Bootstrapper ---
function initCorePage(pageName, onReady) {
    document.addEventListener('DOMContentLoaded', async () => {
        if (localStorage.getItem('itc_backend_mode') !== 'supabase') {
            localStorage.removeItem('token');
            localStorage.removeItem('userData');
            localStorage.setItem('itc_backend_mode', 'supabase');
        }

        injectSharedChrome(pageName);
        applySavedTheme();

        try {
            await SimpleDB.init();
            offlineQueue = (await SimpleDB.get('offlineQueue')) || [];
        } catch (dbErr) {
            console.warn("IndexedDB unavailable:", dbErr);
            offlineQueue = [];
        }
        generateRemitForms();
        setupDateConstraints();

        const confirmBtn = document.getElementById('confirmBtnYes');
        if (confirmBtn) {
            confirmBtn.addEventListener('click', () => {
                if (confirmCallback) confirmCallback();
                const inst = bootstrap.Modal.getInstance(document.getElementById('confirmActionModal'));
                if (inst) inst.hide();
            });
        }

        const dupBtn = document.getElementById('btnConfirmDuplicate');
        if (dupBtn) {
            dupBtn.addEventListener('click', async () => {
                if (pendingDuplicateData) {
                    await saveOffline('saveRemittance', pendingDuplicateData);
                    pendingDuplicateData = null;
                    const inst = bootstrap.Modal.getInstance(document.getElementById('duplicateWarningModal'));
                    if (inst) inst.hide();
                }
            });
        }

        window.addEventListener('online', async () => {
            updateConnectionStatus();
            await processSyncQueue();
            const warn = document.getElementById('m-offline-warning');
            if (warn) warn.classList.add('d-none');
        });

        window.addEventListener('offline', () => {
            updateConnectionStatus();
            const warn = document.getElementById('m-offline-warning');
            if (warn) warn.classList.remove('d-none');
        });

        updateConnectionStatus();
        updateQueueUI();

        let u = {};
        try { u = JSON.parse(localStorage.getItem('userData') || '{}'); } catch (e) { u = {}; }
        const t = localStorage.getItem('token');
        const isExpired = u.expiry && Date.now() >= Number(u.expiry);

        if (isExpired) {
            localStorage.removeItem('token');
            localStorage.removeItem('userData');
        }

        if (pageName === 'login') {
            if (u.username && t && !isExpired) {
                window.location.href = 'dashboard.html';
                return;
            }
            if (typeof onReady === 'function') await onReady();
            return;
        }

        // Auth Guard for internal pages
        if (!u.username || !t || isExpired) {
            window.location.href = 'index.html';
            return;
        }
        if (pageName === 'admin' && u.role !== 'admin') {
            window.location.href = 'dashboard.html';
            return;
        }

        currentUser = u;
        setupUIForUser(u);

        if (typeof onReady === 'function') await onReady();

        // Background session check, live settings sync & auto-prefetch if cache is empty
        if (navigator.onLine) {
            apiCall('checkSession', { token: t }).then(async (s) => {
                if (!s || !s.success) {
                    logout();
                } else {
                    syncAppSettings();
                    const hasSummary = await SimpleDB.get('cachedSummary');
                    if (!hasSummary || (Array.isArray(hasSummary) && hasSummary.length === 0)) {
                        prefetchAllData(false);
                    }
                }
            }).catch(e => console.warn("Session check skipped (offline/network)", e));
        }
    });
}
