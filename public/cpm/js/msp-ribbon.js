/* =========================================================================
   MSP-RIBBON.JS — Authentic Microsoft Project Ribbon Controller
   - 6 Ribbon Tabs: Task, Resource, Report, Project, View, Format
   - Double-click active tab or click ^ button to collapse/expand Ribbon
   - Direct Font Bold/Italic/Highlight/TextColor formatting on selected tasks
   - Direct Clipboard (Copy/Paste/Dup/Delete), Split Task, Notes, Add to Timeline
   ========================================================================= */
(function () {
  'use strict';

  const LS_TAB = 'tiendo-cpm-rib-tab';
  const LS_COL = 'tiendo-cpm-rib-col';

  function cpm() { return window.__cpm; }

  function selectedTasks() {
    const M = cpm();
    if (!M || !M.C) return [];
    const ids = M.selSet && M.selSet.size ? [...M.selSet] : (M.sel ? [M.sel] : []);
    return ids.map(id => M.C.idx[id]).filter(i => i !== undefined);
  }

  function applyRowStyle(mutator, label) {
    const M = cpm();
    const idxs = selectedTasks();
    if (!idxs.length) return M.toast('Chọn ít nhất 1 dòng công việc trước');
    M.mutate(() => {
      idxs.forEach(i => {
        const t = M.P.tasks[i];
        t.ts = Object.assign({}, t.ts || {});
        mutator(t.ts);
        Object.keys(t.ts).forEach(k => { if (!t.ts[k]) delete t.ts[k]; });
        if (!Object.keys(t.ts).length) delete t.ts;
      });
    });
    if (label) M.toast(label);
  }

  function openQuickSplit() {
    const M = cpm();
    const idxs = selectedTasks().filter(i => !M.C.T[i]._sum);
    if (!idxs.length) return M.toast('Chọn 1 công việc cần tách (Split Task)');
    const i = idxs[0], t = M.P.tasks[i];
    if (!(t.dur > 1)) return M.toast('Công việc cần có thời lượng > 1 ngày để tách');
    const body = `<p class="help"><b>${M.esc(t.name)}</b> (thời lượng ${t.dur} ngày làm việc)</p>
      <div class="pro-form">
        <div><label>Tách sau ngày thứ</label><input type="number" id="spAt" min="1" max="${t.dur - 1}" value="${t.splitAt || Math.max(1, Math.floor(t.dur / 2))}"></div>
        <div><label>Số ngày tạm dừng</label><input type="number" id="spDays" min="0" max="120" value="${t.splitDays || 3}"></div>
      </div>`;
    M.modal('Tách công việc (Split Task)', body, [
      { label: 'Bỏ tách', fn: d => { M.mutate(() => { delete M.P.tasks[i].splitAt; delete M.P.tasks[i].splitDays; }); d.remove(); M.toast('Đã bỏ tách công việc'); } },
      { label: 'Hủy', fn: d => d.remove() },
      { label: 'Áp dụng tách', pri: true, fn: d => {
        const at = Math.max(1, Math.min(t.dur - 1, Math.round(Number(d.querySelector('#spAt').value) || 1)));
        const days = Math.max(0, Math.round(Number(d.querySelector('#spDays').value) || 0));
        M.mutate(() => {
          if (days > 0) { M.P.tasks[i].splitAt = at; M.P.tasks[i].splitDays = days; }
          else { delete M.P.tasks[i].splitAt; delete M.P.tasks[i].splitDays; }
        });
        d.remove();
        M.toast(days > 0 ? `Đã tách công việc sau ngày ${at}, tạm dừng ${days} ngày` : 'Đã bỏ tách công việc');
      }}
    ]);
  }

  function openQuickNotes() {
    const M = cpm();
    const idxs = selectedTasks();
    if (!idxs.length) return M.toast('Chọn 1 công việc để mở Ghi chú');
    M.openTaskInfo(M.P.tasks[idxs[0]].id);
    setTimeout(() => {
      const tab3 = document.querySelector('.modal [data-tab="3"]');
      if (tab3) tab3.click();
    }, 30);
  }

  function initRibbon() {
    const rib = document.getElementById('mspRibbon');
    if (!rib) return;

    const tabs = [...rib.querySelectorAll('[data-rtab]')];
    const panes = [...rib.querySelectorAll('[data-rpane]')];
    const colBtn = document.getElementById('ribColBtn');

    let curTab = 'task';
    let collapsed = false;
    try {
      curTab = localStorage.getItem(LS_TAB) || 'task';
      collapsed = localStorage.getItem(LS_COL) === '1';
    } catch (_) {}

    function setCollapsed(v) {
      collapsed = !!v;
      rib.classList.toggle('collapsed', collapsed);
      if (colBtn) {
        colBtn.textContent = collapsed ? '▾' : '▴';
        colBtn.title = collapsed ? 'Mở rộng thanh Ribbon' : 'Thu gọn thanh Ribbon (nhấp đúp tab)';
      }
      try { localStorage.setItem(LS_COL, collapsed ? '1' : '0'); } catch (_) {}
      setTimeout(() => { if (window.__cpm && window.__cpm.view === 'plan') window.__cpm.render(); }, 30);
    }

    function setTab(k) {
      if (!panes.some(p => p.dataset.rpane === k)) k = 'task';
      curTab = k;
      tabs.forEach(b => b.setAttribute('aria-selected', String(b.dataset.rtab === k)));
      panes.forEach(p => { p.hidden = p.dataset.rpane !== k; });
      try { localStorage.setItem(LS_TAB, k); } catch (_) {}
      if (collapsed) setCollapsed(false);
    }

    tabs.forEach(b => {
      b.addEventListener('click', () => {
        if (b.dataset.rtab === curTab && !collapsed) return;
        setTab(b.dataset.rtab);
      });
      b.addEventListener('dblclick', () => setCollapsed(!collapsed));
    });
    if (colBtn) colBtn.onclick = () => setCollapsed(!collapsed);

    // File green tab opens the Dự án menu using fixed viewport positioning
    const fileBtn = document.getElementById('ribFileBtn');
    const hdrFileBtn = document.querySelector('header [data-dd="m-file"]');
    if (hdrFileBtn) {
      hdrFileBtn.addEventListener('click', () => {
        const m = document.getElementById('m-file');
        if (m) { m.style.position = ''; m.style.top = ''; m.style.left = ''; m.style.right = ''; }
      }, true);
    }
    if (fileBtn) fileBtn.onclick = e => {
      e.stopPropagation();
      const m = document.getElementById('m-file');
      if (!m) return;
      const wasHidden = m.hidden;
      document.querySelectorAll('.menu,.tgm').forEach(x => { x.hidden = true; });
      if (wasHidden) {
        const r = fileBtn.getBoundingClientRect();
        m.style.position = 'fixed';
        m.style.top = (r.bottom + 2) + 'px';
        m.style.left = Math.max(8, r.left) + 'px';
        m.style.right = 'auto';
        m.style.zIndex = '200';
        m.hidden = false;
      }
    };

    // Position #m-ins dropdown with fixed viewport coords so .rib-body horizontal scroll never clips it
    const insBtn = rib.querySelector('[data-dd="m-ins"]');
    if (insBtn) {
      insBtn.addEventListener('click', () => {
        const m = document.getElementById('m-ins');
        if (!m) return;
        const r = insBtn.getBoundingClientRect();
        m.style.position = 'fixed';
        m.style.top = (r.bottom + 2) + 'px';
        m.style.left = Math.max(8, Math.min(window.innerWidth - 230, r.left)) + 'px';
        m.style.right = 'auto';
        m.style.zIndex = '200';
      }, true);
    }

    // Font direct formatting controls (Bold, Italic, Underline, Size, Highlight, Text Color)
    const fBold = document.getElementById('rfBold');
    if (fBold) fBold.onclick = () => applyRowStyle(ts => { ts.bold = !ts.bold; });
    const fItal = document.getElementById('rfItal');
    if (fItal) fItal.onclick = () => applyRowStyle(ts => { ts.italic = !ts.italic; });
    const fUnd = document.getElementById('rfUnd');
    if (fUnd) fUnd.onclick = () => applyRowStyle(ts => { ts.under = !ts.under; });
    const fSize = document.getElementById('rfSize');
    if (fSize) fSize.onchange = () => applyRowStyle(ts => { ts.size = fSize.value ? +fSize.value : ''; });
    const fBg = document.getElementById('rfBg');
    if (fBg) fBg.oninput = () => applyRowStyle(ts => { ts.bg = fBg.value; });
    const fClr = document.getElementById('rfClr');
    if (fClr) fClr.oninput = () => applyRowStyle(ts => { ts.color = fClr.value; });
    const fReset = document.getElementById('rfReset');
    if (fReset) fReset.onclick = () => applyRowStyle(ts => { delete ts.bold; delete ts.italic; delete ts.under; delete ts.size; delete ts.bg; delete ts.color; delete ts.font; }, 'Đã xóa định dạng chữ dòng chọn');

    // Ribbon custom quick actions
    rib.addEventListener('click', e => {
      const btn = e.target.closest('[data-rgo]');
      if (btn) { window.__switchView(btn.dataset.rgo); return; }
      const act = e.target.closest('[data-ract]');
      if (!act) return;
      const k = act.dataset.ract;
      const M = cpm();
      if (k === 'split') openQuickSplit();
      else if (k === 'notes') openQuickNotes();
      else if (k === 'addTl') { const b = document.getElementById('tlAdd'); if (b) b.click(); }
      else if (k === 'gate') {
        if (!M.sel) return M.toast('Chọn 1 công việc để mở Cổng sẵn sàng');
        window.SubmittalsPro && window.SubmittalsPro.openGatePopup(M.sel);
      }
      else if (k === 'copy') { document.execCommand && document.execCommand('copy'); M.toast('Dùng Ctrl+C / Ctrl+V trực tiếp trên ô bảng WBS để sao chép/dán kiểu Excel'); }
      else if (k === 'clearLvl') { M.mutate(() => M.P.tasks.forEach(t => delete t.lvlDelay)); M.toast('Đã xóa cân bằng nguồn lực'); }
      else if (k === 'resCost') { window.__switchView('resview'); }
      else if (k === 'reportDay') { const b = document.getElementById('bReport'); if (b) b.click(); }
      else if (k === 'projInfo') { const b = document.getElementById('bOpen'); if (b) b.click(); }
      else if (k === 'undo') { const b = document.getElementById('bUndo'); if (b) b.click(); }
      else if (k === 'redo') { const b = document.getElementById('bRedo'); if (b) b.click(); }
      else if (k === 'row0') {
        const s = document.querySelector('[data-do="mspSumRow"]');
        if (s) s.click();
      }
      else if (k === 'trackOn') {
        const b = document.getElementById('mspTrackBtn');
        if (b) b.click();
      }
      else if (k === 'fitAll') {
        const b = document.getElementById('aFitAll');
        if (b) b.click();
      }
      else if (k === 'custCols') {
        if (typeof window.openCustomCols === 'function') window.openCustomCols();
        else { const b = document.getElementById('aCols'); if (b) b.click(); }
      }
    });

    // Sync Format tab checkboxes & Font buttons with live state
    function syncRibbonState() {
      const M = cpm();
      if (!M) return;
      const sh = (M.F && M.F.show) || {};
      rib.querySelectorAll('[data-gt]').forEach(chk => {
        chk.checked = !!sh[chk.dataset.gt];
      });
      const idxs = selectedTasks();
      const ts = (idxs.length && M.P && M.P.tasks[idxs[0]] && M.P.tasks[idxs[0]].ts) || {};
      if (fBold) fBold.setAttribute('aria-pressed', String(!!ts.bold));
      if (fItal) fItal.setAttribute('aria-pressed', String(!!ts.italic));
      if (fUnd) fUnd.setAttribute('aria-pressed', String(!!ts.under));
      if (fSize) fSize.value = ts.size ? String(ts.size) : '';
    }

    rib.querySelectorAll('[data-gt]').forEach(chk => {
      chk.addEventListener('change', () => {
        if (typeof window.setFmt === 'function') {
          window.setFmt('show.' + chk.dataset.gt, chk.checked);
        }
      });
    });

    window.__cpmHooks = window.__cpmHooks || {};
    const prevAfter = window.__cpmHooks.afterRender;
    window.__cpmHooks.afterRender = function (v) {
      if (prevAfter) prevAfter(v);
      if (v === 'plan') syncRibbonState();
    };

    setTab(curTab);
    if (collapsed) setCollapsed(true);
    setTimeout(syncRibbonState, 120);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initRibbon);
  else initRibbon();
})();
