/* Lõi ứng dụng: API, router, modal, hàng đợi offline */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const fmt = (n, d = 0) => (n == null || isNaN(n) ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: d, minimumFractionDigits: d }));
const pct = (x, d = 0) => (x == null ? '—' : fmt(x * 100, d) + '%');
const vnDate = (s) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '—');
const vnDT = (s) => (s ? vnDate(s) + ' ' + s.slice(11, 16) : '—');
const todayVN = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const diffDays = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(16).slice(2));

const PARTY = { contractor: 'Nhà thầu', sub: 'Thầu phụ', pmcs: 'TVGS / PMCS', owner: 'Chủ đầu tư / Vận hành' };
const ROLE = { admin: 'Quản trị', manager: 'Quản lý', engineer: 'Kỹ sư', viewer: 'Chỉ xem' };
const POSN = { 'BGĐ': 'Ban giám đốc', PM: 'Quản lý dự án', CHT: 'Chỉ huy trưởng', 'Kỹ sư': 'Kỹ sư hiện trường', 'QA/QC': 'QA/QC', QS: 'QS — khối lượng & thanh toán', 'Xưởng': 'Xưởng sản xuất', 'Mua hàng': 'Mua hàng', 'Phòng mẫu': 'Phòng mẫu', 'Thầu phụ': 'Thầu phụ', TVGS: 'Tư vấn giám sát', 'CĐT': 'Chủ đầu tư', 'Vận hành': 'Đơn vị vận hành' };
const POSC = { 'BGĐ': 'p1', PM: 'p1', CHT: 'p2', 'Kỹ sư': 'p2', 'QA/QC': 'p2', QS: 'p3', 'Xưởng': 'p4', 'Mua hàng': 'p4', 'Phòng mẫu': 'p4', 'Thầu phụ': 'p5', TVGS: 'p6', 'CĐT': 'p7', 'Vận hành': 'p7' };
const KIND = { shopdrawing: 'Shop drawing', sample: 'Mẫu vật liệu', mockup: 'Phòng mẫu', submittal: 'Đệ trình', rfi: 'RFI', transmittal: 'Chuyển tài liệu' };
const LOGO = { mark: '<img src="/brand/mark.png" alt="Alliance">', full: '<img src="/brand/logo-t.png" alt="Alliance" class="brand-full">' };
const ICON = {
  helmet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18h18v-2a9 9 0 0 0-18 0v2z"/><path d="M10 7V5h4v2"/><path d="M9 16v-5M15 16v-5"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
  building: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="3" width="14" height="18" rx="1"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
};
const vnd = (v) => (v == null ? '—' : Math.abs(v) >= 1e9 ? fmt(v / 1e9, 2) + ' tỷ' : fmt(v / 1e6, 0) + ' tr');
const STATE = { done: ['Hoàn thành', 'g'], ok: ['Đúng tiến độ', 'g'], watch: ['Cần theo dõi', 'a'], late: ['Chậm', 'r'], notstarted: ['Chưa bắt đầu', ''] };

const App = {
  me: null, projects: [], pid: +localStorage.getItem('ct_pid') || null, views: {}, cache: {},
  get project() { return this.projects.find((p) => p.id === this.pid) || this.projects[0]; },

  async api(url, opt = {}) {
    const o = { credentials: 'same-origin', ...opt };
    if (o.body && !(o.body instanceof FormData)) { o.headers = { 'content-type': 'application/json' }; o.body = JSON.stringify(o.body); }
    const r = await fetch(url, o);
    if (r.status === 401) { this.me = null; this.render(); throw new Error('Phiên đăng nhập hết hạn'); }
    const ct = r.headers.get('content-type') || '';
    const data = ct.includes('json') ? await r.json() : await r.text();
    if (!r.ok) throw new Error(data.error || 'Lỗi máy chủ');
    return data;
  },
  P(path) { return `/api/p/${this.pid}${path}`; },
  can(...roles) { return this.me && roles.includes(this.me.role); },
  canManageProjects() { return Boolean(this.me && !this.me.is_project_guest && ['admin', 'manager'].includes(this.me.role)); },
  shareParam() { return new URLSearchParams(location.search).get('p')?.trim() || ''; },
  projectLink(p) { return p?.share_token ? `${location.origin}/?p=${encodeURIComponent(p.share_token)}` : location.origin; },

  toast(msg, err) {
    const d = document.createElement('div'); d.textContent = msg; if (err) d.className = 'err';
    $('#toast').append(d); setTimeout(() => d.remove(), err ? 5000 : 2600);
  },
  modal(title, body, { wide, foot, onMount } = {}) {
    const root = $('#modal-root');
    const el = document.createElement('div');
    el.className = 'mb';
    el.innerHTML = `<div class="md ${wide ? 'wide' : ''}"><div class="mh"><h2>${title}</h2><button class="x" data-close>×</button></div><div class="mc">${body}</div>${foot ? `<div class="mf">${foot}</div>` : ''}</div>`;
    root.append(el);
    const close = () => el.remove();
    el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('[data-close]')) close(); });
    onMount && onMount(el.querySelector('.md'), close);
    return { el: el.querySelector('.md'), close };
  },
  confirm(msg) { return window.confirm(msg); },
  formData(form) { const o = {}; new FormData(form).forEach((v, k) => { if (!(v instanceof File)) o[k] = v; }); return o; },
  async guard(fn) { try { return await fn(); } catch (e) { this.toast(e.message, true); } },

  // ---------- router ----------
  route() { return (location.hash.slice(2) || 'dash').split('?')[0]; },
  qs() { return new URLSearchParams(location.hash.split('?')[1] || ''); },
  go(h) { location.hash = '#/' + h; },
  NAV: [
    ['sec', 'Điều hành'],
    ['portfolio', '◫', 'Tổng quan các dự án'], ['dash', '◧', 'Tổng quan dự án'],
    ['sec', '1 · Hồ sơ kỹ thuật'],
    ['submittals', '✎', 'Shop drawing · Mẫu · Phòng mẫu'], ['rfi', '⇄', 'RFI · Chuyển tài liệu'],
    ['sec', '2 · Đặt hàng & sản xuất'],
    ['orders', '▣', 'Đơn hàng xưởng · Vật tư'],
    ['sec', '3 · Thi công & nghiệm thu'],
    ['report', '✍', 'Báo cáo ngày'], ['manpower', '☺', 'Nhân lực · Chấm công'], ['plans', '⌗', 'Mặt bằng & lỗi'], ['defects', '☑', 'Punch list'], ['records', '✔', 'Biên bản ITP · Bàn giao'],
    ['sec', '4 · Tiến độ'],
    ['gantt', '▬', 'Tiến độ CPM · Gantt'], ['weekly', '▦', 'Kế hoạch 3 tuần · PPC'], ['analysis', '◠', 'Phân tích & dự báo'],
    ['sec', '5 · Sản lượng & thanh toán'],
    ['qs', '₫', 'Sản lượng · Thanh toán (QS)'], ['vo', '±', 'Phát sinh (VO)'],
    ['sec', 'Hệ thống'], ['ai', '✦', 'Nhập số liệu bằng AI'], ['gsheet', '⇵', 'Liên kết Google Sheet'], ['import', '⇅', 'Nhập / xuất dữ liệu Excel'], ['admin', '⚙', 'Tài khoản & dự án'],
  ],
  MNAV: [['dash', '◧', 'Tổng quan'], ['report', '✍', 'Báo cáo'], ['manpower', '☺', 'Nhân lực'], ['plans', '⌗', 'Mặt bằng'], ['more', '☰', 'Thêm']],
  navAllowed(key) {
    const u = this.me;
    if (!u) return false;
    if (u.is_project_guest) {
      if (['portfolio', 'admin'].includes(key)) return false;
      if (['import', 'ai', 'gsheet'].includes(key)) return u.role !== 'viewer';
      return true;
    }
    if (key === 'portfolio') return u.party === 'contractor' && (u.role === 'admin' || ['BGĐ', 'PM'].includes(u.position));
    if (['qs', 'perf', 'vo'].includes(key)) return u.party !== 'sub';
    if (key === 'import') return ['admin', 'manager'].includes(u.role) && u.party === 'contractor';
    if (key === 'ai' || key === 'gsheet') return ['admin', 'manager', 'engineer'].includes(u.role) && u.party === 'contractor';
    return true;
  },
  nav() {
    const out = []; let sec = null;
    for (const n of this.NAV) { if (n[0] === 'sec') { sec = n; continue; } if (!this.navAllowed(n[0])) continue; if (sec) { out.push(sec); sec = null; } out.push(n); }
    return out;
  },

  async start() {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    window.addEventListener('hashchange', () => this.render());
    window.addEventListener('online', () => { document.body.classList.remove('offline'); Offline.sync(); });
    window.addEventListener('offline', () => document.body.classList.add('offline'));
    if (!navigator.onLine) document.body.classList.add('offline');
    try { this.me = await this.api('/api/me'); localStorage.setItem('ct_me', JSON.stringify(this.me)); }
    catch (e) { if (!navigator.onLine && localStorage.getItem('ct_me')) this.me = JSON.parse(localStorage.getItem('ct_me')); }

    const sp = this.shareParam();
    if (sp) {
      try {
        const info = await fetch('/api/share/' + encodeURIComponent(sp)).then((r) => (r.ok ? r.json() : null));
        if (info) {
          if (this.me && this.me.is_project_guest && this.me.scoped_project_id === info.id) {
            // Đã xác thực mật khẩu đúng dự án này → vào thẳng
            this.pid = info.id;
            localStorage.setItem('ct_pid', this.pid);
          } else {
            // Mở link dự án → luôn hiện màn hình yêu cầu mật khẩu dự án
            // (Nếu Quản trị tổng đang đăng nhập sẵn trên cùng trình duyệt, lưu tạm _adminMe để có nút vào nhanh)
            if (this.me && !this.me.is_project_guest) this._adminMe = this.me;
            this.me = null;
          }
        }
      } catch {}
    } else if (this.me && this.me.is_project_guest) {
      // Đang ở link tổng (không có ?p=...) mà phiên là khách dự án → bắt buộc đăng nhập Quản trị tổng
      this._guestMe = this.me;
      this.me = null;
    }

    await this.loadProjects();
    this.render();
    setInterval(() => this.refreshInbox(), 60000);
    Offline.sync();
  },
  async loadProjects() {
    if (!this.me) return;
    try { this.projects = await this.api('/api/projects'); localStorage.setItem('ct_projects', JSON.stringify(this.projects)); }
    catch { this.projects = JSON.parse(localStorage.getItem('ct_projects') || '[]'); }
    if (this.me.scoped_project_id) {
      this.pid = this.me.scoped_project_id;
    } else if (!this.projects.find((p) => p.id === this.pid)) {
      this.pid = this.projects[0]?.id;
    }
  },
  render() {
    const app = $('#app');
    if (!this.me) return this.renderLogin(app);
    const r = this.route();
    const curP = this.project;
    const isGuest = Boolean(this.me.is_project_guest);
    app.innerHTML = `<div class="shell">
      <aside class="side"><div class="brand"><div class="logo">${LOGO.mark}</div><div>Quản lý dự án<small>Alliance · Thi công nội thất</small></div></div>
        <nav class="nav">${this.nav().map((n) => n[0] === 'sec' ? `<div class="sec">${n[1]}</div>` : `<a href="#/${n[0]}" class="${r === n[0] ? 'on' : ''}"><span class="ic">${n[1]}</span>${n[2]}</a>`).join('')}</nav>
        <div class="foot">${esc(this.me.full_name)}<br>${isGuest ? `🔒 Dự án ${esc(this.me.scoped_project_code || curP?.code || '')} · ${this.me.role === 'viewer' ? 'Chỉ xem' : 'Cập nhật'}` : `${esc(this.me.position || ROLE[this.me.role])} · ${PARTY[this.me.party]}`}</div></aside>
      <div class="main">
        <div class="offline-bar">⚠ Mất kết nối — báo cáo vẫn lưu trên máy và tự gửi khi có mạng. <span id="q-count"></span></div>
        <header class="top">
          ${isGuest
            ? `<div class="proj-locked" title="Phiên đăng nhập riêng dự án này — không thể chuyển dự án khác">🔒 ${esc(curP?.code || this.me.scoped_project_code || '')} — ${esc(curP?.name || this.me.scoped_project_name || '')}</div>`
            : `<select id="proj">${this.projects.map((p) => `<option value="${p.id}" ${p.id === this.pid ? 'selected' : ''}>${esc(p.code)} — ${esc(p.name)}</option>`).join('')}</select>
               ${this.canManageProjects() && curP ? '<button class="btn sm" id="top-share" type="button" title="Lấy link chia sẻ & đặt mật khẩu riêng cho dự án này">🔗 Chia sẻ</button>' : ''}`}
          <div class="sp"></div>
          <button class="bell" id="bell" title="Việc cần bạn xử lý">🔔<b id="bell-n" hidden></b></button>
          <div class="who"><div class="av">${esc((this.me.full_name || 'A')[0])}</div><span>${esc(this.me.full_name)}</span></div>
          <button class="btn sm" id="logout">Thoát</button>
        </header>
        <div class="page" id="page"><div class="empty">Đang tải…</div></div>
      </div></div>
      <nav class="mnav">${this.MNAV.map((n) => `<a href="#/${n[0]}" class="${r === n[0] ? 'on' : ''}"><span class="ic">${n[1]}</span>${n[2]}</a>`).join('')}</nav>`;
    if ($('#proj')) $('#proj').onchange = (e) => { this.pid = +e.target.value; localStorage.setItem('ct_pid', this.pid); this.render(); };
    if ($('#top-share')) $('#top-share').onclick = () => typeof shareProjectModal === 'function' && shareProjectModal(curP);
    $('#logout').onclick = async () => {
      await this.api('/api/logout', { method: 'POST' }).catch(() => {});
      this.me = null;
      this.projects = [];
      this.cache = {};
      localStorage.removeItem('ct_me');
      localStorage.removeItem('ct_projects');
      localStorage.removeItem('ct_pid');
      this.render();
    };
    $('#bell').onclick = () => this.showInbox();
    this.refreshInbox();
    Offline.badge();
    const page = $('#page');
    if (!this.pid) { page.innerHTML = `<div class="card empty">Chưa có dự án. ${this.can('admin') ? '<a href="#/admin">Tạo dự án →</a>' : 'Liên hệ quản trị.'}</div>`; if (r !== 'admin') return; }
    if (!this.navAllowed(r)) {
      if (isGuest) { location.hash = '#/dash'; return; }
      page.innerHTML = '<div class="card empty">Bạn không có quyền xem mục này.</div>';
      return;
    }
    const v = this.views[r] || this.views.dash;
    Promise.resolve(v(page, this.qs())).catch((e) => { page.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; });
  },
  async renderLogin(app, forceMode) {
    const sp = forceMode === 'admin' ? '' : this.shareParam();
    let shareInfo = null, shareErr = '';
    if (sp) {
      try {
        const res = await fetch('/api/share/' + encodeURIComponent(sp));
        const data = await res.json();
        if (res.ok) shareInfo = data; else shareErr = data.error || 'Đường link không hợp lệ';
      } catch { shareErr = 'Không kiểm tra được đường link dự án'; }
    }
    const mode = shareInfo || shareErr ? 'share' : (forceMode || 'admin');
    const savedName = localStorage.getItem('ct_guest_name') || '';
    const steps = [
      'Link tổng dành riêng cho Quản trị tổng — đăng nhập 1 tài khoản để điều hành tất cả dự án',
      'Mỗi dự án có 1 đường link chia sẻ & mật khẩu riêng biệt (giống Google Drive)',
      'Chỉ người có đúng đường link và mật khẩu dự án mới được xem & cập nhật dự án đó',
      'Dữ liệu từng dự án tách biệt hoàn toàn: Tiến độ CPM, Shop drawing, Đơn hàng, ITP, AI & Google Sheet',
    ];

    let rightHTML = '';
    if (mode === 'share') {
      if (shareErr) {
        rightHTML = `<div class="lg-right">
          <div class="lg-full">${LOGO.full}</div>
          <h2>Link chia sẻ không hợp lệ</h2>
          <p class="lg-sub" style="color:var(--red)">${esc(shareErr)}</p>
          <p class="small muted">Đường link có thể đã bị Quản trị tổng đổi mới hoặc xoá. Hãy xin lại link chia sẻ mới nhất.</p>
          <button type="button" class="lg-btn" id="lg-go-home">Quay lại trang đăng nhập <span>→</span></button>
        </div>`;
      } else if (!shareInfo.share_enabled) {
        rightHTML = `<div class="lg-right">
          <div class="lg-full">${LOGO.full}</div>
          <h2>Dự án đang tạm khoá chia sẻ</h2>
          <div class="lg-proj-box"><span class="code">${esc(shareInfo.code)}</span><h3>${esc(shareInfo.name)}</h3><p>${esc(shareInfo.package || shareInfo.location || '')}</p></div>
          <p class="lg-sub" style="color:var(--red)">🔒 Quản trị tổng đang tắt truy cập qua đường link chia sẻ cho dự án này.</p>
          <div class="lg-alt"><a id="lg-switch-admin">Bạn là Quản trị tổng? Đăng nhập tất cả dự án →</a></div>
        </div>`;
      } else if (!shareInfo.has_password) {
        rightHTML = `<div class="lg-right">
          <div class="lg-full">${LOGO.full}</div>
          <h2>Dự án chưa đặt mật khẩu</h2>
          <div class="lg-proj-box"><span class="code">${esc(shareInfo.code)}</span><h3>${esc(shareInfo.name)}</h3><p>${esc(shareInfo.package || shareInfo.location || '')}</p></div>
          <p class="lg-sub" style="color:#a35a07">⚠ Dự án này chưa được thiết lập mật khẩu truy cập. Vui lòng liên hệ Quản trị tổng đặt mật khẩu trước khi chia sẻ.</p>
          ${this._adminMe ? `<button type="button" class="lg-btn" id="lg-admin-direct">👑 Vào thẳng bằng quyền Quản trị tổng (${esc(this._adminMe.full_name)}) →</button>` : ''}
          <div class="lg-alt"><a id="lg-switch-admin">Đăng nhập bằng tài khoản Quản trị tổng →</a></div>
        </div>`;
      } else {
        rightHTML = `<form class="lg-right" id="lf-proj">
          <div class="lg-full">${LOGO.full}</div>
          <h2>Nhập mật khẩu dự án</h2>
          <div class="lg-proj-box">
            <span class="code">${esc(shareInfo.code)}</span>
            <span class="chip ${shareInfo.share_role === 'viewer' ? 'a' : 'g'}" style="margin-left:6px">${shareInfo.share_role === 'viewer' ? '👁 Chỉ xem' : '✎ Kiểm tra & Cập nhật'}</span>
            <h3>${esc(shareInfo.name)}</h3>
            <p>${esc([shareInfo.package, shareInfo.location].filter(Boolean).join(' · ') || 'Hồ sơ dự án độc lập')}</p>
          </div>
          <input type="hidden" name="token" value="${esc(shareInfo.share_token)}">
          <label>Họ tên của bạn (để ghi nhận lịch sử cập nhật)</label>
          <div class="lg-inp">${ICON.user}<input name="full_name" value="${esc(savedName)}" placeholder="VD: KS. Nguyễn Văn Hùng" required></div>
          <label>Mật khẩu riêng của dự án</label>
          <div class="lg-inp">${ICON.lock}<input name="password" type="password" autocomplete="current-password" required autofocus placeholder="Nhập mật khẩu được chia sẻ"></div>
          <button class="lg-btn">Mở dự án ${esc(shareInfo.code)} <span>→</span></button>
          ${this._adminMe ? `<div class="lg-alt" style="margin-top:12px"><a id="lg-admin-direct">👑 Đang đăng nhập Quản trị tổng (${esc(this._adminMe.full_name)}) — Vào thẳng không cần mật khẩu →</a></div>` : ''}
          <div class="lg-alt"><a id="lg-switch-admin">Bạn là Quản trị tổng? Đăng nhập link tổng →</a></div>
        </form>`;
      }
    } else {
      const isAdminTab = mode === 'admin';
      rightHTML = `<div class="lg-right">
        <div class="lg-full">${LOGO.full}</div>
        <h2>${isAdminTab ? 'Đăng nhập Quản trị tổng' : 'Vào riêng 1 dự án'}</h2>
        <p class="lg-sub">${isAdminTab ? 'Link tổng hệ thống — đăng nhập bằng tài khoản Quản trị để truy cập tất cả dự án' : 'Nhập Mã dự án (hoặc dán Link chia sẻ) và Mật khẩu riêng của dự án đó'}</p>
        <div class="lg-tabs">
          <button type="button" data-tab="admin" class="${isAdminTab ? 'on' : ''}">👑 Quản trị tổng</button>
          <button type="button" data-tab="project" class="${!isAdminTab ? 'on' : ''}">🔒 Vào 1 dự án</button>
        </div>
        ${isAdminTab ? `<form id="lf-admin">
          <label>Tài khoản Quản trị tổng</label>
          <div class="lg-inp">${ICON.user}<input name="username" autocomplete="username" required autofocus placeholder="vd: andrew"></div>
          <label>Mật khẩu</label>
          <div class="lg-inp">${ICON.lock}<input name="password" type="password" autocomplete="current-password" required placeholder="••••••"></div>
          <button class="lg-btn">Đăng nhập Quản trị tổng <span>→</span></button>
        </form>` : `<form id="lf-proj">
          <label>Mã dự án hoặc dán Link chia sẻ</label>
          <div class="lg-inp">${ICON.building}<input name="code" required autofocus placeholder="VD: DA26041 hoặc dán link https://.../?p=..."></div>
          <label>Họ tên của bạn</label>
          <div class="lg-inp">${ICON.user}<input name="full_name" value="${esc(savedName)}" required placeholder="VD: KS. Nguyễn Văn Hùng"></div>
          <label>Mật khẩu riêng của dự án</label>
          <div class="lg-inp">${ICON.lock}<input name="password" type="password" autocomplete="current-password" required placeholder="Nhập mật khẩu của dự án này"></div>
          <button class="lg-btn">Mở dự án <span>→</span></button>
        </form>`}
      </div>`;
    }

    app.innerHTML = `<div class="lg-bg"><div class="lg-card">
      <div class="lg-left">
        <div class="lg-brand"><div class="lg-logo">${LOGO.mark}</div><div><b>Quản lý dự án</b><span>Alliance · Interior Fit-out Project Management</span></div></div>
        <h1>Mỗi dự án là một không gian riêng biệt, bảo mật bằng link & mật khẩu</h1>
        <p>Link tổng chỉ dành cho Quản trị tổng. Khi chia sẻ dự án (giống Google Drive), ai có đúng đường link và mật khẩu dự án mới vào kiểm tra và cập nhật dữ liệu.</p>
        <ul>${steps.map((x) => `<li>${ICON.shield}<span>${x}</span></li>`).join('')}</ul>
        <div class="lg-foot">${ICON.building}<span>Công ty TNHH Xây dựng & Nội thất Cao cấp Alliance</span></div>
      </div>
      ${rightHTML}
    </div></div>`;

    $$('.lg-tabs button', app).forEach((b) => (b.onclick = () => this.renderLogin(app, b.dataset.tab)));
    if ($('#lg-admin-direct', app) && this._adminMe && shareInfo) {
      $('#lg-admin-direct', app).onclick = async () => {
        this.me = this._adminMe;
        this._adminMe = null;
        this.pid = shareInfo.id;
        localStorage.setItem('ct_pid', String(shareInfo.id));
        history.replaceState(null, '', location.pathname + '#/dash');
        await this.loadProjects();
        this.render();
      };
    }
    if ($('#lg-switch-admin', app)) {
      $('#lg-switch-admin', app).onclick = () => {
        history.replaceState(null, '', location.pathname);
        this.renderLogin(app, 'admin');
      };
    }
    if ($('#lg-go-home', app)) {
      $('#lg-go-home', app).onclick = () => {
        history.replaceState(null, '', location.pathname);
        this.renderLogin(app, 'admin');
      };
    }
    if ($('#lf-admin', app)) {
      $('#lf-admin', app).onsubmit = (e) => {
        e.preventDefault();
        this.guard(async () => {
          await this.api('/api/login', { method: 'POST', body: this.formData(e.target) });
          this.me = await this.api('/api/me');
          this.cache = {};
          localStorage.setItem('ct_me', JSON.stringify(this.me));
          await this.loadProjects();
          this.render();
        });
      };
    }
    if ($('#lf-proj', app)) {
      $('#lf-proj', app).onsubmit = (e) => {
        e.preventDefault();
        this.guard(async () => {
          const body = this.formData(e.target);
          if (body.full_name) localStorage.setItem('ct_guest_name', body.full_name.trim());
          const r = await this.api('/api/login-project', { method: 'POST', body });
          this.me = await this.api('/api/me');
          this.cache = {};
          this.pid = r.project_id;
          localStorage.setItem('ct_me', JSON.stringify(this.me));
          localStorage.setItem('ct_pid', String(r.project_id));
          await this.loadProjects();
          if (r.share_token) history.replaceState(null, '', `${location.pathname}?p=${encodeURIComponent(r.share_token)}#/dash`);
          else location.hash = '#/dash';
          this.render();
        });
      };
    }
  },
  async refreshInbox() {
    if (!this.me || !this.pid || !navigator.onLine) return;
    try { const ib = await this.api(this.P('/inbox')); this.inbox = ib; const b = $('#bell-n'); if (b) { b.hidden = !ib.count; b.textContent = ib.count; } } catch {}
  },
  async showInbox() {
    await this.refreshInbox();
    const ib = this.inbox || { defects: [], records: [], rfis: [] };
    const sec = (t, rows, f) => rows.length ? `<h3 style="margin:10px 0 4px">${t}</h3><div class="list">${rows.map(f).join('')}</div>` : '';
    const m = this.modal('Việc cần bạn xử lý', (sec('Lỗi được giao / chờ bạn kiểm tra', ib.defects, (d) => `<a class="li" href="#/defects?open=${d.id}" data-close><span class="chip ${d.cat === 'A' ? 'r' : ''}">${d.cat}</span><div class="grow"><div class="t1">${esc(d.code)} · ${esc(d.title)}</div><div class="small muted">${d.status === 'open' ? 'Cần sửa' : 'Chờ bạn kiểm tra & đóng'} · hạn ${vnDate(d.due)}</div></div></a>`)
      + sec('Biên bản chờ bạn ký', ib.records, (r) => `<a class="li" href="#/records?open=${r.id}" data-close><span class="chip b">Ký</span><div class="grow"><div class="t1">${esc(r.code)}</div><div class="small muted">${esc(r.title)}</div></div></a>`)
      + sec('Hồ sơ thanh toán chờ duyệt', ib.payments || [], (x) => `<a class="li" href="#/qs" data-close><span class="chip b">IPC</span><div class="grow"><div class="t1">Đợt ${x.no} · ${fmt(x.claimed / 1e6)} triệu</div><div class="small muted">trình ngày ${vnDate(x.submit_date)}</div></div></a>`)
      + sec('Hồ sơ trình duyệt / RFI chờ trả lời', ib.rfis, (r) => `<a class="li" href="#/${['rfi', 'transmittal'].includes(r.kind) ? 'rfi' : 'submittals'}?open=${r.id}" data-close><span class="chip a">${esc(KIND[r.kind] || r.kind)}</span><div class="grow"><div class="t1">${esc(r.code)} · ${esc(r.title)}</div><div class="small muted">hạn ${vnDate(r.due)}</div></div></a>`))
      || '<div class="empty">Không có việc nào đang chờ bạn 🎉</div>');
    $$('a', m.el).forEach((a) => a.addEventListener('click', () => m.close()));
  },
  async users() { if (!this.cache.users) this.cache.users = await this.api('/api/users'); return this.cache.users; },
  async tasks(force) { if (force || !this.cache['t' + this.pid]) { try { this.cache['t' + this.pid] = await this.api(this.P('/tasks')); localStorage.setItem('ct_tasks_' + this.pid, JSON.stringify(this.cache['t' + this.pid])); } catch (e) { const c = localStorage.getItem('ct_tasks_' + this.pid); if (c) this.cache['t' + this.pid] = JSON.parse(c); else throw e; } } return this.cache['t' + this.pid]; },
};
App.views.more = (page) => {
  page.innerHTML = `<div class="ph"><h1>Tất cả chức năng</h1></div><div class="card"><div class="list">${App.NAV.filter((n) => n[0] !== 'sec' && App.navAllowed(n[0])).map((n) => `<a class="li" href="#/${n[0]}"><span style="width:24px;text-align:center">${n[1]}</span><div class="grow t1">${n[2]}</div>›</a>`).join('')}</div></div>`;
};

// ---------- Hàng đợi offline cho báo cáo ngày (IndexedDB, lưu cả ảnh) ----------
const Offline = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => { const r = indexedDB.open('ct-offline', 1); r.onupgradeneeded = () => r.result.createObjectStore('q', { keyPath: 'client_uuid' }); r.onsuccess = () => res((this.db = r.result)); r.onerror = () => rej(r.error); });
  },
  async put(item) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('q', 'readwrite'); t.objectStore('q').put(item); t.oncomplete = res; t.onerror = () => rej(t.error); }); },
  async all() { const db = await this.open(); return new Promise((res) => { const r = db.transaction('q').objectStore('q').getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => res([]); }); },
  async del(k) { const db = await this.open(); return new Promise((res) => { const t = db.transaction('q', 'readwrite'); t.objectStore('q').delete(k); t.oncomplete = res; }); },
  async badge() { const n = (await this.all().catch(() => [])).length; const el = $('#q-count'); if (el) el.textContent = n ? `${n} báo cáo đang chờ gửi.` : ''; return n; },
  async send(item) {
    const fd = new FormData();
    for (const k in item.fields) fd.append(k, item.fields[k]);
    fd.append('client_uuid', item.client_uuid);
    (item.photos || []).forEach((b, i) => fd.append('photos', b, b.name || `anh-${i + 1}.jpg`));
    return App.api(`/api/p/${item.pid}/reports`, { method: 'POST', body: fd });
  },
  syncing: false,
  async sync() {
    if (this.syncing || !navigator.onLine || !App.me) return;
    this.syncing = true;
    let sent = 0;
    try { for (const it of await this.all()) { try { await this.send(it); await this.del(it.client_uuid); sent++; } catch (e) { if (!navigator.onLine) break; } } }
    finally { this.syncing = false; }
    if (sent) { App.toast(`Đã gửi ${sent} báo cáo lưu khi mất sóng`); App.cache = {}; }
    this.badge();
  },
};

// Thu nhỏ ảnh trước khi gửi (tiết kiệm dung lượng 4G)
async function shrink(file, max = 1600) {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') return file;
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) return file;
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
  return new File([b], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
}
async function collectPhotos(input) { return Promise.all([...(input?.files || [])].map((f) => shrink(f))); }
const photoHTML = (files) => (files || []).length ? `<div class="photos">${files.map((f) => /\.pdf$/i.test(f.path) ? `<a href="/uploads/${f.path}" target="_blank" class="chip b">📄 ${esc(f.name)}</a>` : `<a href="/uploads/${f.path}" target="_blank" title="${esc(f.tag || '')}"><img src="/uploads/${f.path}" loading="lazy"></a>`).join('')}</div>` : '';

// Hộp chọn người dùng
const userOpts = (users, sel, filter = () => true) => `<option value="">— chọn —</option>` + users.filter((u) => u.active && filter(u)).map((u) => `<option value="${u.id}" ${+sel === u.id ? 'selected' : ''}>${esc(u.full_name)} · ${PARTY[u.party]}</option>`).join('');
const stateChip = (s) => `<span class="chip ${STATE[s]?.[1] || ''}">${STATE[s]?.[0] || s}</span>`;
const progBar = (a, p, late) => `<div class="bar ${late ? 'late' : ''}" title="Thực tế ${pct(a)} · Kế hoạch ${pct(p)}"><i style="width:${Math.min(100, a * 100)}%"></i>${p != null ? `<u style="left:${Math.min(100, p * 100)}%"></u>` : ''}</div>`;
