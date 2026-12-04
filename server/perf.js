// Project Performance Report — theo form "Project Performance Report_Template" của Alliance
// 10 tab: GEN · CRT · SCH · FIN · MAT · PRO · SHO · PRD · HAO · HOO
const XLSX = require('xlsx');
const { q } = require('./db');
const A = require('./analysis');

const CATS = ['Fit-out', 'Built-in Fur', 'Loose Fur', 'MEP', 'Prelim'];
function catOf(trade, explicit) {
  if (explicit && CATS.includes(explicit)) return explicit;
  const t = String(trade || '').toLowerCase();
  if (/đồ gỗ fixed|built|cửa|tủ|door/.test(t)) return 'Built-in Fur';
  if (/ff&e|đồ rời|loose|rèm|sofa|giường/.test(t)) return 'Loose Fur';
  if (/mep|điện|nước|đèn|lighting/.test(t)) return 'MEP';
  if (/phòng mẫu|prelim|chung|tạm/.test(t)) return 'Prelim';
  return 'Fit-out';
}
const CRT_DEFAULT = [
  ['VP/ Kho Tạm', 'Prelim', 'Văn phòng tạm, kho tạm, WCs, bãi giữ xe…'], ['Điện nước tạm', 'Prelim', 'Điện nước tạm phục vụ thi công'],
  ['Giao thông', 'Prelim', 'Giao thông trục đứng: Thang máy/ vận thăng. Giao thông trục ngang'], ['Tiến độ thi công', 'Schedule', 'Tiến độ thi công tổng quát và chi tiết theo Template công ty'],
  ['Kế hoạch nhân lực', 'Schedule', 'Kế hoạch nhân lực cho các loại thợ'], ['Kế hoạch mua hàng', 'Schedule', 'Kế hoạch mua hàng tổng thể dựa trên tiến độ thi công'],
  ['Tiến độ trình mẫu', 'Schedule', 'Kế hoạch trình mẫu vật tư: gốc, thay thế, lead time…'], ['Tiến độ trình SD', 'Schedule', 'Kế hoạch trình shop drawing'],
  ['Kế hoạch dòng tiền', 'Finance', 'Kế hoạch tài chính dự án, kế hoạch/ thực tế'], ['Các loại bảo lãnh', 'Finance', 'Bảo lãnh thực hiện, bảo lãnh tạm ứng, bảo lãnh thanh toán'],
  ['Tạm ứng', 'Finance', 'Tạm ứng đầu dự án'], ['Các quy trình', 'Finance', 'Các quy trình thanh toán, VO, duyệt mẫu, phản hồi, …'],
  ['Cách Claim Prelim', 'Finance', 'Cách phân chia và Claim chi phí chung của dự án'], ['Project Server', 'Finance', 'Plan cho các cost: Site Installation/ Site Cost…'],
  ['Định biên nhân sự', 'HR', 'Nhân sự tham gia dự án và điều chỉnh phù hợp với dự án'], ['Pháp lý dự án', 'Admin', 'Các hồ sơ pháp lý của dự án: CV, QĐBN,…'],
  ['Kế hoạch ngoại giao', 'Stakeholder', 'Kế hoạch ngoại giao với các đơn vị TVGS/ CDT,…'], ['Khảo sát MB', 'Survey', 'Khảo sát điều kiện của mặt bằng, tim trục, defects…'],
];
function ensureCrit(pid) {
  if (q.get('SELECT COUNT(*) n FROM crit_tasks WHERE project_id=?', pid).n) return;
  CRT_DEFAULT.forEach(([t, c, d], i) => q.run('INSERT INTO crit_tasks(project_id, task, category, descr, pct, sort) VALUES (?,?,?,?,0,?)', pid, t, c, d, i));
}
const COSTS = [['management', 'Management'], ['production', 'Production'], ['purchasing', 'Purchasing Cost'], ['sale', 'Sale Cost'], ['site', 'Site Cost'], ['installation', 'Site Installation'], ['other', 'Other']];
const ROLES = [['PM', 'PM'], ['CHT', 'SM'], ['QS', 'QS'], ['QA/QC', 'QA/QC'], ['Mua hàng', 'PC'], ['Phòng mẫu', 'Sample'], ['Xưởng', 'Factory'], ['Kỹ sư', 'Site Supervisor']];

function perfData(pid, date) {
  ensureCrit(pid);
  const p = q.get('SELECT * FROM projects WHERE id=?', pid);
  const an = A.analysis(pid);
  const tasks = an.tasks;
  const rep = q.get('SELECT * FROM perf_reports WHERE project_id=? AND date=?', pid, date);
  const prev = q.get('SELECT * FROM perf_reports WHERE project_id=? AND date<? ORDER BY date DESC LIMIT 1', pid, date);
  const notes = JSON.parse(rep?.data || '{}'), pnotes = JSON.parse(prev?.data || '{}');
  const from = prev ? prev.date : A.n2d(A.d2n(date) - 6);
  const val = (t) => t.qty * (t.unit_price || 0);
  // GEN
  const vos = q.all('SELECT * FROM vos WHERE project_id=?', pid);
  const voApproved = vos.filter((v) => v.status === 'A').reduce((a, v) => a + (v.client_approved || 0), 0);
  const boq = tasks.reduce((a, t) => a + val(t), 0);
  const contract = p.contract_value || boq;
  const total = contract + voApproved;
  const budget = p.budget || 0;
  const dur = A.d2n(p.finish) - A.d2n(p.start) + 1;
  const elapsed = Math.max(0, Math.min(dur, A.d2n(date) - A.d2n(p.start) + 1));
  const upd = an.es.forecast || p.finish;
  const team = ROLES.map(([pos, role]) => ({ role, names: q.all("SELECT full_name FROM users WHERE position=? AND active=1 AND party='contractor'", pos).map((u) => u.full_name).join(', ') })).filter((r) => r.names);
  const props = {};
  for (const t of tasks) { const c = catOf(t.trade, t.category); props[c] = props[c] || { amount: 0, done: 0 }; props[c].amount += val(t); props[c].done += Math.min(t.done_qty, t.qty) * (t.unit_price || 0); }
  const proportion = CATS.map((c) => ({ cat: c, amount: props[c]?.amount || 0, pct: (props[c]?.amount || 0) / (boq || 1), done: props[c] ? props[c].done / (props[c].amount || 1) : 0 }));
  // CRT
  const crt = q.all('SELECT * FROM crit_tasks WHERE project_id=? ORDER BY sort, id', pid);
  // SCH
  const doneVal = tasks.reduce((a, t) => a + Math.min(t.done_qty, t.qty) * (t.unit_price || 0), 0);
  const planVal = tasks.reduce((a, t) => a + val(t) * t.plan_pct, 0);
  const completion = boq ? doneVal / boq : an.es.EV;
  const inPeriod = q.all(`SELECT t.name, t.wbs, t.qty, t.unit, SUM(r.qty) q FROM reports r JOIN tasks t ON t.id=r.task_id WHERE r.project_id=? AND r.date > ? AND r.date <= ? GROUP BY t.id ORDER BY q*t.unit_price DESC LIMIT 8`, pid, from, date);
  const finishedNow = tasks.filter((t) => t.pct >= 1 && t.last_report > from && t.last_report <= date);
  const accomplished = notes.accomplished || [...finishedNow.map((t) => `Hoàn thành ${t.name}`), ...inPeriod.filter((x) => !finishedNow.some((t) => t.wbs === x.wbs)).slice(0, 6 - finishedNow.length).map((x) => `${x.name}: +${Math.round(x.q * 10) / 10} ${x.unit}`)].slice(0, 6).join('\n');
  const notDone = notes.not_completed || tasks.filter((t) => t.finish > from && t.finish <= date && t.pct < 1).slice(0, 6).map((t) => `${t.name} (${Math.round(t.pct * 100)}%)`).join('\n');
  const impacts = notes.impacts || q.all("SELECT title, owner, due FROM constraints_ WHERE project_id=? AND status='open' ORDER BY due LIMIT 6", pid).map((c) => `${c.title} — ${c.owner}`).join('\n');
  const sch = { status: completion + 0.005 >= planVal / (boq || 1) ? 'On' : 'Behind', elapsed_pct: elapsed / dur, completion, plan: boq ? planVal / boq : an.es.PV, variance: completion - (boq ? planVal / boq : an.es.PV),
    spi: an.es.spi, forecast: upd, root_causes: notes.root_causes ?? pnotes.root_causes ?? '', accomplished, not_completed: notDone, impacts };
  // FIN
  const costs = notes.costs || {}, pcosts = pnotes.costs || {};
  const costRows = COSTS.map(([k, l]) => ({ key: k, label: l, acc: +costs[k] || 0, prev: +pcosts[k] || 0, period: (+costs[k] || 0) - (+pcosts[k] || 0) }));
  const AC = costRows.reduce((a, r) => a + r.acc, 0), pAC = costRows.reduce((a, r) => a + r.prev, 0);
  const pays = q.all('SELECT * FROM payments WHERE project_id=? ORDER BY no', pid);
  const cashIn = pays.filter((x) => x.paid_date ? x.paid_date <= date : x.status === 'paid').reduce((a, x) => a + (x.paid || 0), 0);
  const cashPrev = pays.filter((x) => x.paid_date ? x.paid_date <= from : false).reduce((a, x) => a + (x.paid || 0), 0);
  const planCash = pays.filter((x) => (x.plan_pay_date || x.period_to || '') <= date).reduce((a, x) => a + (x.plan_receive ?? x.approved ?? x.claimed ?? 0), 0);
  const prodPrev = q.get('SELECT COALESCE(SUM(r.qty * t.unit_price),0) v FROM reports r JOIN tasks t ON t.id=r.task_id WHERE r.project_id=? AND r.date <= ?', pid, from).v;
  const lastSub = pays.filter((x) => x.submit_date).sort((a, b) => (a.submit_date < b.submit_date ? 1 : -1))[0];
  const cpi = AC ? doneVal / AC : null;
  const fin = { ev: doneVal, ev_prev: prodPrev, pv: planVal, ac: AC, ac_prev: pAC, cash_in: cashIn, cash_prev: cashPrev, spi: planVal ? doneVal / planVal : null, cpi,
    eac: cpi ? total / cpi : null, ettc: Math.max(0, A.d2n(upd) - A.d2n(date)), costs: costRows, boq_acc: doneVal, boq_prev: prodPrev, plan_cash: planCash, last_submit: lastSub?.submit_date || null,
    plan_pct: planCash / (p.contract_vat || total * 1.08 || 1), actual_pct: cashIn / (p.contract_vat || total * 1.08 || 1), over_budget: AC ? doneVal < AC : null };
  // MAT
  const subs = q.all("SELECT * FROM rfis WHERE project_id=? AND kind IN ('sample','mockup')", pid);
  const matBy = (c) => { const s = subs.filter((x) => c === 'Total' || catOf(x.trade) === c); const base = new Set(s.map((x) => x.code.replace(/-R\d+$/, ''))); const cur = s.filter((x) => x.status !== 'superseded');
    return { samples: base.size + (notes.mat_planned?.[c] || 0), submissions: s.length, alter: s.filter((x) => x.rev > 0).length, approval: cur.filter((x) => ['A', 'B'].includes(x.result)).length }; };
  const mat = { by: ['Fit-out', 'Built-in Fur', 'Loose Fur', 'MEP', 'Total'].map((c) => { const m = matBy(c); return { cat: c, ...m, pct_sub: m.samples ? Math.min(1, base(c) / m.samples) : 0, pct_app: m.samples ? m.approval / m.samples : 0 }; }),
    urgent: notes.mat_urgent ?? subs.filter((x) => x.status === 'open' && x.due && x.due < date).map((x) => `${x.code} ${x.title} — quá hạn duyệt ${x.due.split('-').reverse().join('/')}`).join('\n'), problems: notes.mat_problems ?? pnotes.mat_problems ?? '' };
  function base(c) { return new Set(subs.filter((x) => c === 'Total' || catOf(x.trade) === c).map((x) => x.code.replace(/-R\d+$/, ''))).size; }
  // PRO
  const orders = q.all('SELECT * FROM materials WHERE project_id=?', pid);
  const TYPES = { factory: 'Production (xưởng)', blanket: 'Supplier — Blanket', site: 'Site order', purchase: 'Supplier / Subcon' };
  const proc = Object.entries(TYPES).map(([k, l]) => { const o = orders.filter((x) => x.type === k); const procured = o.filter((x) => x.ordered > 0 || JSON.parse(x.steps || '[0,0,0,0]')[3]).length; return { type: l, count: o.length, procured, pct: o.length ? procured / o.length : 0 }; });
  const longLead = orders.filter((x) => x.order_date && x.need_date).map((x) => ({ name: x.name, lead: A.d2n(x.need_date) - A.d2n(x.order_date), order_date: x.order_date, need_date: x.need_date,
    status: x.delivered >= x.qty ? 'Đã về đủ' : x.fat === 'fail' ? 'FAT không đạt' : x.ordered > 0 ? (x.type === 'factory' ? `Đang sản xuất ${Math.round((x.produced / (x.qty || 1)) * 100)}%` : 'Đã đặt hàng') : 'Chưa đặt' }))
    .sort((a, b) => b.lead - a.lead).slice(0, 10);
  const pro = { overview: proc, long_lead: longLead, quality: notes.pro_quality ?? '', schedule: notes.pro_schedule ?? '', claims: notes.pro_claims ?? '',
    issues: notes.pro_issues ?? orders.filter((x) => x.need_date && x.need_date < date && x.delivered < x.qty).slice(0, 6).map((x) => `${x.boq} ${x.name}: cần ${x.need_date.split('-').reverse().join('/')}, về ${x.delivered}/${x.qty}`).join('\n') };
  // SHO
  const sds = q.all("SELECT * FROM rfis WHERE project_id=? AND kind='shopdrawing'", pid);
  const blocks = (p.blocks || '').split(',').map((s) => s.trim()).filter(Boolean);
  const shoBy = (c) => { const s = sds.filter((x) => catOf(x.trade) === c && x.status !== 'superseded'); const planned = (notes.sd_planned?.[c] ?? 0) || s.length;
    const app = s.filter((x) => ['A', 'B'].includes(x.result)).length; const over = s.filter((x) => x.status === 'open' && x.due < date).length;
    return { cat: c, submitted: s.length, planned, pct_sub: planned ? s.length / planned : 0, pct_app: planned ? app / planned : 0, rejected: s.filter((x) => x.result === 'C').length, status: !s.length ? '—' : over ? `Chậm (${over} quá hạn)` : 'On Schedule' }; };
  const sho = { by: ['Fit-out', 'Built-in Fur', 'Loose Fur', 'MEP'].map(shoBy), issues: notes.sho_issues ?? '', draftman: notes.draftman || {} };
  // PRD
  const fac = orders.filter((x) => ['factory', 'blanket'].includes(x.type));
  const prdBy = (c) => { const o = fac.filter((x) => catOf(x.trade) === c); const Q = o.reduce((a, x) => a + x.qty, 0) || 0;
    return { cat: c, items: o.length, ordered: Q ? o.reduce((a, x) => a + x.ordered, 0) / Q : null, produced: Q ? o.reduce((a, x) => a + (x.type === 'factory' ? x.produced : x.delivered), 0) / Q : null, delivered: Q ? o.reduce((a, x) => a + x.delivered, 0) / Q : null,
      status: !o.length ? 'N/A' : o.some((x) => x.fat === 'fail') ? 'FAT không đạt' : o.some((x) => x.need_date < date && x.delivered < x.qty) ? 'Chậm giao' : 'On Schedule' }; };
  const prd = { by: ['Fit-out', 'Built-in Fur', 'Loose Fur', 'MEP'].map(prdBy),
    issues: notes.prd_issues || fac.filter((x) => x.issue || x.fat === 'fail').map((x) => ({ descr: `${x.boq} ${x.name}: ${x.fat === 'fail' ? 'FAT không đạt' : ''}${x.issue ? ' ' + x.issue : ''}`.trim(), date: x.fat_date || '', resolution: '', status: 'Đang xử lý' })) };
  // HAO
  const hao = { rows: q.all('SELECT * FROM handover_in WHERE project_id=? ORDER BY sort, id', pid).map((r) => ({ ...r, pct: (r.masonry + r.mep + r.facade) / 3 })), issues: notes.hao_issues ?? '' };
  hao.total = hao.rows.length ? hao.rows.reduce((a, r) => a + r.pct, 0) / hao.rows.length : null;
  // HOO
  const levels = [...new Set(tasks.map((t) => t.level).filter(Boolean))];
  const hooCats = ['Fit-out', 'Built-in Fur', 'Loose Fur', 'MEP'];
  const hoo = { cats: hooCats, rows: levels.map((lv) => { const tl = tasks.filter((t) => t.level === lv && t.phase !== 'mockup'); const W = (arr, f) => { const w = arr.reduce((a, t) => a + (val(t) || t.weight || 1), 0); return w ? arr.reduce((a, t) => a + (val(t) || t.weight || 1) * f(t), 0) / w : null; };
    return { level: lv, cats: hooCats.map((c) => W(tl.filter((t) => catOf(t.trade, t.category) === c), (t) => t.pct)), plan: W(tl, (t) => t.plan_pct), actual: W(tl, (t) => t.pct), remark: notes.hoo_remarks?.[lv] || '' }; }) };
  hoo.total = { plan: hoo.rows.length ? hoo.rows.reduce((a, r) => a + (r.plan || 0), 0) / hoo.rows.length : null, actual: hoo.rows.length ? hoo.rows.reduce((a, r) => a + (r.actual || 0), 0) / hoo.rows.length : null };
  return { date, from, saved: !!rep, project: p, notes,
    gen: { contract, vo_approved: voApproved, total, budget, profit: budget ? total - budget : null, start: p.start, finish: p.finish, duration: dur, update_finish: upd, update_duration: A.d2n(upd) - A.d2n(p.start) + 1, eot: notes.eot || 0, elapsed, elapsed_pct: elapsed / dur, team, proportion, total_done: completion, sow: p.sow || p.package || '' },
    crt, sch, fin, mat, pro, sho, prd, hao, hoo };
}

// ---------- xuất Excel 10 sheet theo form ----------
const B = (v) => (v == null ? '' : Math.round((v / 1e9) * 100) / 100);
const P = (v) => (v == null ? '' : Math.round(v * 1000) / 10 + '%');
const vn = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const lines = (s, n = 6) => { const a = String(s || '').split('\n').filter(Boolean); while (a.length < n) a.push(''); return a.slice(0, Math.max(n, a.length)); };
function buildXlsx(d) {
  const wb = XLSX.utils.book_new();
  const top = (title) => [['', 'PROJECT PERFORMANCE DASHBOARD', '', '', '', '', '', '', '', '', ''], ['', d.project.code + ' — ' + d.project.name, '', '', '', '', '', '', '', 'Date of Report', vn(d.date)], ['', 'General Infos', 'Critical Tasks', 'Schedule', 'Finance', 'Material Submission', 'Procurement', 'Shop Drawing', 'Production', 'Hand-over from Owner', 'Hand-over to Owner'], ['', title]];
  const add = (name, aoa, w) => { const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = (w || [3, 26, 16, 16, 16, 16, 14, 14, 14, 14, 14]).map((x) => ({ wch: x })); XLSX.utils.book_append_sheet(wb, ws, name); };
  const g = d.gen, p = d.project;
  add('GEN', [...top('Project Information'), ['', 'Project ID', '| ' + p.code, '', 'Contract Amount', B(g.contract), 'Billions', 'Category', 'Start', 'Finish', 'Duration'],
    ['', 'Location', '| ' + (p.location || ''), '', 'VOs (Approved)', B(g.vo_approved), 'Billions', 'Contract', vn(g.start), vn(g.finish), g.duration],
    ['', 'SOW', '| ' + g.sow, '', 'Total Amount', B(g.total), 'Billions', 'EOT (days)', g.eot || '-'],
    ['', 'Project Management Team', '', '', 'Budget', B(g.budget), 'Billions', 'Update', vn(g.start), vn(g.update_finish), g.update_duration],
    ['', '', '', '', 'Profit', B(g.profit), 'Billions', 'Elapsed', '', '', g.elapsed],
    ...g.team.map((t) => ['', t.role, '| ' + t.names]), [],
    ['', 'Proportion among Trades', '', '', '', '', '', 'Schedule', 'Contract', g.duration, vn(g.finish)],
    ['', '', 'Amount (Billions)', 'Percentage', '% Completed', '', '', '', 'Update', g.update_duration, vn(g.update_finish)],
    ...g.proportion.map((r) => ['', r.cat, B(r.amount), P(r.pct), P(r.done), '', '', '', r.cat === 'Fit-out' ? 'Elapsed' : '', r.cat === 'Fit-out' ? g.elapsed : '', r.cat === 'Fit-out' ? P(g.elapsed_pct) : '']),
    ['', 'TOTAL', B(g.proportion.reduce((a, r) => a + r.amount, 0)), '100%', P(g.total_done)]]);
  add('CRT', [...top('List of Critical Tasks for project initiation'), ['', 'Task', 'Category', 'Description', '', '', '% Complete', 'Deadline', 'Issues', '', 'Solution'],
    ...d.crt.map((r) => ['', r.task, r.category, r.descr, '', '', P(r.pct), vn(r.deadline), r.issue || '', '', r.solution || ''])], [3, 22, 12, 50, 2, 2, 11, 12, 30, 2, 30]);
  const s = d.sch, acc = lines(s.accomplished), nd = lines(s.not_completed), imp = lines(s.impacts);
  add('SCH', [...top('General'), ['', 'Schedule', s.status, 'Elapsed (%)', P(s.elapsed_pct), 'Roots Causes of Variances'], ['', '', '', '% Completion', P(s.completion), s.root_causes], ['', '', '', 'Variance', P(s.variance)], ['', '', '', 'SPI(t)', s.spi, 'Forecast finish', vn(s.forecast)], [],
    ['', 'Accomplishments in this reporting period', '', '', '', 'Accomplishments planned but not Completed This reporting period'],
    ...acc.map((x, i) => ['', `${i + 1} | ${x}`, '', '', '', nd[i] ? `${i + 1} | ${nd[i]}` : '']), [], ['', 'Impact to upcoming Milestones or project Due Date'], ...imp.map((x, i) => ['', `${i + 1} | ${x}`])], [3, 46, 8, 14, 10, 50]);
  const f = d.fin;
  add('FIN', [...top('GENERAL'), ['', 'Project', f.spi >= 1 ? 'Ahead Schedule' : 'Behind Schedule', '', '', 'EVM REPORT', 'ACC.', 'PREVIOUS', 'THIS PERIOD'],
    ['', '', f.over_budget == null ? '' : f.over_budget ? 'Over Budget' : 'Under Budget', '', '', 'EV', B(f.ev), B(f.ev_prev), B(f.ev - f.ev_prev)], ['', '', '', '', '', 'AC', B(f.ac), B(f.ac_prev), B(f.ac - f.ac_prev)], ['', '', '', '', '', 'PV', B(f.pv)],
    ['', '', '', '', '', 'CASH IN', B(f.cash_in), B(f.cash_prev), B(f.cash_in - f.cash_prev)], ['', '', '', '', '', 'SPI', f.spi == null ? '' : Math.round(f.spi * 100) / 100], ['', '', '', '', '', 'CPI', f.cpi == null ? '' : Math.round(f.cpi * 100) / 100],
    ['', '', '', '', '', 'EAC', B(f.eac), 'Billions'], ['', '', '', '', '', 'ETTC', f.ettc, 'days'], [],
    ['', 'COST TRACKING', 'ACC.', 'PREVIOUS', 'THIS PERIOD', 'BOQ TRACKING', 'ACC.', 'PREVIOUS', 'THIS PERIOD'],
    ...f.costs.map((r, i) => ['', r.label, B(r.acc), B(r.prev), B(r.period), i === 0 ? 'BOQ' : i === 2 ? 'Date of Submission' : '', i === 0 ? B(f.boq_acc) : i === 2 ? vn(f.last_submit) : '', i === 0 ? B(f.boq_prev) : '', i === 0 ? B(f.boq_acc - f.boq_prev) : '']),
    ['', 'TOTAL', B(f.ac), B(f.ac_prev), B(f.ac - f.ac_prev)], [], ['', 'PAYMENT TRACKING (VND Billions)', 'ACC.', 'PERCENTAGE'], ['', 'PLAN', B(f.plan_cash), P(f.plan_pct)], ['', 'ACTUAL', B(f.cash_in), P(f.actual_pct)]], [3, 22, 12, 12, 12, 18, 12, 12, 12]);
  const m = d.mat;
  add('MAT', [...top('General'), ['', '', ...m.by.map((r) => r.cat)], ['', 'No. of Samples', ...m.by.map((r) => r.samples)], ['', 'No. of Submission', ...m.by.map((r) => r.submissions)], ['', 'No. of Alter', ...m.by.map((r) => r.alter)],
    ['', 'Approval', ...m.by.map((r) => r.approval)], ['', '% Submission', ...m.by.map((r) => P(r.pct_sub))], ['', '% Approval', ...m.by.map((r) => P(r.pct_app))], [], ['', 'Urgent Material', '', '', '', 'Problems'],
    ...lines(m.urgent, 4).map((x, i) => ['', x, '', '', '', lines(m.problems, 4)[i] || ''])], [3, 50, 12, 12, 12, 50]);
  const pr = d.pro;
  add('PRO', [...top('Procurement Overview'), ['', '', 'No. of orders', 'Procured', 'Percentage'], ...pr.overview.map((r) => ['', r.type, r.count, r.procured, P(r.pct)]), [],
    ['', 'Long-lead Material', 'Lead time (days)', 'Date Procurement', 'Date required', 'Status'], ...pr.long_lead.map((r) => ['', r.name, r.lead, vn(r.order_date), vn(r.need_date), r.status]), [],
    ['', 'Quality Performance this period', pr.quality], ['', 'Schedule Performance this period', pr.schedule], ['', 'Claims & Disputes', pr.claims], ['', 'Issues', pr.issues]], [3, 44, 14, 14, 14, 22]);
  const sh = d.sho;
  add('SHO', [...top('General'), ['', '', ...sh.by.map((r) => r.cat)], ['', 'No. of SD (planned)', ...sh.by.map((r) => r.planned)], ['', 'Submitted', ...sh.by.map((r) => r.submitted)], ['', '% Submission', ...sh.by.map((r) => P(r.pct_sub))],
    ['', '% Approval', ...sh.by.map((r) => P(r.pct_app))], ['', 'Rejected (C)', ...sh.by.map((r) => r.rejected)], ['', 'Status', ...sh.by.map((r) => r.status)], [],
    ['', 'Draftman Requirement', 'Draftman in need', sh.draftman.need || '', 'Exceed', sh.draftman.exceed || '', 'Reduction', sh.draftman.reduction || ''], ['', 'Issues', sh.issues]], [3, 24, 16, 16, 16, 16, 12, 12]);
  const pd = d.prd;
  add('PRD', [...top('Factory'), ['', '', ...pd.by.map((r) => r.cat)], ['', '% Ordered', ...pd.by.map((r) => (r.ordered == null ? 'N/A' : P(r.ordered)))], ['', '% Produced', ...pd.by.map((r) => (r.produced == null ? 'N/A' : P(r.produced)))],
    ['', '% Delivered', ...pd.by.map((r) => (r.delivered == null ? 'N/A' : P(r.delivered)))], ['', 'Status', ...pd.by.map((r) => r.status)], [], ['', 'Issues'], ['', 'Description', '', '', '', 'Date of Issues', 'Resolution', '', '', '', 'Status'],
    ...(Array.isArray(pd.issues) ? pd.issues : []).map((x) => ['', x.descr, '', '', '', vn(x.date), x.resolution || '', '', '', '', x.status || ''])], [3, 50, 14, 14, 14, 14, 26, 2, 2, 2, 14]);
  const ha = d.hao;
  add('HAO', [...top('General Requirement'), ['', '', '% Complete', 'Masonry work', 'MEP first fix', 'Façade', 'Date', '', 'Issues'],
    ...ha.rows.map((r, i) => ['', r.area, P(r.pct), r.masonry ? 1 : '', r.mep ? 1 : '', r.facade ? 1 : '', vn(r.date), '', i === 0 ? ha.issues : '']), ['', 'TOTAL', P(ha.total)]], [3, 30, 12, 12, 12, 12, 12, 2, 50]);
  const ho = d.hoo;
  add('HOO', [...top('General Requirement'), ['', '', ...ho.cats, 'Plan', 'Actual', 'Remarks'], ...ho.rows.map((r) => ['', r.level, ...r.cats.map((x) => (x == null ? '' : P(x))), P(r.plan), P(r.actual), r.remark]),
    ['', 'TOTAL', '', '', '', '', P(ho.total.plan), P(ho.total.actual)]], [3, 14, 12, 12, 12, 12, 10, 10, 40]);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { perfData, buildXlsx, catOf, CATS, COSTS, ensureCrit };
