// Lớp đồng bộ dữ liệu SQLite & tệp tải lên vào Neon PostgreSQL (cho Vercel Free lưu vĩnh viễn)
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const DATABASE_URL = process.env.DATABASE_URL || '';
const enabled = Boolean(DATABASE_URL);

let pool = null;
let tableReady = false;
let lastSyncedMs = 0;

function getPool() {
  if (!pool) {
    pool = new Pool({
      connectionString: DATABASE_URL,
      ssl: DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
      max: 3,
      idleTimeoutMillis: 15000,
    });
  }
  return pool;
}

async function ensureTable() {
  if (!enabled || tableReady) return;
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS qlda_blobs (
      key TEXT PRIMARY KEY,
      data BYTEA NOT NULL,
      mime TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  tableReady = true;
}

async function pullDbIfNewer(dbPath, closeDb, reopenDb, seedIfEmpty) {
  if (!enabled) return;
  await ensureTable();
  const p = getPool();

  const meta = await p.query(
    "SELECT EXTRACT(EPOCH FROM updated_at) * 1000 AS ts FROM qlda_blobs WHERE key = 'db:congtruong.db'"
  );

  if (meta.rows.length === 0) {
    // Lần đầu tiên trên Neon: đảm bảo đã seed rồi đẩy bản khởi tạo lên Neon
    seedIfEmpty();
    await pushDb(dbPath, () => {});
    return;
  }

  const remoteMs = Number(meta.rows[0].ts || 0);
  if (remoteMs > lastSyncedMs || !fs.existsSync(dbPath)) {
    const res = await p.query("SELECT data FROM qlda_blobs WHERE key = 'db:congtruong.db'");
    if (res.rows.length > 0 && res.rows[0].data) {
      closeDb();
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
      for (const suf of ['-wal', '-shm', '-journal']) {
        try { fs.unlinkSync(dbPath + suf); } catch {}
      }
      fs.writeFileSync(dbPath, res.rows[0].data);
      reopenDb();
      lastSyncedMs = remoteMs;
    }
  }
}

async function pushDb(dbPath, checkpointFn) {
  if (!enabled) return;
  await ensureTable();
  if (checkpointFn) checkpointFn();
  if (!fs.existsSync(dbPath)) return;
  const buf = fs.readFileSync(dbPath);
  const res = await getPool().query(
    `INSERT INTO qlda_blobs(key, data, mime, updated_at)
     VALUES ('db:congtruong.db', $1, 'application/x-sqlite3', NOW())
     ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
     RETURNING EXTRACT(EPOCH FROM updated_at) * 1000 AS ts`,
    [buf]
  );
  if (res.rows[0]) lastSyncedMs = Number(res.rows[0].ts || Date.now());
}

async function saveUploadFile(filename, localPath, mime) {
  if (!enabled || !filename || !localPath || !fs.existsSync(localPath)) return;
  await ensureTable();
  const buf = fs.readFileSync(localPath);
  await getPool().query(
    `INSERT INTO qlda_blobs(key, data, mime, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, mime = EXCLUDED.mime, updated_at = NOW()`,
    ['upload:' + filename, buf, mime || 'application/octet-stream']
  );
}

async function getUploadFile(filename, uploadDir) {
  const localPath = path.join(uploadDir, path.basename(filename));
  if (fs.existsSync(localPath)) {
    return { path: localPath, buf: fs.readFileSync(localPath), mime: null };
  }
  if (!enabled) return null;
  await ensureTable();
  const res = await getPool().query('SELECT data, mime FROM qlda_blobs WHERE key = $1', [
    'upload:' + path.basename(filename),
  ]);
  if (!res.rows.length) return null;
  fs.mkdirSync(uploadDir, { recursive: true });
  fs.writeFileSync(localPath, res.rows[0].data);
  return { path: localPath, buf: res.rows[0].data, mime: res.rows[0].mime };
}

module.exports = {
  enabled,
  pullDbIfNewer,
  pushDb,
  saveUploadFile,
  getUploadFile,
};
