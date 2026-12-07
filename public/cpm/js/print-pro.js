/* =========================================================================
   PRINT-PRO.JS — Optimized Construction Schedule Print Studio
   - Slim 1-row top bar with Page Navigator, Zoom, Page Range, PDF & Direct Print
   - 4-Tab left panel (Trang & Cỡ | Nội dung & Cột | Thời gian | Khung tên & Ký)
   - 1-Click Presets (A3 Rõ nét, A3 Khít 1 trang, A1 Treo tường, A4 Báo cáo ngày)
   - Fit-to-N-Pages Vertical calculator + Live Readability Meter (pt warning + 1-click fix)
   - Custom Page Range export/print (e.g. "1-3, 5") & Single-Page vs All-Pages stage view
   ========================================================================= */
(function () {
  'use strict';

  const LS_PTAB = 'tiendo-cpm-print-tab';
  let PRO_STATE = null;

  function cpm() { return window.__cpm; }

  function parsePageRange(str, total) {
    const s = String(str || '').trim();
    if (!s) return Array.from({ length: total }, (_, i) => i);
    const out = new Set();
    s.split(/[,;]+/).forEach(part => {
      const p = part.trim();
      if (!p) return;
      const m = p.match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) {
        let a = Math.max(1, Math.min(total, +m[1]));
        let b = Math.max(1, Math.min(total, +m[2]));
        if (a > b) [a, b] = [b, a];
        for (let k = a; k <= b; k++) out.add(k - 1);
      } else if (/^\d+$/.test(p)) {
        const k = +p;
        if (k >= 1 && k <= total) out.add(k - 1);
      }
    });
    return out.size ? [...out].sort((a, b) => a - b) : Array.from({ length: total }, (_, i) => i);
  }

  function calcOptimalForPages(o, targetVerticalPages) {
    const M = cpm();
    const nPages = Math.max(1, Math.min(100, Math.round(+targetVerticalPages || 1)));
    const [PW, PH] = window.pageSize(o);
    const margin = Math.max(3, Math.min(30, +o.margin || 8));
    const headH = o.header && o.header.on ? 24 : 0;
    const fh = (o.footer && o.footer.on) ? (o.footer.type === 'none' ? (o.footer.note ? 14 : 10) : (o.footer.boxes && o.footer.boxes.length ? 28 : 10)) : 0;
    const histH = o.hist ? 28 : 0;
    const tlCount = typeof window.tlItems === 'function' ? window.tlItems().length : 0;
    const tlH = (o.tl && tlCount) ? Math.min(30, 8 + Math.max(2, Math.min(5, tlCount)) * 4.2) : 0;
    const top = margin + headH + (tlH ? tlH + 2 : 0);
    const bot = PH - margin - fh - (fh ? 2 : 0) - (histH ? histH + 2 : 0);
    const bodyH = Math.max(40, bot - top);

    const allRows = (o.rowsMode === 'view' ? M.visibleRows() : M.C.T.map((_, i) => i))
      .filter(i => M.C.T[i].level < (o.wbsLevel || 9));
    const rowsPerPage = Math.max(1, Math.ceil(allRows.length / nPages));
    const dayHead = (o.ts && o.ts.unit === 'day') ? 2.6 : 0;

    let rowH = Math.min(9.5, Math.max(3.0, (bodyH - 10 - dayHead) / rowsPerPage));
    // Refine once with accurate header height
    const fsMm = Math.max(1.55, Math.min(3.4, rowH * 0.50));
    const tHeadH = Math.max(6.5, 9 * fsMm / 2.4) + dayHead;
    rowH = Math.min(9.5, Math.max(2.8, Math.floor(((bodyH - tHeadH) / rowsPerPage) * 20) / 20));
    const fontPt = Math.round(Math.max(4.5, Math.min(11, (rowH * 0.50) / 0.3528)) * 2) / 2;

    return { rowH: +rowH.toFixed(2), fontPt, rowsCount: allRows.length, rowsPerPage };
  }

  async function exportPdfFiltered(o, rangeStr) {
    const M = cpm();
    await M.lib('jspdf');
    const res = await window.renderPrint(o, false);
    const { PW, PH } = res.meta;
    const idxs = parsePageRange(rangeStr, res.pages.length);
    const doc = new window.jspdf.jsPDF({
      orientation: PW >= PH ? 'landscape' : 'portrait',
      unit: 'mm',
      format: [PW, PH],
      compress: true
    });
    idxs.forEach((pi, k) => {
      const c = res.pages[pi];
      if (k) doc.addPage([PW, PH], PW >= PH ? 'landscape' : 'portrait');
      doc.addImage(c.toDataURL('image/png'), 'PNG', 0, 0, PW, PH, undefined, 'FAST');
    });
    doc.setProperties({ title: M.P.name, subject: 'Tiến độ thi công', creator: 'Tiến độ CPM Pro' });
    const tag = o.paper === 'custom' ? `${Math.round(PW)}x${Math.round(PH)}` : o.paper.toUpperCase() + (PW >= PH ? '-ngang' : '-doc');
    const rngTag = rangeStr && rangeStr.trim() ? `_tr${rangeStr.trim().replace(/[^0-9a-zA-Z_-]+/g, '-')}` : '';
    const base = (M.P.name || 'TienDo').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 60) || 'TienDo';
    await M.saveFile(`${base}_${o.mode === 'report' ? 'BaoCao_' : ''}${tag}${rngTag}.pdf`, doc.output('blob'));
    M.toast(`Đã xuất PDF (${idxs.length}/${res.pages.length} trang)`);
  }

  async function printDirectFiltered(o, rangeStr) {
    const M = cpm();
    const res = await window.renderPrint(o, false);
    const { PW, PH } = res.meta;
    const idxs = parsePageRange(rangeStr, res.pages.length);
    const pages = idxs.map(i => res.pages[i]);
    const ifr = document.createElement('iframe');
    ifr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(ifr);
    const d = ifr.contentDocument;
    d.open();
    d.write(`<!doctype html><html><head><meta charset="utf-8"><title>${M.esc(M.P.name)}</title><style>@page{size:${PW}mm ${PH}mm;margin:0}html,body{margin:0;padding:0}img{display:block;width:${PW}mm;height:${PH - 0.6}mm;break-after:page;page-break-after:always}img:last-child{break-after:auto;page-break-after:auto}</style></head><body>${pages.map(c => `<img src="${c.toDataURL('image/png')}" alt="">`).join('')}</body></html>`);
    d.close();
    await Promise.all([...d.images].map(i => i.decode().catch(() => {})));
    ifr.contentWindow.focus();
    ifr.contentWindow.print();
    setTimeout(() => ifr.remove(), 120000);
  }

  function persistPrintPro(o) {
    const M = cpm();
    M.P.print2 = JSON.parse(JSON.stringify(o));
    M.save();
  }

  function setNested(obj, path, val) {
    const ks = path.split('.');
    let cur = obj;
    for (let i = 0; i < ks.length - 1; i++) {
      if (!cur[ks[i]] || typeof cur[ks[i]] !== 'object') cur[ks[i]] = {};
      cur = cur[ks[i]];
    }
    cur[ks[ks.length - 1]] = val;
  }

  function getNested(obj, path) {
    return path.split('.').reduce((a, k) => (a && a[k] !== undefined ? a[k] : undefined), obj);
  }

  function closePrintPro() {
    const el = document.querySelector('.pp');
    if (el) el.remove();
    if (PRO_STATE) {
      window.removeEventListener('resize', PRO_STATE.onResize);
      document.removeEventListener('keydown', PRO_STATE.onKey);
      clearTimeout(PRO_STATE.tm);
      PRO_STATE = null;
    }
  }

  function openPrintPro() {
    if (document.querySelector('.pp')) return;
    const M = cpm();
    const o = window.getPrint();
    if (!o.ts) o.ts = window.printDefaults().ts;

    let savedTab = 'page';
    try { savedTab = localStorage.getItem(LS_PTAB) || 'page'; } catch (_) {}
    if (!['page', 'content', 'time', 'frame'].includes(savedTab)) savedTab = 'page';

    const st = {
      o,
      tab: savedTab,
      zoom: null,
      res: null,
      tm: null,
      curPage: 0,
      singleView: false,
      pageRange: '',
      targetN: 3
    };
    PRO_STATE = st;

    const el = document.createElement('div');
    el.className = 'pp pp-pro';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Xem trước & Tùy chỉnh bản in');

    el.innerHTML = `
      <header class="pp-top pp-top-pro">
        <div class="pp-ttl">
          <span class="pp-ico"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 6V2h8v4M4 12H2V6h12v6h-2"/><path d="M4 9h8v5H4z"/></svg></span>
          <div class="pp-ttl-txt">
            <div class="pp-ttl-row"><b>In &amp; Xuất PDF</b><span class="pp-chip" id="ppChip">—</span></div>
            <small id="ppSub">Đang dựng bản xem trước…</small>
          </div>
        </div>

        <div class="pp-mid">
          <div class="pp-nav" title="Điều hướng nhanh giữa các trang (phím ← / →)">
            <button class="zb" id="ppPrev" aria-label="Trang trước">◀</button>
            <span id="ppPageLbl" class="mono">1 / 1</span>
            <button class="zb" id="ppNext" aria-label="Trang sau">▶</button>
            <span class="zs"></span>
            <button class="zb wide" id="ppViewMode" title="Chuyển giữa xem từng trang và xem cuộn tất cả">Tất cả</button>
          </div>
          <div class="pp-zoom">
            <button class="zb" data-z="-" title="Thu nhỏ (-)">−</button>
            <span id="ppZ" class="mono">—</span>
            <button class="zb" data-z="+" title="Phóng to (+)">+</button>
            <span class="zs"></span>
            <button class="zb wide" data-z="fit" title="Vừa khung màn hình (0)">Vừa khung</button>
            <button class="zb wide" data-z="100" title="Tỷ lệ thực 100%">100%</button>
          </div>
        </div>

        <div class="pp-act pp-act-pro">
          <label class="pp-rng" title="Chỉ xuất/in các trang cụ thể (để trống = tất cả, VD: 1-3, 5)">
            <span>Trang:</span>
            <input id="ppRangeIn" type="text" placeholder="Tất cả" value="">
          </label>
          <button class="btn pri" id="ppPdf"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 2v8M5 7l3 3 3-3M3 13h10"/></svg><span id="ppPdfTxt">Xuất PDF</span></button>
          <button class="btn pp-direct" id="ppDirect" title="Mở hộp thoại in — chọn đúng khổ giấy &amp; tỷ lệ 100%">In bản vẽ</button>
          <button class="pp-x" id="ppClose" title="Đóng (Esc)" aria-label="Đóng">✕</button>
        </div>
      </header>

      <aside class="pp-side pp-side-pro">
        <div class="pp-tabs" id="ppTabs" role="tablist">
          <button data-ptab="page" aria-selected="${st.tab === 'page'}">📄 Trang &amp; Cỡ</button>
          <button data-ptab="content" aria-selected="${st.tab === 'content'}">📊 Cột &amp; Nội dung</button>
          <button data-ptab="time" aria-selected="${st.tab === 'time'}">📅 Thời gian</button>
          <button data-ptab="frame" aria-selected="${st.tab === 'frame'}">🏷 Khung tên</button>
        </div>
        <div class="pp-side-body" id="ppSide"></div>
      </aside>

      <div class="pp-stage pp-stage-pro" id="ppStage">
        <div class="muted">Đang dựng bản xem trước…</div>
      </div>`;

    document.body.appendChild(el);

    function fitZoom() {
      const stage = el.querySelector('#ppStage');
      if (!stage || !st.res) return 1;
      const pw = st.res.meta.PW * 3.7795;
      const ph = st.res.meta.PH * 3.7795;
      const zw = (stage.clientWidth - 48) / pw;
      const zh = st.singleView ? ((stage.clientHeight - 52) / ph) : zw;
      return Math.max(0.12, Math.min(2, st.singleView ? Math.min(zw, zh) : zw));
    }

    function applyZoom() {
      if (!st.res) return;
      const z = st.zoom || fitZoom();
      const pw = st.res.meta.PW * 3.7795 * z;
      el.querySelectorAll('.pp-page canvas').forEach(c => { c.style.width = pw + 'px'; });
      const zl = el.querySelector('#ppZ');
      if (zl) zl.textContent = Math.round(z * 100) + '%';
    }

    function updateNavAndRange() {
      const total = st.res ? st.res.pages.length : 1;
      st.curPage = Math.max(0, Math.min(total - 1, st.curPage));
      const lbl = el.querySelector('#ppPageLbl');
      if (lbl) lbl.textContent = `${st.curPage + 1} / ${total}`;
      const prev = el.querySelector('#ppPrev');
      const next = el.querySelector('#ppNext');
      if (prev) prev.disabled = st.curPage <= 0;
      if (next) next.disabled = st.curPage >= total - 1;

      const pages = [...el.querySelectorAll('.pp-page')];
      pages.forEach((p, idx) => {
        p.hidden = st.singleView && idx !== st.curPage;
        p.classList.toggle('active-pg', idx === st.curPage);
      });

      const vm = el.querySelector('#ppViewMode');
      if (vm) {
        vm.textContent = st.singleView ? 'Từng trang' : 'Tất cả';
        vm.setAttribute('aria-pressed', String(st.singleView));
      }

      const idxs = parsePageRange(st.pageRange, total);
      const pdfTxt = el.querySelector('#ppPdfTxt');
      if (pdfTxt) {
        pdfTxt.textContent = st.pageRange.trim() ? `Xuất PDF (${idxs.length}/${total})` : `Xuất PDF (${total} tr)`;
      }
    }

    function jumpToPage(idx) {
      const total = st.res ? st.res.pages.length : 1;
      st.curPage = Math.max(0, Math.min(total - 1, idx));
      updateNavAndRange();
      if (!st.singleView) {
        const pg = el.querySelectorAll('.pp-page')[st.curPage];
        if (pg) pg.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        applyZoom();
      }
    }

    function updateReadabilityBanner() {
      const fb = el.querySelector('#ppFit');
      const m = st.res && st.res.meta;
      if (!fb || !m || m.report) return;
      const pt = +(m.fs / 0.3528).toFixed(1);
      const rowMm = +m.rowH.toFixed(1);
      const cls = pt >= 7 ? 'ok' : pt >= 5.5 ? 'info' : 'warn';
      const grade = pt >= 7 ? '🟢 Rõ nét — đọc tốt khi in giấy'
        : pt >= 5.5 ? '🟡 Trung bình — phù hợp khổ A3 trở lên'
        : `🔴 Chữ quá nhỏ (${pt} pt) — khó đọc khi in`;

      const rowPages = m.n - (st.o.withReport ? 1 : 0);
      const headline = st.o.fit
        ? (m.fitOK ? `Đã vừa khít 1 trang (${m.rows} dòng)` : `Không thể nhét 1 trang — cần ${rowPages} trang`)
        : `${m.rows} dòng → ${rowPages} trang (${m.chunks > 1 ? m.chunks + ' đoạn ngang' : '1 trang ngang'})`;

      fb.className = 'fitbox ' + cls;
      fb.innerHTML = `
        <b>${headline}</b>
        <small>${grade}</small>
        <div class="fitkv">
          <span>Chiều cao hàng<b class="mono">${rowMm} mm</b></span>
          <span>Cỡ chữ thực tế<b class="mono">${pt} pt</b></span>
          <span>Số trang<b class="mono">${m.n}</b></span>
        </div>
        ${pt < 6.0 ? `<div class="fit-fix">
          <button class="btn" data-quickfix="readable">✨ Chuyển chữ rõ 7.5pt</button>
          <button class="btn" data-quickfix="wbs2">Lọc Cấp 1 &amp; 2</button>
        </div>` : ''}`;
    }

    async function drawPreview() {
      if (!PRO_STATE) return;
      let res;
      try { res = await window.renderPrint(st.o, true); }
      catch (e) { console.error(e); return; }
      if (!PRO_STATE) return;
      st.res = res;

      const stage = el.querySelector('#ppStage');
      stage.innerHTML = '';
      res.pages.forEach((c, i) => {
        const w = document.createElement('div');
        w.className = 'pp-page';
        w.dataset.pi = i;
        w.appendChild(c);
        const n = document.createElement('span');
        n.className = 'pp-pn';
        n.textContent = `Trang ${i + 1} / ${res.pages.length}`;
        w.appendChild(n);
        w.addEventListener('click', () => {
          st.curPage = i;
          updateNavAndRange();
        });
        stage.appendChild(w);
      });

      const m = res.meta;
      const paper = st.o.paper === 'custom'
        ? `Tùy chỉnh ${Math.round(m.PW)}×${Math.round(m.PH)} mm`
        : `${st.o.paper.toUpperCase()} ${m.PW >= m.PH ? 'ngang' : 'dọc'} (${m.PW}×${m.PH})`;
      el.querySelector('#ppChip').textContent = `${paper} · ${m.n} trang`;
      el.querySelector('#ppSub').textContent = `${M.P.name}` + (m.report ? '' : ` · hàng ${m.rowH.toFixed(1)} mm · chữ ${(m.fs / 0.3528).toFixed(1)} pt · thang ${({ day: 'ngày', week: 'tuần', month: 'tháng' })[m.sc]}${m.chunks > 1 ? ' · ' + m.chunks + ' đoạn ngang' : ''}`);

      const tsi = el.querySelector('#ppTs');
      if (tsi && !m.report) {
        const un = { day: 'ngày', week: 'tuần', month: 'tháng' }[m.sc];
        tsi.innerHTML = `Thang <b>${un}</b> · ${M.fmt(m.range[0])} – ${M.fmt(m.range[1])}<br>${m.chunks > 1 ? `Bar chart chia <b>${m.chunks} đoạn ngang</b> × ${m.rowPages} trang dòng` : `Bar chart vừa gọn <b>1 trang ngang</b>`} = <b>${m.n} trang</b>`;
      }

      updateReadabilityBanner();
      updateNavAndRange();
      applyZoom();
    }

    function schedulePreview(ms) {
      clearTimeout(st.tm);
      st.tm = setTimeout(drawPreview, ms === undefined ? 180 : ms);
    }

    function renderSide() {
      const side = el.querySelector('#ppSide');
      if (!side) return;
      const sct = side.scrollTop;
      const o = st.o;
      const [PW, PH] = window.pageSize(o);
      const isG = o.mode === 'gantt';
      const pb = (k, lab, sub) => `<button class="pbtn" data-paper="${k}" aria-pressed="${o.paper === k}"><b>${lab}</b><small>${sub}</small></button>`;
      const chk = (k, lab, sub) => {
        const v = getNested(o, k);
        return `<label class="pchk"><input type="checkbox" data-k="${k}" ${v ? 'checked' : ''}><span><b>${lab}</b>${sub ? `<small>${sub}</small>` : ''}</span></label>`;
      };
      const fld = (k, lab, v, ph, type) => `<div class="field"><label for="pk-${k}">${lab}</label><input id="pk-${k}" data-k="${k}" type="${type || 'text'}" value="${M.esc(v ?? '')}" placeholder="${M.esc(ph || '')}"></div>`;

      // Compute WBS table share % for the intuitive ratio slider
      const wbsPct = Math.round(Math.min(70, Math.max(20, ((+o.nameW + 75) / Math.max(200, PW - 2 * (+o.margin || 8))) * 100)));

      if (st.tab === 'page') {
        side.innerHTML = `
          <section class="ps">
            <h4>Mẫu in nhanh (1 bấm)</h4>
            <div class="pp-presets">
              <button class="pp-pre" data-preset="a3clear"><b>A3 Rõ nét</b><small>Nhiều trang · chữ 7.5pt</small></button>
              <button class="pp-pre" data-preset="a3one"><b>A3 Khít 1 trang</b><small>Tự co gọn Cấp 1–2</small></button>
              <button class="pp-pre" data-preset="a1wall"><b>A1 Treo tường</b><small>Bản vẽ lớn · chữ 8pt</small></button>
              <button class="pp-pre" data-preset="report"><b>A4 Báo cáo ngày</b><small>Dọc · KPI &amp; S-Curve</small></button>
            </div>
          </section>

          <section class="ps">
            <h4>Loại bản in</h4>
            <div class="seg2 s4">
              <button data-mode="gantt" aria-pressed="${isG}">Gantt</button>
              <button data-mode="res" aria-pressed="${o.mode === 'res'}">Nhân lực</button>
              <button data-mode="tl" aria-pressed="${o.mode === 'tl'}">Timeline</button>
              <button data-mode="report" aria-pressed="${o.mode === 'report'}">Báo cáo</button>
            </div>
          </section>

          <section class="ps">
            <h4>Khổ giấy &amp; Hướng <span>${o.paper === 'custom' ? 'Tùy chỉnh' : o.paper.toUpperCase()} · ${Math.round(PW)}×${Math.round(PH)} mm</span></h4>
            <div class="pbtns">
              ${pb('a4', 'A4', '297×210')}${pb('a3', 'A3', '420×297')}${pb('a2', 'A2', '594×420')}
              ${pb('a1', 'A1', '841×594')}${pb('a0', 'A0', '1189×841')}${pb('custom', 'Tùy chỉnh', 'nhập mm')}
            </div>
            ${o.paper === 'custom'
              ? `<div class="row2">${fld('cw', 'Rộng (mm)', o.cw, '', 'number')}${fld('ch', 'Cao (mm)', o.ch, '', 'number')}</div>`
              : `<div class="row2">
                  <div class="field"><label>Hướng giấy</label><div class="seg2"><button data-orient="land" aria-pressed="${o.orient !== 'port'}">Ngang</button><button data-orient="port" aria-pressed="${o.orient === 'port'}">Dọc</button></div></div>
                  <div class="field"><label for="pk-margin">Lề giấy (mm)</label><input id="pk-margin" data-k="margin" type="number" min="3" max="30" value="${o.margin}"></div>
                </div>`}
          </section>

          ${isG ? `
          <section class="ps">
            <h4>Tỷ lệ chữ &amp; Chia trang (kiểu MS Project)</h4>
            <div class="seg2">
              <button data-fitmode="multi" aria-pressed="${!o.fit}">Nhiều trang · Chữ rõ</button>
              <button data-fitmode="one" aria-pressed="${!!o.fit}">Co vừa 1 trang</button>
            </div>

            ${!o.fit ? `
              <div class="pp-fitn">
                <label>Hoặc tự tính cỡ chữ để vừa khít đúng</label>
                <div class="pp-fitn-row">
                  <input type="number" id="ppTargetN" min="1" max="50" value="${st.targetN}">
                  <span>trang dọc</span>
                  <button class="btn" id="ppApplyN">Tính tự động</button>
                </div>
              </div>
              <div class="field">
                <label for="pk-rowH">Chiều cao hàng: <output>${o.rowH}</output> mm</label>
                <input id="pk-rowH" data-k="rowH" type="range" min="2.8" max="10" step="0.2" value="${o.rowH}">
              </div>
              <div class="field">
                <label for="pk-fontPt">Cỡ chữ bảng: <output>${o.fontPt}</output> pt</label>
                <input id="pk-fontPt" data-k="fontPt" type="range" min="4.5" max="11" step="0.5" value="${o.fontPt}">
              </div>
              <div class="seg2 s3">
                <button data-sz="compact" aria-pressed="${o.fontPt <= 6}">Gọn (6pt)</button>
                <button data-sz="std" aria-pressed="${o.fontPt > 6 && o.fontPt <= 8}">Chuẩn (7.5pt)</button>
                <button data-sz="large" aria-pressed="${o.fontPt > 8}">To rõ (9pt)</button>
              </div>` : ''}

            <div class="fitbox" id="ppFit"><small>Đang tính…</small></div>
          </section>` : ''}`;
      } else if (st.tab === 'content') {
        if (isG) {
          side.innerHTML = `
            <section class="ps">
              <h4>Phạm vi dòng &amp; Cấp WBS</h4>
              <div class="field">
                <label>Lọc đến cấp WBS</label>
                <div class="seg2 s4">
                  <button data-wbs="9" aria-pressed="${o.wbsLevel >= 9}">Tất cả</button>
                  <button data-wbs="3" aria-pressed="${o.wbsLevel === 3}">Cấp 1–3</button>
                  <button data-wbs="2" aria-pressed="${o.wbsLevel === 2}">Cấp 1–2</button>
                  <button data-wbs="1" aria-pressed="${o.wbsLevel === 1}">Cấp 1</button>
                </div>
              </div>
              <div class="field">
                <label for="pk-rowsMode">Nguồn danh sách việc</label>
                <select id="pk-rowsMode" data-k="rowsMode">
                  <option value="all" ${o.rowsMode === 'all' ? 'selected' : ''}>Toàn bộ bảng công việc</option>
                  <option value="view" ${o.rowsMode === 'view' ? 'selected' : ''}>Đúng theo bộ lọc &amp; thu gọn đang xem</option>
                </select>
              </div>
            </section>

            <section class="ps">
              <h4>Cột bảng WBS &amp; Tỷ lệ Gantt</h4>
              <div class="chips">
                ${[['wbs', 'WBS'], ['dur', 'Số ngày'], ['s', 'Bắt đầu'], ['f', 'Kết thúc'], ['pct', '% HT'], ['preds', 'Mối QH'], ['tf', 'Dự trữ']]
                  .map(([k, l]) => `<label class="cchip"><input type="checkbox" data-k="cols.${k}" ${o.cols[k] ? 'checked' : ''}><span>${l}</span></label>`).join('')}
              </div>
              <div class="field">
                <label for="pk-nameW">Độ rộng cột tên: <output>${o.nameW}</output> mm <small class="muted">(~${wbsPct}% bảng / ${100 - wbsPct}% Gantt)</small></label>
                <input id="pk-nameW" data-k="nameW" type="range" min="35" max="200" step="5" value="${o.nameW}">
                <div class="seg2 s3" style="margin-top:4px">
                  <button data-namew="55">Gantt rộng</button>
                  <button data-namew="85">Cân đối</button>
                  <button data-namew="130">Tên dài</button>
                </div>
              </div>
            </section>

            <section class="ps">
              <h4>Thành phần kèm theo trên bản vẽ</h4>
              ${chk('links', 'Đường mũi tên liên kết giữa các việc')}
              ${chk('hist', 'Biểu đồ nguồn lực ở chân trang')}
              ${o.hist ? `<div class="field"><label for="pk-histRes">Nguồn lực hiển thị</label><select id="pk-histRes" data-k="histRes"><option value="ALL">Tổng nhân lực</option>${(M.P.resources || []).map(r => `<option value="${M.esc(r.code)}" ${o.histRes === r.code ? 'selected' : ''}>${M.esc(r.code)} — ${M.esc(r.name)}</option>`).join('')}</select></div>` : ''}
              ${chk('tl', 'Dải Timeline tóm tắt ở đầu trang')}
              ${chk('withReport', 'Kèm trang Báo cáo ngày ở cuối bộ PDF')}
            </section>`;
        } else if (o.mode === 'res') {
          const colors = window.RES_COLORS || ['#2E7A66', '#B06A22', '#5B6F8C', '#8E5A9B', '#C8323C'];
          side.innerHTML = `
            <section class="ps">
              <h4>Kiểu biểu đồ nguồn lực</h4>
              <div class="radios">
                ${[['total', 'Tổng nhân lực', 'Cộng dồn tất cả nguồn lực đã chọn'], ['detail', 'Chi tiết từng loại', 'Mỗi loại 1 biểu đồ riêng kèm giới hạn'], ['stack', 'Cột chồng theo loại', '1 biểu đồ nhiều màu xem cơ cấu']]
                  .map(([v, l, s]) => `<label class="prad"><input type="radio" name="rkind" data-k="res.kind" value="${v}" ${o.res.kind === v ? 'checked' : ''}><span><b>${l}</b><small>${s}</small></span></label>`).join('')}
              </div>
              <div class="field"><label>Nguồn lực in (bỏ trống = tất cả)</label>
                <div class="chips">${(M.P.resources || []).length ? M.P.resources.map((r, i) => `<label class="cchip"><input type="checkbox" data-rc="${M.esc(r.code)}" ${(o.res.codes || []).includes(r.code) ? 'checked' : ''}><span><i class="rdot" style="background:${colors[i % colors.length]}"></i>${M.esc(r.code)} — ${M.esc(r.name)}</span></label>`).join('') : '<span class="muted">Chưa khai báo nguồn lực</span>'}</div>
              </div>
              <div class="field"><label for="pk-rmet">Chỉ số mỗi kỳ</label>
                <select id="pk-rmet" data-k="res.metric"><option value="peak" ${o.res.metric === 'peak' ? 'selected' : ''}>Đỉnh người/ngày</option><option value="avg" ${o.res.metric === 'avg' ? 'selected' : ''}>Trung bình người/ngày</option><option value="sum" ${o.res.metric === 'sum' ? 'selected' : ''}>Tổng ngày công</option></select>
              </div>
              <div class="chips">
                <label class="cchip"><input type="checkbox" data-k="res.table" ${o.res.table ? 'checked' : ''}><span>Bảng số liệu</span></label>
                <label class="cchip"><input type="checkbox" data-k="res.limit" ${o.res.limit ? 'checked' : ''}><span>Vạch giới hạn</span></label>
                <label class="cchip"><input type="checkbox" data-k="res.labels" ${o.res.labels ? 'checked' : ''}><span>Số trên cột</span></label>
              </div>
            </section>`;
        } else if (o.mode === 'tl') {
          side.innerHTML = `
            <section class="ps">
              <h4>Tùy chọn in Timeline</h4>
              ${chk('tlp.chart', 'Dải timeline khổ lớn', 'Các mốc và hạng mục chính')}
              ${chk('tlp.table', 'Bảng danh sách mốc & hạng mục', 'Ngày, %, trạng thái, lệch baseline')}
              <div class="field"><label for="pk-tlk">Cỡ dải timeline: <output>${o.tlp.k}</output>×</label><input id="pk-tlk" type="range" data-k="tlp.k" min="1" max="3" step="0.1" value="${o.tlp.k}"></div>
            </section>`;
        } else {
          side.innerHTML = `<section class="ps"><h4>Báo cáo tiến độ ngày</h4><p class="help">Báo cáo ngày tự động tổng hợp các KPI chính, đường cong S (khổ dọc), công việc đang làm, công việc chậm, kế hoạch sắp tới, mốc quan trọng và nhân lực.</p></section>`;
        }
      } else if (st.tab === 'time') {
        const u = o.ts.unit === 'auto' ? 'week' : o.ts.unit;
        const wkKey = u + 'W';
        const rng = { day: [2, 20, 0.5], week: [8, 80, 1], month: [15, 150, 1] }[u];
        side.innerHTML = `
          <section class="ps">
            <h4>Khoảng thời gian in</h4>
            <div class="pp-rng-pills">
              ${[['all', 'Toàn dự án'], ['w2', '2 tuần'], ['w4', '4 tuần'], ['w6', '6 tuần'], ['month', '1 tháng'], ['month3', '3 tháng'], ['custom', 'Tùy chọn']]
                .map(([v, l]) => `<button class="pbtn-sm" data-tsrange="${v}" aria-pressed="${o.ts.range === v}">${l}</button>`).join('')}
            </div>
            ${o.ts.range === 'custom' ? `<div class="row2">${fld('ts.from', 'Từ ngày', o.ts.from || M.ds(M.C.start), '', 'date')}${fld('ts.to', 'Đến ngày', o.ts.to || M.ds(M.C.finish), '', 'date')}</div>` : ''}
            ${o.ts.range !== 'all' ? chk('ts.onlyIn', 'Chỉ in việc nằm trong khoảng này', 'Chuẩn in kế hoạch cuốn chiếu 2–6 tuần (Look-ahead)') : ''}
          </section>

          <section class="ps">
            <h4>Thang đo &amp; Nối trang ngang</h4>
            <div class="field">
              <label>Đơn vị thời gian</label>
              <div class="seg2 s4">
                <button data-tsunit="auto" aria-pressed="${o.ts.unit === 'auto'}">Tự động</button>
                <button data-tsunit="day" aria-pressed="${o.ts.unit === 'day'}">Ngày</button>
                <button data-tsunit="week" aria-pressed="${o.ts.unit === 'week'}">Tuần</button>
                <button data-tsunit="month" aria-pressed="${o.ts.unit === 'month'}">Tháng</button>
              </div>
            </div>
            ${isG ? `
            <div class="field">
              <label>Dàn chiều ngang Bar Chart</label>
              <div class="seg2">
                <button data-tsmode="fit" aria-pressed="${o.ts.mode !== 'fixed'}">Co vừa 1 trang ngang</button>
                <button data-tsmode="fixed" aria-pressed="${o.ts.mode === 'fixed'}">Cố định độ rộng (nối trang)</button>
              </div>
            </div>
            ${o.ts.mode === 'fixed' ? `
              <div class="field">
                <label for="pk-tsw">Độ rộng 1 ${u === 'day' ? 'ngày' : u === 'week' ? 'tuần' : 'tháng'}: <output>${o.ts[wkKey]}</output> mm</label>
                <input id="pk-tsw" data-k="ts.${wkKey}" type="range" min="${rng[0]}" max="${rng[1]}" step="${rng[2]}" value="${o.ts[wkKey]}">
              </div>
              ${chk('ts.repeat', 'Lặp lại bảng WBS trên mọi trang nối ngang', 'Tắt để trang sau chỉ giữ cột STT, rộng chỗ cho Gantt')}
            ` : ''}
            ${chk('ts.vgrid', 'Kẻ đường lưới dọc theo đơn vị thời gian')}
            <div class="tsinfo" id="ppTs"></div>` : ''}
          </section>`;
      } else {
        const signPresets = typeof SIGN_PRESETS !== 'undefined' ? SIGN_PRESETS : {};
        side.innerHTML = `
          <section class="ps">
            <h4>Đầu trang (Header)</h4>
            ${chk('header.on', 'Hiện khung tiêu đề đầu trang')}
            ${o.header.on ? `
              ${fld('header.company', 'Tên đơn vị / công ty', o.header.company, 'VD: CÔNG TY CP XÂY DỰNG ...')}
              ${fld('header.title', 'Tiêu đề bản vẽ', o.header.title, 'BẢNG TIẾN ĐỘ THI CÔNG CHI TIẾT')}
              ${fld('header.project', 'Tên dự án (để trống = lấy theo dự án)', o.header.project, M.P.name)}
              ${fld('header.sub', 'Dòng phụ (để trống = tự động)', o.header.sub, typeof window.autoSub === 'function' ? window.autoSub() : '')}
              <div class="field"><label>Logo công ty</label>
                <div class="row">${o.header.logo ? `<img src="${o.header.logo}" alt="Logo" class="logo-pv"><button class="btn" id="ppLogo">Đổi logo</button><button class="btn" id="ppLogoDel">Xóa</button>` : `<button class="btn" id="ppLogo">Chọn ảnh logo…</button><small class="muted">PNG/JPG &lt; 600 KB</small>`}</div>
              </div>
              <div class="field"><label>Ô chỉ số góc phải</label>
                <div class="chips">${[['start', 'Khởi công'], ['finish', 'Hoàn thành'], ['dur', 'Tổng TG'], ['rd', 'Ngày BC'], ['plan', '% KH'], ['act', '% TT']]
                  .map(([k, l]) => `<label class="cchip"><input type="checkbox" data-k="header.info.${k}" ${o.header.info[k] ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
              </div>` : ''}
          </section>

          <section class="ps">
            <h4>Chân trang &amp; Khung ký duyệt</h4>
            ${chk('footer.on', 'Hiện chân trang &amp; khung ký')}
            ${o.footer.on ? `
              <div class="radios">${Object.entries(signPresets).map(([k, v]) => `<label class="prad"><input type="radio" name="ftype" data-k="footer.type" value="${k}" ${o.footer.type === k ? 'checked' : ''}><span><b>${v.label}</b><small>${v.sub}</small></span></label>`).join('')}</div>
              ${o.footer.type !== 'none' ? `<div class="field"><label>Các ô ký duyệt</label>
                <div class="boxes">${o.footer.boxes.map((b, i) => `<div class="boxrow"><span class="mono bn">${i + 1}</span><input data-k="footer.boxes.${i}.role" value="${M.esc(b.role)}" placeholder="Chức danh"><input data-k="footer.boxes.${i}.name" value="${M.esc(b.name)}" placeholder="Họ tên"><button class="xbtn" data-boxdel="${i}">✕</button></div>`).join('')}</div>
                ${o.footer.boxes.length < 6 ? `<button class="btn" id="ppBoxAdd" style="margin-top:6px">+ Thêm ô ký</button>` : ''}
              </div>` : ''}
              ${fld('footer.note', 'Ghi chú cuối trang', o.footer.note, 'VD: Kèm theo Phụ lục Hợp đồng...')}
              <div class="chips">${[['legend', 'Chú thích màu'], ['pageNo', 'Số trang'], ['printDate', 'Ngày in'], ['sigHint', 'Ký, ghi rõ họ tên']]
                .map(([k, l]) => `<label class="cchip"><input type="checkbox" data-k="footer.${k}" ${o.footer[k] ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>` : ''}
          </section>

          <button class="btn" id="ppReset" style="width:100%">↺ Khôi phục bố cục mặc định</button>`;
      }

      side.scrollTop = sct;
      updateReadabilityBanner();
    }

    // Top bar interactions
    el.querySelector('#ppClose').onclick = closePrintPro;
    el.querySelector('#ppPrev').onclick = () => jumpToPage(st.curPage - 1);
    el.querySelector('#ppNext').onclick = () => jumpToPage(st.curPage + 1);
    el.querySelector('#ppViewMode').onclick = () => {
      st.singleView = !st.singleView;
      st.zoom = null;
      updateNavAndRange();
      applyZoom();
    };
    el.querySelector('#ppRangeIn').addEventListener('input', e => {
      st.pageRange = e.target.value;
      updateNavAndRange();
    });

    el.querySelector('.pp-zoom').onclick = e => {
      const z = e.target.closest('[data-z]');
      if (!z) return;
      const cur = st.zoom || fitZoom();
      st.zoom = z.dataset.z === '+' ? Math.min(3, cur * 1.2)
        : z.dataset.z === '-' ? Math.max(0.12, cur / 1.2)
        : z.dataset.z === '100' ? 1 : null;
      applyZoom();
    };

    el.querySelector('#ppPdf').onclick = async e => {
      const b = e.currentTarget;
      b.disabled = true;
      const lbl = b.querySelector('#ppPdfTxt');
      const old = lbl.textContent;
      lbl.textContent = 'Đang tạo PDF…';
      try { await exportPdfFiltered(st.o, st.pageRange); }
      catch (err) { M.toast(err.message || 'Không tạo được PDF'); }
      b.disabled = false;
      lbl.textContent = old;
    };

    el.querySelector('#ppDirect').onclick = async e => {
      const b = e.currentTarget;
      b.disabled = true;
      const old = b.textContent;
      b.textContent = 'Đang chuẩn bị…';
      try { await printDirectFiltered(st.o, st.pageRange); }
      catch (err) { M.toast(err.message || 'Không in được'); }
      b.disabled = false;
      b.textContent = old;
    };

    // 4-tab switching
    el.querySelector('#ppTabs').onclick = e => {
      const b = e.target.closest('[data-ptab]');
      if (!b) return;
      st.tab = b.dataset.ptab;
      try { localStorage.setItem(LS_PTAB, st.tab); } catch (_) {}
      el.querySelectorAll('#ppTabs [data-ptab]').forEach(x => x.setAttribute('aria-selected', String(x.dataset.ptab === st.tab)));
      renderSide();
    };

    // Sidebar input / change / click handlers
    const side = el.querySelector('#ppSide');
    side.addEventListener('input', e => {
      const t = e.target;
      if (t.id === 'ppTargetN') { st.targetN = Math.max(1, Math.min(50, +t.value || 1)); return; }
      if (!t.dataset.k || t.type === 'checkbox' || t.type === 'radio' || t.tagName === 'SELECT') return;
      const v = (t.type === 'number' || t.type === 'range') ? +t.value : t.value;
      setNested(st.o, t.dataset.k, v);
      persistPrintPro(st.o);
      if (t.type === 'range') {
        const out = t.parentElement.querySelector('output');
        if (out) out.textContent = t.value;
      }
      schedulePreview();
    });

    side.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.rc !== undefined) {
        const s = new Set(st.o.res.codes || []);
        t.checked ? s.add(t.dataset.rc) : s.delete(t.dataset.rc);
        st.o.res.codes = [...s];
        persistPrintPro(st.o);
        schedulePreview();
        return;
      }
      if (!t.dataset.k) return;
      if (t.type === 'checkbox') setNested(st.o, t.dataset.k, t.checked);
      else if (t.type === 'radio') {
        if (!t.checked) return;
        if (t.dataset.k === 'footer.type') {
          st.o.footer.type = t.value;
          const sp = typeof SIGN_PRESETS !== 'undefined' && SIGN_PRESETS[t.value];
          if (sp && sp.roles) {
            const old = st.o.footer.boxes || [];
            st.o.footer.boxes = sp.roles.map((r, i) => ({ role: r, name: (old[i] && old[i].name) || '' }));
          }
          if (t.value === 'custom' && !st.o.footer.boxes.length) st.o.footer.boxes = [{ role: 'NGƯỜI LẬP', name: '' }];
        } else setNested(st.o, t.dataset.k, t.value);
      } else if (t.tagName === 'SELECT') {
        setNested(st.o, t.dataset.k, isNaN(+t.value) || t.value === '' ? t.value : +t.value);
      } else return;
      persistPrintPro(st.o);
      renderSide();
      schedulePreview();
    });

    side.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      const o = st.o;

      if (b.dataset.preset) {
        const p = b.dataset.preset;
        if (p === 'a3clear') {
          o.mode = 'gantt'; o.paper = 'a3'; o.orient = 'land'; o.margin = 8;
          o.fit = false; o.rowH = 5.2; o.fontPt = 7.5; o.wbsLevel = 9; o.ts.mode = 'fit';
          M.toast('Đã áp dụng mẫu A3 Rõ nét (7.5pt · chia trang tự động)');
        } else if (p === 'a3one') {
          o.mode = 'gantt'; o.paper = 'a3'; o.orient = 'land'; o.margin = 7;
          o.fit = true; o.wbsLevel = M.P.tasks.length > 65 ? 2 : 9; o.ts.mode = 'fit';
          M.toast('Đã áp dụng mẫu A3 Khít 1 trang');
        } else if (p === 'a1wall') {
          o.mode = 'gantt'; o.paper = 'a1'; o.orient = 'land'; o.margin = 10;
          o.fit = false; o.rowH = 6.0; o.fontPt = 8.0; o.wbsLevel = 9; o.hist = true; o.tl = true; o.ts.mode = 'fit';
          M.toast('Đã áp dụng mẫu A1 Treo tường khổ lớn');
        } else if (p === 'report') {
          o.mode = 'report'; o.paper = 'a4'; o.orient = 'port'; o.margin = 8;
          M.toast('Đã áp dụng mẫu A4 Báo cáo ngày');
        }
      } else if (b.dataset.paper) {
        o.paper = b.dataset.paper;
        if (o.paper === 'a4' && o.mode === 'report') o.orient = 'port';
      } else if (b.dataset.orient) {
        o.orient = b.dataset.orient;
      } else if (b.dataset.mode) {
        o.mode = b.dataset.mode;
        if (o.mode === 'report' && o.paper === 'a3') { o.paper = 'a4'; o.orient = 'port'; }
        if (o.mode !== 'report' && o.orient === 'port') o.orient = 'land';
      } else if (b.dataset.fitmode) {
        o.fit = b.dataset.fitmode === 'one';
        if (!o.fit && (!o.rowH || o.rowH < 4)) { o.rowH = 5.2; o.fontPt = 7.5; }
      } else if (b.id === 'ppApplyN') {
        const inp = side.querySelector('#ppTargetN');
        st.targetN = Math.max(1, Math.min(50, +(inp && inp.value) || 2));
        const opt = calcOptimalForPages(o, st.targetN);
        o.fit = false; o.rowH = opt.rowH; o.fontPt = opt.fontPt;
        M.toast(`Tối ưu cho ${st.targetN} trang: hàng ${opt.rowH} mm · chữ ${opt.fontPt} pt (${opt.rowsPerPage} dòng/trang)`);
      } else if (b.dataset.sz) {
        o.fit = false;
        if (b.dataset.sz === 'compact') { o.rowH = 4.2; o.fontPt = 6.0; }
        else if (b.dataset.sz === 'std') { o.rowH = 5.2; o.fontPt = 7.5; }
        else { o.rowH = 6.4; o.fontPt = 9.0; }
      } else if (b.dataset.quickfix) {
        if (b.dataset.quickfix === 'readable') { o.fit = false; o.rowH = 5.2; o.fontPt = 7.5; }
        else if (b.dataset.quickfix === 'wbs2') { o.wbsLevel = 2; }
      } else if (b.dataset.wbs) {
        o.wbsLevel = +b.dataset.wbs;
      } else if (b.dataset.namew) {
        o.nameW = +b.dataset.namew;
      } else if (b.dataset.tsrange) {
        o.ts.range = b.dataset.tsrange;
      } else if (b.dataset.tsunit) {
        o.ts.unit = b.dataset.tsunit;
        if (o.ts.unit === 'auto' && o.ts.mode === 'fixed') o.ts.mode = 'fit';
      } else if (b.dataset.tsmode) {
        o.ts.mode = b.dataset.tsmode;
        if (o.ts.mode === 'fixed' && o.ts.unit === 'auto') o.ts.unit = 'week';
      } else if (b.dataset.boxdel !== undefined) {
        o.footer.boxes.splice(+b.dataset.boxdel, 1);
        o.footer.type = 'custom';
      } else if (b.id === 'ppBoxAdd') {
        if (o.footer.boxes.length < 6) { o.footer.boxes.push({ role: 'CHỨC DANH', name: '' }); o.footer.type = 'custom'; }
      } else if (b.id === 'ppLogo') {
        M.pickFile('.png,.jpg,.jpeg,.webp,.svg').then(f => {
          if (!f) return;
          if (f.size > 600 * 1024) return M.toast('Logo quá lớn — chọn ảnh dưới 600 KB');
          const rd = new FileReader();
          rd.onload = () => { o.header.logo = rd.result; persistPrintPro(o); renderSide(); schedulePreview(); };
          rd.readAsDataURL(f);
        });
        return;
      } else if (b.id === 'ppLogoDel') {
        o.header.logo = '';
      } else if (b.id === 'ppReset') {
        const keep = { boxes: o.footer.boxes, company: o.header.company, logo: o.header.logo };
        st.o = window.printDefaults();
        st.o.footer.boxes = keep.boxes.map(x => ({ role: x.role, name: x.name }));
        st.o.footer.type = 'custom';
        st.o.header.company = keep.company;
        st.o.header.logo = keep.logo;
        M.toast('Đã khôi phục mặc định (giữ logo & tên người ký)');
      } else {
        return;
      }

      persistPrintPro(st.o);
      renderSide();
      schedulePreview();
    });

    st.onResize = applyZoom;
    st.onKey = e => {
      if (!PRO_STATE) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePrintPro(); return; }
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); jumpToPage(st.curPage - 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); jumpToPage(st.curPage + 1); }
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); st.zoom = Math.min(3, (st.zoom || fitZoom()) * 1.2); applyZoom(); }
      else if (e.key === '-') { e.preventDefault(); st.zoom = Math.max(0.12, (st.zoom || fitZoom()) / 1.2); applyZoom(); }
      else if (e.key === '0') { e.preventDefault(); st.zoom = null; applyZoom(); }
    };

    window.addEventListener('resize', st.onResize);
    document.addEventListener('keydown', st.onKey, true);

    renderSide();
    schedulePreview(0);
  }

  // Override openPrint / closePrint & intercept [data-do="expPdf"] cleanly
  window.openPrint = openPrintPro;
  window.closePrint = closePrintPro;
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-do="expPdf"]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    document.querySelectorAll('.menu,.tgm').forEach(m => { m.hidden = true; });
    openPrintPro();
  }, true);

  window.PrintStudioPro = {
    open: openPrintPro,
    close: closePrintPro,
    parsePageRange,
    calcOptimalForPages
  };
})();
