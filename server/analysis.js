// Phân tích tiến độ: % kế hoạch/thực tế, đường cong S, Earned Schedule SPI(t), CPM đường găng
const { q } = require('./db');

const DAY = 86400000;
const d2n = (s) => Math.floor(Date.parse(s + 'T00:00:00Z') / DAY);
const n2d = (n) => new Date(n * DAY).toISOString().slice(0, 10);
const today = () => {
  // theo giờ Việt Nam
  const t = new Date(Date.now() + 7 * 3600000);
  return t.toISOString().slice(0, 10);
};

function plannedPct(t, n) {
  if (!t.start || !t.finish) return 0;
  const s = d2n(t.start), f = d2n(t.finish);
  if (n < s) return 0;
  if (n >= f) return 1;
  return (n - s + 1) / (f - s + 1);
}

function loadTasks(pid) {
  const tasks = q.all('SELECT * FROM tasks WHERE project_id=? ORDER BY sort, id', pid);
  const sums = q.all(`SELECT task_id, SUM(qty) qty, MIN(date) first, MAX(date) last,
     SUM(man_day) md, SUM(man_night) mn FROM reports WHERE project_id=? GROUP BY task_id`, pid);
  const m = new Map(sums.map((s) => [s.task_id, s]));
  const tn = d2n(today());
  for (const t of tasks) {
    const s = m.get(t.id) || {};
    t.done_qty = s.qty || 0;
    t.actual_start = s.first || null;
    t.last_report = s.last || null;
    t.manday = (s.md || 0) + (s.mn || 0);
    t.pct = t.qty > 0 ? Math.min(1, t.done_qty / t.qty) : 0;
    if (t.pct > 0.999) t.pct = 1;
    t.plan_pct = plannedPct(t, tn);
    t.variance = t.pct - t.plan_pct;
    t.state = t.pct >= 1 ? 'done' : t.variance < -0.1 ? 'late' : t.variance < -0.02 ? 'watch' : t.pct > 0 ? 'ok' : t.plan_pct > 0 ? 'late' : 'notstarted';
    if (t.state === 'late' && t.plan_pct === 0) t.state = 'notstarted';
  }
  return tasks;
}

// Chuỗi PV/EV theo ngày (chuẩn hoá 0..1 theo trọng số)
function curve(pid, tasks, filter = () => true) {
  const p = q.get('SELECT * FROM projects WHERE id=?', pid);
  const ts = tasks.filter(filter);
  const W = ts.reduce((a, t) => a + (t.weight || 1), 0) || 1;
  const ws = ts.filter((t) => t.start).map((t) => t.start).sort();
  const wf = ts.filter((t) => t.finish).map((t) => t.finish).sort();
  const st = ws.length ? ws[0] : p.start;
  const fi = wf.length ? wf[wf.length - 1] : p.finish;
  const s = d2n(st), f = d2n(fi), tn = Math.min(d2n(today()), f + 365);
  const ids = ts.map((t) => t.id);
  const daily = ids.length ? q.all(`SELECT task_id, date, SUM(qty) qty FROM reports WHERE project_id=? AND task_id IN (${ids.map(() => '?').join(',')}) GROUP BY task_id, date ORDER BY date`, pid, ...ids) : [];
  const byDate = new Map();
  for (const r of daily) { if (!byDate.has(r.date)) byDate.set(r.date, []); byDate.get(r.date).push(r); }
  const tmap = new Map(ts.map((t) => [t.id, t]));
  const cum = new Map();
  const pv = [], ev = [];
  for (let n = s; n <= Math.max(f, tn); n++) {
    let P = 0;
    for (const t of ts) P += (t.weight || 1) * plannedPct(t, n);
    pv.push(P / W);
    if (n <= tn) {
      const rows = byDate.get(n2d(n)) || [];
      for (const r of rows) cum.set(r.task_id, (cum.get(r.task_id) || 0) + r.qty);
      let E = 0;
      for (const [id, c] of cum) { const t = tmap.get(id); if (t && t.qty > 0) E += (t.weight || 1) * Math.min(1, c / t.qty); }
      ev.push(E / W);
    }
  }
  return { start: st, finish: fi, today: n2d(Math.min(tn, d2n(today()))), pv, ev };
}

// Earned Schedule: ES = thời điểm kế hoạch đạt được EV hiện tại
function earnedSchedule(c) {
  const EV = c.ev[c.ev.length - 1] || 0;
  const AT = c.ev.length; // số ngày đã trôi qua (kể cả hôm nay)
  let ES = 0;
  for (let i = 0; i < c.pv.length; i++) {
    if (c.pv[i] <= EV) ES = i + 1;
    else {
      const prev = i > 0 ? c.pv[i - 1] : 0;
      const frac = c.pv[i] - prev > 0 ? (EV - prev) / (c.pv[i] - prev) : 0;
      ES = i + Math.max(0, Math.min(1, frac));
      break;
    }
  }
  const PD = d2n(c.finish) - d2n(c.start) + 1;
  const spi = AT > 0 ? ES / AT : 1;
  const PV = c.pv[Math.min(AT, c.pv.length) - 1] || 0;
  const done = EV >= 0.999;
  const fcDur = spi > 0.05 ? PD / spi : PD * 3;
  const forecast = n2d(d2n(c.start) + Math.round(fcDur) - 1);
  // dự phòng rủi ro: +10% phần thời gian còn lại nếu SPI(t) < 0.95
  const remain = Math.max(0, d2n(forecast) - d2n(c.today));
  const contingency = spi < 0.95 ? Math.ceil(remain * 0.1) : 0;
  return { EV, PV, ES: +ES.toFixed(1), AT, spi: +spi.toFixed(2), PD, forecast: done ? c.today : forecast,
    forecast_risk: done ? c.today : n2d(d2n(forecast) + contingency), slip_days: done ? 0 : d2n(forecast) - d2n(c.finish) };
}

// CPM: pred dạng "A.1FS, A.2SS+3" theo mã WBS
function cpm(tasks) {
  const byW = new Map(tasks.map((t) => [t.wbs, t]));
  const dur = (t) => (t.start && t.finish ? d2n(t.finish) - d2n(t.start) + 1 : 1);
  const links = [];
  for (const t of tasks) {
    for (const raw of String(t.pred || '').split(/[,;]/)) {
      const m = raw.trim().match(/^(.+?)(FS|SS|FF|SF)?([+-]\d+)?$/i);
      if (!m || !byW.has(m[1].trim())) continue;
      links.push({ from: byW.get(m[1].trim()), to: t, type: (m[2] || 'FS').toUpperCase(), lag: +(m[3] || 0) });
    }
  }
  const s0 = Math.min(...tasks.filter((t) => t.start).map((t) => d2n(t.start)));
  const ES = new Map(), EF = new Map();
  tasks.forEach((t) => { const s = t.start ? d2n(t.start) : s0; ES.set(t, s); EF.set(t, s + dur(t)); });
  for (let k = 0; k < tasks.length; k++) {
    let ch = false;
    for (const l of links) {
      const d = dur(l.to);
      let es = ES.get(l.to);
      if (l.type === 'FS') es = Math.max(es, EF.get(l.from) + l.lag);
      if (l.type === 'SS') es = Math.max(es, ES.get(l.from) + l.lag);
      if (l.type === 'FF') es = Math.max(es, EF.get(l.from) + l.lag - d);
      if (l.type === 'SF') es = Math.max(es, ES.get(l.from) + l.lag - d);
      if (es !== ES.get(l.to)) { ES.set(l.to, es); EF.set(l.to, es + d); ch = true; }
    }
    if (!ch) break;
  }
  const end = Math.max(...tasks.map((t) => EF.get(t)));
  const LS = new Map(), LF = new Map();
  tasks.forEach((t) => { LF.set(t, end); LS.set(t, end - dur(t)); });
  for (let k = 0; k < tasks.length; k++) {
    let ch = false;
    for (const l of links) {
      const d = dur(l.from);
      let lf = LF.get(l.from);
      if (l.type === 'FS') lf = Math.min(lf, LS.get(l.to) - l.lag);
      if (l.type === 'SS') lf = Math.min(lf, LS.get(l.to) - l.lag + d);
      if (l.type === 'FF') lf = Math.min(lf, LF.get(l.to) - l.lag);
      if (l.type === 'SF') lf = Math.min(lf, LF.get(l.to) - l.lag + d);
      if (lf !== LF.get(l.from)) { LF.set(l.from, lf); LS.set(l.from, lf - d); ch = true; }
    }
    if (!ch) break;
  }
  const out = {};
  for (const t of tasks) {
    const tf = LS.get(t) - ES.get(t);
    out[t.id] = { es: n2d(ES.get(t)), ef: n2d(EF.get(t) - 1), float: tf, critical: tf <= 0 };
  }
  return { tasks: out, finish: n2d(end - 1), links: links.map((l) => ({ from: l.from.id, to: l.to.id, type: l.type, lag: l.lag })) };
}

function analysis(pid) {
  const tasks = loadTasks(pid);
  const c = curve(pid, tasks);
  const es = earnedSchedule(c);
  const trades = [...new Set(tasks.map((t) => t.trade || 'Khác'))];
  // nhân lực 7 ngày gần nhất theo bộ môn
  const tn = today();
  const from7 = n2d(d2n(tn) - 6);
  const mp = q.all(`SELECT t.trade, AVG(daysum) avg FROM (
      SELECT r.date, t.trade, SUM(r.man_day + r.man_night) daysum FROM reports r JOIN tasks t ON t.id=r.task_id
      WHERE r.project_id=? AND r.date BETWEEN ? AND ? GROUP BY r.date, t.trade) x JOIN (SELECT DISTINCT trade FROM tasks) t ON t.trade=x.trade GROUP BY t.trade`, pid, from7, tn);
  const mpm = new Map(mp.map((r) => [r.trade, r.avg]));
  const byTrade = trades.map((tr) => {
    const f = (t) => (t.trade || 'Khác') === tr;
    const ct = curve(pid, tasks, f);
    const e = earnedSchedule(ct);
    const tt = tasks.filter(f);
    const avgMan = mpm.get(tr) || 0;
    const lastFinish = ct.finish;
    const daysLeft = Math.max(1, d2n(lastFinish) - d2n(tn));
    const ev = ct.ev, L = ev.length;
    const rate14 = L > 14 ? (ev[L - 1] - ev[L - 15]) / 14 : (ev[L - 1] || 0) / Math.max(1, L);
    const reqRate = Math.max(0, 1 - e.EV) / daysLeft;
    const needMan = e.EV >= 0.999 ? 0 : rate14 > 0 ? Math.ceil(avgMan * reqRate / rate14) : Math.ceil(avgMan * 1.3) || 0;
    return { trade: tr, tasks: tt.length, ev: e.EV, pv: e.PV, spi: e.spi, forecast: e.forecast, slip: e.slip_days,
      late: tt.filter((t) => t.state === 'late').length, man_avg: Math.round(avgMan), man_need: needMan, finish: lastFinish };
  });
  // ma trận Tầng × Khối
  const blocks = [...new Set(tasks.map((t) => t.block).filter(Boolean))];
  const levels = [...new Set(tasks.map((t) => t.level).filter(Boolean))];
  const matrix = levels.map((lv) => ({ level: lv, cells: blocks.map((b) => {
    const tt = tasks.filter((t) => t.level === lv && t.block === b);
    const W = tt.reduce((a, t) => a + (t.weight || 1), 0);
    return W ? { pct: tt.reduce((a, t) => a + (t.weight || 1) * t.pct, 0) / W, plan: tt.reduce((a, t) => a + (t.weight || 1) * t.plan_pct, 0) / W } : null;
  }) }));
  let crit = null;
  try { crit = cpm(tasks); } catch (e) { crit = null; }
  return { curve: c, es, byTrade, matrix, blocks, levels, cpm: crit, tasks };
}

module.exports = { analysis, loadTasks, cpm, today, d2n, n2d, plannedPct };
