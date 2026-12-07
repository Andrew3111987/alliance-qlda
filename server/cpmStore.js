// Lớp CSDL SQLite tích hợp sẵn cho Tiến độ CPM Pro (chạy chung trên Local + Vercel/Neon PostgreSQL)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { DATA_DIR } = require('./db');

const USE_CLOUD = Boolean(process.env.DATABASE_URL);
const DB_PATH = process.env.CPM_DB_PATH || path.join(DATA_DIR, 'cpm.db');

let db = null;

function initSchema(conn) {
  conn.exec(
    USE_CLOUD
      ? 'PRAGMA journal_mode = DELETE; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;'
      : 'PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;'
  );

  conn.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT DEFAULT '',
      status TEXT DEFAULT 'active',
      data_json TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT DEFAULT 'System',
      updated_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cost_entries (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, code TEXT DEFAULT '',
      entry_date TEXT DEFAULT '', due_date TEXT DEFAULT '', paid_date TEXT DEFAULT '',
      category TEXT DEFAULT 'material', task_id TEXT DEFAULT '', vendor TEXT DEFAULT '',
      contract_no TEXT DEFAULT '', description TEXT NOT NULL, amount_net REAL DEFAULT 0,
      vat_pct REAL DEFAULT 8, amount_gross REAL DEFAULT 0, retention REAL DEFAULT 0,
      paid_amount REAL DEFAULT 0, status TEXT DEFAULT 'requested', note TEXT DEFAULT '',
      created_by TEXT DEFAULT '', updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cost_proj ON cost_entries(project_id);

    CREATE TABLE IF NOT EXISTS billing_items (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, code TEXT DEFAULT '',
      kind TEXT DEFAULT 'milestone', title TEXT NOT NULL, task_id TEXT DEFAULT '',
      pct_contract REAL DEFAULT 0, plan_date TEXT DEFAULT '', claim_date TEXT DEFAULT '',
      due_date TEXT DEFAULT '', amount_net REAL DEFAULT 0, vat_pct REAL DEFAULT 8,
      amount_gross REAL DEFAULT 0, deduct_adv REAL DEFAULT 0, deduct_ret REAL DEFAULT 0,
      net_receivable REAL DEFAULT 0, invoice_no TEXT DEFAULT '', invoice_date TEXT DEFAULT '',
      received_amount REAL DEFAULT 0, received_date TEXT DEFAULT '', payments_json TEXT DEFAULT '[]',
      status TEXT DEFAULT 'planned', note TEXT DEFAULT '', updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_bill_proj ON billing_items(project_id);

    CREATE TABLE IF NOT EXISTS variations (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, vo_no TEXT NOT NULL, title TEXT NOT NULL,
      task_id TEXT DEFAULT '', basis TEXT DEFAULT '', submit_date TEXT DEFAULT '',
      approve_date TEXT DEFAULT '', submitted_value REAL DEFAULT 0, approved_value REAL DEFAULT 0,
      cost_impact REAL DEFAULT 0, time_impact_days INTEGER DEFAULT 0, status TEXT DEFAULT 'draft',
      note TEXT DEFAULT '', updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_vo_proj ON variations(project_id);

    CREATE TABLE IF NOT EXISTS procurement_orders (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, kind TEXT NOT NULL, order_no TEXT NOT NULL,
      parent_id TEXT DEFAULT '', task_id TEXT DEFAULT '', category TEXT DEFAULT 'builtin',
      area TEXT DEFAULT '', item_code TEXT DEFAULT '', item_name TEXT NOT NULL,
      spec TEXT DEFAULT '', unit TEXT DEFAULT '', qty_budget REAL DEFAULT 0,
      qty_ordered REAL DEFAULT 0, qty_delivered REAL DEFAULT 0, unit_price REAL DEFAULT 0,
      amount_net REAL DEFAULT 0, vat_pct REAL DEFAULT 8, amount_gross REAL DEFAULT 0,
      vendor TEXT DEFAULT '', need_date TEXT DEFAULT '', order_date TEXT DEFAULT '',
      eta_date TEXT DEFAULT '', actual_date TEXT DEFAULT '', payment_terms TEXT DEFAULT '',
      paid_amount REAL DEFAULT 0, status TEXT DEFAULT 'draft', qc_status TEXT DEFAULT 'pending',
      stages_json TEXT DEFAULT '{}', deliveries_json TEXT DEFAULT '[]',
      shop_ref TEXT DEFAULT '', sample_ref TEXT DEFAULT '', note TEXT DEFAULT '',
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_proc_proj ON procurement_orders(project_id, kind);

    CREATE TABLE IF NOT EXISTS submittals (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, kind TEXT NOT NULL, code TEXT NOT NULL,
      title TEXT NOT NULL, discipline TEXT DEFAULT '', area TEXT DEFAULT '', task_id TEXT DEFAULT '',
      spec TEXT DEFAULT '', vendor TEXT DEFAULT '', location TEXT DEFAULT '', revision TEXT DEFAULT '00',
      need_date TEXT DEFAULT '', plan_submit TEXT DEFAULT '', actual_submit TEXT DEFAULT '',
      plan_approve TEXT DEFAULT '', actual_approve TEXT DEFAULT '',
      approval_code TEXT DEFAULT 'NOT_SUBMITTED', revisions_json TEXT DEFAULT '[]',
      note TEXT DEFAULT '', updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sub_proj ON submittals(project_id, kind);

    CREATE TABLE IF NOT EXISTS erp_boq_items (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, parent_code TEXT DEFAULT '',
      group_name TEXT DEFAULT '', parent_desc TEXT DEFAULT '', item_code TEXT DEFAULT '',
      subgroup TEXT DEFAULT '', description TEXT NOT NULL, uom TEXT DEFAULT '',
      qty_boq REAL DEFAULT 0, unit_price REAL DEFAULT 0, amount_boq REAL DEFAULT 0,
      qty_ordered REAL DEFAULT 0, qty_remain REAL DEFAULT 0, qty_actual REAL DEFAULT 0,
      pct_erp REAL DEFAULT 0, need_date TEXT DEFAULT '', drawing_note TEXT DEFAULT '',
      task_id TEXT DEFAULT '', source_type TEXT DEFAULT 'tender', remark TEXT DEFAULT '',
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_erp_proj ON erp_boq_items(project_id, parent_code);

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT DEFAULT '',
      user_name TEXT DEFAULT 'User', action TEXT NOT NULL, entity TEXT NOT NULL,
      summary TEXT DEFAULT '', created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY, value TEXT
    );

    CREATE TABLE IF NOT EXISTS scope_tokens (
      token TEXT PRIMARY KEY, project_id TEXT NOT NULL, label TEXT DEFAULT '',
      readonly INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_scope_proj ON scope_tokens(project_id);
  `);
}

function openDb() {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  db = new DatabaseSync(DB_PATH);
  initSchema(db);
  return db;
}

function closeDb() {
  if (db) {
    try { db.close(); } catch {}
    db = null;
  }
}

function checkpoint() {
  if (!db) return;
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch {}
}

openDb();

const now = () => Date.now();
const genId = (prefix = 'id') => prefix + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

function logAudit(projectId, userName, action, entity, summary) {
  try {
    db.prepare(
      'INSERT INTO audit_log (project_id, user_name, action, entity, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(projectId || '', userName || 'User', action, entity, String(summary || '').slice(0, 300), now());
  } catch {}
}

function listProjects() {
  const rows = db.prepare('SELECT id, name, code, status, revision, updated_by, updated_at, created_at, data_json FROM projects ORDER BY updated_at DESC').all();
  return rows.map((r) => {
    let data = {};
    try { data = JSON.parse(r.data_json); } catch {}
    return {
      id: r.id, name: r.name, code: r.code, status: r.status, revision: r.revision,
      updated_by: r.updated_by, updated_at: r.updated_at, created_at: r.created_at,
      taskCount: Array.isArray(data.tasks) ? data.tasks.length : 0, data,
    };
  });
}

function getProject(id) {
  const r = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  if (!r) return null;
  let data = {};
  try { data = JSON.parse(r.data_json); } catch {}
  return { ...r, data };
}

function upsertProject(projData, userName = 'User', expectedRevision = null) {
  if (!projData || !projData.id) throw new Error('Thiếu mã dự án (id)');
  const id = String(projData.id);
  const name = String(projData.name || 'Dự án mới');
  const code = String((projData.info && projData.info.code) || projData.code || '');
  const status = String((projData.info && projData.info.status) || 'active');
  const ts = now();
  const existing = db.prepare('SELECT revision FROM projects WHERE id = ?').get(id);
  if (existing) {
    if (expectedRevision !== null && Number(expectedRevision) !== Number(existing.revision)) {
      const err = new Error('Dữ liệu dự án đã được người khác cập nhật');
      err.code = 'CONFLICT';
      err.serverRevision = existing.revision;
      throw err;
    }
    const nextRev = existing.revision + 1;
    projData._rev = nextRev;
    projData.updatedAt = ts;
    db.prepare(
      'UPDATE projects SET name=?, code=?, status=?, data_json=?, revision=?, updated_by=?, updated_at=? WHERE id=?'
    ).run(name, code, status, JSON.stringify(projData), nextRev, userName, ts, id);
    return { id, revision: nextRev, updated_at: ts };
  }
  projData._rev = 1;
  projData.updatedAt = ts;
  db.prepare(
    'INSERT INTO projects (id, name, code, status, data_json, revision, updated_by, updated_at, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)'
  ).run(id, name, code, status, JSON.stringify(projData), userName, ts, ts);
  logAudit(id, userName, 'create', 'project', `Tạo dự án ${name}`);
  return { id, revision: 1, updated_at: ts };
}

function deleteProject(id, userName = 'User') {
  db.exec('BEGIN');
  try {
    for (const tbl of ['cost_entries', 'billing_items', 'variations', 'procurement_orders', 'submittals', 'erp_boq_items', 'scope_tokens']) {
      db.prepare(`DELETE FROM ${tbl} WHERE project_id = ?`).run(id);
    }
    db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    logAudit(id, userName, 'delete', 'project', `Xóa dự án ${id}`);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const TABLE_COLS = {
  cost_entries: ['id', 'project_id', 'code', 'entry_date', 'due_date', 'paid_date', 'category', 'task_id', 'vendor', 'contract_no', 'description', 'amount_net', 'vat_pct', 'amount_gross', 'retention', 'paid_amount', 'status', 'note', 'created_by', 'updated_at'],
  billing_items: ['id', 'project_id', 'code', 'kind', 'title', 'task_id', 'pct_contract', 'plan_date', 'claim_date', 'due_date', 'amount_net', 'vat_pct', 'amount_gross', 'deduct_adv', 'deduct_ret', 'net_receivable', 'invoice_no', 'invoice_date', 'received_amount', 'received_date', 'payments_json', 'status', 'note', 'updated_at'],
  variations: ['id', 'project_id', 'vo_no', 'title', 'task_id', 'basis', 'submit_date', 'approve_date', 'submitted_value', 'approved_value', 'cost_impact', 'time_impact_days', 'status', 'note', 'updated_at'],
  procurement_orders: ['id', 'project_id', 'kind', 'order_no', 'parent_id', 'task_id', 'category', 'area', 'item_code', 'item_name', 'spec', 'unit', 'qty_budget', 'qty_ordered', 'qty_delivered', 'unit_price', 'amount_net', 'vat_pct', 'amount_gross', 'vendor', 'need_date', 'order_date', 'eta_date', 'actual_date', 'payment_terms', 'paid_amount', 'status', 'qc_status', 'stages_json', 'deliveries_json', 'shop_ref', 'sample_ref', 'note', 'updated_at'],
  submittals: ['id', 'project_id', 'kind', 'code', 'title', 'discipline', 'area', 'task_id', 'spec', 'vendor', 'location', 'revision', 'need_date', 'plan_submit', 'actual_submit', 'plan_approve', 'actual_approve', 'approval_code', 'revisions_json', 'note', 'updated_at'],
  erp_boq_items: ['id', 'project_id', 'parent_code', 'group_name', 'parent_desc', 'item_code', 'subgroup', 'description', 'uom', 'qty_boq', 'unit_price', 'amount_boq', 'qty_ordered', 'qty_remain', 'qty_actual', 'pct_erp', 'need_date', 'drawing_note', 'task_id', 'source_type', 'remark', 'updated_at'],
};

const JSON_FIELDS = {
  billing_items: { payments: 'payments_json' },
  procurement_orders: { stages: 'stages_json', deliveries: 'deliveries_json' },
  submittals: { revisions: 'revisions_json' },
};

function hydrateRow(table, row) {
  if (!row) return row;
  const out = { ...row };
  const jf = JSON_FIELDS[table];
  if (jf) {
    for (const [prop, col] of Object.entries(jf)) {
      try { out[prop] = JSON.parse(out[col] || (prop === 'stages' ? '{}' : '[]')); }
      catch { out[prop] = prop === 'stages' ? {} : []; }
    }
  }
  return out;
}

function preparePayload(table, projectId, body) {
  const cols = TABLE_COLS[table];
  if (!cols) throw new Error('Invalid table: ' + table);
  const item = { ...body };
  if (!item.id) item.id = genId(table.slice(0, 3));
  item.project_id = projectId;
  item.updated_at = now();
  const jf = JSON_FIELDS[table];
  if (jf) {
    for (const [prop, col] of Object.entries(jf)) {
      if (item[prop] !== undefined) item[col] = typeof item[prop] === 'string' ? item[prop] : JSON.stringify(item[prop]);
      else if (item[col] === undefined) item[col] = prop === 'stages' ? '{}' : '[]';
    }
  }
  const values = cols.map((c) => {
    const v = item[c];
    if (v === undefined || v === null) {
      if (/^(amount_|vat_|paid_|qty_|unit_|pct_|deduct_|net_|retention|submitted_|approved_|cost_impact|time_impact)/.test(c)) return 0;
      return '';
    }
    return v;
  });
  return { cols, values, id: item.id };
}

function listRecords(table, projectId, kind = null) {
  if (!TABLE_COLS[table]) throw new Error('Invalid table');
  const rows = kind
    ? db.prepare(`SELECT * FROM ${table} WHERE project_id = ? AND kind = ? ORDER BY updated_at DESC, id ASC`).all(projectId, kind)
    : db.prepare(`SELECT * FROM ${table} WHERE project_id = ? ORDER BY updated_at DESC, id ASC`).all(projectId);
  return rows.map((r) => hydrateRow(table, r));
}

function upsertRecord(table, projectId, body, userName = 'User') {
  const { cols, values, id } = preparePayload(table, projectId, body);
  const placeholders = cols.map(() => '?').join(', ');
  const updates = cols.filter((c) => c !== 'id').map((c) => `${c}=excluded.${c}`).join(', ');
  db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders}) ON CONFLICT(id) DO UPDATE SET ${updates}`).run(...values);
  const saved = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  logAudit(projectId, userName, 'upsert', table, `${saved.code || saved.order_no || saved.vo_no || saved.id}: ${saved.title || saved.item_name || saved.description || ''}`);
  return hydrateRow(table, saved);
}

function bulkUpsertRecords(table, projectId, items, userName = 'User') {
  const saved = [];
  db.exec('BEGIN');
  try {
    for (const body of items) {
      const { cols, values, id } = preparePayload(table, projectId, body);
      const placeholders = cols.map(() => '?').join(', ');
      const updates = cols.filter((c) => c !== 'id').map((c) => `${c}=excluded.${c}`).join(', ');
      db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders}) ON CONFLICT(id) DO UPDATE SET ${updates}`).run(...values);
      saved.push(hydrateRow(table, db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id)));
    }
    logAudit(projectId, userName, 'bulk', table, `Đồng bộ ${saved.length} bản ghi`);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return saved;
}

function deleteRecord(table, projectId, id, userName = 'User') {
  if (!TABLE_COLS[table]) throw new Error('Invalid table');
  db.prepare(`DELETE FROM ${table} WHERE id = ? AND project_id = ?`).run(id, projectId);
  logAudit(projectId, userName, 'delete', table, `Xóa bản ghi ${id}`);
  return { deleted: id };
}

function getProjectBundle(projectId) {
  return {
    costs: listRecords('cost_entries', projectId),
    billing: listRecords('billing_items', projectId),
    variations: listRecords('variations', projectId),
    procurement: listRecords('procurement_orders', projectId),
    submittals: listRecords('submittals', projectId),
    erp_boq: listRecords('erp_boq_items', projectId),
  };
}

function listAudit(projectId = null, limit = 80) {
  return projectId
    ? db.prepare('SELECT * FROM audit_log WHERE project_id = ? ORDER BY id DESC LIMIT ?').all(projectId, limit)
    : db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit);
}

function getMeta(key) {
  const r = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key);
  return r ? r.value : null;
}

function setMeta(key, value) {
  db.prepare('INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value ?? ''));
}

function getOrCreateAdminKey() {
  let k = getMeta('admin_unlock_key');
  if (!k) {
    k = crypto.randomBytes(24).toString('hex');
    setMeta('admin_unlock_key', k);
  }
  return k;
}

function createScopeToken(projectId, { label = '', readonly = false, ttlMs = 30 * 86400000 } = {}) {
  const proj = db.prepare('SELECT id, code, name FROM projects WHERE id = ?').get(projectId);
  if (!proj) throw new Error('Không tìm thấy dự án CPM để cấp quyền truy cập');
  const tok = crypto.randomBytes(24).toString('hex');
  const ts = now();
  const exp = ts + ttlMs;
  db.prepare('DELETE FROM scope_tokens WHERE expires_at < ?').run(ts);
  db.prepare(
    'INSERT INTO scope_tokens (token, project_id, label, readonly, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(tok, proj.id, String(label || '').slice(0, 80), readonly ? 1 : 0, exp, ts);
  return { token: tok, project_id: proj.id, code: proj.code, name: proj.name, readonly: Boolean(readonly), expires_at: exp };
}

function resolveScopeToken(token) {
  if (!token) return null;
  const row = db.prepare('SELECT * FROM scope_tokens WHERE token = ? AND expires_at > ?').get(String(token).trim(), now());
  if (!row) return null;
  const proj = db.prepare('SELECT id, code, name FROM projects WHERE id = ?').get(row.project_id);
  if (!proj) return null;
  return { ...row, readonly: Boolean(row.readonly), project_code: proj.code, project_name: proj.name };
}

function getStats() {
  const count = (tbl) => Number(db.prepare(`SELECT COUNT(*) AS n FROM ${tbl}`).get().n || 0);
  let dbBytes = 0;
  try { dbBytes = fs.statSync(DB_PATH).size; } catch {}
  return {
    dbPath: DB_PATH,
    dbBytes,
    projects: count('projects'),
    costs: count('cost_entries'),
    billing: count('billing_items'),
    variations: count('variations'),
    procurement: count('procurement_orders'),
    submittals: count('submittals'),
    erpBoq: count('erp_boq_items'),
    auditLogs: count('audit_log'),
  };
}

module.exports = {
  get db() { return db; },
  DB_PATH,
  openDb,
  closeDb,
  checkpoint,
  listProjects,
  getProject,
  upsertProject,
  deleteProject,
  listRecords,
  upsertRecord,
  bulkUpsertRecords,
  deleteRecord,
  getProjectBundle,
  listAudit,
  getMeta,
  setMeta,
  getOrCreateAdminKey,
  createScopeToken,
  resolveScopeToken,
  getStats,
};
