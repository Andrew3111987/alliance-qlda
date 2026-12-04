// Nhập / xuất dữ liệu dự án bằng một file Excel nhiều sheet
const XLSX = require('xlsx');
const { q, tx } = require('./db');
const A = require('./analysis');

// ---------- chuẩn hoá giá trị ô ----------
const norm = (s) => String(s ?? '').trim();
const low = (s) => norm(s).toLowerCase().normalize('NFC');
function toDate(v) {
  const d = toDate0(v);
  if (d) { const t = new Date(d + 'T00:00:00Z'); if (isNaN(t) || t.toISOString().slice(0, 10) !== d) throw new Error(`ngày "${norm(v)}" không tồn tại`); }
  return d;
}
function toDate0(v) {
  if (v === '' || v == null) return null;
  if (typeof v === 'number') { // số sê-ri ngày của Excel
    const d = new Date(Math.round((v - 25569) * 86400000));
    return d.toISOString().slice(0, 10);
  }
  const s = norm(v);
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) { let [d, mo] = [m[1], m[2]]; if (+mo > 12 && +d <= 12) [d, mo] = [mo, d]; return `${m[3]}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`; } // dd/mm/yyyy, tự nhận mm/dd/yyyy khi tháng > 12
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  // 16-Jun-24 · 16-Jun-2024 · 15-Jul (năm hiện tại) · Jun 16, 2024
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3})[a-z]*[\s-]?(\d{2,4})?$/);
  if (m && MON[m[2].toLowerCase()]) { let y = m[3] ? +m[3] : new Date().getFullYear(); if (y < 100) y += 2000; return `${y}-${String(MON[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  m = s.match(/^([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m && MON[m[1].toLowerCase()]) return `${m[3]}-${String(MON[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/);
  if (m) return `20${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  throw new Error(`ngày "${s}" không đúng dạng dd/mm/yyyy`);
}
function toNum(v) {
  if (v === '' || v == null) return 0;
  if (typeof v === 'number') return v;
  let s = norm(v).replace(/\s|đ|vnd/gi, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); // 1.234.567,5
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, ''); // 1,234,567.5
  else s = s.replace(',', '.');
  const n = parseFloat(s);
  if (isNaN(n)) throw new Error(`số "${norm(v)}" không hợp lệ`);
  return n;
}
const pick = (map, v, field) => { const k = low(v); if (!k) return null; for (const [key, vals] of Object.entries(map)) if (vals.some((x) => k === x || k.startsWith(x))) return key; throw new Error(`${field} "${norm(v)}" không hợp lệ (dùng: ${Object.values(map).map((x) => x[0]).join(' / ')})`); };

const KIND = { shopdrawing: ['shop drawing', 'sd', 'bản vẽ'], sample: ['mẫu vật liệu', 'mẫu', 'mau', 'sample'], mockup: ['phòng mẫu', 'mockup'], rfi: ['rfi'], transmittal: ['chuyển tài liệu', 'transmittal', 'tr'] };
const KPRE = { shopdrawing: 'SD', sample: 'MAU', mockup: 'MU', rfi: 'RFI', transmittal: 'TR' };
const PARTY = { pmcs: ['tvgs', 'pmcs', 'tư vấn'], owner: ['cđt', 'chủ đầu tư', 'vận hành', 'owner'], sub: ['thầu phụ', 'sub'], contractor: ['alliance', 'nhà thầu', 'nội bộ'] };
const OTYPE = { factory: ['fo', 'factory', 'xưởng'], blanket: ['bo', 'blanket'], site: ['so', 'site'], purchase: ['po', 'mua ngoài', 'purchase'] };
const POS = ['BGĐ', 'PM', 'CHT', 'Kỹ sư', 'QA/QC', 'QS', 'Xưởng', 'Mua hàng', 'Phòng mẫu', 'Thầu phụ', 'TVGS', 'CĐT', 'Vận hành'];
const partyOfPos = (p) => (p === 'Thầu phụ' ? 'sub' : p === 'TVGS' ? 'pmcs' : ['CĐT', 'Vận hành'].includes(p) ? 'owner' : 'contractor');
const roleOf = { 'quản trị': 'admin', admin: 'admin', 'quản lý': 'manager', manager: 'manager', 'kỹ sư': 'engineer', engineer: 'engineer', 'chỉ xem': 'viewer', viewer: 'viewer' };

// ---------- định nghĩa các sheet ----------
// cột: [tiêu đề, khoá, bắt buộc, ghi chú]
const SHEETS = [
  { name: 'Tiến độ-BOQ', key: 'tasks', note: 'Mỗi dòng một hạng mục thi công. Trùng mã WBS = cập nhật hạng mục đó.', cols: [
    ['WBS', 'wbs', 1, 'Mã duy nhất, VD N.L5.VA'], ['Tên hạng mục', 'name', 1], ['Bộ môn', 'trade'], ['Khối', 'block'], ['Tầng', 'level'], ['Đơn vị', 'unit'],
    ['Khối lượng', 'qty', 0, 'Số'], ['Đơn giá', 'unit_price', 0, 'Đồng, theo BOQ'], ['Bắt đầu', 'start', 1, 'dd/mm/yyyy'], ['Kết thúc', 'finish', 1, 'dd/mm/yyyy'],
    ['Việc trước', 'pred', 0, 'VD N.L5.VASS+5, nhiều việc cách nhau dấu phẩy'], ['Giai đoạn', 'phase', 0, 'Phòng mẫu / Đại trà'], ['Kỹ sư phụ trách', 'engineer', 0, 'Tên tài khoản'],
  ], sample: [['N.L5.VA', 'Vách thạch cao — Tháp Bắc L5', 'Vách thạch cao', 'Tháp Bắc', 'L5', 'm²', 600, 420000, '01/12/2026', '12/12/2026', '', 'Đại trà', 'ks.tran'],
    ['N.L5.TR', 'Trần thạch cao — Tháp Bắc L5', 'Trần thạch cao', 'Tháp Bắc', 'L5', 'm²', 800, 380000, '06/12/2026', '19/12/2026', 'N.L5.VASS+5', 'Đại trà', 'ks.tran']] },
  { name: 'Hồ sơ trình duyệt', key: 'subs', note: 'Shop drawing, mẫu vật liệu, phòng mẫu, RFI, chuyển tài liệu. Trùng số hồ sơ = cập nhật.', cols: [
    ['Số hồ sơ', 'code', 0, 'Để trống app tự đánh số; trình lại ghi SD-003-R1'], ['Loại', 'kind', 1, 'Shop drawing / Mẫu vật liệu / Phòng mẫu / RFI / Chuyển tài liệu'], ['Tiêu đề', 'title', 1],
    ['Bộ môn', 'trade'], ['Mã BOQ', 'boq'], ['Khu vực', 'area'], ['Gửi tới', 'to_party', 0, 'TVGS / CĐT / Thầu phụ'], ['Ngày trình', 'created', 0, 'dd/mm/yyyy'], ['Hạn duyệt', 'due', 0, 'dd/mm/yyyy'],
    ['Kết quả', 'result', 0, 'A / B / C — để trống nếu đang chờ'], ['Ngày trả lời', 'answered_at', 0, 'dd/mm/yyyy'], ['Ý kiến trả lời', 'response'], ['Nội dung', 'descr'],
  ], sample: [['SD-001', 'Shop drawing', 'Shop drawing vách & trần thạch cao phòng tiêu chuẩn', 'Vách thạch cao', 'ID.01', 'Phòng tiêu chuẩn', 'TVGS', '01/12/2026', '08/12/2026', '', '', '', ''],
    ['MAU-001', 'Mẫu vật liệu', 'Mẫu đá Marble Volakas 600×600', 'Ốp lát đá', 'ID.04.01', '', 'TVGS', '20/11/2026', '27/11/2026', 'B', '26/11/2026', 'Chọn lô đá trước khi cắt', '']] },
  { name: 'Đơn hàng', key: 'orders', note: 'Factory / Blanket / Site Order và mua ngoài. Trùng Loại + Mã BOQ + Tên = cập nhật (số lượng đặt/SX/về/lắp là số lũy kế).', cols: [
    ['Loại', 'type', 1, 'FO / BO / SO / PO'], ['Mã BOQ', 'boq', 1], ['Tên hạng mục', 'name', 1], ['Bộ môn', 'trade'], ['Đơn vị', 'unit'], ['Số lượng', 'qty', 1, 'Số'],
    ['Xưởng / NCC', 'supplier'], ['Số đơn', 'po'], ['Ngày đặt', 'order_date', 0, 'dd/mm/yyyy'], ['Cần tại dự án', 'need_date', 0, 'dd/mm/yyyy'], ['Mã hồ sơ duyệt', 'sub_ref', 0, 'VD SD-002'],
    ['Đã đặt', 'ordered', 0, 'Lũy kế'], ['Đã sản xuất', 'produced', 0, 'Lũy kế (FO)'], ['FAT', 'fat', 0, 'Đạt / Không đạt'], ['Đã về', 'delivered', 0, 'Lũy kế'], ['Đã lắp', 'installed', 0, 'Lũy kế'], ['Ghi chú', 'note'],
  ], sample: [['FO', 'ID.07.01', 'Tủ áo + bàn làm việc — Tháp Bắc', 'Đồ gỗ fixed (tủ, ốp gỗ)', 'bộ', 96, 'Xưởng Alliance Bình Dương', 'FO-0701', '07/10/2026', '20/12/2026', 'SD-002', 96, 40, 'Đạt', 20, 10, '']] },
  { name: 'Nhân lực', key: 'manpower', note: 'Danh sách nhân lực hằng ngày theo tổ đội (ManPower Daily List). Trùng Ngày + Tổ đội = cập nhật.', cols: [
    ['Ngày', 'date', 1, 'dd/mm/yyyy'], ['Tổ đội', 'team', 1], ['Bộ môn', 'trade'], ['Thuộc', 'party', 0, 'Alliance / Thầu phụ'], ['Ca ngày', 'workers', 0, 'Số người'], ['Ca tối', 'night', 0, 'Số người'],
    ['Tăng ca (người)', 'ot_workers'], ['Giờ tăng ca', 'ot_hours'], ['Ghi chú', 'note'],
  ], sample: [['04/12/2026', 'Tổ sơn bả Alliance', 'Sơn bả & giấy dán tường', 'Alliance', 18, 0, 4, 8, ''], ['04/12/2026', 'Đội thạch cao Minh Phát', 'Vách & trần thạch cao', 'Thầu phụ', 22, 6, 0, 0, '']] },
  { name: 'Báo cáo ngày', key: 'reports', note: 'Khối lượng thực hiện theo ngày (dùng để nhập dữ liệu cũ). Trùng Ngày + WBS = cập nhật.', cols: [
    ['Ngày', 'date', 1, 'dd/mm/yyyy'], ['WBS', 'wbs', 1, 'Phải có trong sheet Tiến độ-BOQ'], ['Khối lượng', 'qty', 1, 'Khối lượng trong ngày'], ['Ca ngày', 'man_day'], ['Ca tối', 'man_night'], ['Khó khăn', 'issue'], ['Người báo cáo', 'user', 0, 'Tên tài khoản'],
  ], sample: [['03/12/2026', 'N.L5.VA', 45, 6, 0, '', 'ks.tran']] },
  { name: 'Thanh toán', key: 'payments', note: 'Các đợt thanh toán (IPC). Trùng số đợt = cập nhật.', cols: [
    ['Đợt', 'no', 1, 'Số đợt 1, 2, 3…'], ['Đến ngày', 'period_to', 0, 'dd/mm/yyyy'], ['Đề nghị', 'claimed', 0, 'Đồng'], ['Được duyệt', 'approved', 0, 'Đồng'], ['Đã thu', 'paid', 0, 'Đồng'],
    ['Ngày trình', 'submit_date'], ['Ngày duyệt', 'approve_date'], ['Ngày thu', 'paid_date'], ['Ghi chú', 'note'],
  ], sample: [[1, '20/10/2026', 456000000, 438000000, 416000000, '23/10/2026', '01/11/2026', '09/11/2026', 'Giữ lại 5% bảo hành']] },
  { name: 'Thành viên', key: 'users', note: 'Chỉ quản trị được nhập. Trùng tài khoản = cập nhật (không đổi mật khẩu).', cols: [
    ['Tài khoản', 'username', 1, 'Viết liền không dấu'], ['Họ tên', 'full_name', 1], ['Chức danh', 'position', 1, POS.join(' / ')], ['Quyền', 'role', 0, 'Quản trị / Quản lý / Kỹ sư / Chỉ xem'],
    ['Bộ môn', 'trade'], ['Email', 'email'], ['Điện thoại', 'phone'], ['Mật khẩu ban đầu', 'password', 0, 'Để trống = 123456'],
  ], sample: [['ks.nam', 'Nguyễn Văn Nam', 'Kỹ sư', 'Kỹ sư', 'Đồ gỗ & sàn gỗ', 'nam@alliance.vn', '0901234567', '']] },
];

// ---------- đọc file ----------
function readBook(buf) {
  const wb = XLSX.read(buf, { type: 'buffer', cellDates: false });
  const out = {};
  for (const def of SHEETS) {
    const ws = wb.Sheets[def.name] || wb.Sheets[Object.keys(wb.Sheets).find((n) => low(n) === low(def.name))];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true, blankrows: false });
    const clean = (c) => low(c).replace(/\*/g, '').trim();
    const hi = rows.findIndex((r) => r.some((c) => clean(c) === low(def.cols[0][0])));
    if (hi < 0) continue;
    const head = rows[hi].map(clean);
    const idx = def.cols.map(([h]) => head.indexOf(low(h)));
    const data = [];
    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r.some((c) => norm(c) !== '')) continue;
      if (low(r[0]).startsWith('vd:') || low(r[0]) === 'ví dụ') continue;
      const o = { _row: i + 1 };
      def.cols.forEach(([, k], j) => (o[k] = idx[j] >= 0 ? r[idx[j]] : ''));
      data.push(o);
    }
    out[def.key] = data;
  }
  return out;
}

// ---------- kiểm tra + ghi ----------
function processAll(pid, book, user, dry) {
  const res = {};
  const users = q.all('SELECT id, username FROM users');
  const uidOf = (name) => { const n = low(name); if (!n) return null; const u = users.find((x) => x.username === n); if (!u) throw new Error(`không có tài khoản "${norm(name)}"`); return u.id; };
  const report = (key) => (res[key] = res[key] || { rows: 0, insert: 0, update: 0, errors: [] });
  const run = (key, rows, fn) => {
    const r = report(key);
    for (const row of rows) {
      r.rows++;
      try {
        for (const c of SHEETS.find((s) => s.key === key).cols) if (c[2] && norm(row[c[1]]) === '') throw new Error(`thiếu "${c[0]}"`);
        const kind = fn(row);
        r[kind]++;
      } catch (e) { r.errors.push({ row: row._row, msg: e.message }); }
    }
  };
  const apply = () => {
    if (book.users) {
      if (user.role !== 'admin') report('users').errors.push({ row: 0, msg: 'Chỉ quản trị được nhập thành viên — sheet bị bỏ qua' });
      else run('users', book.users, (r) => {
        const un = low(r.username).replace(/\s/g, '');
        const pos = POS.find((p) => low(p) === low(r.position));
        if (!pos) throw new Error(`chức danh "${norm(r.position)}" không có trong danh sách`);
        const role = roleOf[low(r.role)] || (['BGĐ', 'PM', 'CHT', 'TVGS', 'CĐT'].includes(pos) ? 'manager' : 'engineer');
        const ex = q.get('SELECT id FROM users WHERE username=?', un);
        if (ex) { q.run('UPDATE users SET full_name=?, position=?, party=?, role=?, trade=?, email=?, phone=? WHERE id=?', norm(r.full_name), pos, partyOfPos(pos), role, norm(r.trade), norm(r.email), norm(r.phone), ex.id); return 'update'; }
        const hash = module.exports.hash;
        const id = q.run('INSERT INTO users(username, pass, full_name, position, party, role, trade, email, phone) VALUES (?,?,?,?,?,?,?,?,?)', un, hash(norm(r.password) || '123456'), norm(r.full_name), pos, partyOfPos(pos), role, norm(r.trade), norm(r.email), norm(r.phone)).lastInsertRowid;
        users.push({ id, username: un });
        return 'insert';
      });
    }
    if (book.tasks) run('tasks', book.tasks, (r) => {
      const qty = toNum(r.qty), price = toNum(r.unit_price), start = toDate(r.start), finish = toDate(r.finish);
      if (finish < start) throw new Error('ngày kết thúc trước ngày bắt đầu');
      const weight = price > 0 && qty > 0 ? qty * price : 1;
      const phase = /mẫu|mockup/.test(low(r.phase)) ? 'mockup' : 'mass';
      const eng = uidOf(r.engineer);
      const ex = q.get('SELECT id FROM tasks WHERE project_id=? AND wbs=?', pid, norm(r.wbs));
      const vals = [norm(r.name), norm(r.trade), norm(r.block), norm(r.level), norm(r.unit), qty, start, finish, norm(r.pred), weight, price, phase, eng];
      if (ex) { q.run('UPDATE tasks SET name=?, trade=?, block=?, level=?, unit=?, qty=?, start=?, finish=?, pred=?, weight=?, unit_price=?, phase=?, engineer_id=COALESCE(?, engineer_id) WHERE id=?', ...vals, ex.id); return 'update'; }
      const sort = q.get('SELECT COALESCE(MAX(sort),0)+1 n FROM tasks WHERE project_id=?', pid).n;
      q.run('INSERT INTO tasks(project_id, wbs, name, trade, block, level, unit, qty, start, finish, pred, weight, unit_price, phase, engineer_id, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', pid, norm(r.wbs), ...vals, sort);
      return 'insert';
    });
    if (book.subs) run('subs', book.subs, (r) => {
      const kind = pick(KIND, r.kind, 'Loại');
      const res2 = norm(r.result).toUpperCase() || null;
      if (res2 && !['A', 'B', 'C'].includes(res2)) throw new Error('Kết quả phải là A, B hoặc C');
      const created = toDate(r.created) || A.today(), due = toDate(r.due), ans = toDate(r.answered_at);
      const status = res2 || ans || norm(r.response) ? 'answered' : 'open';
      let code = norm(r.code).toUpperCase();
      const rev = +(code.match(/-R(\d+)$/)?.[1] || 0);
      const to = pick(PARTY, r.to_party || 'TVGS', 'Gửi tới');
      if (!code) { // không ghi số: tìm hồ sơ cùng loại + tiêu đề để cập nhật, không có thì tự đánh số
        const same = q.get("SELECT code FROM rfis WHERE project_id=? AND kind=? AND title=? AND status!='superseded' ORDER BY rev DESC LIMIT 1", pid, kind, norm(r.title));
        code = same ? same.code : `${KPRE[kind]}-${String(q.get('SELECT COUNT(*) n FROM rfis WHERE project_id=? AND kind=? AND rev=0', pid, kind).n + 1).padStart(3, '0')}`;
      }
      const ex = q.get('SELECT id FROM rfis WHERE project_id=? AND code=?', pid, code);
      const vals = [kind, norm(r.title), norm(r.descr), to, due, status, res2, norm(r.response) || null, ans ? ans + ' 12:00:00' : null, rev, norm(r.trade), norm(r.boq), norm(r.area), created + ' 09:00:00'];
      if (ex) { q.run('UPDATE rfis SET kind=?, title=?, descr=?, to_party=?, due=?, status=?, result=?, response=?, answered_at=?, rev=?, trade=?, boq=?, area=?, created=? WHERE id=?', ...vals, ex.id); return 'update'; }
      q.run('INSERT INTO rfis(project_id, code, kind, title, descr, to_party, due, status, result, response, answered_at, rev, trade, boq, area, created, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', pid, code, ...vals, user.id);
      if (rev > 0) q.run("UPDATE rfis SET status='superseded' WHERE project_id=? AND code=?", pid, rev === 1 ? code.replace(/-R1$/, '') : code.replace(/-R\d+$/, '-R' + (rev - 1)));
      return 'insert';
    });
    if (book.orders) run('orders', book.orders, (r) => {
      const type = pick(OTYPE, r.type, 'Loại');
      const fat = !norm(r.fat) ? null : /không|fail|ko/.test(low(r.fat)) ? 'fail' : 'pass';
      const sub = norm(r.sub_ref) ? q.get('SELECT result, status FROM rfis WHERE project_id=? AND code LIKE ? ORDER BY rev DESC LIMIT 1', pid, norm(r.sub_ref).toUpperCase() + '%') : null;
      const submittal = sub ? (sub.status === 'open' ? 'submitted' : sub.result === 'A' ? 'approved' : sub.result === 'B' ? 'approved_comments' : sub.result === 'C' ? 'rejected' : 'submitted') : 'pending';
      const vals = [norm(r.trade), norm(r.unit), toNum(r.qty), norm(r.supplier), norm(r.po), toDate(r.order_date), toDate(r.need_date), norm(r.sub_ref).toUpperCase(), submittal, toNum(r.ordered), toNum(r.produced), fat, fat ? A.today() : null, toNum(r.delivered), toNum(r.installed), norm(r.note)];
      const ex = q.get('SELECT id FROM materials WHERE project_id=? AND type=? AND boq=? AND name=?', pid, type, norm(r.boq), norm(r.name));
      if (ex) { q.run('UPDATE materials SET trade=?, unit=?, qty=?, supplier=?, po=?, order_date=?, need_date=?, sub_ref=?, submittal=?, ordered=?, produced=?, fat=?, fat_date=?, delivered=?, installed=?, note=? WHERE id=?', ...vals, ex.id); return 'update'; }
      q.run('INSERT INTO materials(project_id, type, boq, name, trade, unit, qty, supplier, po, order_date, need_date, sub_ref, submittal, ordered, produced, fat, fat_date, delivered, installed, note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', pid, type, norm(r.boq), norm(r.name), ...vals);
      return 'insert';
    });
    if (book.manpower) run('manpower', book.manpower, (r) => {
      const date = toDate(r.date);
      const party = /thầu phụ|sub|tp/.test(low(r.party)) ? 'sub' : 'contractor';
      const vals = [norm(r.trade), party, toNum(r.workers), toNum(r.night), toNum(r.ot_workers), toNum(r.ot_hours), norm(r.note)];
      const ex = q.get('SELECT id FROM manpower WHERE project_id=? AND date=? AND team=?', pid, date, norm(r.team));
      if (ex) { q.run('UPDATE manpower SET trade=?, party=?, workers=?, night=?, ot_workers=?, ot_hours=?, note=? WHERE id=?', ...vals, ex.id); return 'update'; }
      q.run('INSERT INTO manpower(project_id, date, team, trade, party, workers, night, ot_workers, ot_hours, note, user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)', pid, date, norm(r.team), ...vals, user.id);
      return 'insert';
    });
    if (book.reports) run('reports', book.reports, (r) => {
      const t = q.get('SELECT id FROM tasks WHERE project_id=? AND wbs=?', pid, norm(r.wbs));
      if (!t) throw new Error(`không có hạng mục WBS "${norm(r.wbs)}"`);
      const date = toDate(r.date), by = uidOf(r.user) || user.id;
      const vals = [toNum(r.qty), toNum(r.man_day), toNum(r.man_night), norm(r.issue)];
      const ex = q.get('SELECT id FROM reports WHERE task_id=? AND date=? AND client_uuid LIKE ?', t.id, date, 'import:%');
      if (ex) { q.run('UPDATE reports SET qty=?, man_day=?, man_night=?, issue=? WHERE id=?', ...vals, ex.id); return 'update'; }
      q.run('INSERT INTO reports(project_id, task_id, date, qty, man_day, man_night, issue, user_id, client_uuid) VALUES (?,?,?,?,?,?,?,?,?)', pid, t.id, date, ...vals, by, `import:${t.id}:${date}`);
      return 'insert';
    });
    if (book.payments) run('payments', book.payments, (r) => {
      const no = toNum(r.no);
      const approved = norm(r.approved) === '' ? null : toNum(r.approved), paid = toNum(r.paid);
      const status = paid > 0 ? 'paid' : approved != null ? 'approved' : toDate(r.submit_date) ? 'submitted' : 'draft';
      const vals = [toDate(r.period_to), toNum(r.claimed), approved, paid, status, toDate(r.submit_date), toDate(r.approve_date), toDate(r.paid_date), norm(r.note)];
      const ex = q.get('SELECT id FROM payments WHERE project_id=? AND no=?', pid, no);
      if (ex) { q.run('UPDATE payments SET period_to=?, claimed=?, approved=?, paid=?, status=?, submit_date=?, approve_date=?, paid_date=?, note=? WHERE id=?', ...vals, ex.id); return 'update'; }
      q.run('INSERT INTO payments(project_id, no, period_to, claimed, approved, paid, status, submit_date, approve_date, paid_date, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', pid, no, ...vals, user.id);
      return 'insert';
    });
  };
  // chạy trong giao dịch; chế độ xem trước thì luôn huỷ
  const { db } = require('./db');
  db.exec('BEGIN');
  try { apply(); } catch (e) { db.exec('ROLLBACK'); throw e; }
  const hasErr = Object.values(res).some((r) => r.errors.some((x) => x.row > 0));
  if (dry || hasErr) db.exec('ROLLBACK'); else db.exec('COMMIT');
  return { applied: !dry && !hasErr, sheets: SHEETS.filter((s) => res[s.key]).map((s) => ({ name: s.name, key: s.key, ...res[s.key] })) };
}

// ---------- tạo file mẫu / xuất dữ liệu ----------
const vn = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
function buildBook(pid, withData, isAdmin) {
  const wb = XLSX.utils.book_new();
  const guide = [['HƯỚNG DẪN NHẬP DỮ LIỆU — Quản lý dự án'], [],
    ['1. Mỗi sheet là một loại dữ liệu. Chỉ cần điền các sheet bạn muốn nhập, sheet khác có thể xoá hoặc để trống.'],
    ['2. Không đổi tên sheet và dòng tiêu đề. Cột có dấu * là bắt buộc.'],
    ['3. Ngày ghi dạng dd/mm/yyyy (hoặc định dạng Ngày của Excel). Số tiền ghi số, không cần dấu chấm.'],
    ['4. Dòng mẫu bắt đầu bằng "VD:" sẽ bị bỏ qua — xoá đi hoặc ghi đè khi nhập thật.'],
    ['5. Nhập lại cùng mã (WBS, số hồ sơ, đơn hàng, ngày + tổ đội, số đợt…) sẽ CẬP NHẬT dòng cũ, không tạo trùng.'],
    ['6. Tải file lên ở menu Hệ thống → Nhập / xuất dữ liệu → bấm "Kiểm tra" để xem lỗi từng dòng trước, rồi "Nhập vào dự án".'],
    [], ['Sheet', 'Nội dung'], ...SHEETS.filter((s) => s.key !== 'users' || isAdmin).map((s) => [s.name, s.note])];
  const g = XLSX.utils.aoa_to_sheet(guide); g['!cols'] = [{ wch: 22 }, { wch: 110 }];
  XLSX.utils.book_append_sheet(wb, g, 'Hướng dẫn');
  const data = withData ? exportRows(pid) : {};
  for (const s of SHEETS) {
    if (s.key === 'users' && !isAdmin) continue;
    const head = s.cols.map((c) => c[0] + (c[2] ? ' *' : ''));
    const notes = s.cols.map((c) => c[3] || '');
    const rows = withData ? data[s.key] || [] : s.sample.map((r) => ['VD: ' + r[0], ...r.slice(1)]);
    const ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
    // ghi chú cột trên dòng tiêu đề
    s.cols.forEach((c, j) => { const ref = XLSX.utils.encode_cell({ r: 0, c: j }); if (ws[ref]) { ws[ref].c = [{ a: 'Quản lý dự án', t: (c[2] ? 'Bắt buộc. ' : '') + (notes[j] || '') }]; ws[ref].c.hidden = true; } });
    ws['!cols'] = s.cols.map((c) => ({ wch: Math.max(12, c[0].length + 4, ['name', 'title'].includes(c[1]) ? 42 : 0) }));
    XLSX.utils.book_append_sheet(wb, ws, s.name);
  }
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}
function exportRows(pid) {
  const users = Object.fromEntries(q.all('SELECT id, username FROM users').map((u) => [u.id, u.username]));
  const KN = { shopdrawing: 'Shop drawing', sample: 'Mẫu vật liệu', mockup: 'Phòng mẫu', rfi: 'RFI', transmittal: 'Chuyển tài liệu', submittal: 'Shop drawing' };
  const PN = { pmcs: 'TVGS', owner: 'CĐT', sub: 'Thầu phụ', contractor: 'Alliance' };
  const ON = { factory: 'FO', blanket: 'BO', site: 'SO', purchase: 'PO' };
  return {
    tasks: q.all('SELECT * FROM tasks WHERE project_id=? ORDER BY sort, id', pid).map((t) => [t.wbs, t.name, t.trade, t.block, t.level, t.unit, t.qty, t.unit_price || '', vn(t.start), vn(t.finish), t.pred, t.phase === 'mockup' ? 'Phòng mẫu' : 'Đại trà', users[t.engineer_id] || '']),
    subs: q.all("SELECT * FROM rfis WHERE project_id=? ORDER BY kind, code", pid).map((r) => [r.code, KN[r.kind], r.title, r.trade, r.boq, r.area, PN[r.to_party], vn(r.created), vn(r.due), r.result || '', vn(r.answered_at), r.response || '', r.descr || '']),
    orders: q.all('SELECT * FROM materials WHERE project_id=? ORDER BY type, boq', pid).map((m) => [ON[m.type] || 'PO', m.boq, m.name, m.trade, m.unit, m.qty, m.supplier, m.po, vn(m.order_date), vn(m.need_date), m.sub_ref, m.ordered, m.produced, m.fat === 'pass' ? 'Đạt' : m.fat === 'fail' ? 'Không đạt' : '', m.delivered, m.installed, m.note]),
    manpower: q.all('SELECT * FROM manpower WHERE project_id=? ORDER BY date DESC, team', pid).map((m) => [vn(m.date), m.team, m.trade, m.party === 'sub' ? 'Thầu phụ' : 'Alliance', m.workers, m.night, m.ot_workers, m.ot_hours, m.note]),
    reports: q.all('SELECT r.*, t.wbs FROM reports r JOIN tasks t ON t.id=r.task_id WHERE r.project_id=? ORDER BY r.date DESC, t.sort', pid).map((r) => [vn(r.date), r.wbs, r.qty, r.man_day, r.man_night, r.issue, users[r.user_id] || '']),
    payments: q.all('SELECT * FROM payments WHERE project_id=? ORDER BY no', pid).map((p) => [p.no, vn(p.period_to), p.claimed, p.approved ?? '', p.paid || '', vn(p.submit_date), vn(p.approve_date), vn(p.paid_date), p.note]),
    users: q.all('SELECT * FROM users ORDER BY id').map((u) => [u.username, u.full_name, u.position, { admin: 'Quản trị', manager: 'Quản lý', engineer: 'Kỹ sư', viewer: 'Chỉ xem' }[u.role], u.trade, u.email, u.phone, '']),
  };
}

module.exports = { readBook, processAll, buildBook, SHEETS, toDate, toNum, norm, low };
