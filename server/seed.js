// Dữ liệu giả lập theo quy trình fit-out của Alliance:
// Hồ sơ (shop drawing, mẫu, phòng mẫu) → Đặt hàng xưởng & sản xuất (FAT) → Thi công, nhân lực, nghiệm thu → Sản lượng & thanh toán
const fs = require('fs');
const path = require('path');
const { q, tx, DATA_DIR } = require('./db');
const A = require('./analysis');

module.exports = function seed(hash) {
  let s = 20261204;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const T = A.d2n(A.today());
  const D = (k) => A.n2d(T + k);

  tx(() => {
    // ---------- Tài khoản theo chức danh ----------
    const users = [
      ['bgd', 'Trần Đức Thịnh', 'contractor', 'manager', 'BGĐ', null],
      ['andrew', 'Andrew', 'contractor', 'admin', 'PM', null],
      ['cht', 'Nguyễn Văn Hùng', 'contractor', 'manager', 'CHT', null],
      ['ks.tran', 'Trần Minh Khoa', 'contractor', 'engineer', 'Kỹ sư', 'Vách & trần thạch cao'],
      ['ks.son', 'Lê Thị Thu', 'contractor', 'engineer', 'Kỹ sư', 'Sơn bả & giấy dán tường'],
      ['ks.da', 'Phạm Quốc Bảo', 'contractor', 'engineer', 'Kỹ sư', 'Ốp lát đá'],
      ['ks.go', 'Võ Thanh Tâm', 'contractor', 'engineer', 'Kỹ sư', 'Đồ gỗ & sàn gỗ'],
      ['qaqc', 'Đặng Minh Quân', 'contractor', 'engineer', 'QA/QC', null],
      ['qs', 'Phạm Thu Hà', 'contractor', 'engineer', 'QS', null],
      ['xuong', 'Bùi Văn Tuấn', 'contractor', 'engineer', 'Xưởng', 'Xưởng đồ gỗ Bình Dương'],
      ['muahang', 'Nguyễn Thị Mai', 'contractor', 'engineer', 'Mua hàng', null],
      ['phongmau', 'Hoàng Ngọc Lan', 'contractor', 'engineer', 'Phòng mẫu', null],
      ['thauphu', 'Đội thạch cao Minh Phát', 'sub', 'engineer', 'Thầu phụ', 'Vách & trần thạch cao'],
      ['tvgs', 'Đỗ Hải — TVGS', 'pmcs', 'manager', 'TVGS', null],
      ['cdt', 'Bà Ngọc — Chủ đầu tư', 'owner', 'manager', 'CĐT', null],
      ['vanhanh', 'Mr. James — Vận hành', 'owner', 'viewer', 'Vận hành', null],
    ];
    const uid = {};
    for (const [u, n, p, r, pos, tr] of users) uid[u] = q.run('INSERT INTO users(username, pass, full_name, party, role, position, trade, email) VALUES (?,?,?,?,?,?,?,?)', u, hash('123456'), n, p, r, pos, tr, `${u.replace('.', '')}@alliance-demo.vn`).lastInsertRowid;

    // ---------- Dự án ----------
    const pStart = D(-75);
    const P = q.run('INSERT INTO projects(code, name, client, location, start, finish, cutoff, blocks, levels, package, contract_value) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      'DEMO-HTL', 'Khách sạn 5* mẫu — Hoàn thiện nội thất (giả lập)', 'Công ty CP Khách sạn Mẫu', 'Nha Trang, Khánh Hoà', pStart, D(60), '20:30', 'Tháp Bắc,Tháp Nam', 'L5,L6,L7,L8', 'WP04 — Hoàn thiện nội thất phòng khách sạn L5–L8', 0).lastInsertRowid;

    // ---------- Hạng mục thi công có đơn giá BOQ ----------
    const trades = [
      { k: 'VA', trade: 'Vách thạch cao', unit: 'm²', qty: 620, price: 420e3, dur: 12, rate: 1.02, eng: 'ks.tran' },
      { k: 'TR', trade: 'Trần thạch cao', unit: 'm²', qty: 820, price: 380e3, dur: 14, rate: 0.76, eng: 'ks.tran' },
      { k: 'DA', trade: 'Ốp lát đá', unit: 'm²', qty: 260, price: 2.2e6, dur: 12, rate: 0.95, eng: 'ks.da' },
      { k: 'SO', trade: 'Sơn bả', unit: 'm²', qty: 2300, price: 95e3, dur: 12, rate: 0.9, eng: 'ks.son' },
      { k: 'GD', trade: 'Giấy dán tường', unit: 'm²', qty: 900, price: 350e3, dur: 8, rate: 0.97, eng: 'ks.son' },
      { k: 'GO', trade: 'Sàn gỗ', unit: 'm²', qty: 520, price: 1.1e6, dur: 9, rate: 1.03, eng: 'ks.go' },
      { k: 'FX', trade: 'Đồ gỗ fixed (tủ, ốp gỗ)', unit: 'bộ', qty: 24, price: 28e6, dur: 10, rate: 0.88, eng: 'ks.go' },
      { k: 'CU', trade: 'Cửa gỗ', unit: 'bộ', qty: 26, price: 18e6, dur: 8, rate: 0.92, eng: 'ks.go' },
      { k: 'FF', trade: 'Đồ rời FF&E', unit: 'bộ', qty: 24, price: 45e6, dur: 7, rate: 1, eng: 'ks.go' },
    ];
    const tasks = [];
    let sort = 0;
    // Phòng mẫu trước thi công đại trà
    const mk = { s: T - 74, f: T - 50 };
    const mockId = q.run('INSERT INTO tasks(project_id, wbs, name, trade, block, level, unit, qty, start, finish, pred, weight, sort, engineer_id, unit_price, phase) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      P, 'MU.01', 'Phòng mẫu (mockup room) — thi công & nghiệm thu', 'Phòng mẫu', 'Tháp Bắc', 'L5', 'phòng', 1, A.n2d(mk.s), A.n2d(mk.f), '', 380e6, ++sort, uid.cht, 380e6, 'mockup').lastInsertRowid;
    tasks.push({ id: mockId, wbs: 'MU.01', qty: 1, s: mk.s, f: mk.f, rate: 1, eng: uid.cht, k: 'MU', price: 380e6 });

    ['Bắc', 'Nam'].forEach((b, bi) => ['L5', 'L6', 'L7', 'L8'].forEach((lv, li) => {
      const L = `${b === 'Bắc' ? 'N' : 'S'}.${lv}`;
      const base = T - 48 + li * 11 + bi * 16;
      const st = {};
      for (const tr of trades) {
        let start = base;
        if (tr.k === 'TR') start = st.VA.s + 5;
        if (tr.k === 'DA') start = st.VA.f + 1;
        if (tr.k === 'SO') start = st.TR.f - 3;
        if (tr.k === 'GD') start = st.SO.f - 2;
        if (tr.k === 'GO') start = st.SO.f + 1;
        if (tr.k === 'FX') start = st.GO.s + 3;
        if (tr.k === 'CU') start = st.GO.s + 4;
        if (tr.k === 'FF') start = st.GO.f + 1;
        st[tr.k] = { s: start, f: start + tr.dur - 1 };
        const pred = { VA: li === 0 && bi === 0 ? 'MU.01FS' : '', TR: `${L}.VASS+5`, DA: `${L}.VAFS`, SO: `${L}.TRFS-3`, GD: `${L}.SOFS-2`, GO: `${L}.SOFS`, FX: `${L}.GOSS+3`, CU: `${L}.GOSS+4`, FF: `${L}.GOFS` }[tr.k];
        const qty = tr.unit === 'bộ' ? tr.qty : Math.round(tr.qty * (0.88 + rnd() * 0.24));
        const wbs = `${L}.${tr.k}`;
        const id = q.run('INSERT INTO tasks(project_id, wbs, name, trade, block, level, unit, qty, start, finish, pred, weight, sort, engineer_id, unit_price, phase) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          P, wbs, `${tr.trade} — Tháp ${b} ${lv}`, tr.trade, `Tháp ${b}`, lv, tr.unit, qty, A.n2d(st[tr.k].s), A.n2d(st[tr.k].f), pred, qty * tr.price, ++sort, uid[tr.eng], tr.price, 'mass').lastInsertRowid;
        tasks.push({ id, wbs, qty, s: st[tr.k].s, f: st[tr.k].f, rate: tr.rate * (0.9 + rnd() * 0.2), eng: uid[tr.eng], k: tr.k, price: tr.price, trade: tr.trade });
      }
    }));

    // ---------- Báo cáo ngày ----------
    const issues = ['Chờ TVGS nghiệm thu khung xương', 'Thiếu tấm thạch cao chống ẩm, NCC hẹn giao', 'Mặt bằng bị thầu MEP chiếm dụng', 'Chờ duyệt mẫu giấy dán tường', 'Đồ gỗ fixed chưa về đủ từ xưởng', 'Thiếu thợ do nghỉ phép', 'Chờ shop drawing Rev B được duyệt'];
    const manByDay = {};
    for (const t of tasks) {
      let cum = 0;
      for (let n = t.s; n <= T; n++) {
        if (n === T && rnd() < 0.5) continue;
        if (new Date(n * 864e5).getUTCDay() === 0 && rnd() < 0.7) continue;
        if (cum >= t.qty) break;
        let qty;
        if (t.k === 'MU') qty = n === t.f ? 1 : 0;
        else {
          const daily = (t.qty / (t.f - t.s + 1)) * t.rate * (0.6 + rnd() * 0.8);
          qty = t.unit === 'bộ' || ['FX', 'CU', 'FF'].includes(t.k) ? Math.round(daily) : Math.round(daily * 10) / 10;
          if (rnd() < 0.06) qty = 0;
        }
        qty = Math.min(t.qty - cum, qty);
        if (t.k === 'MU' && qty === 0 && n !== t.f) { if (rnd() < 0.5) continue; }
        cum += qty;
        const per = t.qty / (t.f - t.s + 1);
        const man = t.k === 'MU' ? 8 : Math.max(2, Math.round(qty / ({ SO: 18, GD: 9, FX: 0.4, CU: 0.6, FF: 0.8 }[t.k] || 6)) || 2);
        const night = rnd() < 0.2 ? Math.round(man * 0.4) : 0;
        const iss = qty < per * 0.6 && rnd() < 0.5 ? pick(issues) : '';
        q.run('INSERT INTO reports(project_id, task_id, date, qty, man_day, man_night, issue, user_id) VALUES (?,?,?,?,?,?,?,?)', P, t.id, A.n2d(n), qty, man, night, iss, t.eng);
        const key = A.n2d(n) + '|' + t.k;
        manByDay[key] = manByDay[key] || { d: 0, n: 0 };
        manByDay[key].d += man; manByDay[key].n += night;
      }
    }

    // ---------- Nhân lực theo tổ đội (ManPower) ----------
    const teams = { MU: ['Tổ phòng mẫu Alliance', 'Phòng mẫu', 'contractor'], VA: ['Đội thạch cao Minh Phát', 'Vách & trần thạch cao', 'sub'], TR: ['Đội thạch cao Minh Phát', 'Vách & trần thạch cao', 'sub'],
      DA: ['Tổ đá Hoàng Gia', 'Ốp lát đá', 'sub'], SO: ['Tổ sơn bả Alliance', 'Sơn bả & giấy dán tường', 'contractor'], GD: ['Tổ sơn bả Alliance', 'Sơn bả & giấy dán tường', 'contractor'],
      GO: ['Tổ sàn gỗ Kronos', 'Sàn gỗ', 'sub'], FX: ['Tổ lắp đặt đồ gỗ Alliance', 'Đồ gỗ', 'contractor'], CU: ['Tổ lắp đặt đồ gỗ Alliance', 'Đồ gỗ', 'contractor'], FF: ['Tổ lắp đặt đồ gỗ Alliance', 'Đồ gỗ', 'contractor'] };
    const agg = {};
    for (const [key, v] of Object.entries(manByDay)) {
      const [d, k] = key.split('|'); const [team, trade, party] = teams[k];
      const kk = d + '|' + team; agg[kk] = agg[kk] || { d, team, trade, party, w: 0, n: 0 };
      agg[kk].w += v.d; agg[kk].n += v.n;
    }
    for (const a of Object.values(agg)) {
      const ot = rnd() < 0.35 ? Math.round(a.w * 0.3) : 0;
      q.run('INSERT INTO manpower(project_id, date, team, trade, party, workers, night, ot_workers, ot_hours, note, user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        P, a.d, a.team, a.trade, a.party, a.w, a.n, ot, ot * (2 + Math.round(rnd() * 2)), '', a.party === 'sub' ? uid.thauphu : uid.cht);
    }

    // ---------- Mặt bằng ----------
    const up = path.join(DATA_DIR, 'uploads');
    const plans = {};
    ['Bắc', 'Nam'].forEach((b) => ['L5', 'L6', 'L7', 'L8'].forEach((lv) => {
      const f = `seed-plan-${b === 'Bắc' ? 'N' : 'S'}-${lv}.svg`;
      fs.writeFileSync(path.join(up, f), planSVG(`THÁP ${b.toUpperCase()}`, lv));
      plans[`${b}.${lv}`] = q.run('INSERT INTO plans(project_id, block, level, name, rev, path) VALUES (?,?,?,?,?,?)', P, `Tháp ${b}`, lv, `Mặt bằng hoàn thiện Tháp ${b} — ${lv}`, 'R1', f).lastInsertRowid;
    }));

    // ---------- Punch list ----------
    const defs = [
      ['Mối nối tấm trần bị nứt', 'Trần thạch cao', 'A'], ['Vách lệch tim trục 8mm', 'Vách thạch cao', 'A'], ['Sơn bị loang màu', 'Sơn bả', 'B'],
      ['Đá ốp mẻ cạnh', 'Ốp lát đá', 'B'], ['Ron đá không đều', 'Ốp lát đá', 'C'], ['Sàn gỗ hở mạch', 'Sàn gỗ', 'B'], ['Cửa gỗ cong vênh, đóng không kín', 'Cửa gỗ', 'A'],
      ['Giấy dán tường bị phồng, lệch hoa văn', 'Giấy dán tường', 'B'], ['Tủ gỗ lệch cánh, khe hở không đều', 'Đồ gỗ fixed (tủ, ốp gỗ)', 'B'], ['Veneer trầy xước khi lắp', 'Đồ gỗ fixed (tủ, ốp gỗ)', 'C'], ['Lỗ chờ đèn sai vị trí', 'Trần thạch cao', 'B'],
    ];
    const scopes = ['internal', 'internal', 'pmcs', 'all'];
    const parties = { internal: 'contractor', pmcs: 'pmcs', all: 'owner' };
    let dn = 0;
    for (const key of Object.keys(plans)) {
      const lv = key.split('.')[1];
      if (lv === 'L8' && rnd() < 0.7) continue;
      const cnt = 2 + Math.floor(rnd() * 4);
      for (let i = 0; i < cnt; i++) {
        const [title, trade, cat] = pick(defs);
        const scope = pick(scopes);
        const st = rnd() < 0.45 ? 'open' : rnd() < 0.5 ? 'rectified' : 'closed';
        const created = D(-2 - Math.floor(rnd() * 25));
        const code = `PL-${String(++dn).padStart(4, '0')}`;
        const asg = /thạch cao/i.test(trade) ? uid.thauphu : uid[pick(['ks.son', 'ks.da', 'ks.go'])];
        const creator = scope === 'internal' ? pick([uid.cht, uid.qaqc]) : scope === 'pmcs' ? uid.tvgs : uid.cdt;
        const id = q.run('INSERT INTO defects(project_id, plan_id, x, y, code, title, descr, cat, scope, trade, location, status, raised_party, assignee_id, due, created_by, created, closed, fix_note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          P, plans[key], 0.08 + rnd() * 0.84, 0.2 + rnd() * 0.65, code, title, `Phát hiện khi kiểm tra ${lv}`, cat, scope, trade, `Phòng ${lv.slice(1)}${String(1 + Math.floor(rnd() * 16)).padStart(2, '0')}`, st, parties[scope], asg,
          A.n2d(A.d2n(created) + 7), creator, created + ' 09:30:00', st === 'closed' ? A.n2d(A.d2n(created) + 5) + ' 16:00:00' : null, st !== 'open' ? 'Đã tháo ra làm lại, xử lý hoàn thiện' : null).lastInsertRowid;
        q.run('INSERT INTO defect_log(defect_id, action, note, user_id, at) VALUES (?,?,?,?,?)', id, 'Tạo lỗi', title, creator, created + ' 09:30:00');
        if (st !== 'open') q.run('INSERT INTO defect_log(defect_id, action, note, user_id, at) VALUES (?,?,?,?,?)', id, 'Báo đã sửa', 'Đã xử lý', asg, A.n2d(A.d2n(created) + 3) + ' 15:00:00');
        if (st === 'closed') q.run('INSERT INTO defect_log(defect_id, action, note, user_id, at) VALUES (?,?,?,?,?)', id, 'Đóng lỗi', 'Đạt', creator, A.n2d(A.d2n(created) + 5) + ' 16:00:00');
      }
    }

    // ---------- Checklist ITP ----------
    const itps = [
      ['ITP-ID-00', 'Phòng mẫu', 'Nghiệm thu phòng mẫu (mockup room)', ['Vật liệu hoàn thiện đúng mẫu đã duyệt (đá, gỗ, giấy, sơn, vải)', 'Kích thước, cao độ, bố trí theo shop drawing đã duyệt', 'Đồ gỗ fixed: màu veneer, cạnh, khe hở cánh, phụ kiện', 'Đồ rời FF&E: kiểu dáng, kích thước, vải bọc', 'Phối hợp MEP: ổ cắm, công tắc, đèn, miệng gió', 'Chi tiết giao cắt vật liệu (nẹp, ron, chỉ)', 'Danh sách điều chỉnh trước thi công đại trà']],
      ['ITP-ID-01', 'Vách thạch cao', 'Kiểm tra lắp dựng vách thạch cao', ['Vật liệu đúng mẫu đã duyệt (tấm, khung, phụ kiện)', 'Định vị tim trục, cao độ theo bản vẽ', 'Khoảng cách khung đứng ≤ 610mm', 'Bông cách âm lắp đủ, kín', 'Gia cường vị trí treo tủ, TV, thiết bị', 'Độ phẳng ≤ 3mm/2m', 'Xử lý mối nối, góc cạnh']],
      ['ITP-ID-02', 'Trần thạch cao', 'Kiểm tra lắp dựng trần thạch cao', ['Ty treo, khoảng cách ty ≤ 1200mm', 'Cao độ trần theo bản vẽ', 'Khung chính / khung phụ đúng chủng loại', 'Phối hợp lỗ chờ MEP (đèn, miệng gió, đầu báo)', 'Cửa thăm trần đúng vị trí', 'Xử lý mối nối']],
      ['ITP-ID-03', 'Sơn bả', 'Kiểm tra sơn bả hoàn thiện', ['Bề mặt khô, sạch trước khi bả', 'Bả 2 lớp, xả nhám đạt độ phẳng', 'Sơn lót đúng chủng loại', 'Sơn phủ 2 lớp, đúng mã màu duyệt', 'Không loang, không chảy sơn']],
      ['ITP-ID-04', 'Giấy dán tường', 'Kiểm tra dán giấy tường', ['Nền tường phẳng, khô, đã sơn lót', 'Đúng mã giấy, cùng lô sản xuất', 'Khớp hoa văn, mối ghép không hở', 'Không phồng, không dính keo bề mặt', 'Cắt gọn tại nẹp, ổ điện, công tắc']],
      ['ITP-ID-05', 'Ốp lát đá', 'Kiểm tra ốp lát đá', ['Đá đúng mẫu, màu, vân đã duyệt', 'Keo dán / lớp lót đúng chủng loại', 'Cao độ, độ dốc thoát nước', 'Ron đều, đúng kích thước', 'Không bộp, không mẻ cạnh']],
      ['ITP-ID-06', 'Sàn gỗ', 'Kiểm tra lắp đặt sàn gỗ', ['Độ ẩm nền ≤ 3%', 'Lớp lót chống ẩm', 'Khe giãn nở chân tường', 'Mạch ghép kín, không cập kênh', 'Phào chân tường, nẹp chuyển tiếp']],
      ['ITP-ID-07', 'Đồ gỗ fixed (tủ, ốp gỗ)', 'Kiểm tra lắp đặt đồ gỗ fixed', ['Đồ gỗ đã qua FAT tại xưởng, đúng mã đơn hàng', 'Vị trí, cao độ theo shop drawing', 'Liên kết chắc chắn vào vách / gia cường', 'Khe hở cánh đều, bản lề, ray trượt êm', 'Màu veneer đồng đều, không trầy xước', 'Bảo vệ bề mặt sau lắp']],
      ['ITP-ID-08', 'Cửa gỗ', 'Kiểm tra lắp đặt cửa gỗ', ['Khung bao thẳng đứng, đúng tim', 'Khe hở cánh đều 2–3mm', 'Phụ kiện: bản lề, khoá, tay nắm, chặn cửa', 'Đóng mở êm, tự đóng (nếu có)', 'Gioăng, ron kín']],
    ];
    const itpId = {};
    for (const [code, trade, name, items] of itps) itpId[trade] = q.run('INSERT INTO itps(project_id, code, trade, name, items) VALUES (?,?,?,?,?)', P, code, trade, name, JSON.stringify(items)).lastInsertRowid;

    // ---------- Biên bản mẫu ----------
    const mkRec = (type, title, trade, plan, signers, signedN, conclusion, day) => {
      const items = JSON.parse(q.get('SELECT items FROM itps WHERE id=?', itpId[trade]).items).map((it) => ({ item: it, result: 'Đạt', note: '' }));
      const n = q.get('SELECT COUNT(*) n FROM records WHERE type=?', type).n + 1;
      const id = q.run('INSERT INTO records(project_id, type, code, title, itp_id, plan_id, location, checklist, conclusion, status, created_by, created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
        P, type, `BB-${type.toUpperCase().replace('_', '')}-${String(n).padStart(3, '0')}`, title, itpId[trade], plan, title.split('— ')[1] || '', JSON.stringify(items), conclusion, signedN >= signers.length ? 'done' : 'signing', uid.qaqc, D(day) + ' 10:00:00').lastInsertRowid;
      signers.forEach(([party, label, user], i) => {
        if (i < signedN) q.run('INSERT INTO record_signers(record_id, party, label, user_id, signed_at, sig, verify, decision) VALUES (?,?,?,?,?,?,?,?)', id, party, label, uid[user], D(day + 1) + ' 14:2' + i + ':00', sig, Math.random().toString(16).slice(2, 12).toUpperCase(), 'Đồng ý');
        else q.run('INSERT INTO record_signers(record_id, party, label) VALUES (?,?,?)', id, party, label);
      });
    };
    mkRec('mockup', 'Nghiệm thu phòng mẫu — Tháp Bắc L5', 'Phòng mẫu', plans['Bắc.L5'], [['contractor', 'Nhà thầu', 'cht'], ['pmcs', 'Tư vấn giám sát / TVTK', 'tvgs'], ['owner', 'Chủ đầu tư', 'cdt']], 3, 'Đạt có điều chỉnh — cho phép thi công đại trà; điều chỉnh màu veneer tủ và cao độ đèn hắt', -50);
    mkRec('nt_tvgs', 'Nghiệm thu khung vách thạch cao — Tháp Bắc L5', 'Vách thạch cao', plans['Bắc.L5'], [['contractor', 'Đại diện nhà thầu', 'cht'], ['pmcs', 'Tư vấn giám sát', 'tvgs']], 2, 'Đạt — cho phép thi công bước tiếp theo', -38);
    mkRec('nt_tvgs', 'Nghiệm thu trần thạch cao — Tháp Bắc L6', 'Trần thạch cao', plans['Bắc.L6'], [['contractor', 'Đại diện nhà thầu', 'cht'], ['pmcs', 'Tư vấn giám sát', 'tvgs']], 1, 'Đạt', -3);
    mkRec('nt_tvgs', 'Nghiệm thu lắp đặt tủ gỗ — Tháp Bắc L5', 'Đồ gỗ fixed (tủ, ốp gỗ)', plans['Bắc.L5'], [['contractor', 'Đại diện nhà thầu', 'cht'], ['pmcs', 'Tư vấn giám sát', 'tvgs']], 1, 'Đạt', -2);
    mkRec('nt_thauphu', 'Nghiệm thu nội bộ thầu phụ vách — Tháp Nam L6', 'Vách thạch cao', plans['Nam.L6'], [['sub', 'Đại diện thầu phụ', 'thauphu'], ['contractor', 'Kỹ sư giám sát nhà thầu', 'ks.tran']], 1, 'Đạt', -1);

    // ---------- Hồ sơ trình duyệt: shop drawing · mẫu vật liệu · phòng mẫu · RFI ----------
    const subs = [
      // kind, code, title, trade, boq, area, planOff, dueOff, status, result, rev
      ['mockup', 'MU-001', 'Trình hồ sơ phòng mẫu Tháp Bắc L5 (bản vẽ, vật liệu, FF&E)', 'Phòng mẫu', '', 'Tháp Bắc L5', -78, -74, 'answered', 'B', 0],
      ['shopdrawing', 'SD-001', 'Shop drawing vách & trần thạch cao phòng tiêu chuẩn', 'Vách thạch cao', 'ID.01', 'Phòng tiêu chuẩn', -70, -63, 'answered', 'A', 0],
      ['shopdrawing', 'SD-002', 'Shop drawing đồ gỗ fixed: tủ áo, bàn làm việc, ốp đầu giường', 'Đồ gỗ fixed (tủ, ốp gỗ)', 'ID.07', 'Phòng tiêu chuẩn', -68, -60, 'answered', 'B', 0],
      ['shopdrawing', 'SD-003', 'Shop drawing cửa gỗ D1–D6 và phụ kiện', 'Cửa gỗ', 'ID.08', 'Toàn bộ L5–L8', -60, -52, 'answered', 'C', 0],
      ['shopdrawing', 'SD-003-R1', 'Shop drawing cửa gỗ D1–D6 và phụ kiện', 'Cửa gỗ', 'ID.08', 'Toàn bộ L5–L8', -48, -41, 'answered', 'B', 1],
      ['shopdrawing', 'SD-004', 'Shop drawing ốp lát đá phòng tắm', 'Ốp lát đá', 'ID.04', 'Phòng tắm', -55, -48, 'answered', 'A', 0],
      ['shopdrawing', 'SD-005', 'Shop drawing đồ rời FF&E (giường, sofa, ghế, bàn trà)', 'Đồ rời FF&E', 'ID.09', 'Phòng tiêu chuẩn', -10, -3, 'open', null, 0],
      ['shopdrawing', 'SD-006', 'Shop drawing trần hành lang L5–L8 (phối hợp ống gió)', 'Trần thạch cao', 'ID.02', 'Hành lang', -4, 3, 'open', null, 0],
      ['sample', 'MAU-001', 'Mẫu đá Marble Volakas 600×600', 'Ốp lát đá', 'ID.04.01', '', -72, -66, 'answered', 'B', 0],
      ['sample', 'MAU-002', 'Mẫu veneer gỗ sồi màu W-12 cho tủ & ốp tường', 'Đồ gỗ fixed (tủ, ốp gỗ)', 'ID.07.01', '', -70, -62, 'answered', 'A', 0],
      ['sample', 'MAU-003', 'Mẫu giấy dán tường WC-208', 'Giấy dán tường', 'ID.05.01', '', -14, -7, 'open', null, 0],
      ['sample', 'MAU-004', 'Mẫu vải bọc sofa & rèm', 'Đồ rời FF&E', 'ID.09.02', '', -6, 2, 'open', null, 0],
      ['sample', 'MAU-005', 'Mẫu sàn gỗ Oak engineered 15mm', 'Sàn gỗ', 'ID.06.01', '', -40, -34, 'answered', 'A', 0],
      ['rfi', 'RFI-001', 'Cao độ trần hành lang L6 xung đột ống gió', 'Trần thạch cao', '', 'Hành lang L6', -5, 2, 'open', null, 0],
      ['rfi', 'RFI-002', 'Mã màu sơn phòng ngủ loại B không khớp bảng vật liệu', 'Sơn bả', '', 'Phòng loại B', -8, -2, 'open', null, 0],
      ['transmittal', 'TR-001', 'Chuyển bản vẽ hoàn công vách Tháp Bắc L5', 'Vách thạch cao', '', 'Tháp Bắc L5', -2, 4, 'open', null, 0],
    ];
    const resp = { A: 'Duyệt — thi công / đặt hàng theo hồ sơ.', B: 'Duyệt có ý kiến — cập nhật theo ghi chú trước khi sản xuất.', C: 'Không duyệt — chỉnh sửa và trình lại.' };
    for (const [kind, code, title, trade, boq, area, po, du, st, res, rev] of subs) {
      q.run('INSERT INTO rfis(project_id, kind, code, title, descr, to_party, due, status, result, response, created_by, answered_by, answered_at, rev, trade, boq, area, plan_date, created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        P, kind, code, title, kind === 'transmittal' ? 'Bộ bản vẽ PDF kèm theo' : 'Hồ sơ kèm theo: bản vẽ, catalogue, CO/CQ (nếu có).', kind === 'transmittal' ? 'owner' : 'pmcs', D(du),
        rev === 0 && code === 'SD-003' ? 'superseded' : st, res, res ? resp[res] : (kind === 'rfi' && st === 'answered' ? 'Đã trả lời' : null),
        kind === 'sample' || kind === 'mockup' ? uid.phongmau : uid.cht, st === 'answered' ? uid.tvgs : null, st === 'answered' ? D(du - 1) + ' 11:00:00' : null, rev, trade, boq, area, D(po), D(po) + ' 09:00:00');
    }

    // ---------- Đặt hàng & sản xuất ----------
    const orders = [
      // type, boq, name, unit, qty, supplier, sub_ref, needOff, orderOff, ordered, produced, delivered, installed, fat, trade
      ['factory', 'ID.07.01', 'Tủ áo + bàn làm việc + ốp đầu giường — Tháp Bắc', 'bộ', 96, 'Xưởng Alliance Bình Dương', 'SD-002', -22, -58, 1, 0.78, 0.6, 0.45, 'pass', 'Đồ gỗ fixed (tủ, ốp gỗ)'],
      ['factory', 'ID.07.02', 'Tủ áo + bàn làm việc + ốp đầu giường — Tháp Nam', 'bộ', 96, 'Xưởng Alliance Bình Dương', 'SD-002', 2, -50, 1, 0.42, 0.1, 0, null, 'Đồ gỗ fixed (tủ, ốp gỗ)'],
      ['factory', 'ID.08.01', 'Cửa gỗ D1–D6 kèm khung bao — L5–L8', 'bộ', 208, 'Xưởng Alliance Bình Dương', 'SD-003', -14, -38, 1, 0.55, 0.32, 0.22, 'fail', 'Cửa gỗ'],
      ['factory', 'ID.09.01', 'Giường King + táp đầu giường (FF&E)', 'bộ', 192, 'Xưởng Alliance Bình Dương', 'SD-005', 18, -2, 0.5, 0, 0, 0, null, 'Đồ rời FF&E'],
      ['factory', 'ID.09.02', 'Sofa, ghế bành bọc vải (FF&E)', 'bộ', 192, 'Xưởng Alliance Bình Dương', 'MAU-004', 25, null, 0, 0, 0, 0, null, 'Đồ rời FF&E'],
      ['blanket', 'ID.01.01', 'Tấm thạch cao tiêu chuẩn 12.7mm (giao theo đợt)', 'tấm', 4800, 'Gyproc', 'SD-001', -40, -66, 1, 0, 0.82, 0.7, null, 'Vách thạch cao'],
      ['blanket', 'ID.01.02', 'Khung xương vách C75/U76 + trần chìm', 'md', 24000, 'Vĩnh Tường', 'SD-001', -42, -66, 1, 0, 0.88, 0.72, null, 'Trần thạch cao'],
      ['site', 'ID.01.03', 'Tấm thạch cao chống ẩm 12.7mm (đặt bổ sung)', 'tấm', 900, 'Đại lý Gyproc Nha Trang', 'SD-001', -6, -12, 1, 0, 0.45, 0.3, null, 'Vách thạch cao'],
      ['purchase', 'ID.04.01', 'Đá Marble Volakas 600×600', 'm²', 2200, 'Đá Hoàng Gia', 'MAU-001', -10, -60, 1, 0, 0.42, 0.3, null, 'Ốp lát đá'],
      ['purchase', 'ID.03.01', 'Sơn lót + sơn phủ nội thất', 'thùng', 380, 'Jotun', 'RFI-002', -20, -45, 0.8, 0, 0.62, 0.5, null, 'Sơn bả'],
      ['purchase', 'ID.05.01', 'Giấy dán tường WC-208', 'cuộn', 1400, 'Decor Việt', 'MAU-003', 6, null, 0, 0, 0, 0, null, 'Giấy dán tường'],
      ['purchase', 'ID.06.01', 'Sàn gỗ Oak engineered 15mm', 'm²', 4300, 'Kronoswiss', 'MAU-005', 4, -30, 1, 0, 0.35, 0.18, null, 'Sàn gỗ'],
    ];
    for (const [type, boq, name, unit, qty, sup, ref, need, ord, o, pr, d, i, fat, trade] of orders) {
      const subst = q.get('SELECT result FROM rfis WHERE project_id=? AND code LIKE ? ORDER BY rev DESC LIMIT 1', P, ref + '%');
      const id = q.run('INSERT INTO materials(project_id, boq, name, unit, qty, supplier, po, submittal, need_date, ordered, delivered, installed, type, produced, fat, fat_date, order_date, sub_ref, trade) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        P, boq, name, unit, qty, sup, o ? `${{ factory: 'FO', site: 'SO', blanket: 'BO', purchase: 'PO' }[type]}-${boq.replace(/\./g, '')}` : '', subst ? (subst.result === 'A' ? 'approved' : subst.result === 'B' ? 'approved_comments' : 'rejected') : 'submitted',
        D(need), Math.round(qty * o), Math.round(qty * d), Math.round(qty * i), type, type === 'factory' ? Math.round(qty * pr) : 0, fat, fat ? D(-9) : null, ord != null ? D(ord) : null, ref, trade).lastInsertRowid;
      if (type === 'factory' && pr) q.run('INSERT INTO deliveries(material_id, date, qty, kind, note, user_id) VALUES (?,?,?,?,?,?)', id, D(-5), Math.round(qty * pr), 'produced', 'Báo sản xuất lũy kế từ xưởng', uid.xuong);
      if (fat) q.run('INSERT INTO deliveries(material_id, date, qty, kind, note, user_id) VALUES (?,?,?,?,?,?)', id, D(-9), 0, 'fat_' + fat, fat === 'fail' ? 'Khe hở cánh vượt dung sai, màu sơn PU chưa đồng đều' : 'Đạt — cho xuất hàng', uid.qaqc);
      if (d) q.run('INSERT INTO deliveries(material_id, date, qty, kind, note, user_id) VALUES (?,?,?,?,?,?)', id, D(need - 2), Math.round(qty * d), 'delivered', 'Phiếu giao hàng tổng hợp', uid.cht);
    }

    // ---------- Sản lượng & thanh toán (IPC) ----------
    const prodTo = (d) => q.get('SELECT COALESCE(SUM(r.qty * t.unit_price),0) v FROM reports r JOIN tasks t ON t.id=r.task_id WHERE r.project_id=? AND r.date <= ?', P, d).v;
    const p1 = prodTo(D(-45)), p2 = prodTo(D(-15)), p3 = prodTo(D(-1));
    q.run('INSERT INTO payments(project_id, no, period_to, claimed, approved, paid, status, submit_date, approve_date, paid_date, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', P, 1, D(-45), Math.round(p1), Math.round(p1 * 0.96), Math.round(p1 * 0.96 * 0.95), 'paid', D(-42), D(-33), D(-25), 'Giữ lại 5% bảo hành', uid.qs);
    q.run('INSERT INTO payments(project_id, no, period_to, claimed, approved, paid, status, submit_date, approve_date, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)', P, 2, D(-15), Math.round(p2 - p1), Math.round((p2 - p1) * 0.94), 0, 'approved', D(-12), D(-4), 'TVGS cắt giảm khối lượng đá chưa nghiệm thu', uid.qs);
    q.run('INSERT INTO payments(project_id, no, period_to, claimed, status, submit_date, note, created_by) VALUES (?,?,?,?,?,?,?,?)', P, 3, D(-1), Math.round(p3 - p2), 'submitted', D(0), 'Kèm biên bản nghiệm thu khối lượng tuần', uid.qs);
    const total = q.get('SELECT SUM(qty * unit_price) v FROM tasks WHERE project_id=?', P).v;
    q.run('UPDATE projects SET contract_value=? WHERE id=?', Math.round(total * 1.04 / 1e6) * 1e6, P);

    // ---------- Theo form Alliance: thông tin HĐ, dòng tiền IPC, VO, khâu SX, bước mua hàng, bàn giao từ CĐT, PPR ----------
    const cv = Math.round(total * 1.04 / 1e6) * 1e6;
    q.run('UPDATE projects SET contract_vat=?, advance_pct=0.3, retention_pct=0.05, retention_limit_pct=0.05, pay_days=20, budget=?, sow=? WHERE id=?', Math.round(cv * 1.08), Math.round(cv * 0.78), 'FITOUT - BUILT IN - LOOSE', P);
    const ipcs = q.all('SELECT * FROM payments WHERE project_id=? ORDER BY no', P);
    q.run("INSERT INTO payments(project_id, no, label, status, claimed, approved, paid, value_novat, plan_receive, paid_date, submit_date, approve_date, note, created_by) VALUES (?,0,'Tạm ứng','paid',?,?,?,?,?,?,?,?,?,?)", P, Math.round(cv * 1.08 * 0.3), Math.round(cv * 1.08 * 0.3), Math.round(cv * 1.08 * 0.3), Math.round(cv * 0.3), Math.round(cv * 1.08 * 0.3), D(-70), D(-74), D(-72), 'Tạm ứng 30% giá trị HĐ', uid.qs);
    for (const x of ipcs) {
      const vat = Math.round(x.claimed * 1.08), adv = Math.round(vat * 0.3), ret = Math.round(vat * 0.05);
      q.run('UPDATE payments SET label=?, value_novat=?, claimed=?, approved=?, advance_recovery=?, retention=?, plan_receive=?, paid=?, plan_submit_date=?, plan_assess_date=?, plan_invoice_date=?, plan_pay_date=? WHERE id=?',
        `IPC${String(x.no).padStart(2, '0')}`, x.claimed, vat, x.approved != null ? Math.round(x.approved * 1.08) : null, adv, ret, vat - adv - ret, x.paid ? vat - adv - ret : 0,
        x.submit_date, A.n2d(A.d2n(x.submit_date) + 15), A.n2d(A.d2n(x.submit_date) + 25), A.n2d(A.d2n(x.submit_date) + 30), x.id);
    }
    q.run("INSERT INTO payments(project_id, no, label, status, period_to, value_novat, claimed, advance_recovery, retention, plan_receive, plan_submit_date, plan_assess_date, plan_invoice_date, plan_pay_date, note, created_by) VALUES (?,4,'IPC04','draft',?,?,?,?,?,?,?,?,?,?,?,?)",
      P, D(28), 5.2e9, 5.616e9, 1.6848e9, 2.808e8, 3.6504e9, D(29), D(44), D(54), D(59), 'Kế hoạch', uid.qs);
    const vos = [
      ['PMI-003', 'Bổ sung hộp rèm trần phòng ngủ loại B (L5–L8)', 'SI-012', 'A', 'V', 'Fit-out', null, -40, 420e6, 395e6, 390e6, 'VO-01', -22, 'Đã ký PLHĐ'],
      ['PMI-005', 'Thay đổi veneer tủ áo sang gỗ sồi W-12 theo phòng mẫu', 'SI-015', 'S', 'M', 'Built-in Fur', null, -12, 1.24e9, null, null, '', null, 'Kèm đề xuất gia hạn 7 ngày'],
      ['EI-002', 'Thêm 6 phòng suite hợp nhất tại L8 (thay đổi bố trí)', '', 'P', 'V', 'Mixed', 2.1e9, null, null, null, null, '', null, 'Chờ bản vẽ CĐT phát hành chính thức'],
      ['PMI-007', 'Đổi đá phòng tắm sang Volakas lô mới', 'SI-018', 'D', 'V', 'Fit-out', null, -8, 310e6, 180e6, null, '', null, 'Chưa thống nhất đơn giá'],
      ['', 'Sơn lại hành lang L5 do thầu MEP làm hư hỏng', 'SI-020', 'N', 'O', 'Fit-out', 45e6, null, null, null, null, '', null, 'Back-charge thầu MEP'],
    ];
    vos.forEach(([pmi, descr, si, st, ty, cat, rough, sub, a, qa, b, ref, ap, note], i) => q.run('INSERT INTO vos(project_id, pmi, descr, si, status, type, category, rough, submit_date, submitted, qs_approved, client_approved, vo_ref, approve_date, note, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      P, pmi, descr, si, st, ty, cat, rough, sub != null ? D(sub) : null, a, qa, b, ref, ap != null ? D(ap) : null, note, i));
    for (const m of q.all("SELECT * FROM materials WHERE project_id=? AND type='factory'", P)) {
      const pk = m.produced, fin = Math.min(m.ordered, Math.round(pk + (m.ordered - pk) * 0.4)), bl = Math.min(m.ordered, Math.round(fin + (m.ordered - fin) * 0.5)), mt = m.ordered;
      q.run('UPDATE materials SET st_mat=?, st_blank=?, st_finish=?, st_pack=?, area=?, drawing_date=?, prod_order_date=?, batches=?, issue=? WHERE id=?', mt, bl, fin, pk, /Nam/.test(m.name) ? 'THÁP NAM' : /Bắc/.test(m.name) ? 'THÁP BẮC' : 'CHUNG',
        m.order_date ? A.n2d(A.d2n(m.order_date) - 5) : null, m.order_date ? A.n2d(A.d2n(m.order_date) + 3) : null, JSON.stringify(m.delivered ? [Math.round(m.delivered * 0.5), m.delivered - Math.round(m.delivered * 0.5)] : []),
        m.fat === 'fail' ? 'Khe hở cánh vượt dung sai, màu PU chưa đều — chờ FAT lại' : m.ordered && !pk ? 'Chờ duyệt shop drawing đồ rời trước khi ra phôi' : '', m.id);
    }
    for (const m of q.all("SELECT * FROM materials WHERE project_id=? AND type<>'factory'", P)) {
      const o = m.ordered > 0, d = m.delivered >= m.qty;
      q.run('UPDATE materials SET req_no=?, contract_no=?, scope=?, steps=?, status_note=?, area=? WHERE id=?', `${P === 1 ? 'DEMO-HTL' : 'DA'}/PO-${m.boq.replace(/\./g, '')}`, o ? `HĐ-${m.boq.replace(/\./g, '')}/${m.supplier.split(' ')[0]}` : '', m.type === 'site' ? 'Vật tư' : /thạch cao|khung/i.test(m.name) ? 'Vật tư' : 'Trọn gói',
        JSON.stringify([1, 1, o ? 1 : 0, o ? 1 : 0, o ? 1 : 0, d ? 1 : 0, 0, 0]), !o ? 'Đang chờ duyệt mẫu / báo giá' : d ? 'Đã giao đủ, chờ hồ sơ nghiệm thu' : `Giao theo đợt — đã về ${m.delivered}/${m.qty} ${m.unit}`, 'CHUNG', m.id);
    }
    ['Bắc', 'Nam'].forEach((b, bi) => ['L5', 'L6', 'L7', 'L8'].forEach((lv, li) => {
      const done = 4 - li - bi; // tầng thấp bàn giao trước
      q.run('INSERT INTO handover_in(project_id, area, masonry, mep, facade, date, issue, sort) VALUES (?,?,?,?,?,?,?,?)', P, `Tháp ${b} ${lv}`, done >= 1 ? 1 : 0, done >= 2 ? 1 : 0, done >= 1 ? 1 : 0, done >= 2 ? D(-60 + li * 11 + bi * 16) : null, '', bi * 4 + li);
    }));
    require('./perf').ensureCrit(P);
    q.all('SELECT id, sort FROM crit_tasks WHERE project_id=?', P).forEach((c) => q.run('UPDATE crit_tasks SET pct=?, deadline=? WHERE id=?', c.sort < 9 ? 1 : c.sort < 14 ? 0.8 : 0.5, D(-70 + c.sort * 2), c.id));
    q.run('UPDATE crit_tasks SET issue=?, solution=? WHERE project_id=? AND task=?', 'Bảo lãnh thanh toán của CĐT chưa phát hành', 'PM làm việc với CĐT trước 15/12', P, 'Các loại bảo lãnh');
    q.run('INSERT INTO perf_reports(project_id, date, data, updated_by) VALUES (?,?,?,?)', P, D(-7), JSON.stringify({ costs: { management: 0.9e9, production: 2.6e9, purchasing: 4.1e9, site: 0.55e9, installation: 0.42e9, other: 0.05e9 }, root_causes: 'Thầu MEP chậm bàn giao mặt bằng L7 Tháp Nam; cửa gỗ FAT lần 1 không đạt.' }), uid.andrew);
    q.run('INSERT INTO perf_reports(project_id, date, data, updated_by) VALUES (?,?,?,?)', P, D(0), JSON.stringify({ costs: { management: 1.05e9, production: 3.4e9, purchasing: 5.3e9, site: 0.68e9, installation: 0.56e9, other: 0.06e9 },
      root_causes: 'Thầu MEP chậm bàn giao mặt bằng L7 Tháp Nam; cửa gỗ FAT lần 1 không đạt; thiếu thợ thạch cao Tháp Bắc.', mat_problems: 'CĐT phát hành bảng vật liệu Rev C cho phòng suite L8 — phải trình bổ sung 6 mẫu mới.',
      sho_issues: 'Chờ bản vẽ CĐT cho 6 phòng suite hợp nhất L8 trước khi triển khai SD.', draftman: { need: 4, exceed: 0, reduction: 0 }, pro_schedule: 'Đá Volakas lô 2 về trễ 5 ngày; tấm chống ẩm giao bổ sung đúng hẹn.' }), uid.andrew);

    // ---------- Cam kết tuần (PPC) ----------
    const reasons = ['Thiếu nhân lực', 'Vật tư / đồ gỗ về trễ', 'Chờ nghiệm thu bước trước', 'Mặt bằng chưa bàn giao', 'Chờ shop drawing / mẫu duyệt'];
    const mon = (n) => n - ((new Date(n * 864e5).getUTCDay() + 6) % 7);
    for (let k = 8; k >= 0; k--) {
      const w = mon(T) - 7 * k;
      for (const t of tasks) {
        if (t.s > w + 6 || t.f < w || t.k === 'MU') continue;
        const days = Math.min(w + 6, t.f) - Math.max(w, t.s) + 1;
        const planned = Math.round((t.qty / (t.f - t.s + 1)) * days);
        if (planned <= 0) continue;
        const actual = q.get('SELECT COALESCE(SUM(qty),0) a FROM reports WHERE task_id=? AND date BETWEEN ? AND ?', t.id, A.n2d(w), A.n2d(w + 6)).a;
        const commit = Math.max(1, Math.round(planned * 0.9));
        q.run('INSERT INTO commitments(project_id, task_id, week, qty, reason) VALUES (?,?,?,?,?)', P, t.id, A.n2d(w), commit, k > 0 && actual < commit ? pick(reasons) : null);
      }
    }

    // ---------- Khó khăn ----------
    const findT = (w) => tasks.find((t) => t.wbs === w)?.id || null;
    for (const [w, title, kind, owner, due] of [
      ['S.L7.VA', 'Bàn giao mặt bằng L7 Tháp Nam từ thầu MEP', 'Mặt bằng', 'Thầu MEP — Anh Lực', 3],
      ['N.L7.GD', 'Phê duyệt mẫu giấy dán tường WC-208', 'Phê duyệt', 'TVGS — Kỹ sư Đỗ Hải', -1],
      ['N.L6.CU', 'Cửa gỗ FAT không đạt — xưởng khắc phục, FAT lại', 'Sản xuất', 'Xưởng — Anh Tuấn', 4],
      ['N.L7.DA', 'Đá Volakas lô 2 về trễ', 'Vật tư', 'Mua hàng — Chị Mai', 5],
      ['N.L7.TR', 'Bổ sung 6 thợ thạch cao cho Tháp Bắc', 'Nhân lực', 'Thầu phụ Minh Phát', 2],
    ]) q.run('INSERT INTO constraints_(project_id, task_id, title, kind, owner, due) VALUES (?,?,?,?,?,?)', P, findT(w), title, kind, owner, D(due));
  });
  console.log('Đã nạp dữ liệu mẫu. Đăng nhập: andrew / 123456');
};

const sig = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 70"><path d="M10 50 C30 10 45 10 50 40 S70 60 85 25 S110 15 115 45 S140 55 150 30 S175 20 210 35" fill="none" stroke="#10233f" stroke-width="3" stroke-linecap="round"/></svg>').toString('base64');

function planSVG(label, level) {
  const W = 1600, H = 900, n = 8, rw = (W - 160) / n, lvn = level.slice(1);
  const rooms = [];
  for (let i = 0; i < n; i++) {
    rooms.push(`<rect x="${80 + i * rw}" y="80" width="${rw}" height="300" class="r"/><text x="${80 + i * rw + rw / 2}" y="235">${lvn}${String(i + 1).padStart(2, '0')}</text>`);
    rooms.push(`<rect x="${80 + i * rw}" y="520" width="${rw}" height="300" class="r"/><text x="${80 + i * rw + rw / 2}" y="675">${lvn}${String(i + 9).padStart(2, '0')}</text>`);
    rooms.push(`<rect x="${80 + i * rw + rw - 70}" y="80" width="70" height="90" class="wc"/><rect x="${80 + i * rw + rw - 70}" y="730" width="70" height="90" class="wc"/>`);
    rooms.push(`<rect x="${92 + i * rw}" y="96" width="60" height="26" class="fx"/><rect x="${92 + i * rw}" y="778" width="60" height="26" class="fx"/>`);
  }
  const grid = [...Array(n + 1)].map((_, i) => `<line x1="${80 + i * rw}" y1="40" x2="${80 + i * rw}" y2="860" class="g"/><circle cx="${80 + i * rw}" cy="30" r="16" class="gc"/><text x="${80 + i * rw}" y="35" class="gt">${i + 1}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<style>.r{fill:#fbfbf8;stroke:#333;stroke-width:4}.wc{fill:#e6eef2;stroke:#333;stroke-width:2}.fx{fill:#efe3cf;stroke:#8a6a3d;stroke-width:2}.g{stroke:#c33;stroke-width:1;stroke-dasharray:12 6}.gc{fill:#fff;stroke:#c33}.gt{font:600 16px sans-serif;fill:#c33}
text{font:600 28px sans-serif;fill:#555;text-anchor:middle}.t{font:700 26px sans-serif;fill:#1d5c3a;text-anchor:start}</style>
<rect width="${W}" height="${H}" fill="#fff"/>${grid}${rooms.join('')}
<rect x="80" y="380" width="${W - 160}" height="140" fill="#f1f1ea" stroke="#333" stroke-width="3"/><text x="${W / 4}" y="460">HÀNH LANG — ${label} ${level}</text>
<rect x="${W / 2 + 60}" y="400" width="80" height="100" fill="#ddd" stroke="#333"/><text x="${W / 2 + 100}" y="395" style="font-size:16px">THANG MÁY</text>
<text x="90" y="${H - 12}" class="t">MB HOÀN THIỆN ${label} — ${level} · REV R1 (giả lập)</text></svg>`;
}
