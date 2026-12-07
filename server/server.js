// Quản lý dự án — máy chủ API + giao diện web
const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { q, tx, DATA_DIR, DB_PATH, openDb, closeDb, checkpoint } = require('./db');
const cpmStore = require('./cpmStore');
const cloudSync = require('./cloudSync');
const A = require('./analysis');

const app = express();
const PORT = +process.env.PORT || 3000;
const UP = path.join(DATA_DIR, 'uploads');
const upload = multer({
  storage: multer.diskStorage({
    destination: UP,
    filename: (_, f, cb) => cb(null, Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex') + path.extname(f.originalname).toLowerCase()),
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_, f, cb) => cb(null, /\.(png|jpe?g|webp|gif|svg|pdf|xml|xlsx|csv)$/i.test(f.originalname)),
});

app.use(express.json({ limit: '5mb' }));

function seedIfEmpty() {
  if (!q.get('SELECT id FROM users LIMIT 1')) {
    console.log('CSDL trống — nạp dữ liệu mẫu…');
    require('./seed')(hash);
  }
}

// Đồng bộ tự động SQLite & tệp tải lên với Neon PostgreSQL (khi chạy trên Vercel với DATABASE_URL)
if (cloudSync.enabled) {
  app.use(async (req, res, next) => {
    if (!req.path.startsWith('/api') && !req.path.startsWith('/uploads')) return next();
    try {
      await cloudSync.pullDbIfNewer(DB_PATH, closeDb, openDb, seedIfEmpty, 'db:congtruong.db');
      if (/^\/api\/(cpm\/|p\/\d+\/cpm\/)/.test(req.path)) {
        await cloudSync.pullDbIfNewer(cpmStore.DB_PATH, cpmStore.closeDb, cpmStore.openDb, null, 'db:cpm.db');
      }
    } catch (e) {
      console.error('Cloud pull error:', e);
      return res.status(500).json({ error: 'Lỗi đồng bộ dữ liệu đám mây: ' + e.message });
    }
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !/\/(ai-import\/analyze|schedule\/preview|schedule\/boq-preview|projects\/parse-contract)$/.test(req.path)) {
      const origJson = res.json.bind(res);
      res.json = (body) => {
        if (res.statusCode >= 400) return origJson(body);
        (async () => {
          try {
            const uploaded = [];
            if (req.file && req.file.filename && req.file.path) uploaded.push(req.file);
            if (Array.isArray(req.files)) {
              for (const f of req.files) if (f && f.filename && f.path) uploaded.push(f);
            }
            for (const f of uploaded) {
              await cloudSync.saveUploadFile(f.filename, f.path, f.mimetype);
            }
            await cloudSync.pushDb(DB_PATH, checkpoint);
          } catch (err) {
            console.error('Cloud push error:', err);
          }
          origJson(body);
        })();
        return res;
      };
    }
    next();
  });
}

// ---------- Bảo mật: mật khẩu scrypt + phiên cookie + link chia sẻ riêng từng dự án ----------
const hash = (pw) => { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + crypto.scryptSync(pw, s, 64).toString('hex'); };
const verify = (pw, h) => {
  if (!h || !String(h).includes(':')) return false;
  const [s, k] = String(h).split(':');
  const a = crypto.scryptSync(pw, s, 64);
  const b = Buffer.from(k, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const cookie = (req, name) => (req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).find((c) => c[0] === name)?.[1];

const makeShareToken = (code) => {
  const slug = String(code || 'duan').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16) || 'duan';
  return `${slug}-${crypto.randomBytes(4).toString('hex')}`;
};
const DEMO_USERNAMES = ['bgd', 'cht', 'ks.tran', 'ks.son', 'ks.da', 'ks.go', 'qaqc', 'qs', 'xuong', 'muahang', 'phongmau', 'thauphu', 'tvgs', 'cdt', 'vanhanh'];

function purgeDemoUsers() {
  const admin = q.get("SELECT id FROM users WHERE role='admin' AND active=1 AND username!='_project_member' ORDER BY id LIMIT 1");
  if (!admin) return 0;
  const ph = DEMO_USERNAMES.map(() => '?').join(',');
  const victims = q.all(`SELECT id FROM users WHERE username IN (${ph}) AND id != ?`, ...DEMO_USERNAMES, admin.id);
  if (!victims.length) return 0;
  tx(() => {
    for (const v of victims) {
      q.run('DELETE FROM sessions WHERE user_id=?', v.id);
      q.run('UPDATE tasks SET engineer_id=NULL WHERE engineer_id=?', v.id);
      q.run('UPDATE reports SET user_id=? WHERE user_id=?', admin.id, v.id);
      q.run('UPDATE files SET created_by=? WHERE created_by=?', admin.id, v.id);
      q.run('UPDATE defects SET assignee_id=NULL WHERE assignee_id=?', v.id);
      q.run('UPDATE defects SET created_by=? WHERE created_by=?', admin.id, v.id);
      q.run('UPDATE defect_log SET user_id=? WHERE user_id=?', admin.id, v.id);
      q.run('UPDATE records SET created_by=? WHERE created_by=?', admin.id, v.id);
      q.run('UPDATE record_signers SET user_id=? WHERE user_id=?', admin.id, v.id);
      q.run('UPDATE rfis SET created_by=? WHERE created_by=?', admin.id, v.id);
      q.run('UPDATE rfis SET answered_by=? WHERE answered_by=?', admin.id, v.id);
      q.run('UPDATE deliveries SET user_id=? WHERE user_id=?', admin.id, v.id);
      q.run('UPDATE manpower SET user_id=? WHERE user_id=?', admin.id, v.id);
      q.run('UPDATE payments SET created_by=? WHERE created_by=?', admin.id, v.id);
      q.run('UPDATE audit SET user_id=? WHERE user_id=?', admin.id, v.id);
      q.run('UPDATE perf_reports SET updated_by=? WHERE updated_by=?', admin.id, v.id);
      q.run('DELETE FROM users WHERE id=?', v.id);
    }
  });
  return victims.length;
}

function ensureShareSetup() {
  let changed = false;
  let guest = q.get("SELECT id FROM users WHERE username='_project_member'");
  if (!guest) {
    const r = q.run(
      "INSERT INTO users(username, pass, full_name, party, role, position, active) VALUES ('_project_member',?,'Thành viên dự án','contractor','manager','Dự án',0)",
      hash(crypto.randomBytes(24).toString('hex'))
    );
    guest = { id: r.lastInsertRowid };
    changed = true;
  }
  const purged = purgeDemoUsers();
  if (purged > 0) changed = true;
  const missing = q.all("SELECT id, code FROM projects WHERE share_token IS NULL OR share_token = ''");
  for (const p of missing) {
    q.run('UPDATE projects SET share_token=?, share_enabled=COALESCE(share_enabled,1), share_role=COALESCE(share_role,?) WHERE id=?', makeShareToken(p.code), 'manager', p.id);
    changed = true;
  }
  if (changed && cloudSync.enabled) {
    cloudSync.pushDb(DB_PATH, checkpoint).catch((e) => console.error('Share setup sync err:', e));
  }
  return guest.id;
}
function projectPublicCols(p) {
  if (!p) return null;
  const { access_pass, ...rest } = p;
  return {
    ...rest,
    has_password: Boolean(access_pass && String(access_pass).includes(':')),
    share_enabled: p.share_enabled === 0 ? 0 : 1,
    share_role: p.share_role || 'manager',
  };
}
const loginFailMap = new Map();

function auth(req, res, next) {
  const tok = cookie(req, 'ct_sess') || (req.headers.authorization || '').replace('Bearer ', '');
  const s = tok && q.get(
    "SELECT s.scoped_project_id, s.guest_name, s.guest_role, u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires > datetime('now') AND (u.active=1 OR s.scoped_project_id IS NOT NULL)",
    tok
  );
  if (!s) return res.status(401).json({ error: 'Chưa đăng nhập' });
  delete s.pass;
  if (s.scoped_project_id) {
    const proj = q.get('SELECT id, code, name, share_enabled, share_role, access_pass FROM projects WHERE id=?', s.scoped_project_id);
    if (!proj || proj.share_enabled === 0 || !proj.access_pass) {
      q.run('DELETE FROM sessions WHERE token=?', tok);
      return res.status(401).json({ error: 'Link chia sẻ dự án đã bị khoá hoặc đổi mật khẩu — vui lòng đăng nhập lại' });
    }
    const role = proj.share_role === 'viewer' ? 'viewer' : (s.guest_role === 'viewer' ? 'viewer' : 'manager');
    req.user = {
      id: s.id,
      username: `link:${proj.code}`,
      full_name: s.guest_name || `Thành viên ${proj.code}`,
      party: 'contractor',
      role,
      position: role === 'viewer' ? 'Chỉ xem dự án' : 'Thành viên dự án',
      scoped_project_id: proj.id,
      scoped_project_code: proj.code,
      scoped_project_name: proj.name,
      is_project_guest: true,
    };
    if (req.params.pid !== undefined && +req.params.pid !== proj.id) {
      return res.status(403).json({ error: 'Phiên đăng nhập này chỉ được phép truy cập dự án được chia sẻ' });
    }
  } else {
    s.is_project_guest = false;
    s.scoped_project_id = null;
    req.user = s;
  }
  next();
}
const can = (...roles) => (req, res, next) => (roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Không đủ quyền' }));
const noGuest = (req, res, next) => (req.user.is_project_guest ? res.status(403).json({ error: 'Chỉ tài khoản Quản trị tổng mới thực hiện được thao tác này' }) : next());
function assertItemProject(req, table, id) {
  if (!req.user?.scoped_project_id) return;
  const row = q.get(`SELECT project_id FROM ${table} WHERE id=?`, +id);
  if (!row || row.project_id !== req.user.scoped_project_id) {
    const err = new Error('Không có quyền truy cập dữ liệu của dự án khác');
    err.status = 403;
    throw err;
  }
}
const isContractor = (u) => u.party === 'contractor';
const log = (u, action, detail) => q.run('INSERT INTO audit(user_id, action, detail) VALUES (?,?,?)', u?.id || null, action, typeof detail === 'string' ? detail : JSON.stringify(detail));
const pid = (req) => +req.params.pid;
const now = () => new Date(Date.now() + 7 * 3600000).toISOString().replace('T', ' ').slice(0, 19);
const wrap = (fn) => (req, res) => { try { const r = fn(req, res); if (r !== undefined && !res.headersSent) res.json(r); } catch (e) { console.error(e); res.status(e.status || 400).json({ error: e.message }); } };

app.post('/api/login', wrap((req, res) => {
  const { username, password } = req.body || {};
  const un = String(username || '').trim().toLowerCase();
  const u = q.get("SELECT * FROM users WHERE username!='_project_member' AND (username=? OR lower(email)=?) AND active=1", un, un);
  if (!u) return res.status(401).json({ error: 'Sai tài khoản hoặc mật khẩu' });
  if (u.locked_until && u.locked_until > now()) return res.status(423).json({ error: 'Tài khoản tạm khoá do nhập sai nhiều lần, thử lại sau 15 phút' });
  if (!verify(String(password || ''), u.pass)) {
    const f = u.failed + 1;
    q.run('UPDATE users SET failed=?, locked_until=? WHERE id=?', f, f >= 5 ? new Date(Date.now() + 7 * 3600000 + 15 * 60000).toISOString().replace('T', ' ').slice(0, 19) : null, u.id);
    return res.status(401).json({ error: 'Sai tài khoản hoặc mật khẩu' });
  }
  q.run('UPDATE users SET failed=0, locked_until=NULL WHERE id=?', u.id);
  const oldTok = cookie(req, 'ct_sess');
  if (oldTok) q.run('DELETE FROM sessions WHERE token=?', oldTok);
  const tok = crypto.randomBytes(32).toString('hex');
  q.run("INSERT INTO sessions(token, user_id, expires, scoped_project_id, guest_name, guest_role) VALUES (?,?,datetime('now','+30 days'),NULL,NULL,NULL)", tok, u.id);
  res.setHeader('Set-Cookie', `ct_sess=${tok}; HttpOnly; Path=/; Max-Age=${30 * 86400}; SameSite=Lax`);
  log(u, 'login', '');
  return { ok: true };
}));

// Thông tin công khai của link chia sẻ dự án (chỉ trả tên/mã dự án & trạng thái khoá, KHÔNG trả dữ liệu)
app.get('/api/share/:token', wrap((req, res) => {
  ensureShareSetup();
  const raw = String(req.params.token || '').trim();
  const p = q.get('SELECT id, code, name, package, client, location, share_token, share_enabled, share_role, access_pass FROM projects WHERE share_token=? OR lower(code)=?', raw, raw.toLowerCase());
  if (!p) return res.status(404).json({ error: 'Đường link dự án không tồn tại hoặc đã bị đổi link mới' });
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    package: p.package || '',
    client: p.client || '',
    location: p.location || '',
    share_token: p.share_token,
    share_enabled: p.share_enabled === 0 ? 0 : 1,
    share_role: p.share_role || 'manager',
    has_password: Boolean(p.access_pass && String(p.access_pass).includes(':')),
  };
}));

// Đăng nhập riêng vào 1 dự án bằng Link chia sẻ (hoặc Mã dự án) + Mật khẩu dự án
app.post('/api/login-project', wrap((req, res) => {
  const guestUid = ensureShareSetup();
  const b = req.body || {};
  let raw = String(b.token || b.code || '').trim();
  // Nếu người dùng dán nguyên đường link dạng https://.../?p=abc-123 thì tự trích token
  const m = raw.match(/[?&]p=([^&#\s]+)/i);
  if (m) raw = decodeURIComponent(m[1]).trim();
  const password = String(b.password || '');
  const fullName = String(b.full_name || '').trim().slice(0, 80);
  if (!raw) return res.status(400).json({ error: 'Vui lòng nhập mã dự án hoặc mở đúng đường link chia sẻ' });
  const p = q.get('SELECT * FROM projects WHERE share_token=? OR lower(code)=?', raw, raw.toLowerCase());
  if (!p) return res.status(404).json({ error: 'Không tìm thấy dự án — kiểm tra lại link chia sẻ hoặc mã dự án' });
  if (p.share_enabled === 0) return res.status(403).json({ error: 'Link chia sẻ dự án này đang tạm khoá bởi Quản trị tổng' });
  if (!p.access_pass) return res.status(403).json({ error: 'Dự án này chưa được đặt mật khẩu truy cập — liên hệ Quản trị tổng' });

  const failKey = `${p.id}:${req.ip || 'x'}`;
  const failRec = loginFailMap.get(failKey);
  if (failRec && failRec.until > Date.now()) {
    return res.status(423).json({ error: 'Nhập sai mật khẩu dự án quá nhiều lần — vui lòng thử lại sau 10 phút' });
  }
  if (!verify(password, p.access_pass)) {
    const cnt = (failRec?.count || 0) + 1;
    loginFailMap.set(failKey, { count: cnt, until: cnt >= 6 ? Date.now() + 10 * 60000 : 0 });
    return res.status(401).json({ error: 'Mật khẩu dự án không đúng' });
  }
  loginFailMap.delete(failKey);

  const oldTok = cookie(req, 'ct_sess');
  if (oldTok) q.run('DELETE FROM sessions WHERE token=?', oldTok);
  const tok = crypto.randomBytes(32).toString('hex');
  const displayName = fullName || `Thành viên ${p.code}`;
  const role = p.share_role === 'viewer' ? 'viewer' : 'manager';
  q.run(
    "INSERT INTO sessions(token, user_id, expires, scoped_project_id, guest_name, guest_role) VALUES (?,?,datetime('now','+30 days'),?,?,?)",
    tok, guestUid, p.id, displayName, role
  );
  res.setHeader('Set-Cookie', `ct_sess=${tok}; HttpOnly; Path=/; Max-Age=${30 * 86400}; SameSite=Lax`);
  log({ id: guestUid }, 'project.login', `${p.code} (${displayName} · ${role})`);
  return { ok: true, project_id: p.id, code: p.code, name: p.name, share_token: p.share_token };
}));

// Thẻ chọn nhanh tài khoản ở trang đăng nhập — chỉ hiện khi bật DEMO_LOGIN=1 (mặc định gọn sạch cho chế độ chia sẻ dự án)
app.get('/api/login-hints', wrap(() => {
  if (process.env.DEMO_LOGIN !== '1' || !q.get("SELECT id FROM projects WHERE code LIKE 'DEMO%'")) return { demo: false, users: [] };
  const p = q.get("SELECT name FROM projects WHERE code LIKE 'DEMO%'");
  return { demo: true, project: p.name, users: q.all("SELECT username, full_name, party, role, position FROM users WHERE active=1 AND username IN ('bgd','andrew','cht','ks.tran','qaqc','qs','xuong','muahang','phongmau','thauphu','tvgs','cdt') ORDER BY id") };
}));
app.post('/api/logout', auth, wrap((req, res) => {
  q.run('DELETE FROM sessions WHERE token=?', cookie(req, 'ct_sess'));
  res.setHeader('Set-Cookie', 'ct_sess=; Path=/; Max-Age=0');
  return { ok: true };
}));
app.get('/api/me', auth, wrap((req) => req.user));
app.post('/api/me/password', auth, noGuest, wrap((req) => {
  const u = q.get('SELECT pass FROM users WHERE id=?', req.user.id);
  if (!verify(req.body.old || '', u.pass)) throw new Error('Mật khẩu cũ không đúng');
  if (String(req.body.new || '').length < 6) throw new Error('Mật khẩu mới tối thiểu 6 ký tự');
  q.run('UPDATE users SET pass=? WHERE id=?', hash(req.body.new), req.user.id);
  return { ok: true };
}));

// File tải lên: chỉ người đã đăng nhập (và nếu là phiên chia sẻ dự án thì chỉ được mở file thuộc đúng dự án đó)
app.get('/uploads/:name', auth, async (req, res) => {
  try {
    if (req.user.scoped_project_id) {
      const f = q.get('SELECT project_id FROM files WHERE path=? AND project_id=?', req.params.name, req.user.scoped_project_id)
        || q.get('SELECT project_id FROM plans WHERE path=? AND project_id=?', req.params.name, req.user.scoped_project_id);
      if (!f) return res.status(403).json({ error: 'Không có quyền xem tệp của dự án khác' });
    }
    const file = await cloudSync.getUploadFile(req.params.name, UP);
    if (!file) return res.status(404).end();
    if (file.mime) res.setHeader('Content-Type', file.mime);
    res.setHeader('Cache-Control', 'private, max-age=604800');
    return res.sendFile(file.path);
  } catch (e) {
    console.error('Upload fetch error:', e);
    return res.status(500).end();
  }
});
function saveFiles(req, ref_type, ref_id, tag) {
  for (const f of req.files || []) q.run('INSERT INTO files(project_id, ref_type, ref_id, tag, path, name, created_by) VALUES (?,?,?,?,?,?,?)', pid(req) || null, ref_type, ref_id, tag || f.fieldname, f.filename, f.originalname, req.user.id);
}
const filesOf = (type, id) => q.all('SELECT id, tag, path, name, created FROM files WHERE ref_type=? AND ref_id=? ORDER BY id', type, id);

// ---------- Người dùng (chỉ giữ tài khoản Quản trị tổng) ----------
app.get('/api/users', auth, wrap((req) => {
  ensureShareSetup();
  if (req.user.scoped_project_id) {
    return q.all("SELECT id, full_name, party, role, position, trade, active FROM users WHERE username!='_project_member' AND active=1 ORDER BY party, full_name");
  }
  return q.all("SELECT id, username, full_name, party, role, position, trade, phone, email, active FROM users WHERE username!='_project_member' ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, id");
}));
app.post('/api/users', auth, noGuest, can('admin'), wrap((req) => {
  const b = req.body;
  const r = q.run('INSERT INTO users(username, pass, full_name, party, role, trade, phone, email, position) VALUES (?,?,?,?,?,?,?,?,?)',
    String(b.username).toLowerCase().trim(), hash(b.password || '123456'), b.full_name, b.party || 'contractor', b.role || 'admin', b.trade || null, b.phone || null, b.email || null, b.position || 'Quản trị');
  log(req.user, 'user.create', b.username);
  return { id: r.lastInsertRowid };
}));
app.put('/api/users/:id', auth, noGuest, can('admin'), wrap((req) => {
  const b = req.body;
  q.run('UPDATE users SET full_name=?, party=?, role=?, trade=?, phone=?, email=?, position=?, active=? WHERE id=?', b.full_name, b.party || 'contractor', b.role || 'admin', b.trade || null, b.phone || null, b.email || null, b.position || null, b.active ? 1 : 0, +req.params.id);
  if (b.password) q.run('UPDATE users SET pass=? WHERE id=?', hash(b.password), +req.params.id);
  if (!b.active) q.run('DELETE FROM sessions WHERE user_id=?', +req.params.id);
  log(req.user, 'user.update', { id: req.params.id, ...b, password: b.password ? '***' : undefined });
  return { ok: true };
}));
app.delete('/api/users/:id', auth, noGuest, can('admin'), wrap((req) => {
  const id = +req.params.id;
  if (id === req.user.id) throw new Error('Không thể tự xoá tài khoản Quản trị đang đăng nhập');
  const u = q.get("SELECT id, username, role FROM users WHERE id=? AND username!='_project_member'", id);
  if (!u) throw new Error('Không tìm thấy tài khoản');
  tx(() => {
    q.run('DELETE FROM sessions WHERE user_id=?', id);
    q.run('UPDATE tasks SET engineer_id=NULL WHERE engineer_id=?', id);
    q.run('UPDATE reports SET user_id=? WHERE user_id=?', req.user.id, id);
    q.run('UPDATE files SET created_by=? WHERE created_by=?', req.user.id, id);
    q.run('UPDATE defects SET assignee_id=NULL WHERE assignee_id=?', id);
    q.run('UPDATE defects SET created_by=? WHERE created_by=?', req.user.id, id);
    q.run('UPDATE defect_log SET user_id=? WHERE user_id=?', req.user.id, id);
    q.run('UPDATE records SET created_by=? WHERE created_by=?', req.user.id, id);
    q.run('UPDATE record_signers SET user_id=? WHERE user_id=?', req.user.id, id);
    q.run('UPDATE rfis SET created_by=? WHERE created_by=?', req.user.id, id);
    q.run('UPDATE rfis SET answered_by=? WHERE answered_by=?', req.user.id, id);
    q.run('UPDATE deliveries SET user_id=? WHERE user_id=?', req.user.id, id);
    q.run('UPDATE manpower SET user_id=? WHERE user_id=?', req.user.id, id);
    q.run('UPDATE payments SET created_by=? WHERE created_by=?', req.user.id, id);
    q.run('UPDATE audit SET user_id=? WHERE user_id=?', req.user.id, id);
    q.run('UPDATE perf_reports SET updated_by=? WHERE updated_by=?', req.user.id, id);
    q.run('DELETE FROM users WHERE id=?', id);
  });
  log(req.user, 'user.delete', u.username);
  return { ok: true };
}));
app.get('/api/audit', auth, noGuest, can('admin'), wrap(() => q.all('SELECT a.*, u.full_name FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 300')));

// ---------- Dự án & Chia sẻ kiểu Google Drive ----------
app.get('/api/projects', auth, wrap((req) => {
  ensureShareSetup();
  const rows = req.user.scoped_project_id
    ? q.all('SELECT * FROM projects WHERE id=?', req.user.scoped_project_id)
    : q.all('SELECT * FROM projects ORDER BY id');
  return rows.map((p) => {
    const pub = projectPublicCols(p);
    if (req.user.scoped_project_id) delete pub.share_token;
    return pub;
  });
}));
app.post('/api/projects', auth, noGuest, can('admin', 'manager'), wrap((req) => {
  ensureShareSetup();
  const b = req.body || {};
  const code = String(b.code || '').trim();
  const name = String(b.name || '').trim();
  if (!code || !name) throw new Error('Vui lòng nhập Mã dự án và Tên dự án');
  const token = makeShareToken(code);
  const rawPass = String(b.access_pass || '').trim();
  if (rawPass.length < 4) throw new Error('Vui lòng đặt mật khẩu riêng cho dự án (tối thiểu 4 ký tự)');
  const passHash = hash(rawPass);
  const shareRole = b.share_role === 'viewer' ? 'viewer' : 'manager';
  const r = q.run(
    'INSERT INTO projects(code, name, client, location, start, finish, cutoff, blocks, levels, package, contract_value, contract_vat, budget, advance_pct, retention_pct, retention_limit_pct, pay_days, sow, share_token, access_pass, share_enabled, share_role) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    code, name, b.client || '', b.location || '', b.start || A.today(), b.finish || A.today(),
    b.cutoff || '20:30', b.blocks || '', b.levels || '', b.package || '',
    +b.contract_value || 0, +b.contract_vat || 0, +b.budget || 0,
    b.advance_pct !== undefined && b.advance_pct !== '' ? +b.advance_pct : null,
    b.retention_pct !== undefined && b.retention_pct !== '' ? +b.retention_pct : null,
    b.retention_limit_pct !== undefined && b.retention_limit_pct !== '' ? +b.retention_limit_pct : null,
    b.pay_days !== undefined && b.pay_days !== '' ? +b.pay_days : null,
    b.sow || '', token, passHash, 1, shareRole
  );
  log(req.user, 'project.create', `${code} — ${name}`);
  return { id: r.lastInsertRowid, share_token: token, has_password: Boolean(passHash) };
}));
app.put('/api/p/:pid', auth, noGuest, can('admin', 'manager'), wrap((req) => {
  const b = req.body || {};
  const id = pid(req);
  const cur = q.get('SELECT * FROM projects WHERE id=?', id);
  if (!cur) throw new Error('Không tìm thấy dự án');
  q.run(
    'UPDATE projects SET code=?, name=?, client=?, location=?, start=?, finish=?, cutoff=?, blocks=?, levels=?, package=?, contract_value=?, contract_vat=?, budget=?, advance_pct=?, retention_pct=?, retention_limit_pct=?, pay_days=?, sow=? WHERE id=?',
    String(b.code || cur.code).trim(),
    String(b.name || cur.name).trim(),
    b.client ?? cur.client ?? '',
    b.location ?? cur.location ?? '',
    b.start || cur.start,
    b.finish || cur.finish,
    b.cutoff || cur.cutoff || '20:30',
    b.blocks ?? cur.blocks ?? '',
    b.levels ?? cur.levels ?? '',
    b.package ?? cur.package ?? '',
    b.contract_value !== undefined && b.contract_value !== '' ? +b.contract_value : (cur.contract_value || 0),
    b.contract_vat !== undefined && b.contract_vat !== '' ? +b.contract_vat : (cur.contract_vat || 0),
    b.budget !== undefined && b.budget !== '' ? +b.budget : (cur.budget || 0),
    b.advance_pct !== undefined && b.advance_pct !== '' ? +b.advance_pct : cur.advance_pct,
    b.retention_pct !== undefined && b.retention_pct !== '' ? +b.retention_pct : cur.retention_pct,
    b.retention_limit_pct !== undefined && b.retention_limit_pct !== '' ? +b.retention_limit_pct : cur.retention_limit_pct,
    b.pay_days !== undefined && b.pay_days !== '' ? +b.pay_days : cur.pay_days,
    b.sow ?? cur.sow ?? '',
    id
  );
  if (b.access_pass && String(b.access_pass).trim()) {
    const pw = String(b.access_pass).trim();
    if (pw.length < 4) throw new Error('Mật khẩu dự án tối thiểu 4 ký tự');
    q.run('UPDATE projects SET access_pass=? WHERE id=?', hash(pw), id);
    q.run('DELETE FROM sessions WHERE scoped_project_id=?', id);
  }
  log(req.user, 'project.update', `${b.code || cur.code} — ${b.name || cur.name}`);
  return { ok: true };
}));
app.get('/api/p/:pid/share', auth, noGuest, can('admin', 'manager'), wrap((req) => {
  ensureShareSetup();
  const id = pid(req);
  const p = q.get('SELECT id, code, name, share_token, share_enabled, share_role, access_pass FROM projects WHERE id=?', id);
  if (!p) throw new Error('Không tìm thấy dự án');
  const active = q.get("SELECT COUNT(*) n FROM sessions WHERE scoped_project_id=? AND expires > datetime('now')", id)?.n || 0;
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    share_token: p.share_token,
    share_enabled: p.share_enabled === 0 ? 0 : 1,
    share_role: p.share_role || 'manager',
    has_password: Boolean(p.access_pass && String(p.access_pass).includes(':')),
    active_sessions: active,
  };
}));
app.put('/api/p/:pid/share', auth, noGuest, can('admin', 'manager'), wrap((req) => {
  ensureShareSetup();
  const id = pid(req);
  const b = req.body || {};
  const p = q.get('SELECT * FROM projects WHERE id=?', id);
  if (!p) throw new Error('Không tìm thấy dự án');
  let token = p.share_token || makeShareToken(p.code);
  let passHash = p.access_pass;
  let kickSessions = Boolean(b.revoke_sessions);
  const enabled = b.share_enabled === undefined ? (p.share_enabled === 0 ? 0 : 1) : (b.share_enabled ? 1 : 0);
  const role = b.share_role === 'viewer' ? 'viewer' : (b.share_role === 'manager' ? 'manager' : (p.share_role || 'manager'));

  if (b.regenerate) {
    token = makeShareToken(p.code);
    kickSessions = true;
  }
  if (b.clear_password) {
    passHash = null;
    kickSessions = true;
  } else if (b.password !== undefined && String(b.password).trim() !== '') {
    const pw = String(b.password).trim();
    if (pw.length < 4) throw new Error('Mật khẩu dự án tối thiểu 4 ký tự');
    passHash = hash(pw);
    kickSessions = true;
  }
  if (!enabled) kickSessions = true;

  q.run('UPDATE projects SET share_token=?, access_pass=?, share_enabled=?, share_role=? WHERE id=?', token, passHash, enabled, role, id);
  if (kickSessions) q.run('DELETE FROM sessions WHERE scoped_project_id=?', id);
  log(req.user, 'project.share', { project: p.code, enabled, role, regenerated: Boolean(b.regenerate), passwordChanged: Boolean(b.password) });
  return {
    ok: true,
    id: p.id,
    code: p.code,
    name: p.name,
    share_token: token,
    share_enabled: enabled,
    share_role: role,
    has_password: Boolean(passHash),
    active_sessions: q.get("SELECT COUNT(*) n FROM sessions WHERE scoped_project_id=? AND expires > datetime('now')", id)?.n || 0,
  };
}));
function deleteProjectCascade(id) {
  tx(() => {
    q.run('DELETE FROM sessions WHERE scoped_project_id=?', id);
    q.run('DELETE FROM defect_log WHERE defect_id IN (SELECT id FROM defects WHERE project_id=?)', id);
    q.run('DELETE FROM record_signers WHERE record_id IN (SELECT id FROM records WHERE project_id=?)', id);
    q.run('DELETE FROM deliveries WHERE material_id IN (SELECT id FROM materials WHERE project_id=?)', id);
    for (const tbl of [
      'reports', 'files', 'plans', 'defects', 'records', 'rfis', 'materials',
      'commitments', 'constraints_', 'manpower', 'payments', 'vos', 'crit_tasks',
      'handover_in', 'perf_reports', 'tasks', 'itps'
    ]) {
      q.run(`DELETE FROM ${tbl} WHERE project_id=?`, id);
    }
    try { q.run('DELETE FROM gsheet_links WHERE project_id=?', id); } catch {}
    try { q.run('DELETE FROM cpm_plan_links WHERE project_id=?', id); } catch {}
    q.run('DELETE FROM projects WHERE id=?', id);
  });
}
app.delete('/api/p/:pid', auth, noGuest, can('admin', 'manager'), wrap((req) => {
  const id = pid(req);
  const total = q.get('SELECT COUNT(*) c FROM projects')?.c || 0;
  if (total <= 1) throw new Error('Không thể xoá dự án duy nhất còn lại trong hệ thống');
  const cur = q.get('SELECT code, name FROM projects WHERE id=?', id);
  if (!cur) throw new Error('Không tìm thấy dự án');
  deleteProjectCascade(id);
  log(req.user, 'project.delete', `${cur.code} — ${cur.name}`);
  return { ok: true };
}));
app.post('/api/projects/dedupe-demo', auth, noGuest, can('admin', 'manager'), wrap((req) => {
  const demos = q.all("SELECT id, code FROM projects WHERE code LIKE 'DEMO%' ORDER BY id");
  const realCount = q.get("SELECT COUNT(*) c FROM projects WHERE code NOT LIKE 'DEMO%'")?.c || 0;
  // Nếu đã có dự án thật thì có thể giữ tối đa 1 DEMO (hoặc xoá các bản trùng lặp)
  const keep = demos.length > 0 && realCount === 0 ? 1 : (demos.length > 1 ? 1 : 0);
  const toDel = demos.slice(keep);
  for (const d of toDel) deleteProjectCascade(d.id);
  log(req.user, 'project.dedupe', `deleted ${toDel.length} duplicate demo projects`);
  return { ok: true, deleted: toDel.length };
}));

// ---------- Hạng mục / tiến độ gốc ----------
// Trọng số = giá trị hạng mục (KL × đơn giá) nếu có đơn giá, để tiến độ % khớp với sản lượng
const weightOf = (b) => (+b.unit_price > 0 && +b.qty > 0 ? +b.qty * +b.unit_price : +b.weight || 1);
app.get('/api/p/:pid/tasks', auth, wrap((req) => A.loadTasks(pid(req))));
app.post('/api/p/:pid/tasks', auth, can('admin', 'manager'), wrap((req) => {
  const b = req.body;
  const r = q.run('INSERT INTO tasks(project_id, wbs, name, trade, block, level, unit, qty, start, finish, pred, weight, sort, engineer_id, unit_price, phase) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    pid(req), b.wbs, b.name, b.trade, b.block, b.level, b.unit, +b.qty || 0, b.start, b.finish, b.pred || '', weightOf(b), +b.sort || 999, b.engineer_id || null, +b.unit_price || 0, b.phase || 'mass');
  return { id: r.lastInsertRowid };
}));
app.put('/api/tasks/:id', auth, can('admin', 'manager'), wrap((req) => {
  assertItemProject(req, 'tasks', req.params.id);
  const b = req.body;
  q.run('UPDATE tasks SET wbs=?, name=?, trade=?, block=?, level=?, unit=?, qty=?, start=?, finish=?, pred=?, weight=?, engineer_id=?, unit_price=?, phase=? WHERE id=?',
    b.wbs, b.name, b.trade, b.block, b.level, b.unit, +b.qty || 0, b.start, b.finish, b.pred || '', weightOf(b), b.engineer_id || null, +b.unit_price || 0, b.phase || 'mass', +req.params.id);
  return { ok: true };
}));
app.delete('/api/tasks/:id', auth, can('admin', 'manager'), wrap((req) => {
  assertItemProject(req, 'tasks', req.params.id);
  const n = q.get('SELECT COUNT(*) n FROM reports WHERE task_id=?', +req.params.id).n;
  if (n) throw new Error(`Hạng mục đã có ${n} lượt báo cáo, không xoá được`);
  q.run('DELETE FROM tasks WHERE id=?', +req.params.id);
  return { ok: true };
}));
// Nhập tiến độ gốc: CSV (xuất từ Excel) hoặc MS Project XML
app.post('/api/p/:pid/tasks/import', auth, can('admin', 'manager'), upload.single('file'), wrap((req) => {
  const f = req.file; if (!f) throw new Error('Chưa chọn tệp');
  const txt = fs.readFileSync(f.path, 'utf8');
  let rows = [];
  if (/\.xml$/i.test(f.originalname)) rows = parseMSP(txt);
  else if (/\.csv$/i.test(f.originalname)) rows = parseCSV(txt);
  else throw new Error('Hỗ trợ .csv (lưu từ Excel) hoặc .xml (MS Project)');
  const replace = req.body.mode === 'replace';
  tx(() => {
    if (replace) {
      if (q.get('SELECT COUNT(*) n FROM reports WHERE project_id=?', pid(req)).n) throw new Error('Dự án đã có báo cáo — chỉ được nhập bổ sung');
      q.run('DELETE FROM tasks WHERE project_id=?', pid(req));
    }
    rows.forEach((r, i) => q.run('INSERT INTO tasks(project_id, wbs, name, trade, block, level, unit, qty, start, finish, pred, weight, sort, unit_price) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      pid(req), r.wbs, r.name, r.trade || '', r.block || '', r.level || '', r.unit || '', +r.qty || 0, r.start, r.finish, r.pred || '', weightOf(r), 1000 + i, +r.unit_price || 0));
  });
  log(req.user, 'tasks.import', `${rows.length} dòng`);
  return { imported: rows.length };
}));
function parseCSV(txt) {
  const lines = txt.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const sep = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ';' : ',';
  const split = (l) => { const out = []; let cur = '', qt = false; for (const ch of l) { if (ch === '"') qt = !qt; else if (ch === sep && !qt) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map((s) => s.trim()); };
  const head = split(lines[0]).map((h) => h.toLowerCase());
  const key = { wbs: ['wbs', 'mã', 'ma'], name: ['name', 'tên', 'ten', 'hạng mục', 'hang muc', 'công việc'], trade: ['trade', 'bộ môn', 'bo mon'], block: ['block', 'khối', 'khoi'], level: ['level', 'tầng', 'tang'], unit: ['unit', 'đơn vị', 'dvt', 'đvt'], qty: ['qty', 'khối lượng', 'khoi luong', 'kl'], start: ['start', 'bắt đầu', 'bat dau'], finish: ['finish', 'kết thúc', 'ket thuc', 'end'], pred: ['pred', 'predecessors', 'việc trước'], weight: ['weight', 'trọng số'], unit_price: ['unit_price', 'đơn giá', 'don gia'] };
  const idx = {}; for (const k in key) idx[k] = head.findIndex((h) => key[k].some((x) => h.startsWith(x)));
  const date = (s) => { if (!s) return null; const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s.slice(0, 10); };
  return lines.slice(1).map(split).map((c) => { const r = {}; for (const k in idx) r[k] = idx[k] >= 0 ? c[idx[k]] : ''; r.start = date(r.start); r.finish = date(r.finish); const num = (v) => parseFloat(String(v || '').replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) || 0; r.qty = num(r.qty); r.unit_price = num(r.unit_price); return r; }).filter((r) => r.name);
}
function parseMSP(xml) {
  const tasks = [...xml.matchAll(/<Task>([\s\S]*?)<\/Task>/g)].map((m) => m[1]);
  const tag = (s, t) => (s.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`)) || [])[1];
  const uidToW = {};
  const rows = tasks.map((s) => ({ uid: tag(s, 'UID'), wbs: tag(s, 'WBS'), name: tag(s, 'Name'), start: (tag(s, 'Start') || '').slice(0, 10), finish: (tag(s, 'Finish') || '').slice(0, 10), summary: tag(s, 'Summary') === '1', preds: [...s.matchAll(/<PredecessorLink>([\s\S]*?)<\/PredecessorLink>/g)].map((p) => ({ uid: tag(p[1], 'PredecessorUID'), type: ['FF', 'FS', 'SF', 'SS'][+tag(p[1], 'Type')] || 'FS' })) })).filter((r) => r.name && r.uid !== '0');
  rows.forEach((r) => (uidToW[r.uid] = r.wbs));
  return rows.filter((r) => !r.summary).map((r) => ({ ...r, pred: r.preds.map((p) => uidToW[p.uid] + p.type).join(','), qty: 100, unit: '%' }));
}
// Xuất MS Project XML
app.get('/api/p/:pid/export/msp.xml', auth, wrap((req, res) => {
  const p = q.get('SELECT * FROM projects WHERE id=?', pid(req));
  const ts = A.loadTasks(pid(req));
  const uid = new Map(ts.map((t, i) => [t.wbs, i + 1]));
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const types = { FF: 0, FS: 1, SF: 2, SS: 3 };
  const body = ts.map((t, i) => {
    const preds = String(t.pred || '').split(/[,;]/).map((x) => x.trim().match(/^(.+?)(FS|SS|FF|SF)?([+-]\d+)?$/i)).filter((m) => m && uid.has(m[1]))
      .map((m) => `<PredecessorLink><PredecessorUID>${uid.get(m[1])}</PredecessorUID><Type>${types[(m[2] || 'FS').toUpperCase()]}</Type><LinkLag>${(+(m[3] || 0)) * 4800}</LinkLag><LagFormat>7</LagFormat></PredecessorLink>`).join('');
    return `<Task><UID>${i + 1}</UID><ID>${i + 1}</ID><Name>${esc(t.name)}</Name><WBS>${esc(t.wbs)}</WBS><Start>${t.start}T08:00:00</Start><Finish>${t.finish}T17:00:00</Finish><PercentComplete>${Math.round(t.pct * 100)}</PercentComplete>${t.actual_start ? `<ActualStart>${t.actual_start}T08:00:00</ActualStart>` : ''}${t.pct >= 1 && t.last_report ? `<ActualFinish>${t.last_report}T17:00:00</ActualFinish>` : ''}<Baseline><Number>0</Number><Start>${t.start}T08:00:00</Start><Finish>${t.finish}T17:00:00</Finish></Baseline>${preds}</Task>`;
  }).join('\n');
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${(p.code || 'project').replace(/[^\w-]/g, '_')}.xml"`);
  res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<Project xmlns="http://schemas.microsoft.com/project"><Name>${esc(p.name)}</Name><StartDate>${p.start}T08:00:00</StartDate><Tasks>\n${body}\n</Tasks></Project>`);
}));

// ---------- Báo cáo ngày ----------
app.get('/api/p/:pid/reports', auth, wrap((req) => {
  const { date, task_id } = req.query;
  const rows = task_id
    ? q.all('SELECT r.*, u.full_name FROM reports r LEFT JOIN users u ON u.id=r.user_id WHERE r.project_id=? AND r.task_id=? ORDER BY r.date DESC', pid(req), +task_id)
    : q.all('SELECT r.*, u.full_name, t.name task_name, t.wbs, t.unit, t.trade, t.block, t.level FROM reports r JOIN tasks t ON t.id=r.task_id LEFT JOIN users u ON u.id=r.user_id WHERE r.project_id=? AND r.date=? ORDER BY t.sort, t.id', pid(req), date || A.today());
  for (const r of rows) r.files = filesOf('report', r.id);
  return rows;
}));
app.post('/api/p/:pid/reports', auth, upload.array('photos', 10), wrap((req) => {
  if (req.user.role === 'viewer') throw new Error('Tài khoản chỉ được xem');
  const b = req.body;
  if (b.client_uuid) { const ex = q.get('SELECT id FROM reports WHERE client_uuid=?', b.client_uuid); if (ex) return { id: ex.id, duplicate: true }; }
  const t = q.get('SELECT * FROM tasks WHERE id=? AND project_id=?', +b.task_id, pid(req));
  if (!t) throw new Error('Không tìm thấy hạng mục');
  const r = q.run('INSERT INTO reports(project_id, task_id, date, qty, man_day, man_night, issue, user_id, client_uuid) VALUES (?,?,?,?,?,?,?,?,?)',
    pid(req), t.id, b.date || A.today(), +b.qty || 0, +b.man_day || 0, +b.man_night || 0, b.issue || '', req.user.id, b.client_uuid || null);
  saveFiles(req, 'report', r.lastInsertRowid, 'photo');
  if (b.issue && b.constraint === '1') q.run('INSERT INTO constraints_(project_id, task_id, title, kind, owner, due) VALUES (?,?,?,?,?,?)', pid(req), t.id, b.issue, 'Hiện trường', b.owner || '', b.due || null);
  return { id: r.lastInsertRowid };
}));
app.put('/api/reports/:id', auth, wrap((req) => {
  assertItemProject(req, 'reports', req.params.id);
  const r = q.get('SELECT r.*, p.cutoff FROM reports r JOIN projects p ON p.id=r.project_id WHERE r.id=?', +req.params.id);
  if (!r || r.user_id !== req.user.id) throw new Error('Chỉ người gửi được sửa');
  if (r.date < A.today() || now().slice(11, 16) > r.cutoff) throw new Error(`Đã qua giờ chốt ${r.cutoff} — không sửa được`);
  const b = req.body;
  q.run("UPDATE reports SET qty=?, man_day=?, man_night=?, issue=?, updated=datetime('now') WHERE id=?", +b.qty || 0, +b.man_day || 0, +b.man_night || 0, b.issue || '', r.id);
  log(req.user, 'report.edit', { id: r.id, from: r.qty, to: b.qty });
  return { ok: true };
}));

// ---------- Phân tích & tổng quan ----------
app.get('/api/p/:pid/analysis', auth, wrap((req) => A.analysis(pid(req))));
app.get('/api/p/:pid/dashboard', auth, wrap((req) => {
  const P = pid(req), u = req.user;
  const an = A.analysis(P);
  const scope = scopeSQL(u);
  const def = q.get(`SELECT SUM(status='open') open, SUM(status='rectified') rect, SUM(status!='closed' AND cat='A') catA, SUM(status='closed') closed FROM defects WHERE project_id=? ${scope.sql}`, P, ...scope.args);
  const t = A.today();
  const rep = q.get('SELECT COUNT(*) n, SUM(man_day) md, SUM(man_night) mn FROM reports WHERE project_id=? AND date=?', P, t);
  const signing = q.get("SELECT COUNT(*) n FROM records WHERE project_id=? AND status='signing'", P).n;
  const rfi = q.get("SELECT COUNT(*) n, SUM(due < ?) over FROM rfis WHERE project_id=? AND status='open'", t, P);
  const cons = q.all("SELECT c.*, t.name task_name FROM constraints_ c LEFT JOIN tasks t ON t.id=c.task_id WHERE c.project_id=? AND c.status='open' ORDER BY c.due LIMIT 8", P);
  const late = an.tasks.filter((x) => x.state === 'late').sort((a, b) => a.variance - b.variance).slice(0, 8)
    .map((x) => ({ id: x.id, wbs: x.wbs, name: x.name, trade: x.trade, pct: x.pct, plan: x.plan_pct, finish: x.finish }));
  const mat = q.get("SELECT COUNT(*) n FROM materials WHERE project_id=? AND need_date < ? AND delivered < qty", P, t).n;
  const subs = q.all("SELECT kind, COUNT(*) n, SUM(due < ?) over FROM rfis WHERE project_id=? AND status='open' GROUP BY kind", t, P);
  const subRes = q.get("SELECT SUM(result IN ('A','B')) ok, SUM(result='C') rej FROM rfis WHERE project_id=? AND kind IN ('shopdrawing','sample','mockup','submittal') AND (status IN ('answered','closed') OR result IN ('A','B','C'))", P);
  const fac = q.get("SELECT COUNT(*) n, SUM(produced >= qty) made, SUM(fat='fail') fatfail, SUM(need_date < ? AND delivered < qty) late FROM materials WHERE project_id=? AND type IN ('factory','blanket')", t, P);
  const man = q.get('SELECT COALESCE(SUM(workers),0) day, COALESCE(SUM(night),0) night, COALESCE(SUM(ot_workers),0) ot, COUNT(DISTINCT team) teams FROM manpower WHERE project_id=? AND date=?', P, t);
  let qs = null;
  if (qsAllowed(u)) { const d = qsData(P); qs = { contract: d.contract, done: d.done, planned: d.planned, claimed: d.claimed, approved: d.approved, paid: d.paid, weekly: d.weekly }; }
  delete an.tasks;
  return { ...an, defects: def, today: rep, signing, rfi, constraints: cons, late, mat_late: mat, subs, subRes, fac, man, qs };
}));

// Hộp "việc cần bạn xử lý"
app.get('/api/p/:pid/inbox', auth, wrap((req) => {
  const P = pid(req), u = req.user;
  const defs = q.all("SELECT id, code, title, cat, status, due FROM defects WHERE project_id=? AND ((assignee_id=? AND status='open') OR (raised_party=? AND status='rectified'))", P, u.id, u.party);
  const recs = q.all("SELECT DISTINCT r.id, r.code, r.title, r.type FROM records r JOIN record_signers s ON s.record_id=r.id WHERE r.project_id=? AND r.status='signing' AND s.party=? AND s.signed_at IS NULL", P, u.party);
  const rfis = q.all("SELECT id, code, title, kind, due FROM rfis WHERE project_id=? AND status='open' AND to_party=?", P, u.party);
  const pays = ['pmcs', 'owner'].includes(u.party) && u.role !== 'viewer' ? q.all("SELECT id, no, claimed, submit_date FROM payments WHERE project_id=? AND status='submitted'", P) : [];
  return { defects: defs, records: recs, rfis, payments: pays, count: defs.length + recs.length + rfis.length + pays.length };
}));

// ---------- Mặt bằng ----------
app.get('/api/p/:pid/plans', auth, wrap((req) => q.all(`SELECT p.*, (SELECT COUNT(*) FROM defects d WHERE d.plan_id=p.id AND d.status!='closed') open
   FROM plans p WHERE p.project_id=? AND p.id NOT IN (SELECT prev_id FROM plans WHERE prev_id IS NOT NULL) ORDER BY p.block, p.level`, pid(req))));
app.get('/api/plans/:id/revisions', auth, wrap((req) => {
  assertItemProject(req, 'plans', req.params.id);
  const out = []; let cur = q.get('SELECT * FROM plans WHERE id=?', +req.params.id);
  while (cur) { out.push(cur); cur = cur.prev_id ? q.get('SELECT * FROM plans WHERE id=?', cur.prev_id) : null; }
  return out;
}));
app.post('/api/p/:pid/plans', auth, can('admin', 'manager'), upload.single('file'), wrap((req) => {
  if (!req.file) throw new Error('Chưa chọn ảnh mặt bằng');
  const b = req.body;
  const r = q.run('INSERT INTO plans(project_id, block, level, name, rev, path, prev_id) VALUES (?,?,?,?,?,?,?)', pid(req), b.block, b.level, b.name || `Mặt bằng ${b.level}`, b.rev || 'R0', req.file.filename, b.prev_id || null);
  if (b.prev_id) q.run('UPDATE defects SET plan_id=? WHERE plan_id=?', r.lastInsertRowid, +b.prev_id);
  return { id: r.lastInsertRowid };
}));

// ---------- Punch list ----------
function scopeSQL(u, alias = '') {
  const a = alias ? alias + '.' : '';
  if (u.party === 'contractor') return { sql: '', args: [] };
  if (u.party === 'sub') return { sql: ` AND (${a}scope IN ('internal','pmcs','all') OR ${a}assignee_id=?)`, args: [u.id] };
  if (u.party === 'pmcs') return { sql: ` AND ${a}scope IN ('pmcs','all')`, args: [] };
  return { sql: ` AND ${a}scope='all'`, args: [] };
}
app.get('/api/p/:pid/defects', auth, wrap((req) => {
  const s = scopeSQL(req.user, 'd');
  const { plan_id, status } = req.query;
  let sql = `SELECT d.*, u.full_name assignee, c.full_name creator, p.level, p.block FROM defects d LEFT JOIN users u ON u.id=d.assignee_id
     LEFT JOIN users c ON c.id=d.created_by LEFT JOIN plans p ON p.id=d.plan_id WHERE d.project_id=? ${s.sql}`;
  const args = [pid(req), ...s.args];
  if (plan_id) { sql += ' AND d.plan_id=?'; args.push(+plan_id); }
  if (status) { sql += ' AND d.status=?'; args.push(status); }
  return q.all(sql + " ORDER BY CASE d.status WHEN 'open' THEN 0 WHEN 'rectified' THEN 1 ELSE 2 END, d.cat, d.id DESC", ...args);
}));
app.get('/api/defects/:id', auth, wrap((req) => {
  assertItemProject(req, 'defects', req.params.id);
  const d = q.get('SELECT d.*, u.full_name assignee, p.path plan_path, p.level, p.block FROM defects d LEFT JOIN users u ON u.id=d.assignee_id LEFT JOIN plans p ON p.id=d.plan_id WHERE d.id=?', +req.params.id);
  if (!d) throw new Error('Không có');
  d.files = filesOf('defect', d.id);
  d.log = q.all('SELECT l.*, u.full_name FROM defect_log l LEFT JOIN users u ON u.id=l.user_id WHERE defect_id=? ORDER BY l.id', d.id);
  return d;
}));
app.post('/api/p/:pid/defects', auth, upload.array('photos', 6), wrap((req) => {
  if (req.user.role === 'viewer') throw new Error('Tài khoản chỉ được xem');
  const b = req.body, P = pid(req);
  const n = q.get('SELECT COUNT(*) n FROM defects WHERE project_id=?', P).n + 1;
  const code = `PL-${String(n).padStart(4, '0')}`;
  const r = q.run('INSERT INTO defects(project_id, plan_id, x, y, code, title, descr, cat, scope, trade, location, raised_party, assignee_id, due, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    P, b.plan_id || null, +b.x || null, +b.y || null, code, b.title, b.descr || '', b.cat || 'B', b.scope || 'internal', b.trade || '', b.location || '', req.user.party, b.assignee_id || null, b.due || null, req.user.id);
  saveFiles(req, 'defect', r.lastInsertRowid, 'before');
  q.run('INSERT INTO defect_log(defect_id, action, note, user_id) VALUES (?,?,?,?)', r.lastInsertRowid, 'Tạo lỗi', b.title, req.user.id);
  return { id: r.lastInsertRowid, code };
}));
app.post('/api/p/:pid/defects/:id/action', auth, upload.array('photos', 6), wrap((req) => {
  if (req.user.role === 'viewer') throw new Error('Tài khoản chỉ được xem');
  const d = q.get('SELECT * FROM defects WHERE id=? AND project_id=?', +req.params.id, pid(req));
  if (!d) throw new Error('Không tìm thấy lỗi thuộc dự án này');
  const u = req.user, b = req.body;
  const isOwnerParty = u.party === d.raised_party || u.role === 'admin' || u.role === 'manager';
  const map = {
    rectify: () => { if (d.status !== 'open') throw new Error('Lỗi không ở trạng thái Mở'); if (!(d.assignee_id === u.id || isContractor(u))) throw new Error('Chỉ người được giao hoặc nhà thầu báo đã sửa'); q.run('UPDATE defects SET status=?, fix_note=? WHERE id=?', 'rectified', b.note || '', d.id); return 'Báo đã sửa'; },
    close: () => { if (d.status !== 'rectified') throw new Error('Cần báo đã sửa trước khi đóng'); if (!isOwnerParty) throw new Error('Chỉ bên phát hiện lỗi được đóng'); q.run('UPDATE defects SET status=?, closed=? WHERE id=?', 'closed', now(), d.id); return 'Đóng lỗi'; },
    reject: () => { if (!isOwnerParty) throw new Error('Chỉ bên phát hiện lỗi được trả lại'); q.run("UPDATE defects SET status='open' WHERE id=?", d.id); return 'Trả lại — chưa đạt'; },
    assign: () => { q.run('UPDATE defects SET assignee_id=?, due=? WHERE id=?', b.assignee_id || null, b.due || d.due, d.id); return 'Giao xử lý'; },
    comment: () => 'Ghi chú',
  };
  if (!map[b.action]) throw new Error('Thao tác không hợp lệ');
  const label = map[b.action]();
  saveFiles(req, 'defect', d.id, b.action === 'rectify' ? 'after' : 'note');
  q.run('INSERT INTO defect_log(defect_id, action, note, user_id) VALUES (?,?,?,?)', d.id, label, b.note || '', u.id);
  return { ok: true };
}));
app.get('/api/p/:pid/defects.csv', auth, wrap((req, res) => {
  const s = scopeSQL(req.user, 'd');
  const rows = q.all(`SELECT d.code, p.block, p.level, d.location, d.trade, d.cat, d.scope, d.title, d.descr, d.status, u.full_name assignee, d.due, d.created, d.closed, d.fix_note FROM defects d LEFT JOIN plans p ON p.id=d.plan_id LEFT JOIN users u ON u.id=d.assignee_id WHERE d.project_id=? ${s.sql} ORDER BY d.id`, pid(req), ...s.args);
  const st = { open: 'Mở', rectified: 'Đã sửa', closed: 'Đã đóng' };
  const head = ['Mã', 'Khối', 'Tầng', 'Vị trí', 'Bộ môn', 'Loại', 'Phạm vi', 'Tiêu đề', 'Mô tả', 'Trạng thái', 'Người xử lý', 'Hạn', 'Ngày tạo', 'Ngày đóng', 'Giải pháp'];
  const csv = [head, ...rows.map((r) => [r.code, r.block, r.level, r.location, r.trade, r.cat, r.scope, r.title, r.descr, st[r.status], r.assignee, r.due, r.created, r.closed, r.fix_note])]
    .map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="punch-list.csv"');
  res.send('﻿' + csv);
}));

// ---------- ITP & biên bản ----------
const RECORD_TYPES = {
  nt_noibo: { name: 'Nghiệm thu nội bộ', signers: [['contractor', 'Kỹ sư QA/QC nhà thầu'], ['contractor', 'Chỉ huy trưởng']] },
  nt_thauphu: { name: 'Nghiệm thu với thầu phụ', signers: [['sub', 'Đại diện thầu phụ'], ['contractor', 'Kỹ sư giám sát nhà thầu']] },
  nt_tvgs: { name: 'Nghiệm thu công việc với TVGS', signers: [['contractor', 'Đại diện nhà thầu'], ['pmcs', 'Tư vấn giám sát']] },
  bg_buoc: { name: 'Bàn giao chuyển bước', signers: [['contractor', 'Bên giao'], ['sub', 'Bên nhận'], ['pmcs', 'Tư vấn giám sát']] },
  tc: { name: 'Chạy thử T&C', signers: [['contractor', 'Nhà thầu'], ['pmcs', 'Tư vấn giám sát'], ['owner', 'Chủ đầu tư / Vận hành']] },
  vattu: { name: 'Giao nhận vật tư, hàng hoá', signers: [['contractor', 'Bên nhận (nhà thầu)'], ['pmcs', 'Tư vấn giám sát']] },
  hientruong: { name: 'Biên bản hiện trường', signers: [['contractor', 'Nhà thầu'], ['pmcs', 'Tư vấn giám sát']] },
  mockup: { name: 'Nghiệm thu phòng mẫu (mockup)', signers: [['contractor', 'Nhà thầu'], ['pmcs', 'Tư vấn giám sát / TVTK'], ['owner', 'Chủ đầu tư']] },
  bg_khuvuc: { name: 'Bàn giao khu vực', signers: [['contractor', 'Nhà thầu'], ['pmcs', 'Tư vấn giám sát'], ['owner', 'Chủ đầu tư'], ['owner', 'Đơn vị vận hành']] },
};
app.get('/api/record-types', auth, wrap(() => RECORD_TYPES));
let _handbookLoaded = false;
function seedHandbookItps(force = false) {
  if (_handbookLoaded && !force) return { added: 0, updated: 0 };
  const list = require('./itpHandbook.json');
  let added = 0, updated = 0;
  tx(() => {
    for (const it of list) {
      const ex = q.get('SELECT id FROM itps WHERE code=? AND project_id IS NULL', it.code);
      if (ex) {
        if (force) {
          q.run('UPDATE itps SET trade=?, name=?, items=? WHERE id=?', it.trade, it.name, JSON.stringify(it.items), ex.id);
          updated++;
        }
      } else {
        q.run('INSERT INTO itps(project_id, code, trade, name, items) VALUES (NULL,?,?,?,?)', it.code, it.trade, it.name, JSON.stringify(it.items));
        added++;
      }
    }
  });
  _handbookLoaded = true;
  return { added, updated, total: list.length };
}

app.get('/api/p/:pid/itps', auth, wrap((req) => {
  const s = seedHandbookItps(false);
  if (s.added > 0 && cloudSync.enabled) {
    cloudSync.pushDb(DB_PATH, checkpoint).catch((e) => console.error('ITP sync err:', e));
  }
  return q.all('SELECT * FROM itps WHERE project_id=? OR project_id IS NULL ORDER BY code, trade', pid(req)).map((i) => ({ ...i, items: JSON.parse(i.items || '[]') }));
}));
app.post('/api/p/:pid/itps/load-handbook', auth, can('admin', 'manager'), wrap((req) => {
  const r = seedHandbookItps(true);
  log(req.user, 'itp.handbook', r);
  return r;
}));
app.post('/api/p/:pid/itps', auth, can('admin', 'manager'), wrap((req) => {
  const b = req.body;
  const items = Array.isArray(b.items) ? b.items : String(b.items || '').split('\n').map((s) => s.trim()).filter(Boolean);
  const r = q.run('INSERT INTO itps(project_id, code, trade, name, items) VALUES (?,?,?,?,?)', pid(req), b.code, b.trade, b.name, JSON.stringify(items));
  return { id: r.lastInsertRowid };
}));
app.put('/api/itps/:id', auth, can('admin', 'manager'), wrap((req) => {
  assertItemProject(req, 'itps', req.params.id);
  const b = req.body;
  const items = Array.isArray(b.items) ? b.items : String(b.items || '').split('\n').map((s) => s.trim()).filter(Boolean);
  q.run('UPDATE itps SET code=?, trade=?, name=?, items=? WHERE id=?', b.code, b.trade, b.name, JSON.stringify(items), +req.params.id);
  return { ok: true };
}));
app.delete('/api/itps/:id', auth, can('admin', 'manager'), wrap((req) => {
  assertItemProject(req, 'itps', req.params.id);
  q.run('DELETE FROM itps WHERE id=?', +req.params.id);
  return { ok: true };
}));
app.get('/api/p/:pid/records', auth, wrap((req) => q.all(`SELECT r.*, u.full_name creator,
   (SELECT COUNT(*) FROM record_signers s WHERE s.record_id=r.id) n_sign, (SELECT COUNT(*) FROM record_signers s WHERE s.record_id=r.id AND s.signed_at IS NOT NULL) n_signed
   FROM records r LEFT JOIN users u ON u.id=r.created_by WHERE r.project_id=? ORDER BY r.id DESC`, pid(req))));
app.get('/api/records/:id', auth, wrap((req) => {
  assertItemProject(req, 'records', req.params.id);
  const r = q.get('SELECT r.*, u.full_name creator, p.name project_name, p.code project_code, p.client FROM records r LEFT JOIN users u ON u.id=r.created_by JOIN projects p ON p.id=r.project_id WHERE r.id=?', +req.params.id);
  r.checklist = JSON.parse(r.checklist || '[]');
  r.signers = q.all('SELECT s.*, u.full_name FROM record_signers s LEFT JOIN users u ON u.id=s.user_id WHERE record_id=? ORDER BY s.id', r.id);
  r.type_name = RECORD_TYPES[r.type]?.name;
  r.files = filesOf('record', r.id);
  if (r.type === 'bg_khuvuc' || r.type === 'bg_buoc') r.defects = areaDefects(r);
  return r;
}));
function areaDefects(r) {
  if (!r.plan_id) return [];
  return q.all("SELECT code, title, cat, status FROM defects WHERE plan_id=? AND status!='closed' ORDER BY cat", r.plan_id);
}
app.post('/api/p/:pid/records', auth, can('admin', 'manager', 'engineer'), upload.array('photos', 8), wrap((req) => {
  const b = req.body, P = pid(req);
  const T = RECORD_TYPES[b.type]; if (!T) throw new Error('Loại biên bản không hợp lệ');
  let checklist = [];
  if (b.itp_id) { const itp = q.get('SELECT * FROM itps WHERE id=?', +b.itp_id); checklist = JSON.parse(itp.items).map((it) => ({ item: it, result: '', note: '' })); }
  if (b.checklist) checklist = JSON.parse(b.checklist);
  const n = q.get('SELECT COUNT(*) n FROM records WHERE project_id=? AND type=?', P, b.type).n + 1;
  const code = `BB-${b.type.toUpperCase().replace('_', '')}-${String(n).padStart(3, '0')}`;
  let conclusion = b.conclusion || '';
  if (b.type === 'bg_khuvuc' && b.plan_id) {
    const a = q.get("SELECT COUNT(*) n FROM defects WHERE plan_id=? AND status!='closed' AND cat='A'", +b.plan_id).n;
    conclusion = a ? `Không đồng ý bàn giao — còn ${a} lỗi loại A chưa đóng` : 'Đồng ý bàn giao (lỗi loại B/C còn lại xử lý theo danh mục kèm theo)';
  }
  const id = tx(() => {
    const r = q.run('INSERT INTO records(project_id, type, code, title, itp_id, task_id, plan_id, location, checklist, conclusion, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      P, b.type, code, b.title, b.itp_id || null, b.task_id || null, b.plan_id || null, b.location || '', JSON.stringify(checklist), conclusion, b.note || '', req.user.id);
    for (const [party, label] of T.signers) q.run('INSERT INTO record_signers(record_id, party, label) VALUES (?,?,?)', r.lastInsertRowid, party, label);
    return r.lastInsertRowid;
  });
  saveFiles(req, 'record', id, 'photo');
  return { id, code };
}));
app.put('/api/records/:id/checklist', auth, wrap((req) => {
  if (req.user.role === 'viewer') throw new Error('Tài khoản chỉ được xem');
  assertItemProject(req, 'records', req.params.id);
  const r = q.get('SELECT * FROM records WHERE id=?', +req.params.id);
  if (q.get('SELECT COUNT(*) n FROM record_signers WHERE record_id=? AND signed_at IS NOT NULL', r.id).n) throw new Error('Biên bản đã có chữ ký — không sửa nội dung');
  q.run('UPDATE records SET checklist=?, conclusion=?, note=? WHERE id=?', JSON.stringify(req.body.checklist || []), req.body.conclusion ?? r.conclusion, req.body.note ?? r.note, r.id);
  return { ok: true };
}));
app.post('/api/records/:id/sign', auth, wrap((req) => {
  assertItemProject(req, 'records', req.params.id);
  const r = q.get('SELECT * FROM records WHERE id=?', +req.params.id);
  const s = q.get('SELECT * FROM record_signers WHERE id=? AND record_id=?', +req.body.signer_id, r.id);
  if (!s) throw new Error('Không có ô ký');
  if (s.signed_at) throw new Error('Ô này đã ký');
  if (s.party !== req.user.party) throw new Error('Bạn không thuộc bên được ký ô này');
  if (req.user.role === 'viewer') throw new Error('Tài khoản chỉ xem không được ký');
  if (!String(req.body.sig || '').startsWith('data:image/png;base64,')) throw new Error('Thiếu chữ ký');
  const at = now();
  const code = crypto.createHash('sha256').update([r.id, r.code, r.checklist, r.conclusion, req.user.id, at].join('|')).digest('hex').slice(0, 10).toUpperCase();
  q.run('UPDATE record_signers SET user_id=?, signed_at=?, sig=?, verify=?, decision=? WHERE id=?', req.user.id, at, req.body.sig, code, req.body.decision || 'Đồng ý', s.id);
  const left = q.get('SELECT COUNT(*) n FROM record_signers WHERE record_id=? AND signed_at IS NULL', r.id).n;
  if (!left) q.run("UPDATE records SET status='done' WHERE id=?", r.id);
  log(req.user, 'record.sign', { record: r.code, verify: code });
  return { ok: true, verify: code, done: !left };
}));

// ---------- Hồ sơ trình duyệt: shop drawing · mẫu vật liệu · phòng mẫu · RFI · chuyển tài liệu ----------
const hasPos = (u, ...ps) => u.role === 'admin' || u.role === 'manager' || ps.includes(u.position);
const SUBPRE = { shopdrawing: 'SD', sample: 'MAU', mockup: 'MU', rfi: 'RFI', transmittal: 'TR', submittal: 'SUB' };
app.get('/api/p/:pid/rfis', auth, wrap((req) => {
  // Chuẩn hoá các bản ghi nhập từ AI có status='closed' hoặc đã có result A/B/C về status='answered'
  q.run("UPDATE rfis SET status='answered' WHERE project_id=? AND (status='closed' OR (status='open' AND result IN ('A','B','C')))", pid(req));
  return q.all('SELECT r.*, u.full_name creator, a.full_name answerer FROM rfis r LEFT JOIN users u ON u.id=r.created_by LEFT JOIN users a ON a.id=r.answered_by WHERE r.project_id=? ORDER BY r.status, r.id DESC', pid(req)).map((r) => ({ ...r, files: filesOf('rfi', r.id) }));
}));
app.post('/api/p/:pid/rfis', auth, upload.array('files', 8), wrap((req) => {
  if (req.user.role === 'viewer') throw new Error('Tài khoản chỉ được xem');
  const b = req.body, P = pid(req);
  const kind = SUBPRE[b.kind] ? b.kind : 'rfi';
  let rev = 0, code, o;
  if (b.resubmit_of) { o = q.get('SELECT * FROM rfis WHERE id=?', +b.resubmit_of); rev = o.rev + 1; code = o.code.replace(/-R\d+$/, '') + '-R' + rev; q.run("UPDATE rfis SET status='superseded' WHERE id=?", o.id); }
  else code = `${SUBPRE[kind]}-${String(q.get('SELECT COUNT(*) n FROM rfis WHERE project_id=? AND kind=? AND rev=0', P, kind).n + 1).padStart(3, '0')}`;
  const r = q.run('INSERT INTO rfis(project_id, kind, code, title, descr, to_party, due, rev, created_by, area, boq, trade, plan_date) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
    P, kind, code, b.title, b.descr || '', b.to_party || 'pmcs', b.due || null, rev, req.user.id, b.area || o?.area || '', b.boq || o?.boq || '', b.trade || o?.trade || '', b.plan_date || o?.plan_date || null);
  saveFiles(req, 'rfi', r.lastInsertRowid, 'attach');
  return { id: r.lastInsertRowid, code };
}));
app.post('/api/p/:pid/rfis/:id/respond', auth, upload.array('files', 8), wrap((req) => {
  if (req.user.role === 'viewer') throw new Error('Tài khoản chỉ được xem');
  const r = q.get('SELECT * FROM rfis WHERE id=? AND project_id=?', +req.params.id, pid(req));
  if (!r) throw new Error('Không tìm thấy hồ sơ thuộc dự án này');
  if (r.to_party !== req.user.party && req.user.role !== 'admin' && req.user.role !== 'manager') throw new Error('Chỉ bên nhận được trả lời');
  q.run("UPDATE rfis SET status='answered', response=?, result=?, answered_by=?, answered_at=? WHERE id=?", req.body.response || '', req.body.result || null, req.user.id, now(), r.id);
  saveFiles(req, 'rfi', r.id, 'response');
  return { ok: true };
}));

// ---------- Đặt hàng & sản xuất: Factory / Site / Blanket Order, mua ngoài ----------
app.get('/api/p/:pid/materials', auth, wrap((req) => {
  const rows = q.all('SELECT * FROM materials WHERE project_id=? ORDER BY type, boq', pid(req));
  // tình trạng hồ sơ trình duyệt liên kết (mã SD / mẫu)
  for (const m of rows) if (m.sub_ref) { const s2 = q.get("SELECT id, code, status, result FROM rfis WHERE project_id=? AND code LIKE ? || '%' ORDER BY rev DESC LIMIT 1", pid(req), m.sub_ref); m.sub = s2 || null; }
  return rows;
}));
const matFields = (b) => [b.boq, b.name, b.unit, +b.qty || 0, b.supplier, b.po, b.submittal || 'pending', b.need_date || null, +b.ordered || 0, b.note || '', b.type || 'purchase', b.order_date || null, b.sub_ref || '', b.trade || ''];
app.post('/api/p/:pid/materials', auth, wrap((req) => {
  if (!hasPos(req.user, 'Mua hàng', 'Xưởng')) throw new Error('Chỉ PM/CHT, Mua hàng hoặc Xưởng được tạo đơn hàng');
  const r = q.run('INSERT INTO materials(project_id, boq, name, unit, qty, supplier, po, submittal, need_date, ordered, note, type, order_date, sub_ref, trade) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', pid(req), ...matFields(req.body));
  return { id: r.lastInsertRowid };
}));
app.put('/api/materials/:id', auth, wrap((req) => {
  assertItemProject(req, 'materials', req.params.id);
  if (!hasPos(req.user, 'Mua hàng', 'Xưởng')) throw new Error('Chỉ PM/CHT, Mua hàng hoặc Xưởng được sửa đơn hàng');
  q.run('UPDATE materials SET boq=?, name=?, unit=?, qty=?, supplier=?, po=?, submittal=?, need_date=?, ordered=?, note=?, type=?, order_date=?, sub_ref=?, trade=? WHERE id=?', ...matFields(req.body), +req.params.id);
  return { ok: true };
}));
app.get('/api/materials/:id/log', auth, wrap((req) => {
  assertItemProject(req, 'materials', req.params.id);
  return q.all('SELECT d.*, u.full_name FROM deliveries d LEFT JOIN users u ON u.id=d.user_id WHERE material_id=? ORDER BY d.date DESC, d.id DESC', +req.params.id).map((d) => ({ ...d, files: filesOf('delivery', d.id) }));
}));
// kind: produced (xưởng báo SX xong) · fat (kiểm tra tại xưởng) · delivered (về công trình) · installed (đã lắp)
app.post('/api/p/:pid/materials/:id/move', auth, upload.array('photos', 4), wrap((req) => {
  assertItemProject(req, 'materials', req.params.id);
  const b = req.body, u = req.user;
  if (u.role === 'viewer' || u.party !== 'contractor') throw new Error('Chỉ nhà thầu cập nhật đơn hàng');
  const kind = ['produced', 'fat', 'delivered', 'installed'].includes(b.kind) ? b.kind : 'delivered';
  if (kind === 'produced' && !hasPos(u, 'Xưởng')) throw new Error('Chỉ Xưởng hoặc PM/CHT báo sản xuất');
  if (kind === 'fat') {
    if (!hasPos(u, 'QA/QC', 'Xưởng')) throw new Error('Chỉ QA/QC, Xưởng hoặc PM/CHT ghi kết quả FAT');
    q.run('UPDATE materials SET fat=?, fat_date=? WHERE id=?', b.result === 'fail' ? 'fail' : 'pass', b.date || A.today(), +req.params.id);
  } else q.run(`UPDATE materials SET ${kind}=${kind}+? WHERE id=?`, +b.qty || 0, +req.params.id);
  const r = q.run('INSERT INTO deliveries(material_id, date, qty, kind, note, user_id) VALUES (?,?,?,?,?,?)', +req.params.id, b.date || A.today(), kind === 'fat' ? 0 : +b.qty || 0, kind === 'fat' ? 'fat_' + (b.result === 'fail' ? 'fail' : 'pass') : kind, b.note || '', u.id);
  saveFiles(req, 'delivery', r.lastInsertRowid, 'doc');
  return { ok: true };
}));

// ---------- Nhân lực hằng ngày & chấm công (ManPower) ----------
app.get('/api/p/:pid/manpower', auth, wrap((req) => {
  const to = req.query.to || A.today(), from = req.query.from || to;
  return q.all('SELECT m.*, u.full_name FROM manpower m LEFT JOIN users u ON u.id=m.user_id WHERE m.project_id=? AND m.date BETWEEN ? AND ? ORDER BY m.date DESC, m.team', pid(req), from, to);
}));
app.get('/api/p/:pid/manpower/trend', auth, wrap((req) => q.all(`SELECT date, SUM(workers) workers, SUM(night) night, SUM(ot_workers) ot_workers, SUM(ot_hours) ot_hours,
   SUM(CASE WHEN party='sub' THEN workers + night ELSE 0 END) sub FROM manpower WHERE project_id=? AND date >= ? GROUP BY date ORDER BY date`, pid(req), A.n2d(A.d2n(A.today()) - 29))));
app.post('/api/p/:pid/manpower', auth, wrap((req) => {
  if (req.user.role === 'viewer' || !['contractor', 'sub'].includes(req.user.party)) throw new Error('Chỉ nhà thầu / thầu phụ khai nhân lực');
  const b = req.body;
  const r = q.run('INSERT INTO manpower(project_id, date, team, trade, party, workers, night, ot_workers, ot_hours, note, user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    pid(req), b.date || A.today(), b.team, b.trade || '', req.user.party === 'sub' ? 'sub' : (b.party || 'contractor'), +b.workers || 0, +b.night || 0, +b.ot_workers || 0, +b.ot_hours || 0, b.note || '', req.user.id);
  return { id: r.lastInsertRowid };
}));
app.delete('/api/manpower/:id', auth, wrap((req) => {
  assertItemProject(req, 'manpower', req.params.id);
  const m = q.get('SELECT * FROM manpower WHERE id=?', +req.params.id);
  if (!m || (m.user_id !== req.user.id && !['admin', 'manager'].includes(req.user.role))) throw new Error('Không được xoá');
  q.run('DELETE FROM manpower WHERE id=?', m.id); return { ok: true };
}));

// ---------- Sản lượng & thanh toán (QS) ----------
const qsAllowed = (u) => u.party !== 'sub';
function qsData(P) {
  const p = q.get('SELECT * FROM projects WHERE id=?', P);
  const tasks = A.loadTasks(P);
  const boqValue = tasks.reduce((a, t) => a + t.qty * (t.unit_price || 0), 0);
  const contract = p.contract_value || boqValue;
  const done = tasks.reduce((a, t) => a + Math.min(t.done_qty, t.qty) * (t.unit_price || 0), 0);
  const planned = tasks.reduce((a, t) => a + t.qty * t.plan_pct * (t.unit_price || 0), 0);
  const trades = {};
  for (const t of tasks) { const k = t.trade || 'Khác'; trades[k] = trades[k] || { trade: k, value: 0, done: 0, plan: 0 }; trades[k].value += t.qty * (t.unit_price || 0); trades[k].done += Math.min(t.done_qty, t.qty) * (t.unit_price || 0); trades[k].plan += t.qty * t.plan_pct * (t.unit_price || 0); }
  // sản lượng theo tuần (12 tuần gần nhất)
  const tn = A.d2n(A.today()), m0 = tn - ((new Date(tn * 864e5).getUTCDay() + 6) % 7);
  const weekly = [];
  for (let k = 11; k >= 0; k--) {
    const ws = A.n2d(m0 - 7 * k), we = A.n2d(m0 - 7 * k + 6);
    const v = q.get('SELECT COALESCE(SUM(r.qty * t.unit_price),0) v FROM reports r JOIN tasks t ON t.id=r.task_id WHERE r.project_id=? AND r.date BETWEEN ? AND ?', P, ws, we).v;
    weekly.push({ week: ws, value: v });
  }
  const pays = q.all('SELECT * FROM payments WHERE project_id=? ORDER BY no', P);
  const sum = (k) => pays.reduce((a, x) => a + (x[k] || 0), 0);
  return { contract, boqValue, done, planned, trades: Object.values(trades), weekly, payments: pays,
    claimed: sum('claimed'), approved: pays.reduce((a, x) => a + (x.approved ?? 0), 0), paid: sum('paid') };
}
app.get('/api/p/:pid/qs', auth, wrap((req) => { if (!qsAllowed(req.user)) throw new Error('Không có quyền xem sản lượng'); return qsData(pid(req)); }));
app.post('/api/p/:pid/payments', auth, wrap((req) => {
  if (!hasPos(req.user, 'QS') || req.user.party !== 'contractor') throw new Error('Chỉ QS hoặc PM lập hồ sơ thanh toán');
  const b = req.body, P = pid(req);
  const no = q.get('SELECT COALESCE(MAX(no),0)+1 n FROM payments WHERE project_id=?', P).n;
  const r = q.run('INSERT INTO payments(project_id, no, period_to, claimed, status, submit_date, note, created_by) VALUES (?,?,?,?,?,?,?,?)', P, no, b.period_to, +b.claimed || 0, b.submit_date ? 'submitted' : 'draft', b.submit_date || null, b.note || '', req.user.id);
  return { id: r.lastInsertRowid, no };
}));
app.put('/api/payments/:id', auth, wrap((req) => {
  assertItemProject(req, 'payments', req.params.id);
  const u = req.user, b = req.body, x = q.get('SELECT * FROM payments WHERE id=?', +req.params.id);
  const isQS = hasPos(u, 'QS') && u.party === 'contractor';
  if (!isQS && !(u.party === 'pmcs' || u.party === 'owner')) throw new Error('Không có quyền');
  if (b.action === 'submit' && isQS) q.run("UPDATE payments SET status='submitted', submit_date=?, claimed=? WHERE id=?", b.date || A.today(), +b.claimed || x.claimed, x.id);
  else if (b.action === 'approve') q.run("UPDATE payments SET status='approved', approved=?, approve_date=? WHERE id=?", +b.approved || 0, b.date || A.today(), x.id);
  else if (b.action === 'paid' && isQS) q.run("UPDATE payments SET status='paid', paid=?, paid_date=? WHERE id=?", +b.paid || 0, b.date || A.today(), x.id);
  else throw new Error('Thao tác không hợp lệ');
  log(u, 'payment.' + b.action, { no: x.no, ...b });
  return { ok: true };
}));

// ---------- Tổng quan các dự án (BGĐ) ----------
app.get('/api/portfolio', auth, noGuest, wrap((req) => {
  const u = req.user;
  if (u.party !== 'contractor' || !(u.role === 'admin' || ['BGĐ', 'PM'].includes(u.position))) throw new Error('Chỉ BGĐ / PM xem tổng quan các dự án');
  const t = A.today();
  return q.all('SELECT * FROM projects ORDER BY id').map((p) => {
    const an = A.analysis(p.id);
    const qs = qsData(p.id);
    return { id: p.id, code: p.code, name: p.name, package: p.package, finish: p.finish, ev: an.es.EV, pv: an.es.PV, spi: an.es.spi, forecast: an.es.forecast, slip: an.es.slip_days,
      contract: qs.contract, done: qs.done, paid: qs.paid, approved: qs.approved,
      catA: q.get("SELECT COUNT(*) n FROM defects WHERE project_id=? AND status!='closed' AND cat='A'", p.id).n,
      sub_over: q.get("SELECT COUNT(*) n FROM rfis WHERE project_id=? AND status='open' AND due < ?", p.id, t).n,
      ord_late: q.get('SELECT COUNT(*) n FROM materials WHERE project_id=? AND need_date < ? AND delivered < qty', p.id, t).n,
      man: q.get('SELECT COALESCE(SUM(workers+night),0) n FROM manpower WHERE project_id=? AND date=?', p.id, t).n };
  });
}));

// ---------- Kế hoạch tuần (Last Planner) & khó khăn ----------
const monday = (d) => { const n = A.d2n(d); const wd = (new Date(n * 86400000).getUTCDay() + 6) % 7; return A.n2d(n - wd); };
app.get('/api/p/:pid/lookahead', auth, wrap((req) => {
  const P = pid(req), t = A.today(), w0 = monday(req.query.week || t);
  const tasks = A.loadTasks(P);
  const weeks = [0, 1, 2].map((k) => A.n2d(A.d2n(w0) + 7 * k));
  const end = A.n2d(A.d2n(w0) + 20);
  const rows = tasks.filter((x) => x.pct < 1 && x.start <= end && x.finish >= w0).map((x) => {
    const daysLeft = Math.max(1, A.d2n(x.finish) - A.d2n(t) + 1);
    const remain = Math.max(0, x.qty - x.done_qty);
    const c = q.all('SELECT week, qty, reason FROM commitments WHERE task_id=? AND week IN (?,?,?)', x.id, ...weeks);
    return { id: x.id, wbs: x.wbs, name: x.name, trade: x.trade, block: x.block, level: x.level, unit: x.unit, qty: x.qty, done: x.done_qty, pct: x.pct, plan_pct: x.plan_pct, start: x.start, finish: x.finish, remain, per_day: +(remain / daysLeft).toFixed(2), state: x.state, commit: Object.fromEntries(c.map((r) => [r.week, r])) };
  });
  return { weeks, rows };
}));
app.post('/api/p/:pid/commitments', auth, can('admin', 'manager'), wrap((req) => {
  const b = req.body;
  assertItemProject(req, 'tasks', b.task_id);
  q.run('INSERT INTO commitments(project_id, task_id, week, qty, reason) VALUES (?,?,?,?,?) ON CONFLICT(task_id, week) DO UPDATE SET qty=excluded.qty, reason=COALESCE(excluded.reason, reason)', pid(req), +b.task_id, monday(b.week), +b.qty || 0, b.reason ?? null);
  return { ok: true };
}));
app.get('/api/p/:pid/ppc', auth, wrap((req) => {
  const P = pid(req), w0 = monday(A.today());
  const out = [];
  for (let k = 8; k >= 1; k--) {
    const w = A.n2d(A.d2n(w0) - 7 * k), we = A.n2d(A.d2n(w) + 6);
    const cs = q.all(`SELECT c.*, t.name, t.wbs, t.unit, (SELECT COALESCE(SUM(qty),0) FROM reports r WHERE r.task_id=c.task_id AND r.date BETWEEN ? AND ?) actual
      FROM commitments c JOIN tasks t ON t.id=c.task_id WHERE c.project_id=? AND c.week=? AND c.qty>0`, w, we, P, w);
    const done = cs.filter((c) => c.actual >= c.qty * 0.999).length;
    out.push({ week: w, total: cs.length, done, ppc: cs.length ? done / cs.length : null, misses: cs.filter((c) => c.actual < c.qty * 0.999) });
  }
  const reasons = {};
  for (const w of out) for (const m of w.misses) { const r = m.reason || 'Chưa ghi lý do'; reasons[r] = (reasons[r] || 0) + 1; }
  return { weeks: out, reasons };
}));
app.get('/api/p/:pid/constraints', auth, wrap((req) => q.all('SELECT c.*, t.name task_name, t.wbs FROM constraints_ c LEFT JOIN tasks t ON t.id=c.task_id WHERE c.project_id=? ORDER BY c.status, c.due', pid(req))));
app.post('/api/p/:pid/constraints', auth, wrap((req) => {
  if (req.user.role === 'viewer') throw new Error('Tài khoản chỉ được xem');
  const b = req.body;
  const r = q.run('INSERT INTO constraints_(project_id, task_id, title, kind, owner, due) VALUES (?,?,?,?,?,?)', pid(req), b.task_id || null, b.title, b.kind || '', b.owner || '', b.due || null);
  return { id: r.lastInsertRowid };
}));
app.put('/api/constraints/:id', auth, wrap((req) => {
  if (req.user.role === 'viewer') throw new Error('Tài khoản chỉ được xem');
  assertItemProject(req, 'constraints_', req.params.id);
  q.run('UPDATE constraints_ SET status=? WHERE id=?', req.body.status, +req.params.id);
  return { ok: true };
}));

// ---------- Nhập / xuất dữ liệu bằng Excel ----------
const IMP = require('./importer');
IMP.hash = hash;
const upMem = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
const xlsxSend = (res, buf, name) => { res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`); res.send(buf); };
app.get('/api/p/:pid/import/template', auth, can('admin', 'manager'), wrap((req, res) => xlsxSend(res, IMP.buildBook(pid(req), false, req.user.role === 'admin'), 'Mau nhap du lieu.xlsx')));
app.get('/api/p/:pid/export.xlsx', auth, can('admin', 'manager'), wrap((req, res) => {
  const p = q.get('SELECT code FROM projects WHERE id=?', pid(req));
  xlsxSend(res, IMP.buildBook(pid(req), true, req.user.role === 'admin'), `Du lieu ${String(p.code).replace(/[^\w-]/g, '_')} ${A.today()}.xlsx`);
}));
app.post('/api/p/:pid/import', auth, can('admin', 'manager'), upMem.single('file'), wrap((req) => {
  if (!req.file) throw new Error('Chưa chọn file');
  if (!/\.(xlsx|xlsm|xls)$/i.test(req.file.originalname)) throw new Error('Chỉ nhận file Excel (.xlsx)');
  const book = IMP.readBook(req.file.buffer);
  if (!Object.keys(book).length) throw new Error('Không tìm thấy sheet nào đúng mẫu — tải file mẫu và giữ nguyên tên sheet, dòng tiêu đề');
  const out = IMP.processAll(pid(req), book, req.user, req.body.dry === '1');
  if (out.applied) log(req.user, 'import', out.sheets.map((s) => `${s.name}: +${s.insert} ~${s.update}`).join('; '));
  return out;
}));

// ---------- Đồng bộ form Alliance: tracker 04/05/07/08, MA/SD, Project Performance Report ----------
const TRK = require('./trackers');
const PERF = require('./perf');
const isMgr = (u) => u.party === 'contractor' && (u.role === 'admin' || u.role === 'manager' || ['PM', 'BGĐ', 'CHT'].includes(u.position));
app.post('/api/p/:pid/import-tracker', auth, can('admin', 'manager'), upMem.array('files', 10), wrap((req) => {
  if (!req.files?.length) throw new Error('Chưa chọn file');
  const out = [];
  for (const f of req.files) {
    if (!/\.(xlsx|xlsm|xls)$/i.test(f.originalname)) { out.push({ file: f.originalname, error: 'Không phải file Excel' }); continue; }
    const wb = TRK.readFile(f.buffer);
    const found = TRK.detect(wb, f.originalname);
    if (!found.length) { out.push({ file: f.originalname, error: 'Không nhận ra mẫu tracker (cần sheet PRODUCTION, SUPP-SUBCON, CASH-IN, Quotation hoặc danh sách trình mẫu/SD)' }); continue; }
    out.push({ file: f.originalname, sheets: TRK.apply(pid(req), req.user, found, req.body.dry === '1') });
  }
  if (req.body.dry !== '1') log(req.user, 'import.tracker', out.map((o) => o.file).join(', '));
  return { applied: req.body.dry !== '1', files: out };
}));
app.get('/api/p/:pid/tracker/:kind.xlsx', auth, wrap((req, res) => {
  if (req.user.party === 'sub' && ['ipc', 'vo'].includes(req.params.kind)) throw new Error('Không có quyền');
  const { buf, name } = TRK.exportTracker(pid(req), req.params.kind);
  const p = q.get('SELECT code FROM projects WHERE id=?', pid(req));
  xlsxSend(res, buf, `${name} ${String(p.code).replace(/[^\w-]/g, '_')} ${A.today()}.xlsx`);
}));
app.get('/api/p/:pid/perf', auth, wrap((req) => { if (req.user.party === 'sub') throw new Error('Không có quyền'); return PERF.perfData(pid(req), req.query.date || A.today()); }));
app.get('/api/p/:pid/perf.xlsx', auth, wrap((req, res) => {
  if (req.user.party === 'sub') throw new Error('Không có quyền');
  const d = PERF.perfData(pid(req), req.query.date || A.today());
  xlsxSend(res, PERF.buildXlsx(d), `Project Performance Report ${String(d.project.code).replace(/[^\w-]/g, '_')} ${d.date}.xlsx`);
}));
app.put('/api/p/:pid/perf', auth, wrap((req) => {
  if (!isMgr(req.user) && req.user.position !== 'QS') throw new Error('Chỉ PM / CHT / QS cập nhật báo cáo');
  const date = req.body.date || A.today();
  const cur = JSON.parse(q.get('SELECT data FROM perf_reports WHERE project_id=? AND date=?', pid(req), date)?.data || '{}');
  const data = { ...cur, ...(req.body.data || {}) };
  for (const k of Object.keys(data)) if (data[k] === null) delete data[k];
  q.run("INSERT INTO perf_reports(project_id, date, data, updated_by) VALUES (?,?,?,?) ON CONFLICT(project_id, date) DO UPDATE SET data=excluded.data, updated_by=excluded.updated_by, updated=datetime('now','+7 hours')", pid(req), date, JSON.stringify(data), req.user.id);
  return { ok: true };
}));
app.post('/api/p/:pid/crit', auth, wrap((req) => { if (!isMgr(req.user)) throw new Error('Không có quyền'); const b = req.body; const r = q.run('INSERT INTO crit_tasks(project_id, task, category, descr, sort) VALUES (?,?,?,?,999)', pid(req), b.task, b.category || '', b.descr || ''); return { id: r.lastInsertRowid }; }));
app.put('/api/crit/:id', auth, wrap((req) => { assertItemProject(req, 'crit_tasks', req.params.id); if (!isMgr(req.user)) throw new Error('Không có quyền'); const b = req.body; q.run('UPDATE crit_tasks SET pct=?, deadline=?, issue=?, solution=? WHERE id=?', Math.max(0, Math.min(1, +b.pct || 0)), b.deadline || null, b.issue || '', b.solution || '', +req.params.id); return { ok: true }; }));
app.post('/api/p/:pid/handover-in', auth, wrap((req) => { if (!isMgr(req.user)) throw new Error('Không có quyền'); const b = req.body; const r = q.run('INSERT INTO handover_in(project_id, area, masonry, mep, facade, date, issue, sort) VALUES (?,?,?,?,?,?,?,999)', pid(req), b.area, b.masonry ? 1 : 0, b.mep ? 1 : 0, b.facade ? 1 : 0, b.date || null, b.issue || ''); return { id: r.lastInsertRowid }; }));
app.put('/api/handover-in/:id', auth, wrap((req) => { assertItemProject(req, 'handover_in', req.params.id); if (!isMgr(req.user)) throw new Error('Không có quyền'); const b = req.body; q.run('UPDATE handover_in SET masonry=?, mep=?, facade=?, date=? WHERE id=?', b.masonry ? 1 : 0, b.mep ? 1 : 0, b.facade ? 1 : 0, b.date || null, +req.params.id); return { ok: true }; }));
app.delete('/api/handover-in/:id', auth, wrap((req) => { assertItemProject(req, 'handover_in', req.params.id); if (!isMgr(req.user)) throw new Error('Không có quyền'); q.run('DELETE FROM handover_in WHERE id=?', +req.params.id); return { ok: true }; }));
// Phát sinh (VO)
const canVO = (u) => u.party === 'contractor' && (u.role === 'admin' || u.role === 'manager' || ['QS', 'PM'].includes(u.position));
app.get('/api/p/:pid/vos', auth, wrap((req) => { if (req.user.party === 'sub') throw new Error('Không có quyền'); return q.all('SELECT * FROM vos WHERE project_id=? ORDER BY sort, id', pid(req)); }));
const voVals = (b) => [b.pmi || '', b.descr, b.si || '', b.status || 'N', b.type || 'V', b.category || '', +b.rough || null, b.submit_date || null, +b.submitted || null, +b.qs_approved || null, +b.client_approved || null, b.vo_ref || '', b.approve_date || null, b.note || ''];
app.post('/api/p/:pid/vos', auth, wrap((req) => { if (!canVO(req.user)) throw new Error('Chỉ QS / PM quản lý phát sinh'); const r = q.run('INSERT INTO vos(project_id, pmi, descr, si, status, type, category, rough, submit_date, submitted, qs_approved, client_approved, vo_ref, approve_date, note, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,999)', pid(req), ...voVals(req.body)); return { id: r.lastInsertRowid }; }));
app.put('/api/vos/:id', auth, wrap((req) => { assertItemProject(req, 'vos', req.params.id); if (!canVO(req.user)) throw new Error('Chỉ QS / PM quản lý phát sinh'); q.run('UPDATE vos SET pmi=?, descr=?, si=?, status=?, type=?, category=?, rough=?, submit_date=?, submitted=?, qs_approved=?, client_approved=?, vo_ref=?, approve_date=?, note=? WHERE id=?', ...voVals(req.body), +req.params.id); return { ok: true }; }));
app.delete('/api/vos/:id', auth, wrap((req) => { assertItemProject(req, 'vos', req.params.id); if (!canVO(req.user)) throw new Error('Không có quyền'); q.run('DELETE FROM vos WHERE id=?', +req.params.id); return { ok: true }; }));
// Khâu sản xuất (05 Production Tracking)
app.put('/api/p/:pid/materials/:id/stages', auth, wrap((req) => {
  assertItemProject(req, 'materials', req.params.id);
  if (!hasPos(req.user, 'Xưởng', 'QA/QC')) throw new Error('Chỉ Xưởng hoặc PM/CHT cập nhật khâu sản xuất');
  const b = req.body, m = q.get('SELECT * FROM materials WHERE id=? AND project_id=?', +req.params.id, pid(req));
  if (!m) throw new Error('Không tìm thấy đơn hàng thuộc dự án này');
  const v = ['st_mat', 'st_blank', 'st_finish', 'st_pack'].map((k) => Math.max(0, Math.min(m.qty, +b[k] || 0)));
  q.run('UPDATE materials SET st_mat=?, st_blank=?, st_finish=?, st_pack=?, produced=?, issue=? WHERE id=?', ...v, v[3], b.issue ?? m.issue, m.id);
  q.run("INSERT INTO deliveries(material_id, date, qty, kind, note, user_id) VALUES (?,?,?,'produced',?,?)", m.id, A.today(), v[3], `Cập nhật khâu SX: vật tư ${v[0]} · tạo phôi ${v[1]} · hoàn thiện ${v[2]} · đóng gói ${v[3]}`, req.user.id);
  return { ok: true };
}));
app.put('/api/p/:pid/materials/:id/steps', auth, wrap((req) => {
  assertItemProject(req, 'materials', req.params.id);
  if (!hasPos(req.user, 'Mua hàng', 'QS')) throw new Error('Chỉ Mua hàng hoặc PM/CHT cập nhật bước mua hàng');
  const steps = (req.body.steps || []).slice(0, 8).map((x) => (x ? 1 : 0));
  q.run('UPDATE materials SET steps=?, status_note=?, contract_no=COALESCE(?, contract_no) WHERE id=? AND project_id=?', JSON.stringify(steps), req.body.status_note || '', req.body.contract_no || null, +req.params.id, pid(req));
  return { ok: true };
}));

// ---------- Tạo, lập & điều chỉnh tiến độ CPM theo mẫu chuẩn Alliance ----------
const SB = require('./scheduleBuilder');
app.get('/api/schedule/templates', auth, wrap(() => SB.TEMPLATES));
app.post('/api/p/:pid/schedule/preview', auth, can('admin', 'manager'), wrap((req) => SB.generateFromTemplate(req.body || {})));
app.post('/api/p/:pid/schedule/boq-preview', auth, can('admin', 'manager'), upMem.single('file'), wrap((req) => {
  if (!req.file) throw new Error('Chưa chọn file BOQ Excel');
  return SB.generateFromBoqBuffer(req.file.buffer, {
    start: req.body?.start || A.today(),
    factor: +(req.body?.factor || 1),
    cal7: req.body?.cal7 !== '0',
  });
}));
app.post('/api/p/:pid/schedule/apply', auth, can('admin', 'manager'), wrap((req) => {
  const { tasks, mode } = req.body || {};
  if (!Array.isArray(tasks) || !tasks.length) throw new Error('Danh sách công tác trống');
  const out = SB.applyGeneratedTasks(pid(req), tasks, mode === 'append' ? 'append' : 'replace');
  log(req.user, 'schedule.apply', `${mode || 'replace'} ${out.count} tasks`);
  return out;
}));
app.post('/api/p/:pid/schedule/bulk-adjust', auth, can('admin', 'manager'), wrap((req) => {
  const out = SB.bulkUpdateAndRecalc(pid(req), req.user, req.body || {});
  log(req.user, 'schedule.adjust', { count: (req.body?.items || []).length, recalc: !!req.body?.recalcCpm, shift: req.body?.shiftDays || 0 });
  return out;
}));

// ---------- Liên kết & Tự động đồng bộ Google Sheets ----------
const GS = require('./gsheetSync');
app.get('/api/p/:pid/gsheets', auth, wrap((req) => GS.listLinks(pid(req))));
app.post('/api/p/:pid/gsheets', auth, can('admin', 'manager'), wrap((req) => {
  const row = GS.addLink(pid(req), req.user, req.body || {});
  log(req.user, 'gsheet.add', row.name);
  return row;
}));
app.delete('/api/p/:pid/gsheets/:id', auth, can('admin', 'manager'), wrap((req) => GS.deleteLink(pid(req), req.params.id)));
app.post('/api/p/:pid/gsheets/:id/sync', auth, can('admin', 'manager', 'engineer'), async (req, res) => {
  try {
    const link = GS.listLinks(pid(req)).find((x) => x.id === +req.params.id);
    if (!link) return res.status(404).json({ error: 'Không tìm thấy liên kết Google Sheet' });
    const dry = Boolean(req.body?.dry);
    const out = await GS.syncOneLink(pid(req), req.user, link, dry);
    if (!dry) log(req.user, 'gsheet.sync', `${link.name}: ${out.summary}`);
    return res.json(out);
  } catch (e) {
    console.error('GSheet sync error:', e);
    return res.status(400).json({ error: e.message || 'Không thể đồng bộ Google Sheet' });
  }
});
app.post('/api/p/:pid/gsheets/sync-all', auth, can('admin', 'manager'), async (req, res) => {
  try {
    const links = GS.listLinks(pid(req));
    const results = [];
    for (const link of links) {
      try {
        results.push(await GS.syncOneLink(pid(req), req.user, link, false));
      } catch (err) {
        results.push({ id: link.id, name: link.name, error: err.message });
      }
    }
    log(req.user, 'gsheet.sync_all', `${results.length} sheets`);
    return res.json({ ok: true, results });
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
});

// ---------- Nhập số liệu & tính toán tự động bằng AI ----------
const AI = require('./aiImport');
app.get('/api/ai/status', auth, wrap(() => {
  const cfg = AI.getAiConfig();
  return { hasKey: Boolean(cfg.apiKey), provider: cfg.provider, model: cfg.model, source: cfg.source };
}));
app.post('/api/ai/key', auth, noGuest, can('admin', 'manager'), wrap((req) => {
  const keyParam = req.body?.keepKey ? undefined : (req.body?.key ?? '');
  AI.setAiKey(keyParam, req.body?.provider || '', req.body?.model || '');
  const cfg = AI.getAiConfig();
  log(req.user, 'ai.key', cfg.apiKey ? `set:${cfg.provider}:${cfg.model}` : 'clear');
  return { ok: true, hasKey: Boolean(cfg.apiKey), provider: cfg.provider, model: cfg.model, source: cfg.source };
}));
app.post('/api/p/:pid/ai-import/analyze', auth, can('admin', 'manager', 'engineer'), upMem.array('files', 5), async (req, res) => {
  try {
    const rawText = req.body?.rawText || '';
    const instruction = req.body?.instruction || '';
    if ((!req.files || !req.files.length) && !rawText.trim()) {
      return res.status(400).json({ error: 'Vui lòng chọn ít nhất 1 file số liệu (Excel, PDF, Ảnh) hoặc dán nội dung báo cáo!' });
    }
    const result = await AI.analyzeWithAi(pid(req), req.files || [], rawText, instruction);
    return res.json(result);
  } catch (e) {
    console.error('AI analyze error:', e);
    return res.status(400).json({ error: e.message || 'Không thể phân tích file bằng AI' });
  }
});
app.post('/api/p/:pid/ai-import/apply', auth, can('admin', 'manager', 'engineer'), wrap((req) => {
  const out = AI.applyAiData(pid(req), req.user, req.body || {});
  log(req.user, 'ai.import', out.stats);
  return out;
}));
app.post('/api/projects/parse-contract', auth, noGuest, can('admin', 'manager'), upMem.array('files', 5), async (req, res) => {
  try {
    const out = await AI.parseContractInfo(req.files || [], req.body?.rawText || '');
    return res.json(out);
  } catch (e) {
    console.error('Contract parse error:', e);
    return res.status(400).json({ error: e.message || 'Không đọc được thông tin từ file hợp đồng' });
  }
});

// ---------- Cầu nối Tiến độ CPM Pro (:3456) ↔ Quản lý dự án Alliance (Kế hoạch vs Thực tế) ----------
const CPM = require('./cpmBridge');
app.get('/api/cpm/remote-projects', auth, noGuest, can('admin', 'manager'), async (req, res) => {
  try {
    const out = await CPM.listRemoteCpmProjects(req.query.url || CPM.DEFAULT_CPM_URL);
    const bindings = new Map(CPM.listAllCpmBindings().map((b) => [b.cpm_project_id, b]));
    out.projects = (out.projects || []).map((p) => {
      const b = bindings.get(p.id);
      return b ? { ...p, linked_alliance_id: b.project_id, linked_alliance_code: b.code, linked_alliance_name: b.name } : p;
    });
    return res.json(out);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
});
app.get('/api/cpm/admin-url', auth, noGuest, can('admin'), async (req, res) => {
  try {
    const out = await CPM.getAdminOpenUrl(req.query.url || CPM.DEFAULT_CPM_URL);
    return res.json(out);
  } catch (e) {
    return res.status(400).json({ error: 'Không kết nối được máy chủ Tiến độ CPM Pro: ' + e.message });
  }
});
app.get('/api/p/:pid/cpm/open-url', auth, async (req, res) => {
  try {
    const out = await CPM.issueProjectOpenUrl(pid(req), req.user);
    return res.json(out);
  } catch (e) {
    return res.status(e.status || 400).json({ error: e.message || 'Không mở được link CPM riêng cho dự án này' });
  }
});
app.get('/api/p/:pid/cpm/reconcile', auth, wrap((req) => CPM.reconcilePlanVsActual(pid(req))));
app.post('/api/p/:pid/cpm/link-pull', auth, noGuest, can('admin', 'manager'), async (req, res) => {
  try {
    const b = req.body || {};
    const cpmUrl = b.cpmUrl || CPM.DEFAULT_CPM_URL;
    const cpmProjectId = b.cpmProjectId || CPM.getLink(pid(req))?.cpm_project_id;
    if (!cpmProjectId) return res.status(400).json({ error: 'Vui lòng chọn 1 dự án từ Tiến độ CPM Pro để liên kết' });
    const conflict = CPM.checkExclusiveCpmLink(pid(req), cpmProjectId);
    if (conflict && !b.forceReassign) {
      return res.status(409).json({
        error: `Kế hoạch CPM này đang được gắn riêng cho dự án ${conflict.code} (${conflict.name}). Mỗi dự án chỉ được gắn với CPM riêng của dự án đó!`,
        conflict,
      });
    }
    if (conflict && b.forceReassign) {
      q.run('DELETE FROM cpm_plan_links WHERE project_id=?', conflict.project_id);
    }
    const full = await CPM.fetchCpmProjectFull(cpmProjectId, cpmUrl);
    const snap = CPM.buildPlanSnapshot(full.projData, full.bundle);
    CPM.saveLink(pid(req), req.user, { cpmUrl, cpmProjectId, plan: snap, lastPull: now() });
    const syncStats = (b.syncTasks || b.syncProcurement || b.syncSubmittals || b.syncMeta)
      ? CPM.applyPlanToAlliance(pid(req), req.user, snap, {
          syncTasks: Boolean(b.syncTasks),
          syncProcurement: Boolean(b.syncProcurement),
          syncSubmittals: Boolean(b.syncSubmittals),
          syncMeta: Boolean(b.syncMeta),
        })
      : null;
    log(req.user, 'cpm.pull', { cpmProjectId, source: full.source, syncStats });
    return res.json({ ok: true, source: full.source, syncStats, reconcile: CPM.reconcilePlanVsActual(pid(req)) });
  } catch (e) {
    console.error('CPM pull error:', e);
    return res.status(400).json({ error: e.message || 'Không kéo được kế hoạch từ CPM Pro' });
  }
});
app.post('/api/p/:pid/cpm/upload-backup', auth, can('admin', 'manager'), upMem.single('file'), wrap((req) => {
  if (!req.file) throw new Error('Chưa chọn file sao lưu JSON (.json) từ Tiến độ CPM Pro');
  let parsed;
  try { parsed = JSON.parse(req.file.buffer.toString('utf8')); } catch { throw new Error('File không phải định dạng JSON hợp lệ'); }
  const projects = Array.isArray(parsed.projects) ? parsed.projects : (parsed.id && parsed.tasks ? [parsed] : []);
  if (!projects.length) throw new Error('File JSON không chứa danh sách dự án CPM Pro');
  const bundles = parsed.bundles || {};
  const targetId = req.body?.cpmProjectId || projects[0].id;
  if (req.body?.listOnly === '1') {
    return {
      projects: projects.map((p) => ({
        id: p.id,
        code: p.info?.code || p.code || '',
        name: p.name || '',
        taskCount: (p.tasks || []).length,
      })),
    };
  }
  const chosen = projects.find((p) => p.id === targetId) || projects[0];
  const chosenBundle = bundles[chosen.id] || {};
  // Nạp luôn vào CPM Pro tích hợp (/cpm) để mở trực tiếp trên Vercel / Cloud
  CPM.importBackupIntoBuiltin(chosen, chosenBundle, req.user?.full_name || 'Alliance QLDA');
  if (cloudSync.enabled) {
    cloudSync.pushDb(cpmStore.DB_PATH, cpmStore.checkpoint, 'db:cpm.db').catch((e) => console.error('CPM backup push err:', e));
  }
  const snap = CPM.buildPlanSnapshot(chosen, chosenBundle);
  CPM.saveLink(pid(req), req.user, {
    cpmUrl: req.body?.cpmUrl || '/cpm',
    cpmProjectId: chosen.id,
    plan: snap,
    lastPull: now(),
  });
  const syncStats = (req.body?.syncTasks === '1' || req.body?.syncProcurement === '1' || req.body?.syncSubmittals === '1' || req.body?.syncMeta === '1')
    ? CPM.applyPlanToAlliance(pid(req), req.user, snap, {
        syncTasks: req.body?.syncTasks === '1',
        syncProcurement: req.body?.syncProcurement === '1',
        syncSubmittals: req.body?.syncSubmittals === '1',
        syncMeta: req.body?.syncMeta === '1',
      })
    : null;
  log(req.user, 'cpm.upload_backup', { cpmProjectId: chosen.id, syncStats });
  return { ok: true, source: 'backup-json', syncStats, reconcile: CPM.reconcilePlanVsActual(pid(req)) };
}));
app.post('/api/p/:pid/cpm/push-actuals', auth, noGuest, can('admin', 'manager'), async (req, res) => {
  try {
    const out = await CPM.pushActualsToCpm(pid(req), req.user, req.body || {});
    log(req.user, 'cpm.push_actuals', out);
    return res.json({ ...out, reconcile: CPM.reconcilePlanVsActual(pid(req)) });
  } catch (e) {
    console.error('CPM push error:', e);
    return res.status(400).json({ error: e.message || 'Không đẩy được thực tế sang CPM Pro' });
  }
});
app.delete('/api/p/:pid/cpm/link', auth, noGuest, can('admin', 'manager'), wrap((req) => {
  q.run('DELETE FROM cpm_plan_links WHERE project_id=?', pid(req));
  log(req.user, 'cpm.unlink', pid(req));
  return { ok: true };
}));

// ---------- Báo cáo tổng hợp (HTML in ra PDF) ----------
app.get('/api/p/:pid/summary', auth, wrap((req) => require('./summary')(pid(req), req.query.date || A.today(), req.query.period || 'day', req.user)));

// ---------- Tiến độ CPM Pro tích hợp trực tiếp tại /cpm (cùng server & Cloud Neon) ----------
app.use('/cpm', require('./cpmRouter'));

// ---------- Giao diện ----------
app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html' }));
app.get(/^\/(?!api|uploads|cpm).*/, (_, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

if (!cloudSync.enabled) {
  seedIfEmpty();
  ensureShareSetup();
}
if (require.main === module) {
  app.listen(PORT, () => console.log(`Quản lý dự án chạy tại http://localhost:${PORT}`));
}
module.exports = { app, hash };
