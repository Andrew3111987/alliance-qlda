// Cầu nối đồng bộ 2 chiều & Đối chiếu Kế hoạch (Tiến độ CPM Pro tích hợp /cpm hoặc LAN) ↔ Thực tế (Quản lý Dự án Alliance)
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const { q, tx } = require('./db');
const cpmStore = require('./cpmStore');
const cloudSync = require('./cloudSync');
const A = require('./analysis');

const DEFAULT_CPM_URL = process.env.CPM_URL || '/cpm';
const DEFAULT_CPM_DB = process.env.CPM_DB_PATH || '/Users/maithao/tiendothicong cpm/data/cpm.db';

function isInternalCpm(cpmUrl) {
  const s = String(cpmUrl || '').trim().toLowerCase();
  if (!s || s === 'internal' || s === '/cpm' || s === '/cpm/') return true;
  if (process.env.VERCEL && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(s)) return true;
  return false;
}

const norm = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const normCode = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

const epochDayToDate = (n) => {
  if (n == null || isNaN(+n) || +n < 10000) return '';
  return new Date(Math.round(+n) * 86400000).toISOString().slice(0, 10);
};

const dateToEpochDay = (s) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}/.test(String(s))) return null;
  return Math.floor(Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / 86400000);
};

const shiftDateStr = (s, days) => {
  const n = dateToEpochDay(s);
  if (n == null || !days) return s || '';
  return epochDayToDate(n + Math.round(days));
};

const parseMoney = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = String(v || '').trim();
  if (!s) return 0;
  // VN format like "336.000.000.000"
  const cleaned = s.replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.').replace(/[^\d.-]/g, '');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
};

const nowVN = () => new Date(Date.now() + 7 * 3600000).toISOString().replace('T', ' ').slice(0, 19);

/* ---------- Đọc dữ liệu từ CPM Pro (HTTP :3456 hoặc trực tiếp file cpm.db) ---------- */
async function fetchJson(url, opts = {}, timeoutMs = 4500) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...opts,
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-CPM-User': encodeURIComponent('Alliance QLDA'),
        ...(opts.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `CPM HTTP ${res.status}`);
    return data;
  } finally {
    clearTimeout(t);
  }
}

async function listRemoteCpmProjects(cpmUrl = DEFAULT_CPM_URL) {
  if (isInternalCpm(cpmUrl)) {
    const list = cpmStore.listProjects();
    return {
      source: 'builtin',
      online: true,
      url: '/cpm',
      projects: list.map((p) => ({
        id: p.id,
        code: p.code || p.data?.info?.code || '',
        name: p.name || p.data?.name || '',
        status: p.status || 'active',
        taskCount: p.taskCount || (p.data?.tasks || []).length,
        revision: p.revision || 1,
        updated_at: p.updated_at || 0,
        contractEnd: p.data?.info?.contractEnd || '',
        contractValue: parseMoney(p.data?.info?.value || 0),
      })),
    };
  }
  const base = String(cpmUrl || DEFAULT_CPM_URL).replace(/\/+$/, '');
  try {
    const [health, res] = await Promise.all([
      fetchJson(`${base}/api/health`),
      fetchJson(`${base}/api/projects`),
    ]);
    return {
      source: 'http',
      online: true,
      url: base,
      health,
      projects: (res.projects || []).map((p) => ({
        id: p.id,
        code: p.code || p.data?.info?.code || '',
        name: p.name || p.data?.name || '',
        status: p.status || 'active',
        taskCount: p.taskCount || (p.data?.tasks || []).length,
        revision: p.revision || 1,
        updated_at: p.updated_at || 0,
        contractEnd: p.data?.info?.contractEnd || '',
        contractValue: parseMoney(p.data?.info?.value || 0),
      })),
    };
  } catch (httpErr) {
    if (fs.existsSync(DEFAULT_CPM_DB)) {
      const db = new DatabaseSync(DEFAULT_CPM_DB, { readOnly: true });
      try {
        const rows = db.prepare('SELECT id, name, code, status, revision, updated_at, data_json FROM projects ORDER BY updated_at DESC').all();
        return {
          source: 'sqlite',
          online: false,
          url: base,
          note: `Không kết nối được ${base} (${httpErr.message}) — đang đọc trực tiếp từ cpm.db`,
          projects: rows.map((r) => {
            let d = {};
            try { d = JSON.parse(r.data_json); } catch {}
            return {
              id: r.id,
              code: r.code || d.info?.code || '',
              name: r.name || d.name || '',
              status: r.status || 'active',
              taskCount: Array.isArray(d.tasks) ? d.tasks.length : 0,
              revision: r.revision || 1,
              updated_at: r.updated_at || 0,
              contractEnd: d.info?.contractEnd || '',
              contractValue: parseMoney(d.info?.value || 0),
            };
          }),
        };
      } finally {
        db.close();
      }
    }
    return {
      source: 'offline',
      online: false,
      url: base,
      error: `Không kết nối được máy chủ Tiến độ CPM tại ${base}. Chọn nguồn "/cpm" (tích hợp sẵn) hoặc tải lên file sao lưu JSON (.json).`,
      projects: [],
    };
  }
}

async function fetchCpmProjectFull(cpmProjectId, cpmUrl = DEFAULT_CPM_URL) {
  if (isInternalCpm(cpmUrl)) {
    const p = cpmStore.getProject(cpmProjectId);
    if (!p) throw new Error('Không tìm thấy dự án trong Tiến độ CPM tích hợp (/cpm)');
    return { source: 'builtin', projData: p.data || p, revision: p.revision || 1, bundle: cpmStore.getProjectBundle(cpmProjectId) };
  }
  const base = String(cpmUrl || DEFAULT_CPM_URL).replace(/\/+$/, '');
  try {
    const [proj, bundle] = await Promise.all([
      fetchJson(`${base}/api/projects/${encodeURIComponent(cpmProjectId)}`),
      fetchJson(`${base}/api/projects/${encodeURIComponent(cpmProjectId)}/bundle`),
    ]);
    return { source: 'http', projData: proj.data || proj, revision: proj.revision || 1, bundle };
  } catch (httpErr) {
    if (fs.existsSync(DEFAULT_CPM_DB)) {
      const db = new DatabaseSync(DEFAULT_CPM_DB, { readOnly: true });
      try {
        const r = db.prepare('SELECT * FROM projects WHERE id=?').get(cpmProjectId);
        if (!r) throw new Error('Không tìm thấy dự án trong cpm.db');
        const projData = JSON.parse(r.data_json);
        const readTbl = (tbl) => {
          try { return db.prepare(`SELECT * FROM ${tbl} WHERE project_id=?`).all(cpmProjectId); } catch { return []; }
        };
        const bundle = {
          costs: readTbl('cost_entries'),
          billing: readTbl('billing_items'),
          variations: readTbl('variations'),
          procurement: readTbl('procurement_orders'),
          submittals: readTbl('submittals'),
          erp_boq: readTbl('erp_boq_items'),
        };
        return { source: 'sqlite', projData, revision: r.revision || 1, bundle };
      } finally {
        db.close();
      }
    }
    throw new Error(`Không lấy được dữ liệu từ CPM Pro (${base}): ${httpErr.message}`);
  }
}

/* ---------- Chuẩn hoá Snapshot Kế hoạch từ CPM Pro ---------- */
function buildPlanSnapshot(projData, bundle = {}) {
  const allTasks = Array.isArray(projData.tasks) ? projData.tasks : [];
  const root = allTasks[0] || {};
  const today = A.today();
  const todayN = dateToEpochDay(today);

  // Tìm tên nhóm cha (level 1 / summary) để phân loại bộ môn / khu vực
  const byIdx = allTasks;
  const parentTitleOf = (t) => {
    let cur = t;
    let guard = 0;
    while (cur && cur._parent != null && cur._parent >= 0 && cur._parent < byIdx.length && guard++ < 8) {
      const p = byIdx[cur._parent];
      if (p && p.level === 1) return p.name || '';
      cur = p;
    }
    if (t._parent != null && t._parent >= 0 && byIdx[t._parent]) return byIdx[t._parent].name || '';
    return '';
  };

  // Fallback tính ngày nếu task chưa có _s / _f
  const projStartN = dateToEpochDay(projData.start) || todayN;
  const leaves = [];
  let minStart = null, maxFinish = null;
  let totalBac = 0, totalPv = 0, totalEv = 0, totalCost = 0;

  allTasks.forEach((t, idx) => {
    if (t._sum) return;
    const sN = t._s != null ? +t._s : projStartN + (+t._ES || 0);
    const dur = Math.max(0, +t.dur || 0);
    const fN = t._f != null ? +t._f : sN + Math.max(0, dur - 1);
    const start = epochDayToDate(sN) || projData.start || today;
    const finish = epochDayToDate(fN) || start;
    if (!minStart || start < minStart) minStart = start;
    if (!maxFinish || finish > maxFinish) maxFinish = finish;

    // % kế hoạch tính đến hôm nay (dựa vào khoảng start..finish)
    let planPct = 0;
    if (todayN >= fN) planPct = 1;
    else if (todayN <= sN) planPct = 0;
    else planPct = Math.max(0, Math.min(1, (todayN - sN + 1) / Math.max(1, fN - sN + 1)));

    const bac = +t._bac || +t.bac || 0;
    const bcost = +t._bcost || +t._rc || 0;
    const pv = bac > 0 ? bac * planPct : (+t._pv || 0);
    const cpmPct = Math.max(0, Math.min(1, (+t.pct || 0) / 100));
    const ev = bac > 0 ? bac * cpmPct : (+t._ev || 0);
    totalBac += bac;
    totalPv += pv;
    totalEv += ev;
    totalCost += bcost;

    const b0 = projData.baseline && projData.baseline[t.id];
    leaves.push({
      id: t.id || `cpm_${idx}`,
      wbs: t._wbs || String(idx + 1),
      name: t.name || '',
      group: parentTitleOf(t),
      start,
      finish,
      startN: sN,
      finishN: fN,
      dur,
      preds: Array.isArray(t.preds) ? t.preds : [],
      res: t.res || '',
      crit: Boolean(t._crit),
      tf: t._TF != null ? +t._TF : 0,
      bac,
      pv,
      bcost,
      planPct: +planPct.toFixed(4),
      cpmPct: +cpmPct.toFixed(4),
      baselineStart: b0?.s != null ? epochDayToDate(b0.s) : '',
      baselineFinish: b0?.f != null ? epochDayToDate(b0.f) : '',
      note: t.note || '',
    });
  });

  const contractValue = parseMoney(projData.info?.value) || (+root._bac || totalBac) || 0;
  const erpBoq = Array.isArray(bundle.erp_boq) ? bundle.erp_boq : [];
  const boqTotal = erpBoq.reduce((s, x) => s + (+x.amount_boq || 0), 0);
  const procurement = (Array.isArray(bundle.procurement) ? bundle.procurement : []).map((x) => ({
    id: x.id,
    kind: x.kind || 'po',
    order_no: x.order_no || x.item_code || '',
    task_id: x.task_id || '',
    category: x.category || '',
    area: x.area || '',
    item_code: x.item_code || '',
    item_name: x.item_name || '',
    unit: x.unit || '',
    qty_budget: +x.qty_budget || 0,
    qty_ordered: +x.qty_ordered || 0,
    qty_delivered: +x.qty_delivered || 0,
    unit_price: +x.unit_price || 0,
    amount_net: +x.amount_net || 0,
    amount_gross: +x.amount_gross || 0,
    vendor: x.vendor || '',
    need_date: x.need_date || '',
    order_date: x.order_date || '',
    eta_date: x.eta_date || '',
    actual_date: x.actual_date || '',
    status: x.status || 'draft',
    qc_status: x.qc_status || 'pending',
    shop_ref: x.shop_ref || '',
    sample_ref: x.sample_ref || '',
    note: x.note || '',
  }));

  const submittals = (Array.isArray(bundle.submittals) ? bundle.submittals : []).map((x) => ({
    id: x.id,
    kind: x.kind || 'shop',
    code: x.code || '',
    title: x.title || '',
    discipline: x.discipline || '',
    area: x.area || '',
    task_id: x.task_id || '',
    revision: x.revision || '00',
    need_date: x.need_date || '',
    plan_submit: x.plan_submit || '',
    actual_submit: x.actual_submit || '',
    plan_approve: x.plan_approve || '',
    actual_approve: x.actual_approve || '',
    approval_code: x.approval_code || 'NOT_SUBMITTED',
    vendor: x.vendor || '',
    note: x.note || '',
  }));

  const billing = (Array.isArray(bundle.billing) ? bundle.billing : []).map((x) => ({
    id: x.id,
    code: x.code || '',
    kind: x.kind || 'milestone',
    title: x.title || '',
    task_id: x.task_id || '',
    pct_contract: +x.pct_contract || 0,
    plan_date: x.plan_date || '',
    claim_date: x.claim_date || '',
    due_date: x.due_date || '',
    amount_net: +x.amount_net || 0,
    amount_gross: +x.amount_gross || 0,
    net_receivable: +x.net_receivable || 0,
    received_amount: +x.received_amount || 0,
    received_date: x.received_date || '',
    status: x.status || 'planned',
    note: x.note || '',
  }));

  const costs = (Array.isArray(bundle.costs) ? bundle.costs : []).map((x) => ({
    id: x.id,
    code: x.code || '',
    entry_date: x.entry_date || '',
    due_date: x.due_date || '',
    category: x.category || 'material',
    task_id: x.task_id || '',
    vendor: x.vendor || '',
    description: x.description || '',
    amount_net: +x.amount_net || 0,
    amount_gross: +x.amount_gross || 0,
    paid_amount: +x.paid_amount || 0,
    status: x.status || 'requested',
  }));

  const variations = (Array.isArray(bundle.variations) ? bundle.variations : []).map((x) => ({
    id: x.id,
    vo_no: x.vo_no || '',
    title: x.title || '',
    task_id: x.task_id || '',
    submit_date: x.submit_date || '',
    approve_date: x.approve_date || '',
    submitted_value: +x.submitted_value || 0,
    approved_value: +x.approved_value || 0,
    cost_impact: +x.cost_impact || 0,
    time_impact_days: +x.time_impact_days || 0,
    status: x.status || 'draft',
  }));

  return {
    snapshotAt: nowVN(),
    meta: {
      id: projData.id,
      code: projData.info?.code || projData.code || '',
      name: projData.name || '',
      pkg: projData.pkg || '',
      owner: projData.info?.owner || '',
      location: projData.info?.location || '',
      start: minStart || projData.start || today,
      finish: maxFinish || projData.info?.contractEnd || today,
      contractEnd: projData.info?.contractEnd || maxFinish || '',
      reportDate: projData.reportDate || today,
      contractValue,
      bac: totalBac || boqTotal || contractValue,
      pvAtSnapshot: totalPv,
      evAtSnapshot: totalEv,
      budgetCost: totalCost || (+root._bcost || 0),
      totalTasks: allTasks.length,
      leafTasks: leaves.length,
    },
    tasks: leaves,
    procurement,
    submittals,
    billing,
    costs,
    variations,
    erp_boq_count: erpBoq.length,
    erp_boq_total: boqTotal,
  };
}

function getLink(projectId) {
  const row = q.get('SELECT * FROM cpm_plan_links WHERE project_id=?', projectId);
  if (!row) return null;
  let plan = null;
  try { plan = JSON.parse(row.plan_json || 'null'); } catch {}
  return { ...row, plan };
}

function saveLink(projectId, user, { cpmUrl, cpmProjectId, plan, lastPull, lastPush }) {
  const cur = getLink(projectId);
  const url = cpmUrl || cur?.cpm_url || DEFAULT_CPM_URL;
  const cid = cpmProjectId || plan?.meta?.id || cur?.cpm_project_id || '';
  const ccode = plan?.meta?.code ?? cur?.cpm_project_code ?? '';
  const cname = plan?.meta?.name ?? cur?.cpm_project_name ?? '';
  const pjson = plan ? JSON.stringify(plan) : (cur?.plan_json || null);
  const pullAt = lastPull || cur?.last_pull || null;
  const pushAt = lastPush || cur?.last_push || null;
  q.run(
    `INSERT INTO cpm_plan_links(project_id, cpm_url, cpm_project_id, cpm_project_code, cpm_project_name, plan_json, last_pull, last_push, updated_by, updated)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(project_id) DO UPDATE SET
       cpm_url=excluded.cpm_url, cpm_project_id=excluded.cpm_project_id,
       cpm_project_code=excluded.cpm_project_code, cpm_project_name=excluded.cpm_project_name,
       plan_json=excluded.plan_json, last_pull=excluded.last_pull, last_push=excluded.last_push,
       updated_by=excluded.updated_by, updated=excluded.updated`,
    projectId, url, cid, ccode, cname, pjson, pullAt, pushAt, user?.id || null, nowVN()
  );
  return getLink(projectId);
}

/* ---------- Đồng bộ Kế hoạch (CPM) → Khung dữ liệu trong Quản lý dự án Alliance ---------- */
function applyPlanToAlliance(projectId, user, plan, opts = {}) {
  const stats = { tasksIns: 0, tasksUpd: 0, matIns: 0, matUpd: 0, subIns: 0, subUpd: 0, projectUpdated: false };
  const cpmIdToWbs = new Map((plan.tasks || []).map((t) => [t.id, t.wbs]));

  tx(() => {
    if (opts.syncMeta && plan.meta) {
      const p = q.get('SELECT * FROM projects WHERE id=?', projectId);
      if (p) {
        q.run(
          'UPDATE projects SET start=?, finish=?, contract_value=?, budget=? WHERE id=?',
          plan.meta.start || p.start,
          plan.meta.contractEnd || plan.meta.finish || p.finish,
          plan.meta.contractValue > 0 ? plan.meta.contractValue : (p.contract_value || 0),
          plan.meta.budgetCost > 0 ? plan.meta.budgetCost : (p.budget || 0),
          projectId
        );
        stats.projectUpdated = true;
      }
    }

    if (opts.syncTasks && Array.isArray(plan.tasks) && plan.tasks.length) {
      const existing = q.all('SELECT id, wbs, name, qty, unit_price FROM tasks WHERE project_id=?', projectId);
      const byWbs = new Map(existing.filter((x) => x.wbs).map((x) => [normCode(x.wbs), x]));
      const byName = new Map(existing.map((x) => [norm(x.name), x]));

      plan.tasks.forEach((t, idx) => {
        const predStr = (t.preds || [])
          .map((pr) => {
            const w = cpmIdToWbs.get(pr.id);
            if (!w) return '';
            const typ = pr.type || 'FS';
            const lag = +pr.lag ? (+pr.lag > 0 ? `+${pr.lag}` : `${pr.lag}`) : '';
            return `${w}${typ}${lag}`;
          })
          .filter(Boolean)
          .join(',');

        const hit = byWbs.get(normCode(t.wbs)) || byName.get(norm(t.name));
        const weight = t.bac > 0 ? t.bac : Math.max(1, t.dur || 1);
        const trade = (t.group || 'Thi công').slice(0, 80);

        if (hit) {
          q.run(
            'UPDATE tasks SET wbs=?, name=?, trade=?, start=?, finish=?, pred=?, weight=?, unit_price=CASE WHEN unit_price>0 THEN unit_price ELSE ? END WHERE id=?',
            t.wbs, t.name, trade, t.start, t.finish, predStr, weight, t.bac > 0 ? +(t.bac / 100).toFixed(2) : 0, hit.id
          );
          stats.tasksUpd++;
        } else {
          q.run(
            'INSERT INTO tasks(project_id, wbs, name, trade, block, level, unit, qty, start, finish, pred, weight, sort, unit_price, phase) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            projectId, t.wbs, t.name, trade, '', '', '%', 100, t.start, t.finish, predStr, weight, 100 + idx, t.bac > 0 ? +(t.bac / 100).toFixed(2) : 0, 'mass'
          );
          stats.tasksIns++;
        }
      });
    }

    if (opts.syncProcurement && Array.isArray(plan.procurement) && plan.procurement.length) {
      const existing = q.all('SELECT id, boq, name FROM materials WHERE project_id=?', projectId);
      const byBoq = new Map(existing.filter((x) => x.boq).map((x) => [normCode(x.boq), x]));
      const byName = new Map(existing.map((x) => [norm(x.name), x]));

      for (const m of plan.procurement) {
        const code = m.order_no || m.item_code || '';
        const hit = (code && byBoq.get(normCode(code))) || byName.get(norm(m.item_name));
        const mType = m.kind === 'wo' ? 'factory' : 'purchase';
        const qty = m.qty_budget || m.qty_ordered || 1;
        if (hit) {
          q.run(
            'UPDATE materials SET name=?, unit=?, qty=?, supplier=?, need_date=?, order_date=?, type=?, area=?, sub_ref=?, note=? WHERE id=?',
            m.item_name, m.unit || 'bộ', qty, m.vendor || '', m.need_date || null, m.order_date || null, mType, m.area || '', m.shop_ref || m.sample_ref || '', m.note || '', hit.id
          );
          stats.matUpd++;
        } else {
          q.run(
            'INSERT INTO materials(project_id, boq, name, unit, qty, supplier, po, submittal, need_date, ordered, delivered, installed, note, type, order_date, sub_ref, trade, area) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            projectId, code, m.item_name, m.unit || 'bộ', qty, m.vendor || '', m.order_no || '', 'pending', m.need_date || null, m.qty_ordered || 0, m.qty_delivered || 0, 0, m.note || '', mType, m.order_date || null, m.shop_ref || m.sample_ref || '', m.category || '', m.area || ''
          );
          stats.matIns++;
        }
      }
    }

    if (opts.syncSubmittals && Array.isArray(plan.submittals) && plan.submittals.length) {
      const existing = q.all('SELECT id, code, title FROM rfis WHERE project_id=?', projectId);
      const byCode = new Map(existing.filter((x) => x.code).map((x) => [normCode(x.code), x]));
      const byTitle = new Map(existing.map((x) => [norm(x.title), x]));

      for (const s of plan.submittals) {
        const hit = (s.code && byCode.get(normCode(s.code))) || byTitle.get(norm(s.title));
        const kind = s.kind === 'sample' ? 'sample' : 'shopdrawing';
        const resCode = ['A', 'B', 'C'].includes(s.approval_code) ? s.approval_code : null;
        const status = resCode ? 'answered' : 'open';
        if (hit) {
          q.run(
            'UPDATE rfis SET title=?, area=?, trade=?, plan_date=?, due=? WHERE id=?',
            s.title, s.area || '', s.discipline || '', s.plan_submit || null, s.plan_approve || s.need_date || null, hit.id
          );
          stats.subUpd++;
        } else {
          q.run(
            'INSERT INTO rfis(project_id, kind, code, title, descr, to_party, due, status, result, created_by, area, trade, plan_date, answered_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            projectId, kind, s.code || 'SD-CPM', s.title, s.note || '', 'pmcs', s.plan_approve || s.need_date || null, status, resCode, user?.id || null, s.area || '', s.discipline || '', s.plan_submit || null, s.actual_approve || null
          );
          stats.subIns++;
        }
      }
    }
  });

  return stats;
}

/* ---------- ĐỐI CHIẾU KẾ HOẠCH (CPM) vs THỰC TẾ (ALLIANCE) ---------- */
function reconcilePlanVsActual(projectId) {
  const link = getLink(projectId);
  const proj = q.get('SELECT * FROM projects WHERE id=?', projectId);
  const actualTasks = A.loadTasks(projectId);
  const an = A.analysis(projectId);
  const actualMats = q.all('SELECT * FROM materials WHERE project_id=? ORDER BY id', projectId);
  const actualSubs = q.all("SELECT * FROM rfis WHERE project_id=? AND kind IN ('shopdrawing','sample','mockup','submittal') ORDER BY id", projectId);
  const actualPays = q.all('SELECT * FROM payments WHERE project_id=? ORDER BY no', projectId);
  const actualVos = q.all('SELECT * FROM vos WHERE project_id=? ORDER BY sort, id', projectId);

  const today = A.today();
  const todayN = dateToEpochDay(today);

  if (!link || !link.plan) {
    return { linked: false, project: proj, today };
  }

  const plan = link.plan;

  // === 1. ĐỐI CHIẾU TIẾN ĐỘ (SCHEDULE) ===
  const actByWbs = new Map();
  const actByName = new Map();
  for (const t of actualTasks) {
    if (t.wbs) actByWbs.set(normCode(t.wbs), t);
    actByName.set(norm(t.name), t);
  }
  const matchedActIds = new Set();
  const schedRows = [];
  let sumWeight = 0, sumPlanW = 0, sumActualW = 0;
  let behindCount = 0, critBehindCount = 0, matchedCount = 0, planOnlyCount = 0;

  for (const pt of plan.tasks || []) {
    // Tính lại % kế hoạch tại NGÀY HÔM NAY (luôn cập nhật theo ngày thực tế)
    const sN = pt.startN ?? dateToEpochDay(pt.start) ?? todayN;
    const fN = pt.finishN ?? dateToEpochDay(pt.finish) ?? sN;
    let planPctToday = 0;
    if (todayN >= fN) planPctToday = 1;
    else if (todayN <= sN) planPctToday = 0;
    else planPctToday = Math.max(0, Math.min(1, (todayN - sN + 1) / Math.max(1, fN - sN + 1)));

    const act = actByWbs.get(normCode(pt.wbs)) || actByName.get(norm(pt.name)) || null;
    if (act) { matchedActIds.add(act.id); matchedCount++; } else planOnlyCount++;

    const actualPct = act ? Math.max(0, Math.min(1, act.pct || 0)) : 0;
    const variance = +(actualPct - planPctToday).toFixed(4);
    const w = pt.bac > 0 ? pt.bac : Math.max(1, pt.dur || 1);
    sumWeight += w;
    sumPlanW += w * planPctToday;
    sumActualW += w * actualPct;

    // Dự báo hoàn thành mới dựa trên thực tế
    let forecastFinish = pt.finish;
    let slipDays = 0;
    if (actualPct < 0.999) {
      const remDur = Math.max(1, Math.ceil(Math.max(1, pt.dur || 1) * (1 - actualPct)));
      if (todayN > sN) {
        const fEst = Math.max(fN, todayN + remDur - 1);
        forecastFinish = epochDayToDate(fEst);
        slipDays = Math.max(0, fEst - fN);
      }
    }

    let state = 'ok';
    if (!act) state = 'plan_only';
    else if (actualPct >= 0.999) state = 'done';
    else if (variance < -0.1) { state = 'late'; behindCount++; if (pt.crit) critBehindCount++; }
    else if (variance < -0.02) { state = 'watch'; behindCount++; if (pt.crit) critBehindCount++; }
    else if (variance > 0.05) state = 'ahead';

    schedRows.push({
      cpm_id: pt.id,
      wbs: pt.wbs,
      name: pt.name,
      group: pt.group,
      plan_start: pt.start,
      plan_finish: pt.finish,
      dur: pt.dur,
      crit: pt.crit,
      tf: pt.tf,
      bac: pt.bac,
      plan_pct: +planPctToday.toFixed(4),
      cpm_pct: pt.cpmPct || 0,
      actual_pct: +actualPct.toFixed(4),
      actual_task_id: act?.id || null,
      actual_last_report: act?.last_report || '',
      variance,
      forecast_finish: forecastFinish,
      slip_days: slipDays,
      state,
    });
  }

  // Các hạng mục chỉ có trong Thực tế Alliance (chưa có trong Kế hoạch CPM)
  let actualOnlyCount = 0;
  for (const at of actualTasks) {
    if (matchedActIds.has(at.id)) continue;
    actualOnlyCount++;
    schedRows.push({
      cpm_id: null,
      wbs: at.wbs || '',
      name: at.name,
      group: at.trade || '',
      plan_start: at.start,
      plan_finish: at.finish,
      dur: Math.max(1, (dateToEpochDay(at.finish) || todayN) - (dateToEpochDay(at.start) || todayN) + 1),
      crit: false,
      tf: 0,
      bac: (at.qty || 0) * (at.unit_price || 0),
      plan_pct: +(at.plan_pct || 0).toFixed(4),
      cpm_pct: 0,
      actual_pct: +(at.pct || 0).toFixed(4),
      actual_task_id: at.id,
      actual_last_report: at.last_report || '',
      variance: +((at.pct || 0) - (at.plan_pct || 0)).toFixed(4),
      forecast_finish: at.finish,
      slip_days: 0,
      state: 'actual_only',
    });
  }

  const planOverallPct = sumWeight ? sumPlanW / sumWeight : 0;
  const actualOverallPct = sumWeight ? sumActualW / sumWeight : (an.es.EV || 0);
  const maxSlip = schedRows.reduce((m, r) => Math.max(m, r.slip_days || 0), 0);

  // === 2. ĐỐI CHIẾU MUA HÀNG & SẢN XUẤT (PROCUREMENT) ===
  const matByCode = new Map();
  const matByName = new Map();
  for (const m of actualMats) {
    if (m.boq) matByCode.set(normCode(m.boq), m);
    if (m.po) matByCode.set(normCode(m.po), m);
    matByName.set(norm(m.name), m);
  }
  const matchedMatIds = new Set();
  const procRows = [];
  let planProcValue = 0, procLate = 0, procOnTrack = 0, procPlanOnly = 0;

  for (const pm of plan.procurement || []) {
    planProcValue += pm.amount_gross || pm.amount_net || 0;
    const act =
      (pm.order_no && matByCode.get(normCode(pm.order_no))) ||
      (pm.item_code && matByCode.get(normCode(pm.item_code))) ||
      matByName.get(norm(pm.item_name)) ||
      null;
    if (act) matchedMatIds.add(act.id); else procPlanOnly++;

    const planQty = pm.qty_budget || pm.qty_ordered || 0;
    const actOrdered = act ? (+act.ordered || 0) : 0;
    const actProduced = act ? (+act.produced || 0) : 0;
    const actDelivered = act ? (+act.delivered || 0) : 0;
    const actInstalled = act ? (+act.installed || 0) : 0;
    const delivRatio = planQty > 0 ? Math.min(1, actDelivered / planQty) : (act && act.delivered > 0 ? 1 : 0);

    const overdue = Boolean(pm.need_date && pm.need_date < today && delivRatio < 0.999);
    const etaLate = Boolean(pm.need_date && pm.eta_date && pm.eta_date > pm.need_date && delivRatio < 0.999);
    let state = 'ok';
    if (delivRatio >= 0.999) { state = 'done'; procOnTrack++; }
    else if (overdue || etaLate) { state = 'late'; procLate++; }
    else if (!act) state = 'plan_only';
    else { state = 'watch'; procOnTrack++; }

    procRows.push({
      cpm_id: pm.id,
      kind: pm.kind,
      code: pm.order_no || pm.item_code,
      name: pm.item_name,
      area: pm.area,
      vendor: pm.vendor || act?.supplier || '',
      unit: pm.unit || act?.unit || '',
      plan_qty: planQty,
      plan_value: pm.amount_gross || pm.amount_net || 0,
      plan_need_date: pm.need_date,
      plan_eta_date: pm.eta_date,
      plan_status: pm.status,
      actual_id: act?.id || null,
      actual_ordered: actOrdered,
      actual_produced: actProduced,
      actual_delivered: actDelivered,
      actual_installed: actInstalled,
      actual_fat: act?.fat || '',
      deliv_pct: +delivRatio.toFixed(4),
      state,
    });
  }
  for (const am of actualMats) {
    if (matchedMatIds.has(am.id)) continue;
    const r = am.qty > 0 ? Math.min(1, (am.delivered || 0) / am.qty) : 0;
    procRows.push({
      cpm_id: null,
      kind: am.type === 'factory' ? 'wo' : 'po',
      code: am.boq || am.po || '',
      name: am.name,
      area: am.area || '',
      vendor: am.supplier || '',
      unit: am.unit || '',
      plan_qty: am.qty || 0,
      plan_value: 0,
      plan_need_date: am.need_date || '',
      plan_eta_date: '',
      plan_status: '—',
      actual_id: am.id,
      actual_ordered: am.ordered || 0,
      actual_produced: am.produced || 0,
      actual_delivered: am.delivered || 0,
      actual_installed: am.installed || 0,
      actual_fat: am.fat || '',
      deliv_pct: +r.toFixed(4),
      state: 'actual_only',
    });
  }

  // === 3. ĐỐI CHIẾU SHOP DRAWING & MẪU VẬT LIỆU (SUBMITTALS) ===
  const subByCode = new Map();
  const subByTitle = new Map();
  for (const s of actualSubs) {
    if (s.code) subByCode.set(normCode(s.code), s);
    subByTitle.set(norm(s.title), s);
  }
  const matchedSubIds = new Set();
  const subRows = [];
  let subApprovedAB = 0, subRejectedC = 0, subOverdue = 0, subPlanOnly = 0;

  for (const ps of plan.submittals || []) {
    const act = (ps.code && subByCode.get(normCode(ps.code))) || subByTitle.get(norm(ps.title)) || null;
    if (act) matchedSubIds.add(act.id); else subPlanOnly++;

    const actResult = act?.result || (['A', 'B', 'C', 'D'].includes(ps.approval_code) ? ps.approval_code : '');
    const isAB = actResult === 'A' || actResult === 'B';
    const isC = actResult === 'C' || actResult === 'D';
    const deadline = ps.plan_approve || ps.need_date || '';
    const overdue = Boolean(deadline && deadline < today && !isAB);

    let delayDays = 0;
    if (deadline) {
      const dN = dateToEpochDay(deadline);
      const aN = dateToEpochDay(act?.answered_at || ps.actual_approve || (isAB ? '' : today));
      if (dN != null && aN != null) delayDays = aN - dN;
    }

    let state = 'watch';
    if (isAB) { state = 'done'; subApprovedAB++; }
    else if (isC) { state = 'late'; subRejectedC++; }
    else if (overdue) { state = 'late'; subOverdue++; }
    else if (!act) state = 'plan_only';

    subRows.push({
      cpm_id: ps.id,
      kind: ps.kind,
      code: ps.code,
      title: ps.title,
      discipline: ps.discipline,
      area: ps.area,
      plan_submit: ps.plan_submit,
      plan_approve: ps.plan_approve,
      plan_need: ps.need_date,
      plan_code: ps.approval_code,
      actual_id: act?.id || null,
      actual_status: act?.status || (act ? 'open' : 'chưa tạo'),
      actual_result: actResult || '',
      actual_approve: (act?.answered_at || '').slice(0, 10) || ps.actual_approve || '',
      delay_days: delayDays,
      state,
    });
  }
  for (const asub of actualSubs) {
    if (matchedSubIds.has(asub.id)) continue;
    const isAB = asub.result === 'A' || asub.result === 'B';
    if (isAB) subApprovedAB++;
    else if (asub.result === 'C') subRejectedC++;
    else if (asub.due && asub.due < today) subOverdue++;
    subRows.push({
      cpm_id: null,
      kind: asub.kind,
      code: asub.code || '',
      title: asub.title,
      discipline: asub.trade || '',
      area: asub.area || '',
      plan_submit: asub.plan_date || '',
      plan_approve: asub.due || '',
      plan_need: asub.due || '',
      plan_code: '—',
      actual_id: asub.id,
      actual_status: asub.status,
      actual_result: asub.result || '',
      actual_approve: (asub.answered_at || '').slice(0, 10),
      delay_days: 0,
      state: 'actual_only',
    });
  }

  // === 4. ĐỐI CHIẾU NGÂN SÁCH, CHI PHÍ & DÒNG TIỀN (FINANCE) ===
  const boqActualContract = actualTasks.reduce((s, t) => s + (t.qty || 0) * (t.unit_price || 0), 0);
  const actualContract = proj?.contract_value || boqActualContract || 0;
  const actualDoneValue = actualTasks.reduce((s, t) => s + Math.min(t.done_qty || 0, t.qty || 0) * (t.unit_price || 0), 0);
  const actualPlanValue = actualTasks.reduce((s, t) => s + (t.qty || 0) * (t.plan_pct || 0) * (t.unit_price || 0), 0);
  const actualClaimed = actualPays.reduce((s, x) => s + (+x.claimed || 0), 0);
  const actualApprovedPay = actualPays.reduce((s, x) => s + (+x.approved || 0), 0);
  const actualPaid = actualPays.reduce((s, x) => s + (+x.paid || 0), 0);
  const actualVoSubmitted = actualVos.reduce((s, x) => s + (+x.submitted || +x.rough || 0), 0);
  const actualVoApproved = actualVos.reduce((s, x) => s + (+x.client_approved || +x.qs_approved || 0), 0);

  const planContract = plan.meta.contractValue || plan.meta.bac || 0;
  const planBac = plan.meta.bac || planContract;
  const planPvToday = (plan.tasks || []).reduce((s, t) => {
    const sN = t.startN ?? dateToEpochDay(t.start) ?? todayN;
    const fN = t.finishN ?? dateToEpochDay(t.finish) ?? sN;
    const p = todayN >= fN ? 1 : todayN <= sN ? 0 : (todayN - sN + 1) / Math.max(1, fN - sN + 1);
    return s + (t.bac || 0) * p;
  }, 0);
  const planBillingTotal = (plan.billing || []).reduce((s, x) => s + (+x.amount_gross || +x.amount_net || 0), 0);
  const planBillingDueToday = (plan.billing || [])
    .filter((x) => x.plan_date && x.plan_date <= today)
    .reduce((s, x) => s + (+x.amount_gross || +x.amount_net || 0), 0);
  const planCostEntries = (plan.costs || []).reduce((s, x) => s + (+x.amount_gross || +x.amount_net || 0), 0);
  const planCostPaid = (plan.costs || []).reduce((s, x) => s + (+x.paid_amount || 0), 0);
  const planBudgetCost = plan.meta.budgetCost || proj?.budget || 0;
  const planVoApproved = (plan.variations || []).reduce((s, x) => s + (+x.approved_value || 0), 0);
  const planVoSubmitted = (plan.variations || []).reduce((s, x) => s + (+x.submitted_value || 0), 0);

  return {
    linked: true,
    today,
    link: {
      cpm_url: link.cpm_url,
      cpm_project_id: link.cpm_project_id,
      cpm_project_code: link.cpm_project_code,
      cpm_project_name: link.cpm_project_name,
      last_pull: link.last_pull,
      last_push: link.last_push,
      snapshotAt: plan.snapshotAt,
    },
    meta: plan.meta,
    summary: {
      schedule: {
        plan_pct: +planOverallPct.toFixed(4),
        actual_pct: +actualOverallPct.toFixed(4),
        variance_pct: +(actualOverallPct - planOverallPct).toFixed(4),
        spi: planOverallPct > 0 ? +(actualOverallPct / planOverallPct).toFixed(2) : an.es.spi,
        plan_finish: plan.meta.contractEnd || plan.meta.finish,
        forecast_finish: an.es.forecast,
        max_slip_days: maxSlip,
        plan_tasks: (plan.tasks || []).length,
        actual_tasks: actualTasks.length,
        matched: matchedCount,
        behind: behindCount,
        crit_behind: critBehindCount,
        plan_only: planOnlyCount,
        actual_only: actualOnlyCount,
      },
      procurement: {
        plan_count: (plan.procurement || []).length,
        actual_count: actualMats.length,
        plan_value: planProcValue,
        late: procLate,
        on_track: procOnTrack,
        plan_only: procPlanOnly,
      },
      submittals: {
        plan_count: (plan.submittals || []).length,
        actual_count: actualSubs.length,
        approved_ab: subApprovedAB,
        rejected_c: subRejectedC,
        overdue: subOverdue,
        plan_only: subPlanOnly,
      },
      finance: {
        plan_contract: planContract,
        actual_contract: actualContract,
        plan_bac: planBac,
        plan_pv_today: planPvToday || actualPlanValue,
        actual_ev_done: actualDoneValue,
        ev_variance: actualDoneValue - (planPvToday || actualPlanValue),
        plan_budget_cost: planBudgetCost,
        plan_po_committed: planProcValue,
        plan_cost_entries: planCostEntries,
        plan_cost_paid: planCostPaid,
        plan_billing_total: planBillingTotal,
        plan_billing_due_today: planBillingDueToday,
        actual_claimed: actualClaimed,
        actual_approved_pay: actualApprovedPay,
        actual_paid: actualPaid,
        billing_variance: actualPaid - planBillingDueToday,
        plan_vo_submitted: planVoSubmitted,
        plan_vo_approved: planVoApproved,
        actual_vo_submitted: actualVoSubmitted,
        actual_vo_approved: actualVoApproved,
      },
    },
    schedule: schedRows,
    procurement: procRows,
    submittals: subRows,
    billingPlan: plan.billing || [],
    paymentsActual: actualPays,
    costsPlan: plan.costs || [],
    variationsPlan: plan.variations || [],
    variationsActual: actualVos,
  };
}

/* ---------- ĐẨY THỰC TẾ (ALLIANCE) → KẾ HOẠCH CPM PRO + TỰ ĐỘNG ĐIỀU CHỈNH KẾ HOẠCH ---------- */
async function pushActualsToCpm(projectId, user, opts = {}) {
  const link = getLink(projectId);
  if (!link || !link.cpm_project_id) throw new Error('Dự án chưa liên kết với Tiến độ CPM Pro');
  const cpmUrl = String(opts.cpmUrl || link.cpm_url || DEFAULT_CPM_URL).replace(/\/+$/, '') || '/cpm';
  const builtin = isInternalCpm(cpmUrl);
  const autoAdjust = opts.autoAdjust !== false;
  const today = A.today();
  const todayN = dateToEpochDay(today);

  // 1. Lấy bản mới nhất từ CPM Pro (tích hợp sẵn /cpm hoặc HTTP)
  const remote = await fetchCpmProjectFull(link.cpm_project_id, cpmUrl);
  if (remote.source !== 'http' && remote.source !== 'builtin') {
    throw new Error(`Máy chủ Tiến độ CPM Pro tại ${cpmUrl} chưa bật — hãy chọn nguồn "/cpm" (tích hợp sẵn) hoặc bật máy chủ CPM!`);
  }
  const projData = remote.projData;
  const bundle = remote.bundle || {};
  const tasks = Array.isArray(projData.tasks) ? projData.tasks : [];

  // 2. Nạp dữ liệu thực tế từ Alliance
  const actualTasks = A.loadTasks(projectId);
  const actualMats = q.all('SELECT * FROM materials WHERE project_id=?', projectId);
  const actualSubs = q.all("SELECT * FROM rfis WHERE project_id=? AND kind IN ('shopdrawing','sample','mockup','submittal')", projectId);

  const actByWbs = new Map();
  const actByName = new Map();
  for (const t of actualTasks) {
    if (t.wbs) actByWbs.set(normCode(t.wbs), t);
    actByName.set(norm(t.name), t);
  }

  // 3. Cập nhật % thực tế lên các công tác lá CPM + tính độ trượt (shiftDays) theo quan hệ preds
  const idToIdx = new Map();
  tasks.forEach((t, i) => { if (t.id) idToIdx.set(t.id, i); });

  const oldStart = new Map();
  const newStart = new Map();
  const newFinish = new Map();
  const shiftMap = new Map(); // taskId -> shiftDays
  let updatedTasks = 0;

  // Lưu baseline gốc nếu CPM chưa có baseline
  if (!projData.baseline || !Object.keys(projData.baseline).length) {
    projData.baseline = {};
    for (const t of tasks) {
      if (!t._sum && t.id && t._s != null && t._f != null) {
        projData.baseline[t.id] = { s: t._s, f: t._f, d: t.dur || 0 };
      }
    }
  }

  for (const t of tasks) {
    if (t._sum) continue;
    const s0 = t._s != null ? +t._s : todayN;
    const f0 = t._f != null ? +t._f : s0 + Math.max(0, (+t.dur || 1) - 1);
    oldStart.set(t.id, s0);

    const act = actByWbs.get(normCode(t._wbs)) || actByName.get(norm(t.name));
    if (act) {
      const nextPct = Math.round(Math.max(0, Math.min(1, act.pct || 0)) * 100);
      if (+t.pct !== nextPct) {
        t.pct = nextPct;
        updatedTasks++;
      }
    }

    // Tính ngày bắt đầu / kết thúc dự báo theo tiến độ thực tế + quan hệ preds
    let sNew = s0;
    const preds = Array.isArray(t.preds) ? t.preds : [];
    for (const pr of preds) {
      const ps = newStart.get(pr.id);
      const pf = newFinish.get(pr.id);
      if (ps == null || pf == null) continue;
      const lag = +pr.lag || 0;
      const typ = pr.type || 'FS';
      if (typ === 'FS') sNew = Math.max(sNew, pf + 1 + lag);
      else if (typ === 'SS') sNew = Math.max(sNew, ps + lag);
      else if (typ === 'FF') sNew = Math.max(sNew, pf + lag - Math.max(0, (+t.dur || 1) - 1));
    }

    const dur = Math.max(0, +t.dur || 0);
    const pct = Math.max(0, Math.min(100, +t.pct || 0));
    let fNew = sNew + Math.max(0, dur - 1);
    if (pct < 100 && todayN > sNew) {
      const remDur = Math.max(1, Math.ceil(Math.max(1, dur) * (1 - pct / 100)));
      fNew = Math.max(fNew, todayN + remDur - 1);
    }

    newStart.set(t.id, sNew);
    newFinish.set(t.id, fNew);
    const shift = sNew - s0;
    shiftMap.set(t.id, shift);

    if (autoAdjust && shift > 0 && pct === 0) {
      // Dời ràng buộc SNET nhẹ cho công tác chưa bắt đầu bị ảnh hưởng để lịch dự báo đồng bộ ngay
      t.snet = epochDayToDate(sNew);
      t._s = sNew;
      t._f = fNew;
    }
  }

  projData.reportDate = today;
  // Ghi đè project vào CPM Pro (tích hợp sẵn hoặc HTTP)
  if (builtin) {
    cpmStore.upsertProject(projData, user?.full_name || 'Alliance QLDA');
  } else {
    await fetchJson(`${cpmUrl}/api/projects/${encodeURIComponent(link.cpm_project_id)}`, {
      method: 'PUT',
      body: JSON.stringify({ data: projData }),
    });
  }

  // 4. Tự động điều chỉnh Kế hoạch Mua hàng (procurement_orders) & cập nhật KL giao thực tế
  const matByCode = new Map();
  const matByName = new Map();
  for (const m of actualMats) {
    if (m.boq) matByCode.set(normCode(m.boq), m);
    if (m.po) matByCode.set(normCode(m.po), m);
    matByName.set(norm(m.name), m);
  }
  const procUpdates = [];
  for (const pm of bundle.procurement || []) {
    let dirty = false;
    const copy = { ...pm };
    const shift = (pm.task_id && shiftMap.get(pm.task_id)) || 0;
    const act =
      (pm.order_no && matByCode.get(normCode(pm.order_no))) ||
      (pm.item_code && matByCode.get(normCode(pm.item_code))) ||
      matByName.get(norm(pm.item_name));

    if (act) {
      if (+act.ordered > (+copy.qty_ordered || 0)) { copy.qty_ordered = +act.ordered; dirty = true; }
      if (+act.delivered !== (+copy.qty_delivered || 0)) {
        copy.qty_delivered = +act.delivered;
        const target = copy.qty_budget || copy.qty_ordered || +act.qty || 0;
        if (target > 0 && +act.delivered >= target) copy.status = copy.kind === 'wo' ? 'shipped' : 'delivered';
        else if (+act.delivered > 0) copy.status = copy.kind === 'wo' ? 'producing' : 'partial';
        dirty = true;
      }
      if (act.fat === 'pass' && copy.qc_status !== 'passed') { copy.qc_status = 'passed'; dirty = true; }
      else if (act.fat === 'fail' && copy.qc_status !== 'failed') { copy.qc_status = 'failed'; dirty = true; }
    }
    if (autoAdjust && shift > 0 && copy.need_date && !['delivered', 'shipped', 'cancelled'].includes(copy.status)) {
      const baseTag = `[KH gốc: ${copy.need_date}]`;
      if (!String(copy.note || '').includes('[KH gốc:')) copy.note = `${copy.note ? copy.note + ' ' : ''}${baseTag}`;
      copy.need_date = shiftDateStr(copy.need_date, shift);
      dirty = true;
    }
    if (dirty) procUpdates.push(copy);
  }
  if (procUpdates.length) {
    if (builtin) {
      cpmStore.bulkUpsertRecords('procurement_orders', link.cpm_project_id, procUpdates, user?.full_name || 'Alliance QLDA');
    } else {
      await fetchJson(`${cpmUrl}/api/projects/${encodeURIComponent(link.cpm_project_id)}/procurement/bulk`, {
        method: 'POST',
        body: JSON.stringify({ items: procUpdates }),
      });
    }
  }

  // 5. Tự động điều chỉnh Kế hoạch Shop drawing / Mẫu (submittals) & cập nhật kết quả duyệt A/B/C
  const subByCode = new Map();
  const subByTitle = new Map();
  for (const s of actualSubs) {
    if (s.code) subByCode.set(normCode(s.code), s);
    subByTitle.set(norm(s.title), s);
  }
  const subUpdates = [];
  for (const ps of bundle.submittals || []) {
    let dirty = false;
    const copy = { ...ps };
    const shift = (ps.task_id && shiftMap.get(ps.task_id)) || 0;
    const act = (ps.code && subByCode.get(normCode(ps.code))) || subByTitle.get(norm(ps.title));

    if (act) {
      if (['A', 'B', 'C'].includes(act.result) && copy.approval_code !== act.result) {
        copy.approval_code = act.result;
        if (act.answered_at) copy.actual_approve = String(act.answered_at).slice(0, 10);
        dirty = true;
      } else if (act.status === 'open' && copy.approval_code === 'NOT_SUBMITTED') {
        copy.approval_code = 'SUBMITTED';
        if (act.created) copy.actual_submit = String(act.created).slice(0, 10);
        dirty = true;
      }
    }
    if (autoAdjust && shift > 0 && !['A', 'B'].includes(copy.approval_code)) {
      if (copy.need_date) {
        if (!String(copy.note || '').includes('[KH gốc:')) copy.note = `${copy.note ? copy.note + ' ' : ''}[KH gốc: ${copy.need_date}]`;
        copy.need_date = shiftDateStr(copy.need_date, shift);
        dirty = true;
      }
      if (copy.plan_approve) {
        copy.plan_approve = shiftDateStr(copy.plan_approve, shift);
        dirty = true;
      }
    }
    if (dirty) subUpdates.push(copy);
  }
  if (subUpdates.length) {
    if (builtin) {
      cpmStore.bulkUpsertRecords('submittals', link.cpm_project_id, subUpdates, user?.full_name || 'Alliance QLDA');
    } else {
      await fetchJson(`${cpmUrl}/api/projects/${encodeURIComponent(link.cpm_project_id)}/submittals/bulk`, {
        method: 'POST',
        body: JSON.stringify({ items: subUpdates }),
      });
    }
  }

  // 6. Tự động điều chỉnh Kế hoạch Thu tiền theo mốc (billing_items) nếu công tác mốc bị trượt
  const billUpdates = [];
  if (autoAdjust) {
    for (const bi of bundle.billing || []) {
      const shift = (bi.task_id && shiftMap.get(bi.task_id)) || 0;
      if (shift > 0 && bi.status === 'planned' && bi.plan_date) {
        const copy = { ...bi };
        if (!String(copy.note || '').includes('[KH gốc:')) copy.note = `${copy.note ? copy.note + ' ' : ''}[KH gốc: ${copy.plan_date}]`;
        copy.plan_date = shiftDateStr(copy.plan_date, shift);
        billUpdates.push(copy);
      }
    }
    if (billUpdates.length) {
      if (builtin) {
        cpmStore.bulkUpsertRecords('billing_items', link.cpm_project_id, billUpdates, user?.full_name || 'Alliance QLDA');
      } else {
        await fetchJson(`${cpmUrl}/api/projects/${encodeURIComponent(link.cpm_project_id)}/billing/bulk`, {
          method: 'POST',
          body: JSON.stringify({ items: billUpdates }),
        });
      }
    }
  }

  if (builtin && cloudSync.enabled) {
    await cloudSync.pushDb(cpmStore.DB_PATH, cpmStore.checkpoint, 'db:cpm.db');
  }

  // 7. Lưu lại snapshot mới sau khi CPM Pro đã cập nhật
  const refreshed = await fetchCpmProjectFull(link.cpm_project_id, cpmUrl);
  const newSnap = buildPlanSnapshot(refreshed.projData, refreshed.bundle);
  saveLink(projectId, user, { cpmUrl, cpmProjectId: link.cpm_project_id, plan: newSnap, lastPush: nowVN() });

  const shiftedTasks = [...shiftMap.values()].filter((v) => v > 0).length;
  return {
    ok: true,
    updatedTasks,
    shiftedTasks,
    adjustedProcurement: procUpdates.length,
    adjustedSubmittals: subUpdates.length,
    adjustedBilling: billUpdates.length,
    pushedAt: nowVN(),
  };
}

function checkExclusiveCpmLink(projectId, cpmProjectId) {
  if (!cpmProjectId) return null;
  const row = q.get(
    'SELECT l.project_id, p.code, p.name FROM cpm_plan_links l JOIN projects p ON p.id=l.project_id WHERE l.cpm_project_id=? AND l.project_id!=?',
    cpmProjectId,
    projectId
  );
  return row || null;
}

function listAllCpmBindings() {
  return q.all('SELECT l.project_id, l.cpm_project_id, p.code, p.name FROM cpm_plan_links l JOIN projects p ON p.id=l.project_id');
}

async function issueProjectOpenUrl(projectId, user) {
  const link = getLink(projectId);
  if (!link || !link.cpm_project_id) {
    const err = new Error('Dự án này chưa được liên kết với kế hoạch CPM riêng — không thể truy cập CPM của dự án khác');
    err.status = 404;
    throw err;
  }
  const rawUrl = String(link.cpm_url || DEFAULT_CPM_URL).trim();
  if (isInternalCpm(rawUrl)) {
    const issued = cpmStore.createScopeToken(link.cpm_project_id, {
      label: user?.full_name || 'Thành viên dự án',
      readonly: user?.role === 'viewer',
    });
    if (cloudSync.enabled) {
      await cloudSync.pushDb(cpmStore.DB_PATH, cpmStore.checkpoint, 'db:cpm.db');
    }
    return {
      url: `/cpm/?scope=${encodeURIComponent(issued.token)}`,
      locked: true,
      readonly: Boolean(issued.readonly),
      cpm_project_id: issued.project_id,
      cpm_project_code: issued.code || link.cpm_project_code || '',
      cpm_project_name: issued.name || link.cpm_project_name || '',
    };
  }
  const base = rawUrl.replace(/\/+$/, '');
  const issued = await fetchJson(`${base}/api/scope-tokens`, {
    method: 'POST',
    body: JSON.stringify({
      projectId: link.cpm_project_id,
      label: user?.full_name || 'Thành viên dự án',
      readonly: user?.role === 'viewer',
    }),
  });
  return {
    url: `${base}/?scope=${encodeURIComponent(issued.token)}`,
    locked: true,
    readonly: Boolean(issued.readonly),
    cpm_project_id: issued.project_id,
    cpm_project_code: issued.code || link.cpm_project_code || '',
    cpm_project_name: issued.name || link.cpm_project_name || '',
  };
}

async function getAdminOpenUrl(cpmUrl = DEFAULT_CPM_URL) {
  if (isInternalCpm(cpmUrl)) {
    const key = cpmStore.getOrCreateAdminKey();
    if (cloudSync.enabled) {
      await cloudSync.pushDb(cpmStore.DB_PATH, cpmStore.checkpoint, 'db:cpm.db');
    }
    return { url: `/cpm/?admin_key=${encodeURIComponent(key)}` };
  }
  const base = String(cpmUrl || DEFAULT_CPM_URL).replace(/\/+$/, '');
  const r = await fetchJson(`${base}/api/admin-key`);
  return { url: `${base}/?admin_key=${encodeURIComponent(r.adminKey)}` };
}

function importBackupIntoBuiltin(projData, bundle = {}, userName = 'Alliance QLDA') {
  if (!projData || !projData.id) return;
  cpmStore.upsertProject(projData, userName);
  if (Array.isArray(bundle.costs) && bundle.costs.length) cpmStore.bulkUpsertRecords('cost_entries', projData.id, bundle.costs, userName);
  if (Array.isArray(bundle.billing) && bundle.billing.length) cpmStore.bulkUpsertRecords('billing_items', projData.id, bundle.billing, userName);
  if (Array.isArray(bundle.variations) && bundle.variations.length) cpmStore.bulkUpsertRecords('variations', projData.id, bundle.variations, userName);
  if (Array.isArray(bundle.procurement) && bundle.procurement.length) cpmStore.bulkUpsertRecords('procurement_orders', projData.id, bundle.procurement, userName);
  if (Array.isArray(bundle.submittals) && bundle.submittals.length) cpmStore.bulkUpsertRecords('submittals', projData.id, bundle.submittals, userName);
  if (Array.isArray(bundle.erp_boq) && bundle.erp_boq.length) cpmStore.bulkUpsertRecords('erp_boq_items', projData.id, bundle.erp_boq, userName);
}

module.exports = {
  DEFAULT_CPM_URL,
  isInternalCpm,
  listRemoteCpmProjects,
  fetchCpmProjectFull,
  buildPlanSnapshot,
  getLink,
  saveLink,
  checkExclusiveCpmLink,
  listAllCpmBindings,
  issueProjectOpenUrl,
  getAdminOpenUrl,
  importBackupIntoBuiltin,
  applyPlanToAlliance,
  reconcilePlanVsActual,
  pushActualsToCpm,
};
