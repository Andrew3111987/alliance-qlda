/* =========================================================================
   SERVER-SYNC.JS — Transparent SQLite + Multi-user LAN SSE Synchronization
   Bridges base-app.js (P, store, save, load) & all Pro modules with Node/SQLite
   ========================================================================= */
(function () {
  'use strict';

  const USER_LS = 'tiendo-cpm-lan-user';
  const CLIENT_ID = 'cli_' + Math.random().toString(36).slice(2, 10);
  const API_BASE = location.pathname.startsWith('/cpm') ? '/cpm' : '';
  const URL_SCOPE = new URLSearchParams(location.search).get('scope') || '';
  let userName = (localStorage.getItem(USER_LS) || 'PM').trim() || 'PM';
  let serverOnline = false;
  let serverInfo = null;
  let lockedProjectId = null;
  let lockedReadonly = false;
  let sse = null;
  let saveTimer = null;
  let suppressPush = false;

  // In-memory cache of relational modules for active project
  const BUNDLE = {
    projectId: null,
    costs: [],
    billing: [],
    variations: [],
    procurement: [],
    submittals: [],
    erp_boq: []
  };

  function headers() {
    const h = {
      'Content-Type': 'application/json',
      'X-CPM-User': encodeURIComponent(userName),
      'X-CPM-Client': CLIENT_ID
    };
    if (URL_SCOPE) h['X-CPM-Scope'] = URL_SCOPE;
    return h;
  }

  function applyProjectLockUI(proj) {
    if (!lockedProjectId) return;
    const hideSel = ['[data-view="port"]', '[data-do="rptPort"]', '#bNew', '#bOpen', '[data-do="impJson"]'];
    hideSel.forEach(sel => {
      document.querySelectorAll(sel).forEach(el => { el.style.display = 'none'; el.disabled = true; });
    });
    const ps = document.getElementById('projSel');
    if (ps) {
      ps.disabled = true;
      ps.title = 'Đang khoá riêng cho dự án này — không thể chuyển sang dự án khác';
      ps.style.opacity = '1';
      ps.style.cursor = 'not-allowed';
      ps.style.fontWeight = '700';
      [...ps.options].forEach(opt => { if (opt.value !== lockedProjectId) opt.remove(); });
    }
    const cpm = window.__cpm;
    if (cpm && cpm.view === 'port' && cpm.go) {
      cpm.go('plan');
    }
  }

  async function api(path, opts = {}) {
    const fullUrl = path.startsWith('/api/') ? API_BASE + path : path;
    const res = await fetch(fullUrl, {
      ...opts,
      headers: { ...headers(), ...(opts.headers || {}) }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || ('HTTP ' + res.status));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function setLanBadge(text, state) {
    const dot = document.getElementById('lanDot');
    const lbl = document.getElementById('lanText');
    if (dot) dot.className = 'sdot ' + (state || '');
    if (lbl) lbl.textContent = text;
  }

  /* ---------- Load Projects & Relational Bundle from SQLite ---------- */
  async function loadAllFromServer() {
    try {
      const [health, res] = await Promise.all([
        api('/api/health'),
        api('/api/projects')
      ]);
      serverOnline = true;
      serverInfo = health;
      lockedProjectId = res.lockedProjectId || health.lockedProjectId || null;
      lockedReadonly = Boolean(res.readonly || health.readonly);
      const cpm = window.__cpm;

      if (lockedProjectId) {
        // Chế độ khoá riêng 1 dự án: xoá sạch mọi dự án khác khỏi bộ nhớ trình duyệt
        const only = (res.projects || []).find(p => p.id === lockedProjectId);
        if (only && only.data) {
          only.data._rev = only.revision;
          cpm.store.projects = { [lockedProjectId]: only.data };
          cpm.store.active = lockedProjectId;
          cpm.P = only.data;
          suppressPush = true;
          cpm.normalize();
          cpm.saveLocal();
          suppressPush = false;
        }
        applyProjectLockUI(only && only.data);
      } else if (res.projects && res.projects.length > 0) {
        const srvProjects = {};
        for (const p of res.projects) {
          if (p.data && p.data.id) {
            p.data._rev = p.revision;
            srvProjects[p.data.id] = p.data;
          }
        }
        // Merge any newer local projects or projects not yet in SQLite
        const localStore = cpm.store || { projects: {} };
        const toPush = {};
        for (const [id, lp] of Object.entries(localStore.projects || {})) {
          if (!srvProjects[id]) {
            srvProjects[id] = lp;
            toPush[id] = lp;
          }
        }
        cpm.store.projects = srvProjects;
        const activeId = (res.activeProjectId && srvProjects[res.activeProjectId])
          ? res.activeProjectId
          : (cpm.P && srvProjects[cpm.P.id] ? cpm.P.id : Object.keys(srvProjects)[0]);
        if (activeId) {
          cpm.store.active = activeId;
          cpm.P = srvProjects[activeId];
          cpm.normalize();
          cpm.saveLocal();
        }
        if (Object.keys(toPush).length > 0) {
          api('/api/projects/sync-batch', {
            method: 'POST',
            body: JSON.stringify({ projects: toPush, active: cpm.P ? cpm.P.id : null })
          }).catch(() => {});
        }
      } else if (cpm && cpm.store && Object.keys(cpm.store.projects || {}).length > 0) {
        // First startup: seed SQLite with the initial local projects (TIHY, Westin, sample)
        await api('/api/projects/sync-batch', {
          method: 'POST',
          body: JSON.stringify({ projects: cpm.store.projects, active: cpm.P ? cpm.P.id : null })
        });
      }

      if (cpm && cpm.P) {
        await loadBundle(cpm.P.id);
      }
      updateLanBadge();
      connectSSE();
      try {
        if (cpm && cpm.render) cpm.render();
      } catch (renderErr) {
        console.error('Render error after SQLite sync:', renderErr);
      }
    } catch (e) {
      serverOnline = false;
      setLanBadge('Offline (Local)', 'err');
      console.warn('LAN SQLite server unreachable:', e.message);
    }
  }

  async function loadBundle(projectId) {
    if (!projectId) return BUNDLE;
    BUNDLE.projectId = projectId;
    if (!serverOnline) return BUNDLE;
    try {
      const b = await api('/api/projects/' + encodeURIComponent(projectId) + '/bundle');
      BUNDLE.costs = b.costs || [];
      BUNDLE.billing = b.billing || [];
      BUNDLE.variations = b.variations || [];
      BUNDLE.procurement = b.procurement || [];
      BUNDLE.submittals = b.submittals || [];
      BUNDLE.erp_boq = b.erp_boq || [];
    } catch (e) {
      console.warn('Failed to load project bundle:', e.message);
    }
    return BUNDLE;
  }

  function updateLanBadge(onlineCount) {
    if (lockedProjectId) {
      setLanBadge(`🔒 Riêng dự án${lockedReadonly ? ' · Chỉ xem' : ''}`, 'ok');
      return;
    }
    if (serverInfo && serverInfo.cloud) {
      setLanBadge(`☁ Cloud · ${userName}`, 'ok');
      return;
    }
    const n = onlineCount || (serverInfo && serverInfo.online) || 1;
    setLanBadge(`SQLite · ${userName}${n > 1 ? ' (' + n + ')' : ''}`, 'ok');
  }

  /* ---------- Debounced Push of Project Schedule to SQLite ---------- */
  function scheduleProjectPush(proj) {
    if (!serverOnline || suppressPush || !proj || !proj.id) return;
    if (lockedProjectId && (proj.id !== lockedProjectId || lockedReadonly)) return;
    if (saveTimer) clearTimeout(saveTimer);
    setLanBadge('Đang lưu…', 'sync');
    saveTimer = setTimeout(async () => {
      try {
        const res = await api('/api/projects/' + encodeURIComponent(proj.id), {
          method: 'PUT',
          body: JSON.stringify({ data: proj, setActive: true })
        });
        if (res && res.revision) proj._rev = res.revision;
        updateLanBadge();
      } catch (e) {
        setLanBadge('Lỗi lưu SQLite', 'err');
        console.error('SQLite save failed:', e);
      }
    }, 350);
  }

  /* ---------- SSE Live Sync Across LAN Users ---------- */
  function connectSSE() {
    if (serverInfo && serverInfo.serverless) return;
    if (sse) { try { sse.close(); } catch (_) {} }
    try {
      sse = new EventSource(`${API_BASE}/api/events?client=${encodeURIComponent(CLIENT_ID)}&user=${encodeURIComponent(userName)}${URL_SCOPE ? '&scope=' + encodeURIComponent(URL_SCOPE) : ''}`);
      sse.addEventListener('presence', ev => {
        try {
          const d = JSON.parse(ev.data);
          if (serverInfo) { serverInfo.online = d.online; serverInfo.users = d.users; }
          updateLanBadge(d.online);
        } catch (_) {}
      });
      sse.addEventListener('project-updated', async ev => {
        try {
          const d = JSON.parse(ev.data);
          const cpm = window.__cpm;
          if (!cpm || !cpm.P) return;
          const fresh = await api('/api/projects/' + encodeURIComponent(d.projectId));
          if (fresh && fresh.data) {
            suppressPush = true;
            fresh.data._rev = fresh.revision;
            cpm.store.projects[d.projectId] = fresh.data;
            if (cpm.P.id === d.projectId) {
              cpm.P = fresh.data;
              cpm.normalize();
              cpm.saveLocal();
              cpm.render();
              cpm.toast(`${d.by} vừa cập nhật tiến độ trên mạng LAN`);
            }
            suppressPush = false;
          }
        } catch (_) { suppressPush = false; }
      });
      sse.addEventListener('module-updated', async ev => {
        try {
          const d = JSON.parse(ev.data);
          const cpm = window.__cpm;
          if (cpm && cpm.P && cpm.P.id === d.projectId) {
            await loadBundle(d.projectId);
            cpm.render();
            cpm.toast(`${d.by} vừa cập nhật dữ liệu (${d.module})`);
          }
        } catch (_) {}
      });
      sse.addEventListener('reload', async () => {
        await loadAllFromServer();
      });
      sse.onerror = () => {
        setLanBadge('Đang kết nối lại…', 'sync');
      };
    } catch (_) {}
  }

  /* ---------- Relational Module CRUD API for Pro Modules ---------- */
  async function saveItem(moduleName, item) {
    const cpm = window.__cpm;
    const pid = cpm && cpm.P ? cpm.P.id : BUNDLE.projectId;
    if (!pid) throw new Error('Chưa chọn dự án');
    const method = item.id ? 'PUT' : 'POST';
    const path = item.id
      ? `/api/projects/${encodeURIComponent(pid)}/${moduleName}/${encodeURIComponent(item.id)}`
      : `/api/projects/${encodeURIComponent(pid)}/${moduleName}`;
    const res = await api(path, { method, body: JSON.stringify(item) });
    const saved = res.item;
    const arr = BUNDLE[moduleName] || [];
    const idx = arr.findIndex(x => x.id === saved.id);
    if (idx >= 0) arr[idx] = saved;
    else arr.unshift(saved);
    BUNDLE[moduleName] = arr;
    return saved;
  }

  async function bulkSaveItems(moduleName, items) {
    const cpm = window.__cpm;
    const pid = cpm && cpm.P ? cpm.P.id : BUNDLE.projectId;
    if (!pid) throw new Error('Chưa chọn dự án');
    const res = await api(`/api/projects/${encodeURIComponent(pid)}/${moduleName}/bulk`, {
      method: 'POST',
      body: JSON.stringify({ items })
    });
    await loadBundle(pid);
    return res.items || [];
  }

  async function deleteItem(moduleName, id) {
    const cpm = window.__cpm;
    const pid = cpm && cpm.P ? cpm.P.id : BUNDLE.projectId;
    if (!pid) return;
    await api(`/api/projects/${encodeURIComponent(pid)}/${moduleName}/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    BUNDLE[moduleName] = (BUNDLE[moduleName] || []).filter(x => x.id !== id);
  }

  /* ---------- LAN Server & SQLite Management Modal ---------- */
  async function openLanDialog() {
    const cpm = window.__cpm;
    let health = null, logs = [];
    try {
      health = await api('/api/health');
      serverInfo = health;
      const pid = cpm && cpm.P ? cpm.P.id : '';
      if (pid) {
        const a = await api(`/api/projects/${encodeURIComponent(pid)}/audit?limit=40`);
        logs = a.logs || [];
      }
    } catch (_) {}

    const ips = (health && health.lanIps && health.lanIps.length)
      ? health.lanIps.map(ip => `<code>http://${ip}:${health.port}</code>`).join(' · ')
      : `<code>http://localhost:${(health && health.port) || 3456}</code>`;
    const st = (health && health.stats) || {};
    const kb = Math.round((st.dbBytes || 0) / 1024);

    const body = `
      <div class="pro-form" style="margin-bottom:12px">
        <div class="full">
          <label>Tên hiển thị của anh trên mạng LAN (ghi nhận lịch sử thao tác)</label>
          <div style="display:flex;gap:8px">
            <input id="lanUserIn" value="${cpm.esc(userName)}" placeholder="VD: Anh Thảo (PM), Minh (QS), Lan (Mua hàng)">
            <button class="btn pri" id="lanUserSave">Lưu tên</button>
          </div>
        </div>
      </div>
      <div class="pro-kpis" style="margin-bottom:12px">
        <div class="pro-kpi ok"><small>Trạng thái SQLite</small><b>${health ? 'Kết nối' : 'Offline'}</b><span>${kb} KB · WAL Mode</span></div>
        <div class="pro-kpi info"><small>Đang trực tuyến LAN</small><b>${(health && health.online) || 0}</b><span>${cpm.esc(((health && health.users) || []).join(', ') || 'Chỉ máy này')}</span></div>
        <div class="pro-kpi"><small>Dự án lưu trong DB</small><b>${st.projects || 0}</b><span>${(st.costs || 0) + (st.billing || 0) + (st.procurement || 0) + (st.submittals || 0)} bản ghi quản lý</span></div>
      </div>
      <p class="help"><b>Địa chỉ truy cập cho các máy khác cùng mạng Wi-Fi / LAN:</b><br>${ips}<br>
      <small>File CSDL SQLite: <code>${cpm.esc(st.dbPath || 'data/cpm.db')}</code></small></p>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 14px">
        ${lockedProjectId
          ? '<div class="help" style="margin:0;color:#15803d;font-weight:600">🔒 Phiên CPM đang được khoá riêng cho dự án hiện tại — không thể xem hoặc sao lưu các dự án khác.</div>'
          : `<button class="btn" id="lanBackup">Tải bản sao lưu toàn bộ DB (.json)</button>
        <button class="btn" id="lanRestore">Khôi phục từ bản sao lưu…</button>
        <button class="btn" id="lanPushAll">Đồng bộ toàn bộ dự án lên SQLite</button>`}
      </div>
      <h4 class="cch">Nhật ký thao tác gần nhất (dự án hiện tại)</h4>
      <div class="pro-tbl-wrap" style="max-height:200px;overflow:auto">
        <table class="pro-tbl">
          <thead><tr><th>Thời gian</th><th>Người dùng</th><th>Phân hệ</th><th>Nội dung</th></tr></thead>
          <tbody>${logs.map(l => `<tr><td class="mono">${new Date(l.created_at).toLocaleString('vi-VN')}</td><td><b>${cpm.esc(l.user_name)}</b></td><td><span class="pbadge">${cpm.esc(l.entity)}</span></td><td>${cpm.esc(l.summary)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted c">Chưa có nhật ký</td></tr>'}</tbody>
        </table>
      </div>`;

    const m = cpm.modal('Máy chủ SQLite & Đồng bộ mạng LAN', body, [{ label: 'Đóng', fn: x => x.remove() }]);
    m.querySelector('.mbox').classList.add('wide');

    m.querySelector('#lanUserSave').onclick = () => {
      const v = m.querySelector('#lanUserIn').value.trim() || 'PM';
      userName = v;
      try { localStorage.setItem(USER_LS, v); } catch (_) {}
      connectSSE();
      updateLanBadge();
      cpm.toast('Đã đổi tên hiển thị LAN: ' + v);
    };
    if (m.querySelector('#lanBackup')) m.querySelector('#lanBackup').onclick = async () => {
      try {
        const data = await api('/api/backup');
        cpm.saveFile(`TienDo-CPM-Backup_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2));
      } catch (e) { cpm.toast('Lỗi sao lưu: ' + e.message); }
    };
    if (m.querySelector('#lanRestore')) m.querySelector('#lanRestore').onclick = async () => {
      const f = await cpm.pickFile('.json');
      if (!f) return;
      try {
        const parsed = JSON.parse(await f.text());
        const r = await api('/api/restore', { method: 'POST', body: JSON.stringify(parsed) });
        cpm.toast(`Đã khôi phục ${r.restored} dự án vào SQLite`);
        m.remove();
        await loadAllFromServer();
      } catch (e) { cpm.toast('Lỗi khôi phục: ' + e.message); }
    };
    if (m.querySelector('#lanPushAll')) m.querySelector('#lanPushAll').onclick = async () => {
      try {
        const r = await api('/api/projects/sync-batch', {
          method: 'POST',
          body: JSON.stringify({ projects: cpm.store.projects, active: cpm.P ? cpm.P.id : null })
        });
        cpm.toast(`Đã đồng bộ ${r.savedCount} dự án lên SQLite`);
      } catch (e) { cpm.toast('Lỗi đồng bộ: ' + e.message); }
    };
  }

  /* ---------- Register Hooks & Global API ---------- */
  window.__cpmHooks = window.__cpmHooks || {};
  const prevOnSave = window.__cpmHooks.onSave;
  window.__cpmHooks.onSave = function (proj, st) {
    if (prevOnSave) prevOnSave(proj, st);
    scheduleProjectPush(proj);
  };

  const prevAfterRender = window.__cpmHooks.afterRender;
  window.__cpmHooks.afterRender = function (v) {
    if (prevAfterRender) prevAfterRender(v);
    if (lockedProjectId) applyProjectLockUI();
    const cpm = window.__cpm;
    if (cpm && cpm.P && cpm.P.id !== BUNDLE.projectId && serverOnline) {
      loadBundle(cpm.P.id).then(() => {
        if (['costpro', 'billpro', 'procpro', 'subpro', 'erppro', 'plan'].includes(cpm.view)) {
          cpm.render();
        }
      });
    }
  };

  window.ServerSync = {
    get online() { return serverOnline; },
    get user() { return userName; },
    get bundle() { return BUNDLE; },
    api,
    loadBundle,
    loadAllFromServer,
    saveItem,
    bulkSaveItems,
    deleteItem,
    openLanDialog
  };

  // Bind LAN pill, sidebar toggle, split presets, menu action & boot sync
  function init() {
    const pill = document.getElementById('lanPill');
    if (pill) pill.addEventListener('click', openLanDialog);

    // Collapsible Scientific Sidebar (Alt+S)
    const SIDE_LS = 'tiendo-cpm-side-min';
    const applySide = min => {
      document.body.classList.toggle('side-min', !!min);
      try { localStorage.setItem(SIDE_LS, min ? '1' : '0'); } catch (_) {}
      setTimeout(() => { if (window.__cpm && window.__cpm.view === 'plan') window.__cpm.render(); }, 180);
    };
    try { if (localStorage.getItem(SIDE_LS) === '1') document.body.classList.add('side-min'); } catch (_) {}
    const toggleSide = () => applySide(!document.body.classList.contains('side-min'));
    const st1 = document.getElementById('sideTog'); if (st1) st1.onclick = toggleSide;
    const st2 = document.getElementById('sideCollapseBtn'); if (st2) st2.onclick = toggleSide;
    document.addEventListener('keydown', e => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyS' || e.key.toLowerCase() === 's')) {
        e.preventDefault(); toggleSide();
      }
    });

    // Quick Split Presets on Gantt toolbar (WBS 72% / 50-50 / Gantt 66%)
    document.querySelectorAll('[data-sp-pre]').forEach(b => {
      b.onclick = () => {
        if (typeof window.__splitSet === 'function') window.__splitSet(Number(b.dataset.spPre));
      };
    });

    document.addEventListener('click', e => {
      const b = e.target.closest('[data-do="lanMgr"]');
      if (!b) return;
      e.stopPropagation();
      document.querySelectorAll('.menu,.tgm').forEach(m => { m.hidden = true; });
      openLanDialog();
    }, true);
    loadAllFromServer();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else setTimeout(init, 50);
})();
