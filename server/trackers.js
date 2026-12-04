// Đồng bộ với bộ tracker Excel của Alliance:
// 04 PROCUREMENT TRACKING (SUPP-SUBCON) · 05 PRODUCTION TRACKING (PRODUCTION) · 07 VO SUMMARY (Quotation) · 08 IPC REGISTER (CASH-IN)
// 01 MA TRACKING / 02 SD TRACKING (danh sách trình mẫu / shop drawing — nhận dạng theo tiêu đề cột)
const XLSX = require('xlsx');
const { q, db } = require('./db');
const I = require('./importer');
const A = require('./analysis');

const low = (s) => I.low(s).replace(/\s+/g, ' ');
const norm = I.norm;
const safeDate = (v, warn) => { if (v === '' || v == null) return null; if (/#|value|ref|num/i.test(String(v))) return null; try { return I.toDate(v); } catch (e) { warn && warn(e.message); return null; } };
const safeNum = (v) => { if (v === '' || v == null) return 0; if (typeof v === 'number') return v; const s = String(v).replace(/[()]/g, (c) => (c === '(' ? '-' : '')).trim(); if (/^[-\s]*$/.test(s)) return 0; try { return I.toNum(s); } catch { return 0; } };
const rowsOf = (ws) => XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true, blankrows: true });
// tìm dòng tiêu đề chứa tất cả các từ khoá; trả về chỉ số dòng
const findHeader = (rows, keys, from = 0) => { for (let i = from; i < Math.min(rows.length, 60); i++) { const t = rows[i].map(low); if (keys.every((k) => t.some((c) => c.includes(k)))) return i; } return -1; };
// gộp 2 dòng tiêu đề (dòng dưới bổ sung cho ô trống / ô gộp)
const mergeHead = (rows, hi, n = 2) => { const w = Math.max(...rows.slice(hi, hi + n).map((r) => r.length)); const out = []; let last = ''; for (let c = 0; c < w; c++) { const parts = []; for (let k = 0; k < n; k++) { const v = low(rows[hi + k]?.[c]); if (v) parts.push(v); } if (!norm(rows[hi]?.[c]) && parts.length) parts.unshift(last); else if (norm(rows[hi]?.[c])) last = low(rows[hi][c]); out.push(parts.join(' | ')); } return out; };
const col = (head, ...keys) => head.findIndex((h) => keys.some((k) => h.includes(k)));

// ---------- nhận dạng loại file ----------
function detect(wb, fileName) {
  const found = [], subs = [];
  const fn = low(fileName);
  for (const name of wb.SheetNames) {
    if (/_en$/i.test(name)) continue; // bản tiếng Anh trùng nội dung
    const rows = rowsOf(wb.Sheets[name]);
    const blob = rows.slice(0, 12).map((r) => r.map(low).join(' ')).join(' ');
    if (findHeader(rows, ['mã sp', 'mô tả']) >= 0) found.push({ kind: 'production', sheet: name, rows });
    else if (findHeader(rows, ['tên hạng mục', 'nhà cung cấp']) >= 0) found.push({ kind: 'procurement', sheet: name, rows });
    else if (findHeader(rows, ['kỳ thanh toán', 'tình trạng']) >= 0 && /dòng tiền vào|thực thu/.test(blob)) found.push({ kind: 'ipc', sheet: name, rows });
    else if (findHeader(rows, ['mô tả', 'tình trạng (n/p/s/d/a/c)']) >= 0) found.push({ kind: 'vo', sheet: name, rows });
    else if (findHeader(rows, ['title', 'date submission']) >= 0 || findHeader(rows, ['name of material', 'date']) >= 0 || findHeader(rows, ['tên', 'ngày trình']) >= 0) {
      const sd = /\bsd\b|shop|spd/.test(fn + ' ' + low(name));
      subs.push({ kind: sd ? 'sd' : 'ma', sheet: name, rows });
    }
  }
  // file tracker chính (04/05/07/08) thường còn sót sheet mẫu cũ — chỉ đọc danh sách trình mẫu/SD khi file là MA/SD tracking
  if (!found.length || /\bma\b|\bsd\b|trình mẫu|shop|submission|đệ trình|de trinh/.test(fn)) found.push(...subs);
  return found;
}

// ---------- đọc từng loại ----------
function parseProduction(rows, warn) {
  const hi = findHeader(rows, ['mã sp', 'mô tả']);
  const head = mergeHead(rows, hi, 2);
  const c = {
    stt: col(head, 'stt'), name: col(head, 'mô tả'), code: col(head, 'mã sp'), unit: col(head, 'đơn vị'), qty: col(head, 'tổng số lượng'),
    ordered: col(head, 'số lượng đã đặt'), order_date: col(head, 'ngày gửi đơn'), drawing_date: col(head, 'ngày gửi bản vẽ'), prod_order_date: col(head, 'lệnh sản xuất'),
    st_mat: col(head, 'có vật tư'), st_blank: col(head, 'tạo phôi'), st_finish: col(head, '| hoàn thiện'), st_pack: col(head, 'đóng gói'),
    delivered: col(head, 'đã về công trường'), issue: col(head, 'vướng mắc', 'vưởng mắc'),
  };
  if (c.st_finish < 0) c.st_finish = head.findIndex((h, i) => h.includes('hoàn thiện') && i > c.st_blank);
  const batchCols = head.map((h, i) => (/đợt/.test(h) ? i : -1)).filter((i) => i >= 0);
  let area = '';
  const out = [];
  for (let i = hi + 2; i < rows.length; i++) {
    const r = rows[i];
    if (/^[A-Z]$/.test(norm(r[0])) && norm(r[c.name])) { area = norm(r[c.name]); continue; }
    if (!norm(r[c.name]) || !norm(r[c.code])) continue;
    if (/^(dd|mm)/i.test(norm(r[c.order_date]))) continue;
    out.push({ _row: i + 1, area, boq: norm(r[c.code]), name: norm(r[c.name]), unit: norm(r[c.unit]), qty: safeNum(r[c.qty]), ordered: safeNum(r[c.ordered]),
      order_date: safeDate(r[c.order_date], warn), drawing_date: safeDate(r[c.drawing_date], warn), prod_order_date: safeDate(r[c.prod_order_date], warn),
      st_mat: safeNum(r[c.st_mat]), st_blank: safeNum(r[c.st_blank]), st_finish: safeNum(r[c.st_finish]), st_pack: safeNum(r[c.st_pack]),
      delivered: safeNum(r[c.delivered]), issue: c.issue >= 0 ? norm(r[c.issue]) : '', batches: JSON.stringify(batchCols.map((j) => safeNum(r[j]))) });
  }
  return out;
}
const PSTEPS = ['Gửi phiếu đặt hàng', 'Làm rõ gói thầu', 'Duyệt báo giá', 'Ký hợp đồng', 'Tạm ứng', 'Giao hàng / hoàn thành', 'Hồ sơ nghiệm thu', 'Quyết toán'];
function parseProcurement(rows, warn) {
  const hi = findHeader(rows, ['tên hạng mục', 'nhà cung cấp']);
  const head = mergeHead(rows, hi, 2);
  const c = { req: col(head, 'mã phiếu', 'mã báo giá'), contract: col(head, 'mã hợp đồng'), cat: col(head, 'phân loại'), name: col(head, 'tên hạng mục'), need: col(head, 'deadline'),
    scope: col(head, 'vật tư / nhân công', 'vật tư/nhân công', 'trọn gói'), supplier: col(head, 'nhà cung cấp'), note: col(head, 'việc gì', 'đang diễn ra') };
  const stepKeys = ['gửi phiếu', 'làm rõ', 'duyệt báo giá', 'kí hợp đồng', 'tạm ứng', 'giao hàng', 'hồ sơ nghiệm thu', 'quyết toán'];
  const sc = stepKeys.map((k) => head.findIndex((h, i) => i > c.supplier && (h.includes(k) || (k === 'kí hợp đồng' && h.includes('ký hợp đồng')))));
  let area = '';
  const out = [];
  for (let i = hi + 2; i < rows.length; i++) {
    const r = rows[i];
    if (/^[A-Z]$/.test(norm(r[0])) && !norm(r[c.supplier]) && !norm(r[c.contract])) { area = norm(r[c.name]); continue; }
    if (!norm(r[c.name])) continue;
    const steps = sc.map((j) => (j >= 0 && /^(1|x|✓|v|ok|yes|done)$/i.test(norm(r[j])) ? 1 : 0));
    out.push({ _row: i + 1, area, req_no: norm(r[c.req]), contract_no: norm(r[c.contract]) === 'N/A' ? '' : norm(r[c.contract]), trade: norm(r[c.cat]), name: norm(r[c.name]),
      need_date: safeDate(r[c.need], warn), scope: norm(r[c.scope]), supplier: norm(r[c.supplier]), steps, status_note: c.note >= 0 ? norm(r[c.note]).replace(/#+/g, '') : '' });
  }
  return out;
}
function parseIPC(rows, warn) {
  const hi = findHeader(rows, ['kỳ thanh toán', 'tình trạng']);
  const head = rows[hi].map(low);
  const c = { label: col(head, 'kỳ thanh toán'), status: col(head, 'tình trạng'), pay: col(head, 'ngày thanh toán (kế hoạch)', 'ngày thanh toán (kế'), submit: col(head, 'ngày trình'), assess: col(head, 'ngày đánh giá'),
    invoice: col(head, 'hóa đơn', 'hoá đơn'), novat: col(head, 'không vat'), vat: col(head, 'gồm vat'), adv: col(head, 'hoàn trả tạm ứng'), ret: col(head, 'tiền giữ lại'),
    plan: head.findIndex((h) => h.includes('thực thu (kế hoạch)')), actual: head.findIndex((h) => h.includes('thực thu (thực tế)')), paydate: col(head, 'ngày thanh toán (thực tế)') };
  // điều kiện hợp đồng ở phần đầu
  const info = {};
  for (let i = 0; i < hi; i++) for (let j = 0; j < rows[i].length; j++) {
    const t = low(rows[i][j]); const nx = rows[i].slice(j + 1).find((x) => norm(x) !== '');
    if (t.startsWith('gthd (không vat)')) info.contract_value = safeNum(nx);
    if (t.startsWith('gthd (gồm vat)')) info.contract_vat = safeNum(nx);
    if (t === 'tạm ứng') info.advance_pct = safeNum(String(nx).replace('%', '')) / (String(nx).includes('%') || safeNum(nx) > 1 ? 100 : 1);
    if (t.startsWith('tiền giữ lại')) info.retention_pct = safeNum(String(nx).replace('%', '')) / (String(nx).includes('%') || safeNum(nx) > 1 ? 100 : 1);
    if (t.startsWith('giới hạn tiền giữ lại')) info.retention_limit_pct = safeNum(String(nx).replace('%', '')) / (String(nx).includes('%') || safeNum(nx) > 1 ? 100 : 1);
    if (t === 'thanh toán' && typeof nx === 'number') info.pay_days = nx;
  }
  const out = [];
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i], label = norm(r[c.label]);
    if (!label) continue;
    if (/^tổng|^hợp đồng|^phát sinh|^chênh lệch/i.test(label)) break;
    const st = low(r[c.status]);
    out.push({ _row: i + 1, label, status: /đã nhận|đã thu/.test(st) ? 'paid' : /đã trình/.test(st) ? 'submitted' : /duyệt/.test(st) ? 'approved' : 'draft',
      plan_pay_date: safeDate(r[c.pay], warn), plan_submit_date: safeDate(r[c.submit], warn), plan_assess_date: safeDate(r[c.assess], warn), plan_invoice_date: safeDate(r[c.invoice], warn),
      value_novat: safeNum(r[c.novat]), claimed: safeNum(r[c.vat]), advance_recovery: safeNum(r[c.adv]), retention: safeNum(r[c.ret]),
      plan_receive: safeNum(r[c.plan]), paid: safeNum(r[c.actual]), paid_date: safeDate(r[c.paydate], warn) });
  }
  return { info, rows: out };
}
const VOST = { n: 'N', p: 'P', s: 'S', d: 'D', a: 'A', c: 'C' };
function parseVO(rows, warn) {
  const hi = findHeader(rows, ['mô tả', 'tình trạng (n/p/s/d/a/c)']);
  const head = rows[hi].map(low);
  const c = { pmi: col(head, 'chỉ thị cdt', 'pmi'), descr: col(head, 'mô tả'), si: col(head, 'site memo', '(si)'), status: col(head, 'tình trạng'), type: col(head, 'loại phát sinh'),
    rough: col(head, 'sơ bộ'), submit: col(head, 'ngày nộp'), submitted: col(head, 'giá trị đệ trình'), qs: col(head, 'tư vấn duyệt'), client: col(head, 'cdt duyệt', 'cđt duyệt'),
    ref: col(head, 'số vo'), approve: col(head, 'ngày duyệt'), note: col(head, 'ghi chú') };
  const out = [];
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!norm(r[c.descr])) continue;
    out.push({ _row: i + 1, pmi: norm(r[c.pmi]), descr: norm(r[c.descr]), si: norm(r[c.si]), status: VOST[low(r[c.status]).slice(0, 1)] || 'N',
      type: ['V', 'PS', 'EOT', 'M', 'O'].find((x) => norm(r[c.type]).toUpperCase() === x) || 'V', rough: safeNum(r[c.rough]), submit_date: safeDate(r[c.submit], warn),
      submitted: safeNum(r[c.submitted]), qs_approved: safeNum(r[c.qs]), client_approved: safeNum(r[c.client]), vo_ref: norm(r[c.ref]), approve_date: safeDate(r[c.approve], warn), note: norm(r[c.note]) });
  }
  return out;
}
function parseSubmittals(rows, kind, warn) {
  let hi = findHeader(rows, ['title', 'date submission']);
  if (hi < 0) hi = findHeader(rows, ['name of material', 'date']);
  if (hi < 0) hi = findHeader(rows, ['tên', 'ngày trình']);
  const head = mergeHead(rows, hi, 2);
  const c = { name: col(head, 'name of material', 'tên vật', 'tên hạng'), supplier: col(head, 'vendor', 'supplier', 'nhà cung cấp'), mail: col(head, 'mail no', 'transmittal'),
    doc: col(head, 'doc. no', 'doc no', 'số hồ sơ', 'mã hồ sơ'), title: col(head, 'title', 'tiêu đề', 'nội dung'), sub: col(head, 'date submission', 'ngày trình'),
    appr: col(head, 'date approval', 'ngày duyệt', 'ngày phản hồi'), status: col(head, 'remarks', 'status', 'tình trạng', 'kết quả'), rev: col(head, 'rev') };
  let group = '', item = '';
  const out = [];
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i];
    const title = norm(r[c.title]) || norm(r[c.name]);
    if (/^[A-Z](\.\d+)?$/.test(norm(r[0])) && !norm(r[c.doc]) && !norm(r[c.mail])) { group = norm(r[1]) || norm(r[c.name]); continue; }
    if (c.name >= 0 && norm(r[c.name])) item = norm(r[c.name]);
    if (!title || (!norm(r[c.doc]) && !norm(r[c.mail]) && !norm(r[c.sub]))) continue;
    const stRaw = norm(r[c.status]) + ' ' + norm(r[c.appr]);
    const m = stRaw.match(/(?:^|[:\s])([ABC])(?:\s|$)/);
    const pending = /pending|chờ|o\/s|outstanding/i.test(stRaw) || !safeDate(r[c.appr]);
    const code = (norm(r[c.doc]) || norm(r[c.mail])).toUpperCase();
    out.push({ _row: i + 1, code, title: c.title >= 0 && item && !title.includes(item) ? `${item} — ${title}` : title, trade: group, supplier: norm(r[c.supplier]),
      created: safeDate(r[c.sub], warn), answered_at: pending ? null : safeDate(r[c.appr], warn), result: m ? m[1] : null, closed: /closed|close-out/i.test(stRaw), kind });
  }
  return out;
}

// ---------- ghi vào dự án ----------
function apply(pid, user, found, dry) {
  const res = [];
  db.exec('BEGIN');
  try {
    for (const f of found) {
      const r = { kind: f.kind, sheet: f.sheet, rows: 0, insert: 0, update: 0, warnings: [] };
      const warn = (m) => { if (r.warnings.length < 15) r.warnings.push(m); };
      if (f.kind === 'production') for (const x of parseProduction(f.rows, warn)) {
        r.rows++;
        const ex = q.get("SELECT id FROM materials WHERE project_id=? AND type='factory' AND boq=? AND name=?", pid, x.boq, x.name);
        const vals = [x.unit, x.qty, x.ordered, x.order_date, x.drawing_date, x.prod_order_date, x.st_mat, x.st_blank, x.st_finish, x.st_pack, x.st_pack, x.delivered, x.issue, x.batches, x.area];
        if (ex) { q.run('UPDATE materials SET unit=?, qty=?, ordered=?, order_date=?, drawing_date=?, prod_order_date=?, st_mat=?, st_blank=?, st_finish=?, st_pack=?, produced=?, delivered=?, issue=?, batches=?, area=? WHERE id=?', ...vals, ex.id); r.update++; }
        else { q.run("INSERT INTO materials(project_id, type, boq, name, unit, qty, ordered, order_date, drawing_date, prod_order_date, st_mat, st_blank, st_finish, st_pack, produced, delivered, issue, batches, area, supplier, po) VALUES (?,'factory',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'Xưởng Alliance',?)", pid, x.boq, x.name, ...vals, x.boq); r.insert++; }
      }
      if (f.kind === 'procurement') for (const x of parseProcurement(f.rows, warn)) {
        r.rows++;
        const key = x.req_no || x.name;
        const ex = q.get("SELECT id FROM materials WHERE project_id=? AND type IN ('purchase','site','blanket') AND (req_no=? OR (req_no IS NULL AND name=?))", pid, key, x.name);
        const signed = x.steps[3], done = x.steps[5];
        const vals = [x.name, x.trade, x.need_date, x.scope, x.supplier, x.contract_no, JSON.stringify(x.steps), x.status_note, x.area, signed ? 1 : 0, done ? 1 : 0, x.req_no || null];
        if (ex) { q.run('UPDATE materials SET name=?, trade=?, need_date=?, scope=?, supplier=?, contract_no=?, steps=?, status_note=?, area=?, ordered=MAX(ordered, ?), delivered=MAX(delivered, ?), req_no=? WHERE id=?', ...vals, ex.id); r.update++; }
        else { q.run("INSERT INTO materials(project_id, type, boq, unit, qty, name, trade, need_date, scope, supplier, contract_no, steps, status_note, area, ordered, delivered, req_no, po) VALUES (?,'purchase',?,'gói',1,?,?,?,?,?,?,?,?,?,?,?,?,?)", pid, x.req_no || '—', ...vals, x.contract_no); r.insert++; }
      }
      if (f.kind === 'ipc') {
        const { info, rows } = parseIPC(f.rows, warn);
        const sets = Object.entries(info).filter(([, v]) => v);
        if (sets.length) q.run(`UPDATE projects SET ${sets.map(([k]) => k + '=?').join(', ')} WHERE id=?`, ...sets.map(([, v]) => v), pid);
        rows.forEach((x, idx) => {
          r.rows++;
          const ex = q.get('SELECT id FROM payments WHERE project_id=? AND label=?', pid, x.label);
          const vals = [x.status, x.plan_pay_date, x.plan_submit_date, x.plan_assess_date, x.plan_invoice_date, x.value_novat, x.claimed, x.advance_recovery, x.retention, x.plan_receive, x.paid, x.paid_date, x.plan_submit_date, x.status === 'paid' ? x.paid : null];
          if (ex) { q.run('UPDATE payments SET status=?, plan_pay_date=?, plan_submit_date=?, plan_assess_date=?, plan_invoice_date=?, value_novat=?, claimed=?, advance_recovery=?, retention=?, plan_receive=?, paid=?, paid_date=?, submit_date=COALESCE(submit_date, ?), approved=COALESCE(?, approved) WHERE id=?', ...vals, ex.id); r.update++; }
          else { q.run('INSERT INTO payments(project_id, no, label, status, plan_pay_date, plan_submit_date, plan_assess_date, plan_invoice_date, value_novat, claimed, advance_recovery, retention, plan_receive, paid, paid_date, submit_date, approved, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', pid, idx + 1, x.label, ...vals, user.id); r.insert++; }
        });
      }
      if (f.kind === 'vo') parseVO(f.rows, warn).forEach((x, idx) => {
        r.rows++;
        const ex = q.get('SELECT id FROM vos WHERE project_id=? AND descr=?', pid, x.descr);
        const vals = [x.pmi, x.si, x.status, x.type, x.rough, x.submit_date, x.submitted, x.qs_approved, x.client_approved, x.vo_ref, x.approve_date, x.note];
        if (ex) { q.run('UPDATE vos SET pmi=?, si=?, status=?, type=?, rough=?, submit_date=?, submitted=?, qs_approved=?, client_approved=?, vo_ref=?, approve_date=?, note=? WHERE id=?', ...vals, ex.id); r.update++; }
        else { q.run('INSERT INTO vos(project_id, descr, pmi, si, status, type, rough, submit_date, submitted, qs_approved, client_approved, vo_ref, approve_date, note, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', pid, x.descr, ...vals, idx); r.insert++; }
      });
      if (f.kind === 'ma' || f.kind === 'sd') for (const x of parseSubmittals(f.rows, f.kind === 'sd' ? 'shopdrawing' : 'sample', warn)) {
        r.rows++;
        const code = x.code || `${f.kind === 'sd' ? 'SD' : 'MAU'}-${String(r.rows).padStart(3, '0')}`;
        const status = x.result || x.answered_at || x.closed ? 'answered' : 'open';
        const ex = q.get('SELECT id FROM rfis WHERE project_id=? AND code=? AND title=?', pid, code, x.title);
        const vals = [x.kind, x.title, x.supplier ? 'NCC: ' + x.supplier : '', status, x.result, x.answered_at ? x.answered_at + ' 12:00:00' : null, x.trade, (x.created || A.today()) + ' 09:00:00'];
        if (ex) { q.run('UPDATE rfis SET kind=?, title=?, descr=?, status=?, result=?, answered_at=?, trade=?, created=? WHERE id=?', ...vals, ex.id); r.update++; }
        else { q.run("INSERT INTO rfis(project_id, code, kind, title, descr, status, result, answered_at, trade, created, to_party, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,'pmcs',?)", pid, code, ...vals, user.id); r.insert++; }
      }
      res.push(r);
    }
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  if (dry) db.exec('ROLLBACK'); else db.exec('COMMIT');
  return res;
}

// ---------- xuất lại đúng bố cục tracker Alliance ----------
const vn = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
function head2(title, p, period) {
  return [['', '', `PROJECT | ${String(p.name).toUpperCase()}`], ['', '', `${p.package || ''} TRACKING SCHEDULE`], ['', '', title, '', '', '', '', '', '', '', '', '', '', '', '', 'KỲ BÁO CÁO', 'TỪ', period[0]], ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 'ĐẾN', period[1]]];
}
function exportTracker(pid, kind) {
  const p = q.get('SELECT * FROM projects WHERE id=?', pid);
  const t = A.today(), from = vn(A.n2d(A.d2n(t) - 6)), to = vn(t);
  const wb = XLSX.utils.book_new();
  let aoa, name, widths;
  if (kind === 'production') {
    name = 'PRODUCTION';
    const rows = q.all("SELECT * FROM materials WHERE project_id=? AND type='factory' ORDER BY area, boq", pid);
    aoa = [...head2('BÁO CÁO SẢN XUẤT', p, [from, to]),
      ['Stt', 'Mô tả', 'Mã SP', 'Đơn vị', 'Tổng số lượng', 'Số lượng đã đặt hàng', 'Hình ảnh', 'Ngày gửi đơn hàng', 'Ngày gửi bản vẽ sản xuất', 'Ngày có lệnh sản xuất', '% Hoàn Thành', 'Số lượng ở các khâu sản xuất', '', '', '', 'Vận chuyển', '', 'Đợt 1', 'Đợt 2', 'Đợt 3', 'Đợt 4', 'Đợt 5', 'Đợt 6', 'Vướng mắc đang có'],
      ['', '', '', '', '', '', '', '', '', '', '', 'Có Vật tư', 'Tạo phôi/ định hình', 'Hoàn thiện', 'Đóng gói', 'Tổng số lượng đã về công trường', 'Số lượng còn lại'],
      ['', '', '', '', '', '', '', '', '', '', '', '0%', '60%', '95%', '100%']];
    const areas = [...new Set(rows.map((r) => r.area || 'CHUNG'))];
    areas.forEach((a, ai) => {
      aoa.push([String.fromCharCode(65 + ai), a]);
      rows.filter((r) => (r.area || 'CHUNG') === a).forEach((r, i) => {
        const pk = r.st_pack || r.produced || 0, fi = Math.max(pk, r.st_finish || 0), bl = Math.max(fi, r.st_blank || 0);
        const pctDone = r.qty ? (pk * 1 + (fi - pk) * 0.95 + (bl - fi) * 0.6) / r.qty : 0; // khâu xa nhất: tạo phôi 60% · hoàn thiện 95% · đóng gói 100%
        const b = JSON.parse(r.batches || '[]');
        aoa.push([i + 1, r.name, r.boq, r.unit, r.qty, r.ordered, '', vn(r.order_date), vn(r.drawing_date), vn(r.prod_order_date), Math.round(Math.min(1, pctDone) * 100) + '%', r.st_mat, r.st_blank, r.st_finish, r.st_pack || r.produced, r.delivered, r.qty - r.delivered, ...[0, 1, 2, 3, 4, 5].map((k) => b[k] || ''), r.issue || '']);
      });
    });
    widths = [5, 42, 12, 7, 9, 9, 8, 11, 11, 11, 9, 9, 9, 9, 9, 11, 9, 7, 7, 7, 7, 7, 7, 30];
  } else if (kind === 'procurement') {
    name = 'SUPP-SUBCON';
    const rows = q.all("SELECT * FROM materials WHERE project_id=? AND type IN ('purchase','site','blanket') ORDER BY area, req_no, boq", pid);
    aoa = [...head2('THEO DÕI MUA HÀNG CHI TIẾT', p, [from, to]),
      ['Mã phiếu yêu cầu / Mã báo giá', 'Mã hợp đồng NCC/TP', 'Phân Loại', 'Tên Hạng Mục', 'Deadline có hàng / thầu phụ tại dự án', 'Vật tư / Nhân công / Trọn gói', 'Nhà cung cấp / Thầu phụ được chọn', 'DUYỆT GIÁ', '', '', '', 'HĐ VÀ THI CÔNG', '', '', '', 'Việc gì đang diễn ra ?'],
      ['', '', '', '', '', '', '', 'Gửi phiếu đặt hàng cho PMH/KSCP', 'Làm rõ gói thầu', 'Duyệt báo giá', 'Kí Hợp Đồng', 'Tạm ứng', 'Giao hàng/ Hoàn thành', 'Hồ sơ nghiệm thu', 'Quyết toán']];
    const areas = [...new Set(rows.map((r) => r.area || 'CHUNG'))];
    areas.forEach((a, ai) => {
      aoa.push([String.fromCharCode(65 + ai), '', '', a]);
      for (const r of rows.filter((x) => (x.area || 'CHUNG') === a)) {
        let st = JSON.parse(r.steps || 'null');
        if (!st) st = [1, 1, r.ordered > 0 ? 1 : 0, r.ordered > 0 ? 1 : 0, r.ordered > 0 ? 1 : 0, r.delivered >= r.qty && r.qty ? 1 : 0, r.installed >= r.qty && r.qty ? 1 : 0, 0];
        aoa.push([r.req_no || r.po || r.boq, r.contract_no || 'N/A', r.trade || '', r.name, vn(r.need_date), r.scope || (r.type === 'site' ? 'Vật tư' : 'Trọn gói'), r.supplier || '', ...st, r.status_note || r.note || '']);
      }
    });
    widths = [22, 16, 14, 46, 14, 12, 22, 10, 10, 10, 10, 10, 10, 10, 10, 40];
  } else if (kind === 'ipc') {
    name = 'CASH-IN';
    const rows = q.all('SELECT * FROM payments WHERE project_id=? ORDER BY no', pid);
    const pct = (x) => (x == null ? '' : Math.round(x * 1000) / 10 + '%');
    aoa = [['', 'THEO DÕI DÒNG TIỀN VÀO'], ['', '', '', '', '', '', '(ngày)', '', '(%)'],
      ['', 'MÃ SỐ DỰ ÁN', '| ' + p.code, '', 'ĐIỀU KIỆN HỢP ĐỒNG', '', 'Xử lý hồ sơ TT', 20, 'Tạm ứng', pct(p.advance_pct)],
      ['', 'TÊN DỰ ÁN', '| ' + String(p.name).toUpperCase(), '', '', '', 'Thanh toán', p.pay_days || 20, 'Tiền giữ lại (mỗi IPC)', pct(p.retention_pct)],
      ['', 'QUẢN LÝ DỰ ÁN', '| ' + (q.get("SELECT full_name FROM users WHERE position='PM' AND active=1")?.full_name || ''), '', 'GTHD (không VAT)', p.contract_value || 0, 'Xử lý hồ sơ QT', 30, 'Giới hạn tiền giữ lại', pct(p.retention_limit_pct)],
      ['', '', '', '', 'GTHD (gồm VAT)', p.contract_vat || Math.round((p.contract_value || 0) * 1.08), 'Quyết toán', 60],
      ['', 'KỲ THANH TOÁN TẠM', 'TÌNH TRẠNG', 'NGÀY THANH TOÁN (KẾ HOẠCH)', 'NGÀY TRÌNH (KẾ HOẠCH)', 'NGÀY ĐÁNH GIÁ (KẾ HOẠCH)', 'NGÀY PHÁT HÀNH HÓA ĐƠN (KẾ HOẠCH)', 'SẢN LƯỢNG KẾ HOẠCH (KHÔNG VAT)', 'SẢN LƯỢNG (GỒM VAT)', 'HOÀN TRẢ TẠM ỨNG', 'TIỀN GIỮ LẠI', 'THỰC THU (KẾ HOẠCH)', 'THỰC THU LŨY KẾ (KẾ HOẠCH)', 'THỰC THU (THỰC TẾ)', 'THỰC THU LŨY KẾ (THỰC TẾ)', 'NGÀY THANH TOÁN (THỰC TẾ)']];
    const ST = { paid: 'Đã nhận', submitted: 'Đã trình', approved: 'Đã duyệt', draft: 'Kế hoạch' };
    let cp = 0, ca = 0;
    for (const r of rows) {
      const plan = r.plan_receive ?? r.approved ?? r.claimed; cp += plan || 0; ca += r.paid || 0;
      aoa.push(['', r.label || `IPC${String(r.no).padStart(2, '0')}`, ST[r.status], vn(r.plan_pay_date), vn(r.plan_submit_date || r.submit_date), vn(r.plan_assess_date || r.approve_date), vn(r.plan_invoice_date), r.value_novat ?? Math.round((r.claimed || 0) / 1.08), r.claimed || 0, r.advance_recovery || 0, r.retention || 0, plan || 0, cp, r.paid || '', r.paid ? ca : '', vn(r.paid_date)]);
    }
    aoa.push(['', 'TỔNG (A)', '', '', '', '', '', rows.reduce((a, r) => a + (r.value_novat ?? (r.claimed || 0) / 1.08), 0), rows.reduce((a, r) => a + (r.claimed || 0), 0), rows.reduce((a, r) => a + (r.advance_recovery || 0), 0), rows.reduce((a, r) => a + (r.retention || 0), 0), cp, '', ca]);
    widths = [3, 24, 12, 14, 14, 14, 14, 18, 18, 16, 14, 16, 18, 16, 18, 14];
  } else if (kind === 'vo') {
    name = 'Quotation';
    const rows = q.all('SELECT * FROM vos WHERE project_id=? ORDER BY sort, id', pid);
    aoa = [['', 'ALLIANCE CONSTRUCTION & FINE FURNITURE'], ['', 'Project ID', p.code], ['', 'Project Name', String(p.name).toUpperCase()], ['', '', '', '', '', '', '', '', '', '', '', '', '', 'Ngày cập nhật', vn(t)],
      ['', 'Danh sách các phát sinh của dự án', '', '', '', '', '', 'Tình Trạng', '', '', '', 'Loại Phát Sinh'],
      ['', 'Giá trị hợp đồng', '', '', p.contract_value || 0, 'VND', '', 'N', 'Chưa thông báo phát sinh'],
      ['', '', '', '', '', '', '', 'P', 'Thông báo phát sinh nhưng chưa nộp VO', '', '', 'V', 'Phát sinh chi phí'],
      ['', 'Tổng hợp các phát sinh của dự án tính đến', '', vn(t), '', '', '', 'S', 'Đã nộp VO, đang thương thảo', '', '', 'PS', 'Thay đổi Provisional Sum'],
      ['', '', '', '', '', '', '', 'D', 'Không thống nhất được giá/ khối lượng', '', '', 'EOT', 'Phát sinh tiến độ'],
      ['', '', '', '', '', '', '', 'A', 'Đã được duyệt', '', '', 'M', 'Phát sinh cả chi phí và tiến độ'],
      ['', 'TỔNG HỢP', '', '', '', '', '', 'C', 'Không duyệt hay nhà thầu không tính phát sinh nữa', '', '', 'O', 'Khác'],
      ['', 'Chỉ thị CDT (PMI/EI) Số', 'Mô tả', 'Site Memo/ Chỉ thị công trường (SI) số', 'Tình Trạng (N/P/S/D/A/C)', 'Loại Phát Sinh (V/PS/EOT/M/O)', 'Giá trị tính toán sơ bộ (nếu chưa trình)', 'Ngày nộp VO', 'Giá trị đệ trình (A)', 'Giá trị tư vấn duyệt', 'Giá trị CDT duyệt (B)', 'Số VO của CDT', 'Ngày duyệt', 'Chênh lệch C = (B-A)', 'Ghi Chú']];
    rows.forEach((r, i) => aoa.push([i + 1, r.pmi, r.descr, r.si, r.status, r.type, r.rough || '', vn(r.submit_date), r.submitted || '', r.qs_approved || '', r.client_approved || '', r.vo_ref, vn(r.approve_date), r.client_approved && r.submitted ? r.client_approved - r.submitted : '', r.note]));
    widths = [5, 18, 46, 16, 12, 12, 16, 12, 16, 16, 16, 12, 12, 16, 30];
  } else throw new Error('Loại tracker không hợp lệ');
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = widths.map((w) => ({ wch: w }));
  XLSX.utils.book_append_sheet(wb, ws, name);
  return { buf: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), name: { production: '05 PRODUCTION TRACKING', procurement: '04 PROCUREMENT TRACKING', ipc: '08 IPC REGISTER', vo: '07 VO SUMMARY' }[kind] };
}

module.exports = { detect, apply, exportTracker, PSTEPS, readFile: (buf) => XLSX.read(buf, { type: 'buffer', cellDates: false }) };
