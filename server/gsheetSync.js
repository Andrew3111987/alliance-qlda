// Liên kết & tự động đồng bộ số liệu từ Google Sheets vào dự án
const { q } = require('./db');
const IMP = require('./importer');
const TRK = require('./trackers');
const AI = require('./aiImport');

function ensureTable() {
  q.run(`
    CREATE TABLE IF NOT EXISTS gsheet_links (
      id INTEGER PRIMARY KEY,
      project_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      sheet_id TEXT NOT NULL,
      mode TEXT DEFAULT 'auto',
      note TEXT,
      last_sync TEXT,
      last_status TEXT,
      created_by INTEGER,
      created TEXT DEFAULT (datetime('now','+7 hours'))
    )
  `);
}

function extractSheetId(url) {
  const s = String(url || '').trim();
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(s)) return s;
  return null;
}

function listLinks(projectId) {
  ensureTable();
  return q.all('SELECT * FROM gsheet_links WHERE project_id=? ORDER BY id DESC', projectId);
}

function addLink(projectId, user, body) {
  ensureTable();
  const sheetId = extractSheetId(body.url);
  if (!sheetId) {
    throw new Error('Link Google Sheet không hợp lệ. Hãy copy link dạng https://docs.google.com/spreadsheets/d/...');
  }
  const name = String(body.name || 'Google Sheet số liệu').trim();
  const mode = ['auto', 'tracker', 'template', 'ai'].includes(body.mode) ? body.mode : 'auto';
  const r = q.run(
    'INSERT INTO gsheet_links(project_id, name, url, sheet_id, mode, note, created_by) VALUES (?,?,?,?,?,?,?)',
    projectId,
    name,
    String(body.url).trim(),
    sheetId,
    mode,
    String(body.note || '').trim(),
    user.id
  );
  return q.get('SELECT * FROM gsheet_links WHERE id=?', r.lastInsertRowid);
}

function deleteLink(projectId, id) {
  ensureTable();
  q.run('DELETE FROM gsheet_links WHERE id=? AND project_id=?', +id, projectId);
  return { ok: true };
}

async function fetchSheetBuffer(sheetId) {
  const exportUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/export?format=xlsx`;
  const resp = await fetch(exportUrl, {
    redirect: 'follow',
    headers: { 'user-agent': 'Alliance-QLDA-Sync/1.0' },
  });
  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      throw new Error(
        'Google Sheet chưa mở quyền xem! Hãy bấm Chia sẻ (Share) trên Google Sheet → chọn "Bất kỳ ai có đường liên kết (Người xem)" rồi thử lại.'
      );
    }
    throw new Error(`Không tải được Google Sheet (HTTP ${resp.status}). Kiểm tra lại link hoặc quyền chia sẻ.`);
  }
  const ct = (resp.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) {
    throw new Error(
      'Google Sheet đang yêu cầu đăng nhập Google! Hãy bấm Chia sẻ (Share) → Quyền truy cập chung: "Bất kỳ ai có đường liên kết" (Người xem) rồi đồng bộ lại.'
    );
  }
  const arr = await resp.arrayBuffer();
  return Buffer.from(arr);
}

async function syncOneLink(projectId, user, link, dry = false) {
  ensureTable();
  const buf = await fetchSheetBuffer(link.sheet_id);
  const fakeName = `${link.name}.xlsx`;
  const mode = link.mode || 'auto';
  let engine = '';
  let summary = '';
  let details = null;

  // Tầng 1: Bộ Tracker Alliance (04 Procurement, 05 Production, 07 VO, 08 IPC, SD/MA)
  if (mode === 'auto' || mode === 'tracker') {
    try {
      const wb = TRK.readFile(buf);
      const found = TRK.detect(wb, fakeName);
      if (found.length) {
        const sheets = TRK.apply(projectId, user, found, dry);
        engine = 'tracker';
        const ins = sheets.reduce((a, s) => a + (s.insert || 0), 0);
        const upd = sheets.reduce((a, s) => a + (s.update || 0), 0);
        summary = `Nhận diện Bộ Tracker Alliance (${sheets.map((s) => s.kind || s.name).join(', ')}): +${ins} mới, ~${upd} cập nhật`;
        details = { sheets };
      }
    } catch (e) {
      if (mode === 'tracker') throw e;
    }
  }

  // Tầng 2: Mẫu Excel nhiều sheet của App
  if (!engine && (mode === 'auto' || mode === 'template')) {
    try {
      const impRes = IMP.importWorkbook(projectId, user, buf, dry);
      const validSheets = (impRes.sheets || []).filter((s) => s.rows > 0);
      const errs = (impRes.sheets || []).reduce((a, s) => a + (s.errors || []).filter((e) => e.row > 0).length, 0);
      if (validSheets.length > 0 && errs === 0) {
        engine = 'template';
        const ins = validSheets.reduce((a, s) => a + (s.insert || 0), 0);
        const upd = validSheets.reduce((a, s) => a + (s.update || 0), 0);
        summary = `Nhận diện Mẫu nhiều sheet (${validSheets.map((s) => s.name).join(', ')}): +${ins} mới, ~${upd} cập nhật`;
        details = impRes;
      } else if (mode === 'template') {
        engine = 'template';
        summary = `Có ${errs} lỗi dữ liệu trong các sheet`;
        details = impRes;
      }
    } catch (e) {
      if (mode === 'template') throw e;
    }
  }

  // Tầng 3: AI Phân tích & Tính toán tự động (cho Google Sheet cấu trúc tự do)
  if (!engine) {
    const aiPreview = await AI.analyzeWithAi(
      projectId,
      [{ originalname: fakeName, mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: buf }],
      '',
      link.note || `Đồng bộ số liệu từ Google Sheet "${link.name}"`
    );
    engine = aiPreview.mode === 'claude' ? 'ai_claude' : aiPreview.mode === 'gemini' ? 'ai_gemini' : 'ai_local';
    if (!dry) {
      const applied = AI.applyAiData(projectId, user, aiPreview);
      const ins = Object.values(applied.stats).reduce((a, s) => a + s.insert, 0);
      const upd = Object.values(applied.stats).reduce((a, s) => a + s.update, 0);
      summary = `${aiPreview.summary} (+${ins} mới, ~${upd} cập nhật)`;
      details = { ai: aiPreview, stats: applied.stats };
    } else {
      summary = aiPreview.summary;
      details = { ai: aiPreview };
    }
  }

  const nowStr = new Date(Date.now() + 7 * 3600000).toISOString().replace('T', ' ').slice(0, 19);
  if (!dry) {
    q.run('UPDATE gsheet_links SET last_sync=?, last_status=? WHERE id=?', nowStr, summary, link.id);
  }

  return {
    id: link.id,
    name: link.name,
    engine,
    dry,
    summary,
    last_sync: nowStr,
    details,
  };
}

module.exports = {
  listLinks,
  addLink,
  deleteLink,
  syncOneLink,
};
