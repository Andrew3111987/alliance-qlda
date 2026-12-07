/* =========================================================================
   MSPROJECT-PRO.JS — Full Microsoft Project Capabilities
   1. Full 8 Constraints (ASAP, ALAP, SNET, SNLT, FNET, FNLT, MSO, MFO)
   2. Priority (0-1000), Inactive Tasks, Split Tasks, Task Calendar (7/7)
   3. Resource Leveling (Auto Leveling + Clear Leveling)
   4. Update Project (Auto % to Status Date + Reschedule Uncompleted Work)
   5. Recurring Tasks (Weekly / Bi-weekly / Monthly)
   6. Tracking Gantt Overlay, Task Path (Driving Preds / Driven Succs), Group By
   7. Network Diagram (PERT), Resource Sheet & Usage, Task Usage, Calendar View
   ========================================================================= */
(function () {
  'use strict';

  const CONSTRAINTS = [
    ['ASAP', 'Càng sớm càng tốt (ASAP)'],
    ['ALAP', 'Càng muộn càng tốt (ALAP)'],
    ['SNET', 'Bắt đầu không sớm hơn (SNET)'],
    ['SNLT', 'Bắt đầu không muộn hơn (SNLT)'],
    ['FNET', 'Kết thúc không sớm hơn (FNET)'],
    ['FNLT', 'Kết thúc không muộn hơn (FNLT)'],
    ['MSO',  'Phải bắt đầu vào ngày (MSO)'],
    ['MFO',  'Phải kết thúc vào ngày (MFO)']
  ];

  const state = {
    trackingMode: false,
    progLineMode: false,
    taskPathMode: false,
    groupBy: '',
    highlightBy: '',
    sortBy: '',
    tablePreset: 'entry',
    showRow0: false,
    netFilter: 'all',
    netZoom: 1,
    resSub: 'sheet', // sheet | resusage | taskusage
    resScale: 'week', // week | month
    calYear: null,
    calMonth: null
  };

  const TABLE_PRESETS = {
    entry:    ['stt', 'mode', 'wbs', 'name', 'dur', 'start', 'finish', 'preds', 'res', 'pct', 'tf', 'gate'],
    schedule: ['stt', 'wbs', 'name', 'dur', 'start', 'finish', 'ls', 'lf', 'ff', 'tf', 'cons', 'lvlD'],
    tracking: ['stt', 'wbs', 'name', 'actS', 'actF', 'pct', 'pplan', 'dur', 'rem', 'lateby'],
    variance: ['stt', 'wbs', 'name', 'start', 'finish', 'bs', 'bf', 'bv', 'dl'],
    cost:     ['stt', 'wbs', 'name', 'rcost', 'fixc', 'bcost', 'acost', 'cvar', 'amount'],
    work:     ['stt', 'wbs', 'name', 'tt', 'res', 'dur', 'work', 'pct', 'rem']
  };

  function cpm() { return window.__cpm; }

  function getConstraint(t) {
    if (t.mfo) return { type: 'MFO', date: t.mfo };
    if (t.mso) return { type: 'MSO', date: t.mso };
    if (t.fnlt) return { type: 'FNLT', date: t.fnlt };
    if (t.snlt) return { type: 'SNLT', date: t.snlt };
    if (t.fnet) return { type: 'FNET', date: t.fnet };
    if (t.snet) return { type: 'SNET', date: t.snet };
    if (t.alap) return { type: 'ALAP', date: '' };
    return { type: 'ASAP', date: '' };
  }

  function setConstraint(t, type, date) {
    delete t.snet; delete t.snlt; delete t.fnet; delete t.fnlt;
    delete t.mso; delete t.mfo; delete t.alap;
    if (type === 'ALAP') { t.alap = true; return; }
    if (type === 'ASAP' || !date) return;
    const map = { SNET: 'snet', SNLT: 'snlt', FNET: 'fnet', FNLT: 'fnlt', MSO: 'mso', MFO: 'mfo' };
    if (map[type]) t[map[type]] = date;
  }

  /* =====================================================================
     1. ENHANCED CPM POST-PROCESSOR (8 Constraints, Leveling Delay, Split,
        Inactive Tasks, ALAP, SNLT, FNLT, MFO, Actuals)
     ===================================================================== */
  function postCPM() {
    const M = cpm();
    if (!M || !M.P || !M.C) return;
    const T = M.C.T, C = M.C, dn = M.dn, dayAt = M.dayAt, cntBefore = M.cntBefore, cntUpTo = M.cntUpTo;

    // Apply Leveling Delay, MFO, Split duration extension, and Inactive exclusions
    let changed = false;
    T.forEach(t => {
      if (t._sum) return;
      if (t.inactive) {
        t._crit = false;
        t._late = false;
        t._behind = false;
        t._issue = false;
        return;
      }
      // Leveling delay
      if (t.lvlDelay && t.lvlDelay > 0 && !t.manual) {
        t._ES += t.lvlDelay;
        t._EF = t._ES + t.dur;
        changed = true;
      }
      // Split task adds pause days to finish span
      if (t.splitDays && t.splitDays > 0 && t.dur > 1) {
        t._EF += t.splitDays;
        changed = true;
      }
      // MFO (Must Finish On)
      if (t.mfo) {
        const md = dn(t.mfo);
        if (md !== null) {
          const targetEF = cntUpTo(md);
          const targetES = Math.max(0, targetEF - t.dur - (t.splitDays || 0));
          if (t._ES > targetES) t._cc = true;
          t._ES = targetES;
          t._EF = targetES + t.dur + (t.splitDays || 0);
          t._LF = Math.min(t._LF, t._EF);
          t._LS = t._LF - (t._EF - t._ES);
          changed = true;
        }
      }
      // SNLT / FNLT tighten backward pass LF/LS
      if (t.snlt) {
        const d = dn(t.snlt);
        if (d !== null) {
          const maxLS = cntBefore(d);
          const maxLF = maxLS + t.dur;
          if (maxLF < t._LF) { t._LF = maxLF; t._LS = maxLS; changed = true; }
          if (t._ES > maxLS) t._cc = true;
        }
      }
      if (t.fnlt) {
        const d = dn(t.fnlt);
        if (d !== null) {
          const maxLF = cntUpTo(d);
          if (maxLF < t._LF) { t._LF = maxLF; t._LS = maxLF - t.dur; changed = true; }
          if (t._EF > maxLF) t._cc = true;
        }
      }
    });

    // Propagate forward if leveling / MFO / split shifted anything
    if (changed) {
      const idx = C.idx;
      for (let pass = 0; pass < 3; pass++) {
        T.forEach((t, i) => {
          if (t._sum || t.inactive || t.manual || t.mso || t.mfo) return;
          let es = t._ES;
          (t.preds || []).forEach(p => {
            const j = idx[p.id];
            if (j === undefined || T[j].inactive) return;
            const f = T[j];
            let r = 0;
            if (p.type === 'FS') r = f._EF + (p.lag || 0);
            else if (p.type === 'SS') r = f._ES + (p.lag || 0);
            else if (p.type === 'FF') r = f._EF + (p.lag || 0) - t.dur;
            else r = f._ES + (p.lag || 0) - t.dur;
            if (r > es) es = r;
          });
          if (es !== t._ES) {
            t._ES = es;
            t._EF = es + t.dur + (t.splitDays || 0);
          }
        });
      }
    }

    // ALAP: push task to its free float / late start without delaying successors
    T.forEach(t => {
      if (t._sum || t.inactive || !t.alap || t.manual) return;
      const shift = Math.max(0, t._FF || 0);
      if (shift > 0) {
        t._ES += shift;
        t._EF += shift;
      }
    });

    // Recompute calendar dates & floats & summary rollups
    let maxEF = 0;
    T.forEach(t => {
      if (t._sum || t.inactive) return;
      if (t._EF > maxEF) maxEF = t._EF;
      if (t.cal247) {
        t._s = dayAt(t._ES);
        t._f = t.dur > 0 ? t._s + t.dur - 1 + (t.splitDays || 0) : t._s;
      } else {
        t._s = dayAt(t._ES);
        const span = t.dur + (t.splitDays || 0);
        t._f = span > 0 ? dayAt(t._ES + span - 1) : t._s;
      }
      t._TF = t._LS - t._ES;
      t._crit = !t._err && !t.inactive && t._TF <= Math.max(0, +(M.F && M.F.critTh) || 0);
      t._remDur = Math.max(0, Math.round(t.dur * (1 - (t.pct || 0) / 100)));
    });

    for (let i = T.length - 1; i >= 0; i--) {
      const t = T[i];
      if (!t._sum) continue;
      const L = (t._leaves || []).map(j => T[j]).filter(x => !x.inactive);
      if (!L.length) continue;
      t._ES = Math.min(...L.map(x => x._ES));
      t._EF = Math.max(...L.map(x => x._EF));
      t._s = Math.min(...L.map(x => x._s));
      t._f = Math.max(...L.map(x => x._f));
      t._calcDur = t._EF - t._ES;
      t._crit = L.some(x => x._crit);
      t._TF = Math.min(...L.map(x => x._TF));
      t._remDur = L.reduce((a, x) => a + (x._remDur || 0), 0);
    }

    const activeLeaves = T.filter(t => !t._sum && !t.inactive);
    if (activeLeaves.length) {
      C.start = Math.min(...activeLeaves.map(t => t._s));
      C.finish = Math.max(...activeLeaves.map(t => t._f));
      C.durW = maxEF;
    }
  }

  /* =====================================================================
     2. EXTENDED WBS COLUMNS (Priority, Constraint, Remaining Dur, Actuals)
     ===================================================================== */
  function registerColumns() {
    const M = cpm();
    if (!M || !M.COLDEFS) return;
    Object.assign(M.COLDEFS, {
      prio: { l: 'Ưu tiên', w: 66, c: 1 },
      cons: { l: 'Ràng buộc', w: 92, c: 1 },
      rem:  { l: 'Còn lại (d)', w: 74, c: 1 },
      actS: { l: 'BĐ thực tế', w: 98, c: 1 },
      actF: { l: 'KT thực tế', w: 98, c: 1 },
      lvlD: { l: 'Dời cân bằng', w: 78, c: 1 }
    });
    ['prio', 'actS', 'actF'].forEach(k => M.COST_F && M.COST_F.add(k));

    if (typeof window.costCell === 'function') {
      const prevCell = window.costCell;
      window.costCell = function (t, k) {
        const dash = '<span class="muted">—</span>';
        if (k === 'prio') {
          if (t._sum) return `<td class="c">${dash}</td>`;
          const v = t.priority !== undefined ? t.priority : 500;
          return `<td><input class="num cin" data-f="prio" type="number" min="0" max="1000" value="${v}" style="text-align:center"></td>`;
        }
        if (k === 'cons') {
          if (t._sum) return `<td class="c">${dash}</td>`;
          const c = getConstraint(t);
          return `<td class="c mono" title="${c.type}${c.date ? ' ' + c.date : ''}"><span class="pbadge ${c.type === 'ASAP' ? '' : t._cc ? 'bad' : 'info'}">${c.type}</span></td>`;
        }
        if (k === 'rem') {
          const v = t._remDur !== undefined ? t._remDur : Math.round((t.dur || 0) * (1 - (t.pct || 0) / 100));
          return `<td class="c mono">${t._sum ? '<b>' + v + '</b>' : v}</td>`;
        }
        if (k === 'actS') {
          if (t._sum) return `<td class="c">${dash}</td>`;
          return `<td><input type="date" class="cin" data-f="actS" value="${M.esc(t.actStart || '')}" style="font-size:11.5px"></td>`;
        }
        if (k === 'actF') {
          if (t._sum) return `<td class="c">${dash}</td>`;
          return `<td><input type="date" class="cin" data-f="actF" value="${M.esc(t.actFinish || '')}" style="font-size:11.5px"></td>`;
        }
        if (k === 'lvlD') {
          return `<td class="c mono">${t.lvlDelay ? '<span class="pbadge warn">+' + t.lvlDelay + 'd</span>' : dash}</td>`;
        }
        return prevCell(t, k);
      };
    }

    if (typeof window.costEdit === 'function') {
      const prevEdit = window.costEdit;
      window.costEdit = function (i, f, raw) {
        const P = M.P, t = P.tasks[i];
        if (!t) return;
        if (f === 'prio') {
          const v = Math.max(0, Math.min(1000, Math.round(Number(raw) || 500)));
          M.mutate(() => { if (v === 500) delete P.tasks[i].priority; else P.tasks[i].priority = v; });
          return;
        }
        if (f === 'actS') {
          M.mutate(() => { if (raw) P.tasks[i].actStart = raw; else delete P.tasks[i].actStart; });
          return;
        }
        if (f === 'actF') {
          M.mutate(() => {
            if (raw) { P.tasks[i].actFinish = raw; if (P.tasks[i].pct < 100) P.tasks[i].pct = 100; }
            else delete P.tasks[i].actFinish;
          });
          return;
        }
        return prevEdit(i, f, raw);
      };
    }
  }

  /* =====================================================================
     3. ENHANCED TASK INFORMATION DIALOG (8 Constraints, Priority, Inactive,
        Split Tasks, Calendar 7/7, Actual Dates)
     ===================================================================== */
  function patchTaskInfoDialog() {
    const origOpen = window.openTaskInfo;
    if (typeof origOpen !== 'function') return;

    window.openTaskInfo = function (id) {
      origOpen(id);
      const M = cpm();
      const i = M.C.idx[id];
      if (i === undefined) return;
      const t = M.P.tasks[i], c = M.C.T[i];
      if (c._sum) return;

      const modalEl = document.querySelector('.modal');
      if (!modalEl) return;
      const pane0 = modalEl.querySelector('.ti-pane[data-pane="0"]');
      if (!pane0) return;

      // Replace constraint dropdown with full 8 MS Project constraint types
      const ctSel = pane0.querySelector('#tiCt');
      const curC = getConstraint(t);
      if (ctSel) {
        ctSel.innerHTML = CONSTRAINTS.map(([v, l]) => `<option value="${v}" ${v === curC.type ? 'selected' : ''}>${l}</option>`).join('');
        const cdIn = pane0.querySelector('#tiCd');
        if (cdIn) {
          if (curC.date) cdIn.value = curC.date;
          const syncCd = () => { cdIn.disabled = (ctSel.value === 'ASAP' || ctSel.value === 'ALAP'); };
          ctSel.addEventListener('change', syncCd);
          syncCd();
        }
      }

      // Append MS Project Pro Advanced fields into pane 0
      const advHTML = `
        <div class="opts" style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--line)">
          <div class="field"><label for="tiPrio">Độ ưu tiên (0–1000)</label><input id="tiPrio" type="number" min="0" max="1000" value="${t.priority !== undefined ? t.priority : 500}"></div>
          <div class="field"><label for="tiActS">Bắt đầu thực tế</label><input id="tiActS" type="date" value="${M.esc(t.actStart || '')}"></div>
          <div class="field"><label for="tiActF">Kết thúc thực tế</label><input id="tiActF" type="date" value="${M.esc(t.actFinish || '')}"></div>
        </div>
        <div class="opts">
          <div class="field"><label for="tiSplitAt">Tách việc sau ngày thứ (Split)</label><input id="tiSplitAt" type="number" min="0" max="${Math.max(0, t.dur - 1)}" value="${t.splitAt || ''}" placeholder="VD: 3"></div>
          <div class="field"><label for="tiSplitDays">Số ngày tạm dừng</label><input id="tiSplitDays" type="number" min="0" max="120" value="${t.splitDays || ''}" placeholder="VD: 5"></div>
          <div class="field" style="display:flex;flex-direction:column;justify-content:center;gap:6px">
            <label class="chk"><input type="checkbox" id="tiInact" ${t.inactive ? 'checked' : ''}> Tạm vô hiệu hóa (Inactive)</label>
            <label class="chk"><input type="checkbox" id="tiCal247" ${t.cal247 ? 'checked' : ''}> Lịch riêng 7/7 (không nghỉ)</label>
          </div>
        </div>`;
      pane0.insertAdjacentHTML('beforeend', advHTML);

      // Hook save button click (capture phase so we read inputs before modal closes, then apply right after)
      const saveBtn = modalEl.querySelector('.mfoot .btn.pri');
      if (saveBtn) {
        saveBtn.addEventListener('click', () => {
          const ct = ctSel ? ctSel.value : 'ASAP';
          const cd = pane0.querySelector('#tiCd') ? pane0.querySelector('#tiCd').value : '';
          const prio = Math.max(0, Math.min(1000, Math.round(Number(pane0.querySelector('#tiPrio').value) || 500)));
          const actS = pane0.querySelector('#tiActS').value;
          const actF = pane0.querySelector('#tiActF').value;
          const splitAt = Math.max(0, Math.round(Number(pane0.querySelector('#tiSplitAt').value) || 0));
          const splitDays = Math.max(0, Math.round(Number(pane0.querySelector('#tiSplitDays').value) || 0));
          const inactive = pane0.querySelector('#tiInact').checked;
          const cal247 = pane0.querySelector('#tiCal247').checked;

          setTimeout(() => {
            const cur = M.P.tasks.find(x => x.id === id);
            if (!cur) return;
            setConstraint(cur, ct, cd);
            if (prio === 500) delete cur.priority; else cur.priority = prio;
            if (actS) cur.actStart = actS; else delete cur.actStart;
            if (actF) cur.actFinish = actF; else delete cur.actFinish;
            if (splitAt > 0 && splitDays > 0) { cur.splitAt = splitAt; cur.splitDays = splitDays; }
            else { delete cur.splitAt; delete cur.splitDays; }
            if (inactive) cur.inactive = true; else delete cur.inactive;
            if (cal247) cur.cal247 = true; else delete cur.cal247;
            M.save();
            M.render();
          }, 0);
        }, true);
      }
    };
  }

  /* =====================================================================
     4. RESOURCE LEVELING (Auto Leveling + Clear Leveling)
     ===================================================================== */
  function runResourceLeveling(opts = {}) {
    const M = cpm();
    const withinSlack = !!opts.withinSlack;
    const onlyWork = opts.onlyWork !== false;
    const P = M.P;
    const limits = {};
    (P.resources || []).forEach(r => {
      if (onlyWork && (r.type || 'work') === 'mat') return;
      if (+r.limit > 0) limits[r.code] = +r.limit;
    });
    if (!Object.keys(limits).length) {
      M.toast('Chưa đặt "Giới hạn/ngày" cho tài nguyên nào — hãy đặt trong Tài nguyên (Sheet & Usage)');
      return { moved: 0, unresolved: 0 };
    }

    let moved = 0, unresolved = 0;
    M.mutate(() => {
      // Reset previous leveling delays first
      P.tasks.forEach(t => { delete t.lvlDelay; });
      M.compute();

      // Build ordered list of leaf tasks by priority (high priority = stays, lower priority / larger slack = moves)
      const leaves = M.C.T.filter(t => !t._sum && !t.inactive && t.dur > 0 && !t.manual && t.pct < 100);
      // Sort: fixed/high priority & critical first, low priority & more float later
      const ordered = [...leaves].sort((a, b) => {
        const pa = a.priority !== undefined ? a.priority : 500;
        const pb = b.priority !== undefined ? b.priority : 500;
        if (pa !== pb) return pb - pa; // higher priority scheduled first
        if (a._TF !== b._TF) return a._TF - b._TF; // smaller slack scheduled first
        return a._ES - b._ES;
      });

      const usage = {}; // `${code}|${ord}` => qty
      const addUsage = (code, es, dur, qty) => {
        for (let o = es; o < es + dur; o++) {
          const k = code + '|' + o;
          usage[k] = (usage[k] || 0) + qty;
        }
      };

      // Reserve completed / manual tasks first
      M.C.T.filter(t => !t._sum && !t.inactive && t.dur > 0 && (t.manual || t.pct >= 100)).forEach(t => {
        M.parseRes(t.res).forEach(r => {
          if (limits[r.code]) addUsage(r.code, t._ES, t.dur, r.qty);
        });
      });

      ordered.forEach(t => {
        const req = M.parseRes(t.res).filter(r => limits[r.code]);
        if (!req.length) return;
        const maxDelay = withinSlack ? Math.max(0, t._TF || 0) : 365;
        let delay = 0;
        while (delay <= maxDelay) {
          let ok = true;
          for (const r of req) {
            for (let o = t._ES + delay; o < t._ES + delay + t.dur; o++) {
              if ((usage[r.code + '|' + o] || 0) + r.qty > limits[r.code] + 1e-9) {
                ok = false; break;
              }
            }
            if (!ok) break;
          }
          if (ok) break;
          delay++;
        }
        if (delay > maxDelay) {
          unresolved++;
          delay = 0;
        } else if (delay > 0) {
          const real = P.tasks.find(x => x.id === t.id);
          if (real) real.lvlDelay = delay;
          moved++;
        }
        req.forEach(r => addUsage(r.code, t._ES + delay, t.dur, r.qty));
      });
    });
    return { moved, unresolved };
  }

  function openLevelingModal() {
    const M = cpm();
    const curMoved = M.P.tasks.filter(t => t.lvlDelay > 0).length;
    const body = `
      <p class="help">Cân bằng nguồn lực tự động (tương đương <b>MS Project › Resource › Level All</b>): tìm các ngày có nhu cầu nhân công / máy móc vượt giới hạn và tự động dời các việc có độ ưu tiên thấp hơn hoặc có dự trữ.</p>
      <div class="pro-form">
        <div class="full">
          <label class="chk"><input type="checkbox" id="lvlSlack"> Chỉ dời trong phạm vi dự trữ (không làm kéo dài ngày hoàn thành dự án)</label>
        </div>
        <div class="full">
          <label>Hiện trạng cân bằng</label>
          <div class="pbadge ${curMoved ? 'warn' : 'ok'}">${curMoved ? `Đang áp dụng dời cân bằng cho ${curMoved} công việc` : 'Chưa áp dụng dời cân bằng'}</div>
        </div>
      </div>`;
    const m = M.modal('Cân bằng nguồn lực (Resource Leveling)', body, [
      {
        label: 'Xóa cân bằng (Clear Leveling)',
        fn: dlg => {
          M.mutate(() => M.P.tasks.forEach(t => delete t.lvlDelay));
          dlg.remove();
          M.toast('Đã xóa toàn bộ độ dời cân bằng nguồn lực');
        }
      },
      { label: 'Hủy', fn: dlg => dlg.remove() },
      {
        label: 'Cân bằng ngay', pri: true,
        fn: dlg => {
          const withinSlack = dlg.querySelector('#lvlSlack').checked;
          const r = runResourceLeveling({ withinSlack });
          dlg.remove();
          M.toast(`Đã cân bằng: dời ${r.moved} công việc${r.unresolved ? ` · ${r.unresolved} việc vẫn quá tải` : ''}`);
        }
      }
    ]);
  }

  /* =====================================================================
     5. UPDATE PROJECT (MS Project › Project › Update Project)
     ===================================================================== */
  function openUpdateProjectModal() {
    const M = cpm();
    const stDate = M.P.reportDate || M.ds(M.C.R);
    const body = `
      <p class="help">Tương đương <b>MS Project › Project › Update Project</b> — cập nhật đồng loạt tiến độ đến ngày trạng thái hoặc dời toàn bộ phần việc chưa hoàn thành sang sau ngày trạng thái.</p>
      <div class="pro-form">
        <div class="full"><label for="upDate">Ngày trạng thái (Status Date)</label><input type="date" id="upDate" value="${M.esc(stDate)}"></div>
        <div class="full">
          <label><input type="radio" name="upMode" value="pct" checked style="width:auto;margin-right:6px"> <b>Cập nhật % hoàn thành đến ngày trạng thái</b></label>
          <div style="margin:6px 0 10px 22px">
            <label class="chk"><input type="checkbox" id="up0100"> Chỉ đặt 0% hoặc 100% (không lấy % lẻ cho việc đang làm)</label>
          </div>
          <label><input type="radio" name="upMode" value="resched" style="width:auto;margin-right:6px"> <b>Dời phần việc chưa hoàn thành sang sau ngày trạng thái</b> (Reschedule Uncompleted Work)</label>
        </div>
      </div>`;
    M.modal('Cập nhật dự án (Update Project)', body, [
      { label: 'Hủy', fn: dlg => dlg.remove() },
      {
        label: 'Áp dụng', pri: true,
        fn: dlg => {
          const dStr = dlg.querySelector('#upDate').value;
          const D = M.dn(dStr);
          if (D === null) return M.toast('Ngày trạng thái không hợp lệ');
          const mode = dlg.querySelector('input[name="upMode"]:checked').value;
          const only0100 = dlg.querySelector('#up0100').checked;
          let count = 0;
          M.mutate(() => {
            M.P.reportDate = dStr;
            if (mode === 'pct') {
              M.C.T.forEach((c, idx) => {
                if (c._sum || c.inactive) return;
                const t = M.P.tasks[idx];
                const pf = M.leafPlan(c, D);
                const np = only0100 ? (pf >= 1 ? 100 : 0) : Math.round(pf * 100);
                if (np !== t.pct) {
                  t.pct = np;
                  if (np > 0 && !t.actStart) t.actStart = M.ds(c._s);
                  if (np === 100 && !t.actFinish) t.actFinish = M.ds(c._f);
                  count++;
                }
              });
            } else {
              const nextStr = M.ds(D + 1);
              M.C.T.forEach((c, idx) => {
                if (c._sum || c.inactive || c.pct >= 100) return;
                const t = M.P.tasks[idx];
                if (c.pct === 0 && c._s <= D) {
                  t.snet = nextStr;
                  count++;
                } else if (c.pct > 0 && c.pct < 100 && c._f <= D) {
                  // Split remaining work after status date
                  const doneDays = Math.max(1, Math.round(t.dur * t.pct / 100));
                  const gap = Math.max(1, M.cntBefore(D + 1) - (c._ES + doneDays));
                  t.splitAt = doneDays;
                  t.splitDays = gap;
                  count++;
                }
              });
            }
          });
          dlg.remove();
          M.toast(mode === 'pct' ? `Đã cập nhật % hoàn thành cho ${count} công việc` : `Đã dời phần việc chưa hoàn thành cho ${count} công việc`);
        }
      }
    ]);
  }

  /* =====================================================================
     6. RECURRING TASKS (Chèn công việc lặp định kỳ)
     ===================================================================== */
  function openRecurringModal() {
    const M = cpm();
    const start0 = M.P.start || M.ds(M.C.start);
    const body = `
      <div class="pro-form">
        <div class="full"><label>Tên công việc lặp</label><input id="recName" value="Họp giao ban tiến độ công trường"></div>
        <div><label>Chu kỳ lặp</label><select id="recFreq"><option value="7">Hàng tuần (mỗi 7 ngày)</option><option value="14">2 tuần / lần</option><option value="30">Hàng tháng (30 ngày)</option></select></div>
        <div><label>Số lần lặp</label><input id="recCnt" type="number" min="2" max="52" value="8"></div>
        <div><label>Ngày bắt đầu lần 1</label><input id="recStart" type="date" value="${M.esc(start0)}"></div>
        <div><label>Thời lượng mỗi lần (ngày)</label><input id="recDur" type="number" min="0" max="10" value="1"></div>
        <div class="full"><label>Tài nguyên (tùy chọn)</label><input id="recRes" placeholder="VD: KS:2"></div>
      </div>`;
    M.modal('Chèn công việc lặp định kỳ (Recurring Task)', body, [
      { label: 'Hủy', fn: dlg => dlg.remove() },
      {
        label: 'Chèn vào tiến độ', pri: true,
        fn: dlg => {
          const name = dlg.querySelector('#recName').value.trim() || 'Công việc định kỳ';
          const step = Math.max(1, Number(dlg.querySelector('#recFreq').value) || 7);
          const cnt = Math.max(2, Math.min(52, Number(dlg.querySelector('#recCnt').value) || 4));
          const s0 = M.dn(dlg.querySelector('#recStart').value) || M.C.start;
          const dur = Math.max(0, Math.round(Number(dlg.querySelector('#recDur').value) || 1));
          const res = dlg.querySelector('#recRes').value.trim();

          M.mutate(() => {
            const parent = { id: M.uid(), name: `${name} (${cnt} kỳ)`, level: 0, dur: 0, preds: [], res: '', pct: 0 };
            const items = [parent];
            for (let k = 0; k < cnt; k++) {
              const d = s0 + k * step;
              items.push({
                id: M.uid(),
                name: `${name} — Kỳ ${k + 1} (${M.fmtS(d)})`,
                level: 1,
                dur,
                preds: [],
                res,
                pct: 0,
                mso: M.ds(d)
              });
            }
            M.P.tasks.push(...items);
          });
          dlg.remove();
          M.toast(`Đã chèn ${cnt} kỳ công việc định kỳ`);
        }
      }
    ]);
  }

  /* =====================================================================
     7. TASK PATH, TRACKING GANTT OVERLAY & GROUP BY ON MAIN PLAN VIEW
     ===================================================================== */
  function computeTaskPath(selId) {
    const M = cpm();
    const driving = new Set(), driven = new Set();
    if (!selId || !M.C || M.C.idx[selId] === undefined) return { driving, driven };
    const T = M.C.T, idx = M.C.idx;
    const startIdx = idx[selId];

    // Backward BFS for Driving Predecessors
    const q1 = [startIdx], v1 = new Set([startIdx]);
    while (q1.length) {
      const i = q1.shift();
      const t = T[i];
      (t.preds || []).forEach(p => {
        const j = idx[p.id];
        if (j === undefined || v1.has(j)) return;
        const f = T[j];
        let req = f._EF + (p.lag || 0);
        if (p.type === 'SS') req = f._ES + (p.lag || 0);
        else if (p.type === 'FF') req = f._EF + (p.lag || 0) - t.dur;
        else if (p.type === 'SF') req = f._ES + (p.lag || 0) - t.dur;
        if (Math.abs(req - t._ES) <= 1 || f._crit) {
          driving.add(f.id);
          v1.add(j);
          q1.push(j);
        }
      });
    }

    // Forward BFS for Driven Successors
    const q2 = [startIdx], v2 = new Set([startIdx]);
    while (q2.length) {
      const i = q2.shift();
      const f = T[i];
      T.forEach((s, j) => {
        if (v2.has(j) || s._sum) return;
        const link = (s.preds || []).find(p => p.id === f.id);
        if (!link) return;
        driven.add(s.id);
        v2.add(j);
        q2.push(j);
      });
    }
    return { driving, driven };
  }

  function applyPlanOverlays() {
    const M = cpm();
    if (!M || M.view !== 'plan' || !M.C) return;

    const tb = document.getElementById('tBody');
    const gBody = document.getElementById('gBody');
    if (!tb) return;

    // 1. Mark inactive rows
    tb.querySelectorAll('tr[data-id]').forEach(tr => {
      const t = M.C.T[M.C.idx[tr.dataset.id]];
      if (t) tr.classList.toggle('task-inactive', !!t.inactive);
    });

    // 2. Task Path highlights
    if (state.taskPathMode && M.sel) {
      const { driving, driven } = computeTaskPath(M.sel);
      tb.querySelectorAll('tr[data-id]').forEach(tr => {
        tr.classList.toggle('tp-driving', driving.has(tr.dataset.id));
        tr.classList.toggle('tp-driven', driven.has(tr.dataset.id));
      });
    } else {
      tb.querySelectorAll('tr.tp-driving,tr.tp-driven').forEach(tr => tr.classList.remove('tp-driving', 'tp-driven'));
    }

    // 2b. Highlight rows without hiding (MS Project View › Highlight)
    tb.querySelectorAll('tr.msp-hl').forEach(tr => tr.classList.remove('msp-hl'));
    if (state.highlightBy) {
      tb.querySelectorAll('tr[data-id]').forEach(tr => {
        const t = M.C.T[M.C.idx[tr.dataset.id]];
        if (!t || t._sum) return;
        let hit = false;
        if (state.highlightBy === 'crit') hit = !!t._crit;
        else if (state.highlightBy === 'late') hit = !!(t._late || t._behind);
        else if (state.highlightBy === 'ms') hit = t.dur === 0;
        else if (state.highlightBy === 'week') hit = t._s <= M.C.wk1 && t._f >= M.C.wk0;
        else if (state.highlightBy === 'done') hit = t.pct >= 100;
        else if (state.highlightBy === 'dlmiss') hit = !!t._dlMiss;
        if (hit) tr.classList.add('msp-hl');
      });
    }

    // 2c. Sort visible rows (MS Project View › Sort)
    if (state.sortBy && !state.groupBy) {
      const rows = [...tb.querySelectorAll('tr[data-id]')];
      rows.sort((a, b) => {
        const ta = M.C.T[M.C.idx[a.dataset.id]], tb2 = M.C.T[M.C.idx[b.dataset.id]];
        if (!ta || !tb2) return 0;
        if (state.sortBy === 'start') return ta._s - tb2._s;
        if (state.sortBy === 'finish') return ta._f - tb2._f;
        if (state.sortBy === 'dur') return (tb2._sum ? tb2._calcDur : tb2.dur) - (ta._sum ? ta._calcDur : ta.dur);
        if (state.sortBy === 'tf') return (ta._TF || 0) - (tb2._TF || 0);
        if (state.sortBy === 'prio') return (tb2.priority ?? 500) - (ta.priority ?? 500);
        if (state.sortBy === 'pct') return (tb2._sum ? tb2._pctC : tb2.pct) - (ta._sum ? ta._pctC : ta.pct);
        return 0;
      });
      const frag = document.createDocumentFragment();
      rows.forEach(tr => frag.appendChild(tr));
      tb.appendChild(frag);
    }

    // 2d. Project Summary Task (Row 0 — MS Project Format › Project Summary Task)
    tb.querySelectorAll('tr.msp-row0').forEach(x => x.remove());
    if (state.showRow0) {
      const cols = [...document.querySelectorAll('#tHead th')].map(th => th.dataset.c);
      const r0 = document.createElement('tr');
      r0.className = 'msp-row0';
      r0.innerHTML = cols.map(k => {
        if (k === 'stt' || k === 'wbs') return '<td class="c mono">0</td>';
        if (k === 'name') return `<td><div class="namecell" style="padding-left:8px"><b>${M.esc(M.P.name)}</b></div></td>`;
        if (k === 'dur') return `<td class="c mono">${M.C.durW}</td>`;
        if (k === 'start') return `<td class="c mono">${M.fmt(M.C.start)}</td>`;
        if (k === 'finish') return `<td class="c mono">${M.fmt(M.C.finish)}</td>`;
        if (k === 'pct') return `<td class="c mono">${Math.round(M.C.actual || 0)}%</td>`;
        if (k === 'pplan') return `<td class="c mono">${Math.round(M.C.planned || 0)}%</td>`;
        if (k === 'bcost') return `<td class="num">${M.money(M.BB.bac)}</td>`;
        if (k === 'acost') return `<td class="num">${M.money(M.BB.ac)}</td>`;
        if (k === 'amount') return `<td class="num">${M.money(M.CC.bac)}</td>`;
        return '<td class="c">—</td>';
      }).join('');
      tb.prepend(r0);
    }

    // 3. Group By visual grouping on WBS table
    tb.querySelectorAll('tr.grp-hdr').forEach(x => x.remove());
    if (state.groupBy) {
      const rows = [...tb.querySelectorAll('tr[data-id]')];
      const buckets = new Map();
      const keyOf = t => {
        if (state.groupBy === 'crit') return t._crit ? 'Đường găng (Critical)' : 'Có dự trữ (Non-Critical)';
        if (state.groupBy === 'status') {
          if (t.inactive) return 'Tạm vô hiệu hóa';
          if ((t._sum ? t._pctC : t.pct) >= 100) return 'Đã hoàn thành (100%)';
          if (t._late || t._behind) return 'Đang chậm tiến độ';
          if ((t._sum ? t._pctC : t.pct) > 0) return 'Đang thực hiện';
          return 'Chưa bắt đầu';
        }
        if (state.groupBy === 'res') {
          const rs = M.parseRes(t.res);
          return rs.length ? rs.map(r => r.code).join(', ') : 'Chưa gán tài nguyên';
        }
        if (state.groupBy === 'prio') {
          const p = t.priority !== undefined ? t.priority : 500;
          return p >= 750 ? 'Ưu tiên Cao (750–1000)' : p <= 250 ? 'Ưu tiên Thấp (0–250)' : 'Ưu tiên Trung bình (251–749)';
        }
        return 'Khác';
      };
      rows.forEach(tr => {
        const t = M.C.T[M.C.idx[tr.dataset.id]];
        if (!t || t._sum) { tr.style.display = 'none'; return; }
        tr.style.display = '';
        const k = keyOf(t);
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(tr);
      });
      const colSpan = document.querySelectorAll('#tHead th').length || 10;
      const frag = document.createDocumentFragment();
      for (const [k, list] of buckets.entries()) {
        const hdr = document.createElement('tr');
        hdr.className = 'grp-hdr';
        hdr.innerHTML = `<td colspan="${colSpan}">▾ ${M.esc(k)} <span class="pbadge" style="margin-left:6px">${list.length} việc</span></td>`;
        frag.appendChild(hdr);
        list.forEach(tr => frag.appendChild(tr));
      }
      tb.appendChild(frag);
    }

    // 4. Tracking Gantt Overlay (Baseline comparison & variance tag on Gantt SVG)
    if (gBody && state.trackingMode && M.G && M.G.x) {
      const old = gBody.querySelector('#mspTrackOverlay');
      if (old) old.remove();
      const ns = 'http://www.w3.org/2000/svg';
      const g = document.createElementNS(ns, 'g');
      g.id = 'mspTrackOverlay';
      const rows = M.visibleRows();
      const rh = window.RH || 34;
      const bl = M.P.baseline || {};
      rows.forEach((idx, r) => {
        const t = M.C.T[idx];
        if (!t || t._sum || t.inactive) return;
        const y = r * rh;
        const b = bl[t.id];
        if (b) {
          const x1 = M.G.x(b.s), x2 = M.G.x(b.f + 1);
          const rect = document.createElementNS(ns, 'rect');
          rect.setAttribute('x', x1);
          rect.setAttribute('y', y + rh - 9);
          rect.setAttribute('width', Math.max(4, x2 - x1));
          rect.setAttribute('height', 5);
          rect.setAttribute('rx', 2);
          rect.setAttribute('fill', '#6A6F69');
          rect.setAttribute('opacity', '0.78');
          g.appendChild(rect);
          const diff = t._f - b.f;
          if (diff !== 0) {
            const txt = document.createElementNS(ns, 'text');
            txt.setAttribute('x', M.G.x(t._f + 1) + 6);
            txt.setAttribute('y', y + rh - 4);
            txt.setAttribute('font-size', '10');
            txt.setAttribute('font-weight', '700');
            txt.setAttribute('fill', diff > 0 ? '#C8323C' : '#2C8A55');
            txt.textContent = (diff > 0 ? '+' : '') + diff + 'd';
            g.appendChild(txt);
          }
        }
        // Split task visual gap
        if (t.splitAt && t.splitDays && t.dur > 1) {
          const sGap = M.dayAt(t._ES + t.splitAt);
          const eGap = M.dayAt(t._ES + t.splitAt + t.splitDays);
          const x1 = M.G.x(sGap), x2 = M.G.x(eGap);
          const mask = document.createElementNS(ns, 'rect');
          mask.setAttribute('x', x1);
          mask.setAttribute('y', y + 5);
          mask.setAttribute('width', Math.max(4, x2 - x1));
          mask.setAttribute('height', rh - 14);
          mask.setAttribute('fill', 'var(--card, #fff)');
          g.appendChild(mask);
          const line = document.createElementNS(ns, 'line');
          line.setAttribute('x1', x1); line.setAttribute('x2', x2);
          line.setAttribute('y1', y + rh / 2 - 2); line.setAttribute('y2', y + rh / 2 - 2);
          line.setAttribute('stroke', '#1F2A26'); line.setAttribute('stroke-dasharray', '3 3');
          line.setAttribute('stroke-width', '1.8');
          g.appendChild(line);
        }
      });
      gBody.appendChild(g);
    } else if (gBody) {
      const old = gBody.querySelector('#mspTrackOverlay');
      if (old) old.remove();
    }

    // 5. MS Project Progress Lines (Zig-zag vertical status line on Gantt SVG)
    if (gBody) {
      const oldPl = gBody.querySelector('#mspProgLine');
      if (oldPl) oldPl.remove();
      if (state.progLineMode && M.G && M.G.x) {
        const ns = 'http://www.w3.org/2000/svg';
        const plG = document.createElementNS(ns, 'g');
        plG.id = 'mspProgLine';
        const rows = M.visibleRows();
        const rh = window.RH || 34;
        const rx = M.G.x(M.C.R + 0.5);
        const pts = [[rx, 0]];
        const dots = [];

        rows.forEach((idx, r) => {
          const t = M.C.T[idx];
          const cy = r * rh + rh / 2;
          if (!t || t._sum || t.inactive || t.dur === 0) {
            pts.push([rx, cy]);
            return;
          }
          const startedOrDue = t._s <= M.C.R || t.pct > 0;
          if (!startedOrDue || (t._f < M.C.R && t.pct >= 100)) {
            pts.push([rx, cy]);
            return;
          }
          const span = Math.max(1, t._f - t._s + 1);
          const progD = t._s + span * ((t.pct || 0) / 100);
          const px = M.G.x(progD);
          pts.push([rx, r * rh + 3]);
          pts.push([px, cy]);
          dots.push({ x: px, y: cy, behind: px < rx - 2, ahead: px > rx + 2, name: t.name, pct: t.pct });
          pts.push([rx, (r + 1) * rh - 3]);
        });
        pts.push([rx, rows.length * rh]);

        const poly = document.createElementNS(ns, 'polyline');
        poly.setAttribute('points', pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '));
        poly.setAttribute('fill', 'none');
        poly.setAttribute('stroke', '#E11D48');
        poly.setAttribute('stroke-width', '2');
        poly.setAttribute('stroke-linejoin', 'round');
        plG.appendChild(poly);

        dots.forEach(d => {
          const c = document.createElementNS(ns, 'circle');
          c.setAttribute('cx', d.x); c.setAttribute('cy', d.y); c.setAttribute('r', '4');
          c.setAttribute('fill', d.behind ? '#E11D48' : d.ahead ? '#059669' : '#D97706');
          c.setAttribute('stroke', '#fff'); c.setAttribute('stroke-width', '1.2');
          const ti = document.createElementNS(ns, 'title');
          ti.textContent = `${d.name}: ${d.pct}% (${d.behind ? 'Chậm so với ngày BC' : d.ahead ? 'Vượt tiến độ' : 'Đúng tiến độ'})`;
          c.appendChild(ti);
          plG.appendChild(c);
        });
        gBody.appendChild(plG);
      }
    }
  }

  /* =====================================================================
     7B. MS PROJECT TOOLS: Quick %, Mark on Track, Inactivate, Entire Project,
         Task Inspector, Move Project, Project Statistics
     ===================================================================== */
  function selectedLeafIndices() {
    const M = cpm();
    const ids = M.selSet && M.selSet.size ? [...M.selSet] : (M.sel ? [M.sel] : []);
    return ids.map(id => M.C.idx[id]).filter(i => i !== undefined && !M.C.T[i]._sum);
  }

  function applyQuickPct(val) {
    const M = cpm();
    const idxs = selectedLeafIndices();
    if (!idxs.length) return M.toast('Chọn ít nhất 1 công việc trước khi đặt % hoàn thành');
    M.mutate(() => {
      idxs.forEach(i => {
        const c = M.C.T[i], t = M.P.tasks[i];
        const np = val === 'track' ? Math.round(M.leafPlan(c, M.C.R) * 100) : Number(val);
        t.pct = Math.max(0, Math.min(100, np));
        if (t.pct > 0 && !t.actStart) t.actStart = M.ds(c._s);
        if (t.pct === 100 && !t.actFinish) t.actFinish = M.ds(c._f);
        if (t.pct === 0) { delete t.actStart; delete t.actFinish; }
      });
    });
    M.toast(val === 'track' ? `Đã đánh dấu Đúng tiến độ cho ${idxs.length} công việc` : `Đã đặt ${val}% cho ${idxs.length} công việc`);
  }

  function toggleInactivateSelected() {
    const M = cpm();
    const idxs = selectedLeafIndices();
    if (!idxs.length) return M.toast('Chọn ít nhất 1 công việc để bật/tắt Vô hiệu hóa');
    const turnOn = !M.P.tasks[idxs[0]].inactive;
    M.mutate(() => {
      idxs.forEach(i => {
        if (turnOn) M.P.tasks[i].inactive = true;
        else delete M.P.tasks[i].inactive;
      });
    });
    M.toast(turnOn ? `Đã tạm vô hiệu hóa ${idxs.length} công việc (loại khỏi CPM)` : `Đã kích hoạt lại ${idxs.length} công việc`);
  }

  function zoomEntireProject() {
    const M = cpm();
    const gw = document.getElementById('gWrap');
    if (!gw || !M.C) return;
    const span = Math.max(14, (M.C.finish - M.C.start) + 21);
    const availW = Math.max(360, gw.clientWidth - 20);
    const neededPpd = availW / span;
    let targetScale = 'week', basePpd = 9;
    if (neededPpd >= 16) { targetScale = 'day'; basePpd = 30; }
    else if (neededPpd <= 4.5) { targetScale = 'month'; basePpd = 3.2; }
    const z = Math.max(0.3, Math.min(4, Math.round((neededPpd / basePpd) * 100) / 100));
    M.scale = targetScale;
    M.P.view = M.P.view || {};
    M.P.view.zoom = z;
    M.save();
    M.render();
    setTimeout(() => { gw.scrollLeft = 0; }, 20);
    M.toast(`Đã thu gọn toàn dự án (${span} ngày · thang ${targetScale === 'day' ? 'Ngày' : targetScale === 'week' ? 'Tuần' : 'Tháng'} ${Math.round(z * 100)}%)`);
  }

  function openTaskInspector() {
    const M = cpm();
    if (!M.sel || M.C.idx[M.sel] === undefined) return M.toast('Chọn 1 công việc cần kiểm tra (Task Inspector)');
    const i = M.C.idx[M.sel], t = M.P.tasks[i], c = M.C.T[i];
    if (c._sum) return M.toast('Hạng mục tổng hợp được tính tự động từ các việc con');

    const cons = getConstraint(t);
    const preds = (t.preds || []).map(p => {
      const j = M.C.idx[p.id];
      if (j === undefined) return null;
      const f = M.C.T[j];
      let req = f._EF + (p.lag || 0);
      if (p.type === 'SS') req = f._ES + (p.lag || 0);
      else if (p.type === 'FF') req = f._EF + (p.lag || 0) - t.dur;
      else if (p.type === 'SF') req = f._ES + (p.lag || 0) - t.dur;
      return { f, p, req, driving: Math.abs(req - c._ES) <= 1 };
    }).filter(Boolean);

    const gate = window.SubmittalsPro ? window.SubmittalsPro.taskGateStatus(c) : null;
    const body = `
      <div class="pro-kpis" style="margin-bottom:12px">
        <div class="pro-kpi ${c._crit ? 'bad' : 'ok'}"><small>Ngày bắt đầu / kết thúc</small><b style="font-size:15px">${M.fmtS(c._s)} → ${M.fmtS(c._f)}</b><span>${c._crit ? 'Trên đường găng (TF=' + c._TF + 'd)' : 'Dự trữ TF=' + c._TF + 'd · FF=' + c._FF + 'd'}</span></div>
        <div class="pro-kpi info"><small>Chế độ &amp; Ràng buộc</small><b style="font-size:15px">${t.manual ? 'Thủ công' : cons.type}</b><span>${cons.date || 'Lên lịch tự động CPM'}</span></div>
        <div class="pro-kpi ${t.lvlDelay ? 'warn' : ''}"><small>Cân bằng nguồn lực</small><b style="font-size:15px">${t.lvlDelay ? '+' + t.lvlDelay + ' ngày' : 'Không dời'}</b><span>Độ ưu tiên: ${t.priority ?? 500}</span></div>
      </div>
      <h4 class="cch">1. Các công việc trước quyết định ngày bắt đầu (Driving Predecessors)</h4>
      <div class="pro-tbl-wrap" style="margin-bottom:12px">
        <table class="pro-tbl">
          <thead><tr><th>WBS</th><th>Công việc trước</th><th class="c">Liên kết</th><th class="c">Kết thúc</th><th class="c">Vai trò</th></tr></thead>
          <tbody>${preds.map(x => `<tr class="${x.driving ? 'tp-driving' : ''}">
            <td class="mono">${M.esc(x.f._wbs)}</td>
            <td><b>${M.esc(x.f.name)}</b></td>
            <td class="c mono">${x.p.type}${x.p.lag ? (x.p.lag > 0 ? '+' : '') + x.p.lag + 'd' : ''}</td>
            <td class="c mono">${M.fmt(x.f._f)}</td>
            <td class="c">${x.driving ? '<span class="pbadge warn">Đang khống chế (Driving)</span>' : '<span class="pbadge">Không khống chế</span>'}</td>
          </tr>`).join('') || '<tr><td colspan="5" class="muted c">Không có liên kết việc trước — bắt đầu từ ngày khởi công hoặc ngày ràng buộc</td></tr>'}</tbody>
        </table>
      </div>
      ${c._cc ? `<div class="pbadge bad" style="margin-bottom:10px">⚠ Cảnh báo: Ràng buộc ${cons.type} đang mâu thuẫn với liên kết việc trước!</div>` : ''}
      ${gate ? `<h4 class="cch">2. Điều kiện sẵn sàng thi công (Readiness Gate)</h4>
        <p class="help">Shopdrawing: <b>${gate.shops.length}</b> · Mẫu vật liệu: <b>${gate.samps.length}</b> · PR/PO: <b>${gate.pos.length}</b> · Lệnh SX xưởng: <b>${gate.wos.length}</b></p>` : ''}
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px">
        ${cons.type !== 'ASAP' ? '<button class="btn" id="insClrCons">Bỏ ràng buộc → ASAP</button>' : ''}
        ${t.lvlDelay ? '<button class="btn" id="insClrLvl">Xóa dời cân bằng việc này</button>' : ''}
        <button class="btn" id="insTrack">Đánh dấu Đúng tiến độ</button>
        <button class="btn pri" id="insOpenFull">Mở Thông tin chi tiết…</button>
      </div>`;

    const dlg = M.modal(`Task Inspector · ${c._wbs} ${t.name}`, body, [{ label: 'Đóng', fn: d => d.remove() }]);
    dlg.querySelector('.mbox').classList.add('wide');
    const b1 = dlg.querySelector('#insClrCons');
    if (b1) b1.onclick = () => { M.mutate(() => setConstraint(M.P.tasks[i], 'ASAP', '')); dlg.remove(); M.toast('Đã đưa về ASAP'); };
    const b2 = dlg.querySelector('#insClrLvl');
    if (b2) b2.onclick = () => { M.mutate(() => delete M.P.tasks[i].lvlDelay); dlg.remove(); M.toast('Đã xóa độ dời cân bằng'); };
    dlg.querySelector('#insTrack').onclick = () => { dlg.remove(); applyQuickPct('track'); };
    dlg.querySelector('#insOpenFull').onclick = () => { dlg.remove(); M.openTaskInfo(t.id); };
  }

  function openMoveProjectModal() {
    const M = cpm();
    const curStart = M.P.start || M.ds(M.C.start);
    const body = `
      <p class="help">Tương đương <b>MS Project › Project › Move Project</b>: dời ngày khởi công dự án sang ngày mới và tự động tịnh tiến toàn bộ các ràng buộc ngày (SNET, MSO, MFO, Deadline, ngày thủ công) theo đúng số ngày chênh lệch.</p>
      <div class="pro-form">
        <div><label>Ngày khởi công hiện tại</label><input type="date" value="${M.esc(curStart)}" disabled></div>
        <div><label>Ngày khởi công mới *</label><input type="date" id="mvNewStart" value="${M.esc(curStart)}"></div>
        <div class="full"><label class="chk"><input type="checkbox" id="mvDeadlines" checked> Dời luôn các ngày Hạn chót (Deadline) cùng số ngày</label></div>
      </div>`;
    M.modal('Dời lịch toàn dự án (Move Project)', body, [
      { label: 'Hủy', fn: d => d.remove() },
      {
        label: 'Dời toàn bộ dự án', pri: true,
        fn: d => {
          const ns = d.querySelector('#mvNewStart').value;
          const d0 = M.dn(curStart), d1 = M.dn(ns);
          if (d0 === null || d1 === null) return M.toast('Ngày không hợp lệ');
          const delta = d1 - d0;
          if (delta === 0) return d.remove();
          const moveDl = d.querySelector('#mvDeadlines').checked;
          const shift = str => { const v = M.dn(str); return v === null ? str : M.ds(v + delta); };
          let shifted = 0;
          M.mutate(() => {
            M.P.start = ns;
            M.P.tasks.forEach(t => {
              ['snet', 'snlt', 'fnet', 'fnlt', 'mso', 'mfo', 'mStart'].forEach(k => {
                if (t[k]) { t[k] = shift(t[k]); shifted++; }
              });
              if (moveDl && t.deadline) { t.deadline = shift(t.deadline); shifted++; }
            });
          });
          d.remove();
          M.toast(`Đã dời toàn dự án ${delta > 0 ? '+' : ''}${delta} ngày (cập nhật ${shifted} mốc ràng buộc)`);
        }
      }
    ]);
  }

  function openProjectStatisticsModal() {
    const M = cpm();
    const C = M.C, P = M.P, BB = M.BB || {}, bl = P.baseline || {};
    const leaves = C.leaves.filter(t => !t.inactive);
    const blStarts = leaves.map(t => bl[t.id] && bl[t.id].s).filter(x => x !== undefined);
    const blFinishes = leaves.map(t => bl[t.id] && bl[t.id].f).filter(x => x !== undefined);
    const hasBl = blStarts.length > 0;
    const blS = hasBl ? Math.min(...blStarts) : null;
    const blF = hasBl ? Math.max(...blFinishes) : null;
    const blDur = hasBl ? Math.max(0, M.cntUpTo(blF) - M.cntBefore(blS)) : null;

    const totDur = leaves.reduce((a, t) => a + (t.dur || 0), 0);
    const actDur = leaves.reduce((a, t) => a + (t.dur || 0) * ((t.pct || 0) / 100), 0);
    const remDur = Math.max(0, totDur - actDur);

    const workOf = t => M.parseRes(t.res).reduce((a, r) => a + r.qty, 0) * (t.dur || 0);
    const totWork = leaves.reduce((a, t) => a + workOf(t), 0);
    const actWork = leaves.reduce((a, t) => a + workOf(t) * ((t.pct || 0) / 100), 0);
    const remWork = Math.max(0, totWork - actWork);

    const pctDur = totDur > 0 ? (actDur / totDur * 100) : 0;
    const pctWork = totWork > 0 ? (actWork / totWork * 100) : 0;
    const varStart = hasBl ? (C.start - blS) : null;
    const varFinish = hasBl ? (C.finish - blF) : null;
    const varCost = (BB.ac || 0) - (BB.bac || 0);

    const body = `
      <div class="pro-tbl-wrap" style="margin-bottom:14px">
        <table class="pro-tbl">
          <thead><tr><th>Chỉ tiêu</th><th class="c">Bắt đầu (Start)</th><th class="c">Kết thúc (Finish)</th><th class="r">Thời lượng (d)</th><th class="r">Công (người·ngày)</th><th class="r">Chi phí (đ)</th></tr></thead>
          <tbody>
            <tr><td><b>Hiện tại (Current)</b></td><td class="c mono">${M.fmt(C.start)}</td><td class="c mono">${M.fmt(C.finish)}</td><td class="num">${C.durW}</td><td class="num">${M.nf(totWork, 1)}</td><td class="num">${M.money(BB.bac || 0)}</td></tr>
            <tr><td><b>Đường cơ sở (Baseline)</b></td><td class="c mono">${blS !== null ? M.fmt(blS) : '—'}</td><td class="c mono">${blF !== null ? M.fmt(blF) : '—'}</td><td class="num">${blDur !== null ? blDur : '—'}</td><td class="num">${hasBl ? M.nf(totWork, 1) : '—'}</td><td class="num">${hasBl ? M.money(BB.bac || 0) : '—'}</td></tr>
            <tr><td><b>Thực tế (Actual)</b></td><td class="c mono">${actDur > 0 ? M.fmt(C.start) : '—'}</td><td class="c mono">${pctDur >= 100 ? M.fmt(C.finish) : '—'}</td><td class="num">${M.nf(actDur, 1)}</td><td class="num">${M.nf(actWork, 1)}</td><td class="num">${M.money(BB.ac || 0)}</td></tr>
            <tr><td><b>Còn lại (Remaining)</b></td><td class="c">—</td><td class="c">—</td><td class="num">${M.nf(remDur, 1)}</td><td class="num">${M.nf(remWork, 1)}</td><td class="num">${M.money(Math.max(0, (BB.bac || 0) - (BB.ac || 0)))}</td></tr>
            <tr class="${varFinish > 0 ? 'row-late' : ''}"><td><b>Chênh lệch (Variance)</b></td><td class="c mono">${varStart !== null ? (varStart > 0 ? '+' : '') + varStart + 'd' : '—'}</td><td class="c mono" style="color:${varFinish > 0 ? '#E11D48' : '#059669'}"><b>${varFinish !== null ? (varFinish > 0 ? '+' : '') + varFinish + 'd' : '—'}</b></td><td class="num">${blDur !== null ? (C.durW - blDur > 0 ? '+' : '') + (C.durW - blDur) : '—'}</td><td class="num">—</td><td class="num">${varCost > 0 ? '+' : ''}${M.money(varCost)}</td></tr>
          </tbody>
        </table>
      </div>
      <div class="pro-kpis">
        <div class="pro-kpi ok"><small>% Hoàn thành (Duration)</small><b>${M.nf(pctDur, 1)}%</b><span>Kế hoạch tại BC: ${M.nf(C.planned || 0, 1)}%</span></div>
        <div class="pro-kpi info"><small>% Hoàn thành (Work)</small><b>${M.nf(pctWork, 1)}%</b><span>${M.nf(actWork, 1)} / ${M.nf(totWork, 1)} công</span></div>
        <div class="pro-kpi ${C.crit.length ? 'bad' : 'ok'}"><small>Công việc trên đường găng</small><b>${C.crit.length}</b><span>Chậm tiến độ: ${C.late.length} việc</span></div>
        <div class="pro-kpi"><small>Tổng số dòng WBS</small><b>${P.tasks.length}</b><span>${leaves.length} việc thực hiện · ${P.tasks.filter(t => t.inactive).length} vô hiệu</span></div>
      </div>`;

    const dlg = M.modal(`Thống kê Dự án (Project Statistics) — ${P.name}`, body, [{ label: 'Đóng', fn: d => d.remove() }]);
    dlg.querySelector('.mbox').classList.add('wide');
  }

  /* =====================================================================
     8. NETWORK DIAGRAM / PERT VIEW (v-network)
     ===================================================================== */
  function renderNetworkView() {
    const M = cpm();
    const el = document.getElementById('v-network');
    if (!el || !M || !M.C) return;

    const leaves = M.C.T.filter(t => !t._sum && !t.inactive).filter(t => {
      if (state.netFilter === 'crit') return t._crit;
      if (state.netFilter === 'near') return t._crit || t._TF <= (M.C.nearN || 3);
      return true;
    });

    // Assign columns by topological depth
    const idSet = new Set(leaves.map(t => t.id));
    const depth = {};
    const getDepth = (t, seen = new Set()) => {
      if (depth[t.id] !== undefined) return depth[t.id];
      if (seen.has(t.id)) return 0;
      seen.add(t.id);
      let d = 0;
      (t.preds || []).forEach(p => {
        if (!idSet.has(p.id)) return;
        const pt = M.C.T[M.C.idx[p.id]];
        if (pt) d = Math.max(d, getDepth(pt, seen) + 1);
      });
      return (depth[t.id] = d);
    };
    leaves.forEach(t => getDepth(t));

    const cols = {};
    leaves.forEach(t => {
      const c = depth[t.id] || 0;
      (cols[c] = cols[c] || []).push(t);
    });

    const boxW = 216, boxH = 92, gapX = 58, gapY = 24, pad = 28;
    const pos = {};
    let maxW = 600, maxH = 400;
    Object.keys(cols).map(Number).sort((a, b) => a - b).forEach(col => {
      cols[col].sort((a, b) => (b._crit ? 1 : 0) - (a._crit ? 1 : 0) || a._ES - b._ES);
      cols[col].forEach((t, r) => {
        const x = pad + col * (boxW + gapX);
        const y = pad + r * (boxH + gapY);
        pos[t.id] = { x, y, t };
        maxW = Math.max(maxW, x + boxW + pad);
        maxH = Math.max(maxH, y + boxH + pad);
      });
    });

    const z = state.netZoom;
    let svg = `<svg width="${Math.round(maxW * z)}" height="${Math.round(maxH * z)}" viewBox="0 0 ${maxW} ${maxH}" style="display:block">
      <defs>
        <marker id="arrN" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1L10 5L0 9z" fill="#8C938E"/></marker>
        <marker id="arrC" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1L10 5L0 9z" fill="#C8323C"/></marker>
      </defs>`;

    // Edges
    leaves.forEach(t => {
      const to = pos[t.id];
      (t.preds || []).forEach(p => {
        const fr = pos[p.id];
        if (!fr || !to) return;
        const crit = fr.t._crit && to.t._crit;
        const x1 = fr.x + boxW, y1 = fr.y + boxH / 2;
        const x2 = to.x, y2 = to.y + boxH / 2;
        const mx = (x1 + x2) / 2;
        svg += `<path d="M${x1} ${y1} C${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" fill="none" stroke="${crit ? '#C8323C' : '#9AA39E'}" stroke-width="${crit ? 2.2 : 1.3}" marker-end="url(#${crit ? 'arrC' : 'arrN'})"/>`;
        if (p.type !== 'FS' || p.lag) {
          svg += `<text x="${mx}" y="${(y1 + y2) / 2 - 4}" font-size="9.5" text-anchor="middle" fill="${crit ? '#C8323C' : '#6A6F69'}">${p.type}${p.lag ? (p.lag > 0 ? '+' : '') + p.lag : ''}</text>`;
        }
      });
    });

    // Nodes (Classic MS Project PERT Box: WBS | Dur | TF ; Name ; ES -> EF ; LS -> LF ; % bar)
    leaves.forEach(t => {
      const { x, y } = pos[t.id];
      const crit = t._crit;
      const stroke = crit ? '#C8323C' : (t.dur === 0 ? '#B06A22' : '#2E7A66');
      const hdrBg = crit ? '#C8323C' : (t.dur === 0 ? '#B06A22' : '#1F5546');
      const ls = M.dayAt(t._LS), lf = t.dur > 0 ? M.dayAt(t._LF - 1) : ls;
      svg += `<g class="pert-node" data-nid="${t.id}" style="cursor:pointer">
        <rect x="${x}" y="${y}" width="${boxW}" height="${boxH}" rx="7" fill="var(--card,#fff)" stroke="${stroke}" stroke-width="${crit ? 2 : 1.3}"/>
        <rect x="${x}" y="${y}" width="${boxW}" height="21" rx="6" fill="${hdrBg}"/>
        <text x="${x + 7}" y="${y + 14}" font-size="10.5" font-weight="700" fill="#fff">${M.esc(t._wbs)} · #${M.C.idx[t.id] + 1}</text>
        <text x="${x + boxW - 7}" y="${y + 14}" font-size="10" text-anchor="end" fill="#fff">${t.dur}d · TF:${t._TF}d</text>
        <text x="${x + 7}" y="${y + 39}" font-size="11.5" font-weight="600" fill="var(--ink,#1F2A26)">${M.esc(t.name.slice(0, 29))}${t.name.length > 29 ? '…' : ''}</text>
        <line x1="${x}" x2="${x + boxW}" y1="${y + 49}" y2="${y + 49}" stroke="var(--line,#e2dacb)"/>
        <text x="${x + 7}" y="${y + 63}" font-size="9.5" fill="var(--muted,#6A6F69)">ES: ${M.fmtS(t._s)} → EF: ${M.fmtS(t._f)}</text>
        <text x="${x + 7}" y="${y + 77}" font-size="9.5" fill="var(--muted,#6A6F69)">LS: ${M.fmtS(ls)} → LF: ${M.fmtS(lf)}</text>
        <rect x="${x + 7}" y="${y + 82}" width="${boxW - 14}" height="4" rx="2" fill="var(--bg,#f3efe7)"/>
        <rect x="${x + 7}" y="${y + 82}" width="${Math.round((boxW - 14) * (t.pct || 0) / 100)}" height="4" rx="2" fill="${hdrBg}"/>
      </g>`;
    });
    svg += '</svg>';

    el.innerHTML = `<div class="pro-wrap">
      <div class="pro-head">
        <div>
          <div class="eyebrow">Microsoft Project · Network Diagram (PERT)</div>
          <h2>Sơ đồ mạng CPM — ${M.esc(M.P.name)}</h2>
          <div class="sub">${leaves.length} công việc hiển thị · ${M.C.crit.length} việc trên đường găng (màu đỏ) · Bấm vào hộp công việc để mở Thông tin chi tiết</div>
        </div>
        <div class="pro-actions">
          <div class="pro-tabs">
            <button data-nf="all" aria-pressed="${state.netFilter === 'all'}">Tất cả</button>
            <button data-nf="crit" aria-pressed="${state.netFilter === 'crit'}">Chỉ đường găng</button>
            <button data-nf="near" aria-pressed="${state.netFilter === 'near'}">Găng &amp; Gần găng</button>
          </div>
          <div class="seg">
            <button id="netZOut">−</button>
            <button id="netZRst">${Math.round(z * 100)}%</button>
            <button id="netZIn">+</button>
          </div>
          <button class="btn" id="netBack">← Về Gantt</button>
        </div>
      </div>
      <div class="pert-stage">${leaves.length ? svg : '<p class="muted" style="padding:24px">Không có công việc phù hợp bộ lọc.</p>'}</div>
    </div>`;

    el.querySelectorAll('[data-nf]').forEach(b => b.onclick = () => { state.netFilter = b.dataset.nf; renderNetworkView(); });
    el.querySelector('#netZIn').onclick = () => { state.netZoom = Math.min(2, state.netZoom + 0.15); renderNetworkView(); };
    el.querySelector('#netZOut').onclick = () => { state.netZoom = Math.max(0.45, state.netZoom - 0.15); renderNetworkView(); };
    el.querySelector('#netZRst').onclick = () => { state.netZoom = 1; renderNetworkView(); };
    el.querySelector('#netBack').onclick = () => window.__switchView('plan');
    el.querySelectorAll('.pert-node').forEach(g => g.onclick = () => M.openTaskInfo(g.dataset.nid));
  }

  /* =====================================================================
     9. RESOURCE SHEET & RESOURCE USAGE / TASK USAGE VIEW (v-resview)
     ===================================================================== */
  function renderResourceView() {
    const M = cpm();
    const el = document.getElementById('v-resview');
    if (!el || !M || !M.C) return;

    const P = M.P, resList = P.resources || [], leaves = M.C.leaves.filter(t => !t.inactive);
    // Compute stats per resource
    const stats = {};
    resList.forEach(r => { stats[r.code] = { tasks: [], workDays: 0, cost: 0, peak: 0, overDays: 0 }; });
    leaves.forEach(t => {
      M.parseRes(t.res).forEach(a => {
        const st = stats[a.code] || (stats[a.code] = { tasks: [], workDays: 0, cost: 0, peak: 0, overDays: 0 });
        st.tasks.push({ t, qty: a.qty });
        const r = M.resOf(a.code);
        const ty = (r && r.type) || 'work';
        st.workDays += ty === 'mat' ? a.qty : a.qty * (t.dur || 0);
        st.cost += ty === 'mat' ? a.qty * (+(r && r.rate) || 0) : a.qty * (t.dur || 0) * M.resDayRate(r) + (+(r && r.perUse) || 0);
      });
    });

    // Calculate daily peak & over-allocation days
    for (let d = M.C.start; d <= M.C.finish; d++) {
      if (!M.cal.isWork(d)) continue;
      const dayMap = {};
      leaves.forEach(t => {
        if (t.dur > 0 && t._s <= d && t._f >= d) {
          M.parseRes(t.res).forEach(a => { dayMap[a.code] = (dayMap[a.code] || 0) + a.qty; });
        }
      });
      Object.entries(dayMap).forEach(([code, q]) => {
        const st = stats[code];
        if (!st) return;
        if (q > st.peak) st.peak = q;
        const r = M.resOf(code);
        if (r && +r.limit > 0 && q > +r.limit + 1e-9) st.overDays++;
      });
    }

    let bodyHTML = '';
    if (state.resSub === 'sheet') {
      bodyHTML = `<div class="pro-card">
        <div class="pro-card-h">
          <h3>Bảng Tài nguyên (MS Project Resource Sheet)</h3>
          <div class="pro-actions">
            <button class="btn" id="rsLevel">Cân bằng nguồn lực</button>
            <button class="btn pri" id="rsAdd">+ Thêm tài nguyên</button>
          </div>
        </div>
        <div class="pro-tbl-wrap">
          <table class="pro-tbl">
            <thead><tr>
              <th>Mã</th><th>Tên tài nguyên</th><th>Loại</th><th>ĐVT</th>
              <th class="r">Giới hạn/ngày</th><th>Cơ sở giá</th><th class="r">Đơn giá chuẩn</th>
              <th class="r">Giá tăng ca (OT)</th><th class="r">Chi phí/lần</th>
              <th class="r">Tổng công/KL</th><th class="r">Đỉnh/ngày</th><th class="r">Tổng chi phí</th><th class="c">Tình trạng</th><th></th>
            </tr></thead>
            <tbody>
              ${resList.map((r, idx) => {
                const st = stats[r.code] || { workDays: 0, cost: 0, peak: 0, overDays: 0 };
                return `<tr class="${st.overDays ? 'row-late' : ''}" data-ri="${idx}">
                  <td><input class="cin" data-rf="code" value="${M.esc(r.code)}" style="width:68px;font-weight:700"></td>
                  <td><input class="cin" data-rf="name" value="${M.esc(r.name || '')}" style="min-width:150px"></td>
                  <td><select data-rf="type"><option value="work" ${(r.type || 'work') === 'work' ? 'selected' : ''}>Nhân công</option><option value="equip" ${r.type === 'equip' ? 'selected' : ''}>Máy móc</option><option value="mat" ${r.type === 'mat' ? 'selected' : ''}>Vật tư</option></select></td>
                  <td><input class="cin" data-rf="unit" value="${M.esc(r.unit || 'người')}" style="width:62px"></td>
                  <td><input class="cin num" type="number" min="0" step="0.5" data-rf="limit" value="${r.limit || 0}" style="width:66px"></td>
                  <td><select data-rf="basis"><option value="day" ${(r.basis || 'day') === 'day' ? 'selected' : ''}>Ngày</option><option value="hour" ${r.basis === 'hour' ? 'selected' : ''}>Giờ</option></select></td>
                  <td><input class="cin num" type="number" min="0" step="10000" data-rf="rate" value="${r.rate || 0}" style="width:96px"></td>
                  <td><input class="cin num" type="number" min="0" step="10000" data-rf="otRate" value="${r.otRate || 0}" style="width:90px"></td>
                  <td><input class="cin num" type="number" min="0" step="10000" data-rf="perUse" value="${r.perUse || 0}" style="width:86px"></td>
                  <td class="num">${M.nf(st.workDays, 1)}</td>
                  <td class="num">${M.nf(st.peak, 1)}</td>
                  <td class="num"><b>${M.moneyS(st.cost)}</b></td>
                  <td class="c">${st.overDays ? `<span class="pbadge bad">Quá tải ${st.overDays}d</span>` : '<span class="pbadge ok">Ổn định</span>'}</td>
                  <td><button class="xbtn" data-rdel="${idx}" title="Xóa tài nguyên">✕</button></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>`;
    } else {
      // Build time buckets (weeks or months)
      const buckets = [];
      if (state.resScale === 'week') {
        let d = M.C.start - M.wd(M.C.start);
        for (let k = 0; k < 36 && d <= M.C.finish; k++, d += 7) {
          buckets.push({ label: M.fmtS(d), s: d, e: d + 6 });
        }
      } else {
        let [y, mo] = M.ymd(M.C.start);
        for (let k = 0; k < 24; k++) {
          const s = Math.round(Date.UTC(y, mo, 1) / 864e5);
          const e = Math.round(Date.UTC(y, mo + 1, 0) / 864e5);
          buckets.push({ label: `T${mo + 1}/${String(y).slice(2)}`, s, e });
          if (e >= M.C.finish) break;
          mo++; if (mo > 11) { mo = 0; y++; }
        }
      }

      const workDaysIn = (t, bs, be) => {
        const s = Math.max(t._s, bs), e = Math.min(t._f, be);
        if (e < s) return 0;
        let n = 0;
        for (let d = s; d <= e; d++) if (t.cal247 || M.cal.isWork(d)) n++;
        return n;
      };

      const rowsHTML = state.resSub === 'resusage'
        ? resList.map(r => {
            const st = stats[r.code] || { tasks: [], workDays: 0 };
            const lim = +r.limit || Infinity;
            const totPer = buckets.map(b => {
              let peak = 0, sum = 0;
              for (let d = b.s; d <= b.e; d++) {
                if (!M.cal.isWork(d)) continue;
                let dq = 0;
                st.tasks.forEach(({ t, qty }) => { if (t._s <= d && t._f >= d) dq += qty; });
                sum += dq; if (dq > peak) peak = dq;
              }
              return { sum, over: peak > lim + 1e-9 };
            });
            return `<tr class="ru-res"><td>${M.esc(r.code)} — ${M.esc(r.name)}</td><td class="num">${M.nf(st.workDays, 1)}</td>${totPer.map(p => `<td class="per ${p.over ? 'over' : ''}">${p.sum ? M.nf(p.sum, 0) : ''}</td>`).join('')}</tr>` +
              st.tasks.map(({ t, qty }) => `<tr><td style="padding-left:24px">${M.esc(t._wbs)} · ${M.esc(t.name)} <small class="muted">(${qty}/d)</small></td><td class="num">${M.nf(qty * t.dur, 1)}</td>${buckets.map(b => {
                const v = workDaysIn(t, b.s, b.e) * qty;
                return `<td class="per">${v ? M.nf(v, 0) : ''}</td>`;
              }).join('')}</tr>`).join('');
          }).join('')
        : leaves.filter(t => t.res).map(t => {
            const rs = M.parseRes(t.res);
            const tot = rs.reduce((a, r) => a + r.qty * t.dur, 0);
            return `<tr class="ru-res"><td>${M.esc(t._wbs)} · ${M.esc(t.name)}</td><td class="num">${M.nf(tot, 1)}</td>${buckets.map(b => {
              const wd = workDaysIn(t, b.s, b.e);
              const v = wd * rs.reduce((a, r) => a + r.qty, 0);
              return `<td class="per">${v ? M.nf(v, 0) : ''}</td>`;
            }).join('')}</tr>` +
              rs.map(r => `<tr><td style="padding-left:24px">${M.esc(r.code)} (${r.qty}/d)</td><td class="num">${M.nf(r.qty * t.dur, 1)}</td>${buckets.map(b => {
                const v = workDaysIn(t, b.s, b.e) * r.qty;
                return `<td class="per">${v ? M.nf(v, 0) : ''}</td>`;
              }).join('')}</tr>`).join('');
          }).join('');

      bodyHTML = `<div class="pro-card">
        <div class="pro-card-h">
          <h3>${state.resSub === 'resusage' ? 'Phân bổ Tài nguyên theo thời gian (Resource Usage)' : 'Phân bổ Công việc theo thời gian (Task Usage)'}</h3>
          <div class="pro-tabs">
            <button data-rsc="week" aria-pressed="${state.resScale === 'week'}">Theo Tuần</button>
            <button data-rsc="month" aria-pressed="${state.resScale === 'month'}">Theo Tháng</button>
          </div>
        </div>
        <div class="pro-tbl-wrap">
          <table class="pro-tbl ru-tbl">
            <thead><tr><th style="min-width:250px">Tài nguyên / Công việc</th><th class="r">Tổng công</th>${buckets.map(b => `<th class="per">${b.label}</th>`).join('')}</tr></thead>
            <tbody>${rowsHTML || '<tr><td colspan="10" class="muted c">Chưa gán tài nguyên cho công việc</td></tr>'}</tbody>
          </table>
        </div>
        <p class="help">Số trong ô là tổng ngày công (người × ngày làm việc) trong kỳ. Ô tô đỏ báo hiệu có ngày vượt giới hạn nhân lực.</p>
      </div>`;
    }

    const totalCost = Object.values(stats).reduce((a, s) => a + s.cost, 0);
    const overRes = Object.values(stats).filter(s => s.overDays > 0).length;

    el.innerHTML = `<div class="pro-wrap">
      <div class="pro-head">
        <div>
          <div class="eyebrow">Microsoft Project · Quản trị Tài nguyên</div>
          <h2>Tài nguyên &amp; Phân bổ — ${M.esc(M.P.name)}</h2>
          <div class="sub">${resList.length} tài nguyên · Tổng chi phí tài nguyên dự kiến: <b>${M.moneyS(totalCost)}</b> · ${overRes ? `<span style="color:#C8323C"><b>${overRes} tài nguyên quá tải</b></span>` : 'Không có quá tải'}</div>
        </div>
        <div class="pro-actions">
          <div class="pro-tabs">
            <button data-rsub="sheet" aria-pressed="${state.resSub === 'sheet'}">Resource Sheet</button>
            <button data-rsub="resusage" aria-pressed="${state.resSub === 'resusage'}">Resource Usage</button>
            <button data-rsub="taskusage" aria-pressed="${state.resSub === 'taskusage'}">Task Usage</button>
          </div>
          <button class="btn" id="rsBack">← Về Gantt</button>
        </div>
      </div>
      ${bodyHTML}
    </div>`;

    el.querySelectorAll('[data-rsub]').forEach(b => b.onclick = () => { state.resSub = b.dataset.rsub; renderResourceView(); });
    el.querySelectorAll('[data-rsc]').forEach(b => b.onclick = () => { state.resScale = b.dataset.rsc; renderResourceView(); });
    el.querySelector('#rsBack').onclick = () => window.__switchView('plan');
    const addB = el.querySelector('#rsAdd');
    if (addB) addB.onclick = () => M.mutate(() => M.P.resources.push({ code: 'R' + (M.P.resources.length + 1), name: 'Tài nguyên mới', type: 'work', unit: 'người', limit: 10, basis: 'day', rate: 500000, otRate: 750000, perUse: 0 }));
    const lvlB = el.querySelector('#rsLevel');
    if (lvlB) lvlB.onclick = openLevelingModal;
    el.querySelectorAll('[data-rdel]').forEach(b => b.onclick = () => M.mutate(() => M.P.resources.splice(+b.dataset.rdel, 1)));
    el.querySelectorAll('[data-rf]').forEach(inp => inp.onchange = () => {
      const idx = +inp.closest('tr').dataset.ri;
      const f = inp.dataset.rf;
      const v = inp.type === 'number' ? Number(inp.value) || 0 : inp.value.trim();
      M.mutate(() => { if (M.P.resources[idx]) M.P.resources[idx][f] = v; });
    });
  }

  /* =====================================================================
     10. CALENDAR VIEW (v-calview — MS Project Monthly Calendar)
     ===================================================================== */
  function renderCalendarView() {
    const M = cpm();
    const el = document.getElementById('v-calview');
    if (!el || !M || !M.C) return;

    if (state.calYear === null) {
      const [y, m] = M.ymd(M.C.R || M.C.start);
      state.calYear = y; state.calMonth = m;
    }
    const y = state.calYear, m = state.calMonth;
    const first = Math.round(Date.UTC(y, m, 1) / 864e5);
    const last = Math.round(Date.UTC(y, m + 1, 0) / 864e5);
    const startCell = first - ((M.wd(first) + 6) % 7); // Monday start
    const endCell = last + (7 - ((M.wd(last) + 6) % 7) - 1);

    const leaves = M.C.leaves.filter(t => !t.inactive);
    const dows = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

    let cells = dows.map(d => `<div class="cal-dow">${d}</div>`).join('');
    for (let d = startCell; d <= endCell; d++) {
      const [cy, cm, cd] = M.ymd(d);
      const inM = cm === m;
      const isHol = M.cal.hset && M.cal.hset.has(d);
      const isOff = !M.cal.isWork(d);
      const isToday = d === M.C.R;
      const dayTasks = leaves.filter(t => t._s <= d && t._f >= d);
      const show = dayTasks.slice(0, 4);
      const more = dayTasks.length - show.length;
      cells += `<div class="cal-cell ${!inM ? 'off' : ''} ${isHol ? 'hol' : isOff ? 'off' : ''} ${isToday ? 'today' : ''}">
        <div class="cal-day"><span>${cd}/${cm + 1}</span><span>${isHol ? 'Lễ' : isToday ? 'BC' : ''}</span></div>
        ${show.map(t => `<div class="cal-ev ${t.pct >= 100 ? 'done' : t.dur === 0 ? 'ms' : t._crit ? 'crit' : ''}" data-cid="${t.id}" title="${M.esc(t._wbs + ' ' + t.name)} (${t.pct}%)">${t.dur === 0 ? '◆ ' : ''}${M.esc(t.name)}</div>`).join('')}
        ${more > 0 ? `<small class="muted">+${more} việc khác…</small>` : ''}
      </div>`;
    }

    el.innerHTML = `<div class="pro-wrap">
      <div class="pro-head">
        <div>
          <div class="eyebrow">Microsoft Project · Calendar View</div>
          <h2>Lịch thi công Tháng ${m + 1}/${y} — ${M.esc(M.P.name)}</h2>
          <div class="sub">Đỏ = Đường găng · Cam = Mốc (Milestone) · Xanh = Việc thường · Xám = Đã hoàn thành · Bấm vào công việc để chỉnh sửa</div>
        </div>
        <div class="pro-actions">
          <button class="btn" id="calPrev">◀ Tháng trước</button>
          <button class="btn" id="calNow">Ngày báo cáo</button>
          <button class="btn" id="calNext">Tháng sau ▶</button>
          <button class="btn" id="calBack">← Về Gantt</button>
        </div>
      </div>
      <div class="cal-grid">${cells}</div>
    </div>`;

    el.querySelector('#calPrev').onclick = () => { state.calMonth--; if (state.calMonth < 0) { state.calMonth = 11; state.calYear--; } renderCalendarView(); };
    el.querySelector('#calNext').onclick = () => { state.calMonth++; if (state.calMonth > 11) { state.calMonth = 0; state.calYear++; } renderCalendarView(); };
    el.querySelector('#calNow').onclick = () => { const [ry, rm] = M.ymd(M.C.R); state.calYear = ry; state.calMonth = rm; renderCalendarView(); };
    el.querySelector('#calBack').onclick = () => window.__switchView('plan');
    el.querySelectorAll('.cal-ev').forEach(x => x.onclick = () => M.openTaskInfo(x.dataset.cid));
  }

  /* =====================================================================
     11. WIRE HOOKS, TOOLBAR EVENTS & VIEWS
     ===================================================================== */
  window.__cpmViews = window.__cpmViews || {};
  window.__cpmViews.network = renderNetworkView;
  window.__cpmViews.resview = renderResourceView;
  window.__cpmViews.calview = renderCalendarView;

  window.__cpmHooks = window.__cpmHooks || {};
  const prevPostCPM = window.__cpmHooks.postCPM;
  window.__cpmHooks.postCPM = function () {
    if (prevPostCPM) prevPostCPM();
    postCPM();
  };

  const prevAfterRender = window.__cpmHooks.afterRender;
  window.__cpmHooks.afterRender = function (v) {
    if (prevAfterRender) prevAfterRender(v);
    applyPlanOverlays();
  };

  function bindControls() {
    registerColumns();
    patchTaskInfoDialog();

    // Menu & sidebar data-do actions
    document.addEventListener('click', e => {
      const btn = e.target.closest('[data-do]');
      if (!btn) return;
      const act = btn.dataset.do;
      if (['mspUpdateProj', 'mspLevel', 'insRec', 'mspMoveProj', 'mspStats', 'mspSumRow'].includes(act)) {
        e.stopPropagation();
        document.querySelectorAll('.menu,.tgm').forEach(m => { m.hidden = true; });
        if (act === 'mspUpdateProj') openUpdateProjectModal();
        else if (act === 'mspLevel') openLevelingModal();
        else if (act === 'insRec') openRecurringModal();
        else if (act === 'mspMoveProj') openMoveProjectModal();
        else if (act === 'mspStats') openProjectStatisticsModal();
        else if (act === 'mspSumRow') {
          state.showRow0 = !state.showRow0;
          applyPlanOverlays();
          cpm().toast(state.showRow0 ? 'Đã bật Dòng Tổng dự án (Row 0)' : 'Đã ẩn Dòng Tổng dự án');
        }
      }
    }, true);

    // Quick % Complete & Mark on Track (binds both #mspPctSeg and #rbMarkTrack)
    document.querySelectorAll('[data-qpct]').forEach(b => {
      b.onclick = () => applyQuickPct(b.dataset.qpct);
    });

    // Tables Switcher (MS Project View › Tables)
    const tblSel = document.getElementById('mspTblSel');
    if (tblSel) tblSel.onchange = () => {
      const cols = TABLE_PRESETS[tblSel.value];
      if (!cols) return;
      const M = cpm();
      M.P.view = M.P.view || {};
      M.P.view.cols = cols.filter(k => M.COLDEFS[k]);
      M.save();
      M.render();
      M.toast('Đã chuyển bảng cột: ' + tblSel.options[tblSel.selectedIndex].text);
    };

    // Highlight (View › Highlight)
    const hlSel = document.getElementById('mspHlSel');
    if (hlSel) hlSel.onchange = () => {
      state.highlightBy = hlSel.value;
      applyPlanOverlays();
    };

    // Sort (View › Sort)
    const sortSel = document.getElementById('mspSortSel');
    if (sortSel) sortSel.onchange = () => {
      state.sortBy = sortSel.value;
      cpm().render();
    };

    // Task Inspector, Quick Inactivate & Zoom Entire Project
    const insB = document.getElementById('aInspect'); if (insB) insB.onclick = openTaskInspector;
    const inaB = document.getElementById('aInact'); if (inaB) inaB.onclick = toggleInactivateSelected;
    const fitB = document.getElementById('aFitAll'); if (fitB) fitB.onclick = zoomEntireProject;

    const trk = document.getElementById('mspTrackBtn');
    if (trk) trk.onclick = () => {
      state.trackingMode = !state.trackingMode;
      trk.setAttribute('aria-pressed', String(state.trackingMode));
      applyPlanOverlays();
      cpm().toast(state.trackingMode ? 'Đang bật chế độ Tracking Gantt (so sánh Baseline & độ lệch)' : 'Đã tắt Tracking Gantt');
    };

    const plBtn = document.getElementById('mspProgLineBtn');
    if (plBtn) plBtn.onclick = () => {
      state.progLineMode = !state.progLineMode;
      plBtn.setAttribute('aria-pressed', String(state.progLineMode));
      applyPlanOverlays();
      cpm().toast(state.progLineMode ? 'Đang hiện Đường tiến độ gãy khúc (Progress Line) tại ngày BC' : 'Đã ẩn Đường tiến độ');
    };

    const pth = document.getElementById('mspPathBtn');
    if (pth) pth.onclick = () => {
      state.taskPathMode = !state.taskPathMode;
      pth.setAttribute('aria-pressed', String(state.taskPathMode));
      applyPlanOverlays();
      cpm().toast(state.taskPathMode ? 'Đã bật Task Path — chọn 1 việc để xem Driving Predecessors (vàng) & Driven Successors (tím)' : 'Đã tắt Task Path');
    };

    const grp = document.getElementById('mspGroupSel');
    if (grp) grp.onchange = () => {
      state.groupBy = grp.value;
      cpm().render();
    };
  }

  window.MSProjectPro = {
    CONSTRAINTS,
    TABLE_PRESETS,
    runResourceLeveling,
    openLevelingModal,
    openUpdateProjectModal,
    openRecurringModal,
    openTaskInspector,
    openMoveProjectModal,
    openProjectStatisticsModal,
    zoomEntireProject
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindControls);
  else bindControls();
})();
