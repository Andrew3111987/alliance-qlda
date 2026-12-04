// Lớp dữ liệu SQLite (node:sqlite, có sẵn từ Node 22.13+)
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'congtruong.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, pass TEXT NOT NULL,
  full_name TEXT NOT NULL, party TEXT NOT NULL DEFAULT 'contractor', -- contractor|sub|pmcs|owner
  role TEXT NOT NULL DEFAULT 'engineer', -- admin|manager|engineer|viewer
  trade TEXT, phone TEXT, email TEXT, active INTEGER NOT NULL DEFAULT 1,
  failed INTEGER NOT NULL DEFAULT 0, locked_until TEXT, created TEXT DEFAULT (datetime('now','+7 hours')));
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY, code TEXT, name TEXT NOT NULL, client TEXT, location TEXT,
  start TEXT NOT NULL, finish TEXT NOT NULL, cutoff TEXT DEFAULT '20:30', blocks TEXT, levels TEXT);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, wbs TEXT, name TEXT NOT NULL, trade TEXT,
  block TEXT, level TEXT, unit TEXT, qty REAL DEFAULT 0, start TEXT, finish TEXT,
  pred TEXT, weight REAL DEFAULT 1, sort INTEGER DEFAULT 0, engineer_id INTEGER);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, task_id INTEGER NOT NULL, date TEXT NOT NULL,
  qty REAL DEFAULT 0, man_day INTEGER DEFAULT 0, man_night INTEGER DEFAULT 0, issue TEXT,
  user_id INTEGER, client_uuid TEXT UNIQUE, created TEXT DEFAULT (datetime('now','+7 hours')), updated TEXT);
CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY, project_id INTEGER, ref_type TEXT, ref_id INTEGER, tag TEXT,
  path TEXT NOT NULL, name TEXT, created_by INTEGER, created TEXT DEFAULT (datetime('now','+7 hours')));
CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, block TEXT, level TEXT, name TEXT,
  rev TEXT DEFAULT 'R0', path TEXT NOT NULL, prev_id INTEGER, created TEXT DEFAULT (datetime('now','+7 hours')));
CREATE TABLE IF NOT EXISTS defects (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, plan_id INTEGER, x REAL, y REAL, code TEXT,
  title TEXT NOT NULL, descr TEXT, cat TEXT DEFAULT 'B', scope TEXT DEFAULT 'internal', trade TEXT,
  location TEXT, status TEXT DEFAULT 'open', raised_party TEXT, assignee_id INTEGER, due TEXT,
  fix_note TEXT, created_by INTEGER, created TEXT DEFAULT (datetime('now','+7 hours')), closed TEXT);
CREATE TABLE IF NOT EXISTS defect_log (
  id INTEGER PRIMARY KEY, defect_id INTEGER NOT NULL, action TEXT, note TEXT, user_id INTEGER,
  at TEXT DEFAULT (datetime('now','+7 hours')));
CREATE TABLE IF NOT EXISTS itps (
  id INTEGER PRIMARY KEY, project_id INTEGER, code TEXT, trade TEXT, name TEXT, items TEXT);
CREATE TABLE IF NOT EXISTS records (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, type TEXT NOT NULL, code TEXT, title TEXT,
  itp_id INTEGER, task_id INTEGER, plan_id INTEGER, location TEXT, checklist TEXT, conclusion TEXT,
  note TEXT, status TEXT DEFAULT 'signing', created_by INTEGER, created TEXT DEFAULT (datetime('now','+7 hours')));
CREATE TABLE IF NOT EXISTS record_signers (
  id INTEGER PRIMARY KEY, record_id INTEGER NOT NULL, party TEXT NOT NULL, label TEXT,
  user_id INTEGER, signed_at TEXT, sig TEXT, verify TEXT, decision TEXT);
CREATE TABLE IF NOT EXISTS rfis (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, kind TEXT DEFAULT 'rfi', code TEXT, title TEXT,
  descr TEXT, to_party TEXT DEFAULT 'pmcs', due TEXT, status TEXT DEFAULT 'open', rev INTEGER DEFAULT 0,
  result TEXT, response TEXT, created_by INTEGER, created TEXT DEFAULT (datetime('now','+7 hours')),
  answered_by INTEGER, answered_at TEXT);
CREATE TABLE IF NOT EXISTS materials (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, boq TEXT, name TEXT NOT NULL, unit TEXT,
  qty REAL DEFAULT 0, supplier TEXT, po TEXT, submittal TEXT DEFAULT 'pending', need_date TEXT,
  ordered REAL DEFAULT 0, delivered REAL DEFAULT 0, installed REAL DEFAULT 0, note TEXT);
CREATE TABLE IF NOT EXISTS deliveries (
  id INTEGER PRIMARY KEY, material_id INTEGER NOT NULL, date TEXT, qty REAL, kind TEXT DEFAULT 'delivered',
  note TEXT, user_id INTEGER, created TEXT DEFAULT (datetime('now','+7 hours')));
CREATE TABLE IF NOT EXISTS commitments (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, task_id INTEGER NOT NULL, week TEXT NOT NULL,
  qty REAL DEFAULT 0, reason TEXT, UNIQUE(task_id, week));
CREATE TABLE IF NOT EXISTS constraints_ (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, task_id INTEGER, title TEXT NOT NULL,
  kind TEXT, owner TEXT, due TEXT, status TEXT DEFAULT 'open', created TEXT DEFAULT (datetime('now','+7 hours')));
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT, detail TEXT, at TEXT DEFAULT (datetime('now','+7 hours')));
CREATE INDEX IF NOT EXISTS ix_rep ON reports(project_id, date);
CREATE INDEX IF NOT EXISTS ix_rep_task ON reports(task_id);
CREATE INDEX IF NOT EXISTS ix_def ON defects(project_id, status);
CREATE TABLE IF NOT EXISTS manpower (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, date TEXT NOT NULL, team TEXT NOT NULL, trade TEXT,
  party TEXT DEFAULT 'contractor', workers INTEGER DEFAULT 0, night INTEGER DEFAULT 0, ot_workers INTEGER DEFAULT 0,
  ot_hours REAL DEFAULT 0, note TEXT, user_id INTEGER, created TEXT DEFAULT (datetime('now','+7 hours')));
CREATE INDEX IF NOT EXISTS ix_mp ON manpower(project_id, date);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, no INTEGER, period_to TEXT, claimed REAL DEFAULT 0,
  approved REAL, paid REAL DEFAULT 0, status TEXT DEFAULT 'draft', submit_date TEXT, approve_date TEXT, paid_date TEXT,
  note TEXT, created_by INTEGER, created TEXT DEFAULT (datetime('now','+7 hours')));
`);

// Bổ sung cột cho quy trình Alliance (chạy được trên CSDL cũ)
function addCol(t, c, def) { if (!db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); }
addCol('users', 'position', 'TEXT');
addCol('projects', 'contract_value', 'REAL DEFAULT 0');
addCol('projects', 'package', 'TEXT');
addCol('tasks', 'unit_price', 'REAL DEFAULT 0');
addCol('tasks', 'phase', "TEXT DEFAULT 'mass'");
addCol('rfis', 'area', 'TEXT');
addCol('rfis', 'boq', 'TEXT');
addCol('rfis', 'trade', 'TEXT');
addCol('rfis', 'plan_date', 'TEXT');
addCol('materials', 'type', "TEXT DEFAULT 'purchase'");
addCol('materials', 'produced', 'REAL DEFAULT 0');
addCol('materials', 'fat', 'TEXT');
addCol('materials', 'fat_date', 'TEXT');
addCol('materials', 'order_date', 'TEXT');
addCol('materials', 'sub_ref', 'TEXT');
addCol('materials', 'trade', 'TEXT');
// 05 Production Tracking: số lượng ở từng khâu (Có vật tư 0% · Tạo phôi 60% · Hoàn thiện 95% · Đóng gói 100%), khu vực, đợt giao
for (const c of ['st_mat', 'st_blank', 'st_finish', 'st_pack']) addCol('materials', c, 'REAL DEFAULT 0');
for (const c of ['area', 'issue', 'drawing_date', 'prod_order_date', 'batches']) addCol('materials', c, 'TEXT');
// 04 Procurement Tracking: mã phiếu yêu cầu/báo giá, mã HĐ NCC/TP, VT/NC/Trọn gói, 8 bước mua hàng, việc đang diễn ra
for (const c of ['req_no', 'contract_no', 'scope', 'steps', 'status_note', 'category']) addCol('materials', c, 'TEXT');
// 08 IPC Register: dòng tiền vào
for (const c of ['label', 'plan_pay_date', 'plan_submit_date', 'plan_assess_date', 'plan_invoice_date']) addCol('payments', c, 'TEXT');
for (const c of ['value_novat', 'advance_recovery', 'retention', 'plan_receive']) addCol('payments', c, 'REAL');
// Thông tin hợp đồng / dự án theo GEN + IPC
for (const c of ['contract_vat', 'advance_pct', 'retention_pct', 'retention_limit_pct', 'budget', 'pay_days']) addCol('projects', c, 'REAL');
addCol('projects', 'sow', 'TEXT');
addCol('tasks', 'category', 'TEXT'); // Fit-out / Built-in Fur / Loose Fur / MEP / Prelim
db.exec(`
CREATE TABLE IF NOT EXISTS vos (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, pmi TEXT, descr TEXT NOT NULL, si TEXT, status TEXT DEFAULT 'N',
  type TEXT DEFAULT 'V', category TEXT, rough REAL, submit_date TEXT, submitted REAL, qs_approved REAL, client_approved REAL,
  vo_ref TEXT, approve_date TEXT, note TEXT, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS crit_tasks (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, task TEXT NOT NULL, category TEXT, descr TEXT, pct REAL DEFAULT 0,
  deadline TEXT, issue TEXT, solution TEXT, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS handover_in (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, area TEXT NOT NULL, masonry INTEGER DEFAULT 0, mep INTEGER DEFAULT 0,
  facade INTEGER DEFAULT 0, date TEXT, issue TEXT, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS perf_reports (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, date TEXT NOT NULL, data TEXT, updated_by INTEGER,
  updated TEXT DEFAULT (datetime('now','+7 hours')), UNIQUE(project_id, date));
`);

const q = {
  all: (sql, ...a) => db.prepare(sql).all(...a),
  get: (sql, ...a) => db.prepare(sql).get(...a),
  run: (sql, ...a) => db.prepare(sql).run(...a),
};
function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
module.exports = { db, q, tx, DATA_DIR };
