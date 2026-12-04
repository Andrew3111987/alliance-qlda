// Báo cáo tổng hợp ngày / tuần / tháng theo trình tự báo cáo quản lý dự án fit-out
const { q } = require('./db');
const A = require('./analysis');

const vn = (d) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '');
const ty = (v) => (v / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' tỷ';

module.exports = function summary(pid, date, period, user) {
  const p = q.get('SELECT * FROM projects WHERE id=?', pid);
  const n = A.d2n(date);
  const from = period === 'week' ? A.n2d(n - 6) : period === 'month' ? A.n2d(n - 29) : date;
  const an = A.analysis(pid);
  const tasks = an.tasks;
  const reps = q.all(`SELECT r.*, t.name, t.wbs, t.unit, t.trade, t.block, t.level, t.unit_price, u.full_name FROM reports r JOIN tasks t ON t.id=r.task_id
      LEFT JOIN users u ON u.id=r.user_id WHERE r.project_id=? AND r.date BETWEEN ? AND ? ORDER BY t.trade, t.sort`, pid, from, date);
  const late = tasks.filter((t) => t.state === 'late').sort((a, b) => a.variance - b.variance);

  // Sản lượng & thanh toán
  const showQS = user.party !== 'sub';
  const contract = p.contract_value || tasks.reduce((a, t) => a + t.qty * (t.unit_price || 0), 0);
  const prodPeriod = reps.reduce((a, r) => a + r.qty * (r.unit_price || 0), 0);
  const prodCum = tasks.reduce((a, t) => a + Math.min(t.done_qty, t.qty) * (t.unit_price || 0), 0);
  const prodPlan = tasks.reduce((a, t) => a + t.qty * t.plan_pct * (t.unit_price || 0), 0);
  const pays = q.all('SELECT * FROM payments WHERE project_id=? ORDER BY no', pid);

  // Nhân lực (ManPower) theo tổ đội
  const mp = q.all(`SELECT team, trade, party, COUNT(DISTINCT date) days, SUM(workers) w, SUM(night) n, SUM(ot_workers) ot, SUM(ot_hours) oth
      FROM manpower WHERE project_id=? AND date BETWEEN ? AND ? GROUP BY team, trade, party ORDER BY trade`, pid, from, date);
  const manpower = mp.map((r) => ({ team: r.team, trade: r.trade, party: r.party, day: Math.round(r.w / Math.max(1, r.days)), night: Math.round(r.n / Math.max(1, r.days)), ot: Math.round(r.ot / Math.max(1, r.days)), ot_hours: r.oth }));
  const needByTrade = Object.fromEntries(an.byTrade.map((t) => [t.trade, t]));

  // Hồ sơ trình duyệt
  const subs = q.all(`SELECT kind, code, title, status, result, due, rev FROM rfis WHERE project_id=? AND kind IN ('shopdrawing','sample','mockup','submittal','rfi')
      AND (status='open' OR (answered_at BETWEEN ? AND ?)) ORDER BY status DESC, due`, pid, from, date + ' 23:59');
  // Đặt hàng & sản xuất
  const orders = q.all("SELECT * FROM materials WHERE project_id=? AND (delivered < qty OR fat='fail') AND (need_date <= ? OR fat='fail') ORDER BY need_date", pid, A.n2d(n + 21));
  // Chất lượng
  const defects = q.get(`SELECT SUM(status='open') open, SUM(status='rectified') rect, SUM(status!='closed' AND cat='A') catA,
      SUM(created BETWEEN ? AND ?) new, SUM(closed BETWEEN ? AND ?) closed FROM defects WHERE project_id=?`, from, date + ' 23:59', from, date + ' 23:59', pid);
  const overdueDef = q.all("SELECT d.code, d.title, d.cat, d.due, u.full_name FROM defects d LEFT JOIN users u ON u.id=d.assignee_id WHERE d.project_id=? AND d.status='open' AND d.due < ? ORDER BY d.cat, d.due LIMIT 12", pid, date);
  const recs = q.get("SELECT SUM(status='done' AND created BETWEEN ? AND ?) done, SUM(status='signing') signing FROM records WHERE project_id=?", from, date + ' 23:59', pid);
  const cons = q.all("SELECT c.*, t.name task_name FROM constraints_ c LEFT JOIN tasks t ON t.id=c.task_id WHERE c.project_id=? AND c.status='open' ORDER BY c.due", pid);

  // Kiến nghị tự động
  const rec = [];
  for (const t of an.byTrade) {
    if (t.spi < 0.95 && t.man_need > t.man_avg) rec.push(`${t.trade}: SPI(t) ${t.spi} — tăng nhân lực từ ${t.man_avg} lên ${t.man_need} người/ngày, ưu tiên ${late.filter((x) => x.trade === t.trade).slice(0, 2).map((x) => `${x.block || ''} ${x.level || ''}`.trim()).join(', ') || 'các hạng mục đang chậm'}.`);
    else if (t.spi < 0.95) rec.push(`${t.trade}: SPI(t) ${t.spi}, dự báo xong ${vn(t.forecast)} (trễ ${t.slip} ngày) — rà soát năng suất tổ đội và mặt bằng thi công.`);
  }
  for (const s of subs.filter((x) => x.status === 'open' && x.due < date)) rec.push(`${s.code} ${s.title}: quá hạn phản hồi từ ${vn(s.due)} — ${s.kind === 'rfi' ? 'đề nghị TVGS/TVTK trả lời để không ảnh hưởng thi công' : 'đề nghị TVGS/TVTK duyệt để kịp đặt hàng sản xuất'}.`);
  for (const o of orders.filter((x) => x.fat === 'fail')) rec.push(`${o.boq} ${o.name}: FAT không đạt — xưởng khắc phục và tổ chức FAT lại trước khi xuất hàng.`);
  for (const o of orders.filter((x) => x.need_date < date && x.fat !== 'fail')) rec.push(`${o.boq} ${o.name}: cần tại dự án từ ${vn(o.need_date)}, mới về ${o.delivered}/${o.qty} ${o.unit} — đôn đốc ${o.supplier || 'nhà cung cấp'}.`);
  if (defects?.catA) rec.push(`Còn ${defects.catA} lỗi loại A chưa đóng — phải xử lý trước khi lập biên bản bàn giao khu vực.`);
  if (showQS && prodCum < prodPlan * 0.9) rec.push(`Sản lượng lũy kế ${ty(prodCum)} thấp hơn kế hoạch ${ty(prodPlan)} — cần tăng tốc các hạng mục giá trị lớn.`);

  return {
    project: p, date, from, period, showQS,
    summary: { ev: an.es.EV, pv: an.es.PV, spi: an.es.spi, forecast: an.es.forecast, forecast_risk: an.es.forecast_risk, slip: an.es.slip_days, finish: an.curve.finish, reports: reps.length, late: late.length },
    progress: reps, byTrade: an.byTrade, late: late.slice(0, 12).map((t) => ({ wbs: t.wbs, name: t.name, trade: t.trade, pct: t.pct, plan: t.plan_pct, finish: t.finish })),
    qs: showQS ? { contract, prodPeriod, prodCum, prodPlan, claimed: pays.reduce((a, x) => a + x.claimed, 0), approved: pays.reduce((a, x) => a + (x.approved || 0), 0), paid: pays.reduce((a, x) => a + (x.paid || 0), 0), payments: pays } : null,
    manpower, needByTrade, subs, orders, defects, overdueDef, records: recs, constraints: cons, issues: reps.filter((r) => r.issue), recommendations: rec,
  };
};
