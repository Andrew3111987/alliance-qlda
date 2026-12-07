// Express router cho Tiến độ CPM Pro tích hợp trực tiếp tại /cpm (chạy cả Local & Vercel Free + Neon)
const express = require('express');
const fs = require('fs');
const path = require('path');
const store = require('./cpmStore');
const cloudSync = require('./cloudSync');

const router = express.Router();
const CPM_PUBLIC_DIR = path.join(__dirname, '..', 'public', 'cpm');
const CPM_INDEX_FILE = fs.existsSync(path.join(CPM_PUBLIC_DIR, 'index.html'))
  ? path.join(CPM_PUBLIC_DIR, 'index.html')
  : path.join(__dirname, 'cpmIndex.html');

const MODULE_TABLE = {
  costs: 'cost_entries',
  billing: 'billing_items',
  variations: 'variations',
  procurement: 'procurement_orders',
  submittals: 'submittals',
  erp_boq: 'erp_boq_items',
};

const sseClients = new Map();
let clientSeq = 1;

function broadcast(event, payload, excludeClientId = null) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [cid, client] of sseClients.entries()) {
    if (excludeClientId && cid === excludeClientId) continue;
    if (client.scopedProjectId && payload && payload.projectId && payload.projectId !== client.scopedProjectId) continue;
    if (client.scopedProjectId && event === 'presence') continue;
    try { client.res.write(msg); } catch { sseClients.delete(cid); }
  }
}

function parseCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return '';
}

function getScope(req) {
  const tok = req.query.scope || req.headers['x-cpm-scope'] || parseCookie(req, 'cpm_scope') || '';
  if (!tok) return { tok: '', scope: null };
  return { tok, scope: store.resolveScopeToken(tok) };
}

// Đồng bộ cpm.db với Neon PostgreSQL trên Vercel
router.use(async (req, res, next) => {
  if (!cloudSync.enabled) return next();
  const isEntry = req.path === '/' || req.path === '/index.html' || req.path.startsWith('/api');
  if (!isEntry) return next();
  try {
    await cloudSync.pullDbIfNewer(store.DB_PATH, store.closeDb, store.openDb, null, 'db:cpm.db');
  } catch (e) {
    console.error('CPM cloud pull err:', e);
    return res.status(500).json({ error: 'Lỗi đồng bộ CPM Cloud: ' + e.message });
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode >= 400) return origJson(body);
      (async () => {
        try { await cloudSync.pushDb(store.DB_PATH, store.checkpoint, 'db:cpm.db'); }
        catch (err) { console.error('CPM cloud push err:', err); }
        origJson(body);
      })();
      return res;
    };
  }
  next();
});

// HTML entry: /cpm, /cpm/, /cpm/index.html — kiểm tra ?scope= hoặc ?admin_key=
router.get(['/', '/index.html'], (req, res) => {
  if (req.query.admin_key && req.query.admin_key === store.getOrCreateAdminKey()) {
    res.setHeader('Set-Cookie', 'cpm_scope=; HttpOnly; Path=/cpm; Max-Age=0; SameSite=Lax');
    return res.redirect('/cpm/');
  }
  if (req.query.scope) {
    const sc = store.resolveScopeToken(req.query.scope);
    if (!sc) {
      return res.status(403).send('<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;padding:40px;text-align:center"><h2>🔒 Đường link CPM dự án không hợp lệ hoặc đã hết hạn</h2><p>Vui lòng mở lại từ trang <b>Quản lý Dự án Alliance</b> của đúng dự án bạn được phân quyền.</p></body>');
    }
    res.setHeader('Set-Cookie', `cpm_scope=${encodeURIComponent(req.query.scope)}; HttpOnly; Path=/cpm; Max-Age=${30 * 86400}; SameSite=Lax`);
  }
  return res.sendFile(CPM_INDEX_FILE);
});

// Bảo vệ API: kiểm tra scope token nếu có
router.use('/api', (req, res, next) => {
  const { tok, scope } = getScope(req);
  if (tok && !scope) {
    return res.status(401).json({ error: 'Link CPM dự án không hợp lệ hoặc đã hết hạn — vui lòng mở lại từ Quản lý Dự án Alliance' });
  }
  req.cpmScope = scope;
  req.cpmUser = (scope && scope.label) || decodeURIComponent(req.headers['x-cpm-user'] || 'PM');
  req.cpmClient = req.headers['x-cpm-client'] || '';
  next();
});

// SSE (tắt dài hạn trên Vercel serverless)
router.get('/api/events', (req, res) => {
  if (process.env.VERCEL) return res.status(204).end();
  const cid = req.query.client || ('c' + clientSeq++);
  const uname = (req.cpmScope && req.cpmScope.label) || req.query.user || 'LAN User';
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.write(`event: connected\ndata: ${JSON.stringify({ clientId: cid, online: sseClients.size + 1, lockedProjectId: req.cpmScope ? req.cpmScope.project_id : null })}\n\n`);
  sseClients.set(cid, { res, user: uname, scopedProjectId: req.cpmScope ? req.cpmScope.project_id : null, connectedAt: Date.now() });
  if (!req.cpmScope) broadcast('presence', { online: sseClients.size, users: [...sseClients.values()].map((c) => c.user) });
  const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
  req.on('close', () => {
    clearInterval(ping);
    sseClients.delete(cid);
    if (!req.cpmScope) broadcast('presence', { online: sseClients.size, users: [...sseClients.values()].map((c) => c.user) });
  });
});

router.get('/api/health', (req, res) => {
  const scope = req.cpmScope;
  const stats = store.getStats();
  if (scope) stats.projects = 1;
  res.json({
    ok: true,
    cloud: cloudSync.enabled,
    serverless: Boolean(process.env.VERCEL),
    lanIps: [],
    online: scope ? 1 : Math.max(1, sseClients.size),
    users: scope ? [req.cpmUser] : [...sseClients.values()].map((c) => c.user),
    stats,
    activeProjectId: scope ? scope.project_id : store.getMeta('activeProjectId'),
    lockedProjectId: scope ? scope.project_id : null,
    lockedProjectCode: scope ? scope.project_code : null,
    lockedProjectName: scope ? scope.project_name : null,
    readonly: scope ? Boolean(scope.readonly) : false,
  });
});

router.get('/api/backup', (req, res) => {
  if (req.cpmScope) return res.status(403).json({ error: 'Phiên riêng dự án không được sao lưu toàn bộ CSDL' });
  const projects = store.listProjects();
  const bundles = {};
  for (const p of projects) bundles[p.id] = store.getProjectBundle(p.id);
  res.json({ type: 'tiendo-cpm-pro-backup', version: '2.0', exportedAt: new Date().toISOString(), projects: projects.map((p) => p.data), bundles });
});

router.post('/api/restore', express.json({ limit: '50mb' }), (req, res) => {
  if (req.cpmScope) return res.status(403).json({ error: 'Phiên riêng dự án không được khôi phục toàn bộ CSDL' });
  const body = req.body || {};
  const list = Array.isArray(body.projects) ? body.projects : [];
  const bundles = body.bundles || {};
  let count = 0;
  for (const proj of list) {
    if (!proj || !proj.id) continue;
    store.upsertProject(proj, req.cpmUser);
    const b = bundles[proj.id];
    if (b) {
      if (Array.isArray(b.costs)) store.bulkUpsertRecords('cost_entries', proj.id, b.costs, req.cpmUser);
      if (Array.isArray(b.billing)) store.bulkUpsertRecords('billing_items', proj.id, b.billing, req.cpmUser);
      if (Array.isArray(b.variations)) store.bulkUpsertRecords('variations', proj.id, b.variations, req.cpmUser);
      if (Array.isArray(b.procurement)) store.bulkUpsertRecords('procurement_orders', proj.id, b.procurement, req.cpmUser);
      if (Array.isArray(b.submittals)) store.bulkUpsertRecords('submittals', proj.id, b.submittals, req.cpmUser);
      if (Array.isArray(b.erp_boq)) store.bulkUpsertRecords('erp_boq_items', proj.id, b.erp_boq, req.cpmUser);
    }
    count++;
  }
  broadcast('reload', { by: req.cpmUser, scope: 'all' }, req.cpmClient);
  res.json({ ok: true, restored: count });
});

router.get('/api/projects', (req, res) => {
  const scope = req.cpmScope;
  if (scope) {
    const p = store.getProject(scope.project_id);
    const list = p ? [{
      id: p.id, name: p.name, code: p.code, status: p.status, revision: p.revision,
      updated_by: p.updated_by, updated_at: p.updated_at, created_at: p.created_at,
      taskCount: Array.isArray(p.data?.tasks) ? p.data.tasks.length : 0, data: p.data,
    }] : [];
    return res.json({
      projects: list,
      activeProjectId: scope.project_id,
      lockedProjectId: scope.project_id,
      lockedProjectCode: scope.project_code,
      lockedProjectName: scope.project_name,
      readonly: Boolean(scope.readonly),
    });
  }
  const list = store.listProjects();
  const active = store.getMeta('activeProjectId') || (list[0] ? list[0].id : null);
  res.json({ projects: list, activeProjectId: active, lockedProjectId: null });
});

router.post('/api/projects/sync-batch', express.json({ limit: '50mb' }), (req, res) => {
  if (req.cpmScope) return res.status(403).json({ error: 'Phiên riêng dự án không được đồng bộ hàng loạt' });
  const body = req.body || {};
  const projects = body.projects || {};
  const saved = [];
  for (const proj of Object.values(projects)) {
    if (!proj || !proj.id) continue;
    const existing = store.getProject(proj.id);
    if (!existing || (proj.updatedAt || 0) > (existing.updated_at || 0)) {
      saved.push(store.upsertProject(proj, req.cpmUser));
    }
  }
  if (body.active) store.setMeta('activeProjectId', body.active);
  broadcast('reload', { by: req.cpmUser, scope: 'projects' }, req.cpmClient);
  res.json({ ok: true, savedCount: saved.length });
});

// Middleware kiểm tra quyền truy cập từng projectId
router.use('/api/projects/:id', (req, res, next) => {
  const pid = req.params.id;
  if (req.cpmScope) {
    if (pid !== req.cpmScope.project_id) {
      return res.status(403).json({ error: 'Phiên CPM này chỉ được phép truy cập dự án được cấp — không được vào dự án khác' });
    }
    if (req.cpmScope.readonly && req.method !== 'GET') {
      return res.status(403).json({ error: 'Phiên CPM này ở chế độ Chỉ xem — không được chỉnh sửa' });
    }
  }
  next();
});

router.get('/api/projects/:id', (req, res) => {
  const p = store.getProject(req.params.id);
  if (!p) return res.status(404).json({ error: 'Không tìm thấy dự án' });
  res.json(p);
});

router.put('/api/projects/:id', express.json({ limit: '50mb' }), (req, res) => {
  try {
    const body = req.body || {};
    const proj = body.data || body;
    proj.id = req.params.id;
    const expectedRev = body.expectedRevision !== undefined ? body.expectedRevision : null;
    const r = store.upsertProject(proj, req.cpmUser, expectedRev);
    if (body.setActive && !req.cpmScope) store.setMeta('activeProjectId', req.params.id);
    broadcast('project-updated', { projectId: req.params.id, revision: r.revision, by: req.cpmUser, updated_at: r.updated_at }, req.cpmClient);
    res.json({ ok: true, ...r });
  } catch (e) {
    res.status(e.code === 'CONFLICT' ? 409 : 400).json({ error: e.message, code: e.code, serverRevision: e.serverRevision });
  }
});

router.delete('/api/projects/:id', (req, res) => {
  if (req.cpmScope) return res.status(403).json({ error: 'Không được xoá dự án trong phiên chia sẻ riêng' });
  store.deleteProject(req.params.id, req.cpmUser);
  broadcast('project-deleted', { projectId: req.params.id, by: req.cpmUser }, req.cpmClient);
  res.json({ ok: true });
});

router.get('/api/projects/:id/bundle', (req, res) => res.json(store.getProjectBundle(req.params.id)));
router.get('/api/projects/:id/audit', (req, res) => res.json({ logs: store.listAudit(req.params.id, Number(req.query.limit || 100)) }));

for (const [mod, table] of Object.entries(MODULE_TABLE)) {
  router.get(`/api/projects/:id/${mod}`, (req, res) => res.json({ items: store.listRecords(table, req.params.id, req.query.kind || null) }));
  router.post(`/api/projects/:id/${mod}`, express.json({ limit: '20mb' }), (req, res) => {
    const item = store.upsertRecord(table, req.params.id, req.body || {}, req.cpmUser);
    broadcast('module-updated', { projectId: req.params.id, module: mod, action: 'upsert', id: item.id, by: req.cpmUser }, req.cpmClient);
    res.json({ ok: true, item });
  });
  router.post(`/api/projects/:id/${mod}/bulk`, express.json({ limit: '30mb' }), (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const saved = store.bulkUpsertRecords(table, req.params.id, items, req.cpmUser);
    broadcast('module-updated', { projectId: req.params.id, module: mod, action: 'bulk', count: saved.length, by: req.cpmUser }, req.cpmClient);
    res.json({ ok: true, items: saved });
  });
  router.put(`/api/projects/:id/${mod}/:itemId`, express.json({ limit: '20mb' }), (req, res) => {
    const body = { ...(req.body || {}), id: req.params.itemId };
    const item = store.upsertRecord(table, req.params.id, body, req.cpmUser);
    broadcast('module-updated', { projectId: req.params.id, module: mod, action: 'upsert', id: item.id, by: req.cpmUser }, req.cpmClient);
    res.json({ ok: true, item });
  });
  router.delete(`/api/projects/:id/${mod}/:itemId`, (req, res) => {
    store.deleteRecord(table, req.params.id, req.params.itemId, req.cpmUser);
    broadcast('module-updated', { projectId: req.params.id, module: mod, action: 'delete', id: req.params.itemId, by: req.cpmUser }, req.cpmClient);
    res.json({ ok: true, deleted: req.params.itemId });
  });
}

// Tệp tĩnh CSS / JS / Vendor của CPM Pro (cho chế độ chạy local Node)
router.use(express.static(CPM_PUBLIC_DIR, { index: false }));

module.exports = router;
