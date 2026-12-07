/* =========================================================================
   ERP-BOQ.JS — Cập nhật dữ liệu từ ERP để Kiểm soát BOQ & Tiến độ CPM
   Hỗ trợ nhận diện tự động:
   - gridTenderOrderDetail*.xlsx (BOQ & Giá thi công/bán theo FT/OS/AL/HA)
   - gridBlanketFactoryOrderDetail*.xlsx (Đặt hàng Xưởng: Order/Remain/Need Date)
   - gridBlanketSiteOrderDetail*.xlsx (Đặt hàng Site: Order/Remain/Need Date/Drawing)
   - File BOQ / Sản lượng ERP tổng quát + REST API JSON push
   ========================================================================= */
(function () {
  'use strict';

  const SUBGROUPS = {
    FT: 'Xưởng SX (FT)',
    OS: 'Mua ngoài (OS)',
    AL: 'Nhân công (AL)',
    HA: 'Phụ kiện (HA)',
    SC: 'Thầu phụ (SC)',
    MT: 'Vật tư (MT)'
  };

  const state = {
    sub: 'summary', // summary | detail | sync
    q: '',
    grp: 'all',
    sg: 'all',
    alert: 'all' // all | unord | date | pct | unmapped
  };

  const M = () => window.__cpm;
  const S = () => window.ServerSync;
  const getItems = () => (S() && S().bundle && S().bundle.erp_boq) || [];

  function norm(s) {
    return String(s ?? '').trim().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  }

  function excelDateToIso(v) {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'number' && v > 20000 && v < 80000) {
      const ms = Math.round((v - 25569) * 86400000);
      return new Date(ms).toISOString().slice(0, 10);
    }
    const s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/.exec(s);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    const n = Number(s);
    if (Number.isFinite(n) && n > 20000 && n < 80000) {
      return new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);
    }
    return '';
  }

  function num(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    const s = String(v ?? '').replace(/\s|đ|vnd/gi, '');
    if (!s) return 0;
    const clean = (s.includes(',') && s.includes('.')) ? s.replace(/,/g, '') : s.replace(/,/g, '.');
    const n = parseFloat(clean);
    return Number.isFinite(n) ? n : 0;
  }

  function taskById(tid) {
    const m = M();
    if (!tid || !m || !m.C) return null;
    const idx = m.C.idx[tid];
    return idx !== undefined ? m.C.T[idx] : null;
  }

  function taskOptions(selId) {
    const m = M();
    if (!m || !m.C) return '';
    return '<option value="">— Chưa ghép Gantt —</option>' +
      m.C.T.filter(t => !t._sum).map(t => `<option value="${t.id}" ${t.id === selId ? 'selected' : ''}>${m.esc(t._wbs + ' ' + t.name.slice(0, 52))} (${m.fmtS(t._s)})</option>`).join('');
  }

  /* =====================================================================
     1. SMART MULTI-FORMAT ERP EXCEL PARSER & MERGER
     ===================================================================== */
  async function parseErpFiles(fileList) {
    const m = M();
    await m.lib('xlsx');
    const existing = getItems();
    const byKey = new Map();
    existing.forEach(it => {
      const k = (it.item_code || `${it.parent_code}|${it.subgroup}|${it.description.slice(0, 30)}`).toLowerCase();
      byKey.set(k, { ...it });
    });

    let added = 0, updated = 0, fileSummary = [];

    for (const f of fileList) {
      const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = window.XLSX.utils.sheet_to_json(ws, { defval: '' });
      if (!rows.length) continue;

      const hdrs = Object.keys(rows[0]).map(norm);
      const isFactory = /factory/i.test(f.name) || hdrs.some(h => h.includes('site order description'));
      const isSite = /siteorder|site_order/i.test(f.name) || (hdrs.includes('remain qty') && hdrs.includes('drawing note') && !isFactory);
      const isTender = /tender/i.test(f.name) || hdrs.includes('parent item code') || hdrs.includes('unit price');
      const srcType = isFactory ? 'factory_order' : isSite ? 'site_order' : isTender ? 'tender' : 'boq_excel';

      const pick = (r, res) => {
        for (const k of Object.keys(r)) {
          const nk = norm(k);
          if (res.some(re => re.test(nk))) return r[k];
        }
        return '';
      };

      let fRows = 0;
      rows.forEach(r => {
        const parent_code = String(pick(r, [/^parent item code$/, /^parent no$/, /^ma hm$/, /^ma hang muc$/, /^code$/]) || '').trim();
        const item_code = String(pick(r, [/^item code$/, /^no_$/, /^ma chi tiet$/, /^ma vt$/]) || '').trim();
        const parent_desc = String(pick(r, [/^parent description$/, /^hang muc$/, /^ten hang muc$/]) || '').trim();
        const description = String(pick(r, [/^description$/, /^mo ta$/, /^noi dung$/, /^ten cong viec$/]) || parent_desc).trim();
        if (!parent_code && !item_code && !description) return;

        const group_name = String(pick(r, [/^group$/, /^nhom$/, /^bo mon$/]) || '').trim();
        const subgroup = String(pick(r, [/^subgroup$/, /^sub group$/, /^loai cp$/, /^phan loai$/]) || '').trim().toUpperCase();
        const uom = String(pick(r, [/^unit of measure$/, /^uom$/, /^dvt$/, /^don vi$/]) || '').trim();
        const qtyRaw = pick(r, [/^quantity$/, /^qty$/, /^kl boq$/, /^khoi luong$/]);
        const priceRaw = pick(r, [/^unit price$/, /^don gia$/]);
        const amtRaw = pick(r, [/^amount$/, /^thanh tien$/, /^gia tri$/]);
        const ordRaw = pick(r, [/^order qty$/, /^kl da dat$/, /^so luong dat$/]);
        const remRaw = pick(r, [/^remain qty$/, /^kl con lai$/, /^chua dat$/]);
        const actRaw = pick(r, [/^output qty$/, /^actual qty$/, /^kl thuc hien$/, /^san luong$/]);
        const pctRaw = pick(r, [/^%.*hoan thanh/, /^completed/, /^pct/, /^ti le/]);
        const needRaw = pick(r, [/^need on date$/, /^need date$/, /^ngay can$/]);
        const drwRaw = String(pick(r, [/^drawing note$/, /^ban ve$/, /^shop$/]) || '').trim();
        const remkRaw = String(pick(r, [/^parent remark$/, /^site order description$/, /^remark$/, /^ghi chu$/]) || '').trim();

        const key = (item_code || `${parent_code}|${subgroup}|${description.slice(0, 30)}`).toLowerCase();
        const prev = byKey.get(key);
        const rec = prev ? { ...prev } : {
          parent_code: parent_code || item_code,
          group_name,
          parent_desc: parent_desc || description,
          item_code: item_code || parent_code,
          subgroup,
          description: description || parent_desc,
          uom,
          qty_boq: 0,
          unit_price: 0,
          amount_boq: 0,
          qty_ordered: 0,
          qty_remain: 0,
          qty_actual: 0,
          pct_erp: 0,
          need_date: '',
          drawing_note: '',
          task_id: '',
          source_type: srcType,
          remark: ''
        };

        if (parent_code) rec.parent_code = parent_code;
        if (group_name) rec.group_name = group_name;
        if (parent_desc) rec.parent_desc = parent_desc;
        if (subgroup) rec.subgroup = subgroup;
        if (description) rec.description = description;
        if (uom) rec.uom = uom;
        if (qtyRaw !== '') rec.qty_boq = num(qtyRaw);
        if (priceRaw !== '') rec.unit_price = num(priceRaw);
        if (amtRaw !== '') rec.amount_boq = num(amtRaw);
        else if (rec.qty_boq && rec.unit_price && !rec.amount_boq) rec.amount_boq = Math.round(rec.qty_boq * rec.unit_price);

        // Factory/Site Orders carry Order Qty & Remain Qty
        if (ordRaw !== '' || remRaw !== '') {
          const qOrd = num(ordRaw), qRem = num(remRaw);
          rec.qty_ordered = qOrd > 0 ? qOrd : Math.max(0, rec.qty_boq - qRem);
          rec.qty_remain = remRaw !== '' ? qRem : Math.max(0, rec.qty_boq - rec.qty_ordered);
        } else if (!prev) {
          rec.qty_remain = rec.qty_boq;
        }

        if (actRaw !== '') rec.qty_actual = num(actRaw);
        if (pctRaw !== '') {
          let p = num(pctRaw);
          if (p > 0 && p <= 1) p = p * 100;
          rec.pct_erp = Math.max(0, Math.min(100, Math.round(p * 10) / 10));
        } else if (rec.qty_boq > 0 && rec.qty_actual > 0) {
          rec.pct_erp = Math.min(100, Math.round((rec.qty_actual / rec.qty_boq) * 1000) / 10);
        }

        const nd = excelDateToIso(needRaw);
        if (nd) rec.need_date = nd;
        if (drwRaw) rec.drawing_note = drwRaw;
        if (remkRaw && !rec.remark) rec.remark = remkRaw;
        rec.source_type = prev ? `${prev.source_type}+${srcType}`.replace(/^(.+?)\+\1$/, '$1') : srcType;

        if (prev) updated++; else added++;
        byKey.set(key, rec);
        fRows++;
      });

      const lbl = isFactory ? 'Factory Order' : isSite ? 'Site Order' : isTender ? 'Tender BOQ' : 'BOQ Excel';
      fileSummary.push(`${f.name} (${lbl}: ${fRows} dòng)`);
    }

    const toSave = [...byKey.values()];
    if (!toSave.length) return m.toast('Không đọc được dòng dữ liệu ERP hợp lệ nào');
    await S().bulkSaveItems('erp_boq', toSave);
    m.toast(`Đã nhập ERP: +${added} mới, ${updated} gộp cập nhật (${fileSummary.length} file)`);
    renderErpPro();
  }

  function pickErpFiles() {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.multiple = true;
    inp.accept = '.xlsx,.xlsm,.xls,.csv';
    inp.onchange = () => { if (inp.files && inp.files.length) parseErpFiles(inp.files); };
    inp.click();
  }

  /* =====================================================================
     2. GROUPING BY PARENT BOQ CODE & VARIANCE ANALYSIS VS GANTT
     ===================================================================== */
  function buildParentGroups(items) {
    const m = M();
    const R = m.C.R;
    const map = new Map();

    items.forEach(it => {
      const pk = it.parent_code || it.item_code || it.id;
      if (!map.has(pk)) {
        map.set(pk, {
          parent_code: pk,
          group_name: it.group_name || 'Chưa phân nhóm',
          parent_desc: it.parent_desc || it.description,
          uom: it.uom || '',
          qty_boq: 0,
          amount_boq: 0,
          subAmounts: { FT: 0, OS: 0, AL: 0, HA: 0, OTHER: 0 },
          qty_ordered: 0,
          qty_remain: 0,
          qty_actual: 0,
          pct_erp_sum: 0,
          pct_erp_cnt: 0,
          need_date: '',
          drawing_note: '',
          task_id: '',
          lines: []
        });
      }
      const g = map.get(pk);
      g.lines.push(it);
      if (!g.parent_desc && it.parent_desc) g.parent_desc = it.parent_desc;
      if (!g.uom && it.uom) g.uom = it.uom;
      if (!g.task_id && it.task_id) g.task_id = it.task_id;
      if (it.drawing_note && !g.drawing_note) g.drawing_note = it.drawing_note;
      if (it.need_date && (!g.need_date || it.need_date < g.need_date)) g.need_date = it.need_date;
      g.qty_boq = Math.max(g.qty_boq, +it.qty_boq || 0);
      g.amount_boq += (+it.amount_boq || 0);
      const sg = (it.subgroup || '').toUpperCase();
      if (sg in g.subAmounts) g.subAmounts[sg] += (+it.amount_boq || 0);
      else g.subAmounts.OTHER += (+it.amount_boq || 0);
      g.qty_ordered += (+it.qty_ordered || 0);
      g.qty_remain += (+it.qty_remain || 0);
      g.qty_actual += (+it.qty_actual || 0);
      if (+it.pct_erp > 0) { g.pct_erp_sum += (+it.pct_erp); g.pct_erp_cnt++; }
    });

    return [...map.values()].map(g => {
      const totQty = g.lines.reduce((a, x) => a + (+x.qty_boq || 0), 0);
      g.orderPct = totQty > 0 ? Math.min(100, Math.round(((totQty - g.qty_remain) / totQty) * 100)) : 0;
      g.pctErp = g.pct_erp_cnt ? Math.round((g.pct_erp_sum / g.pct_erp_cnt) * 10) / 10 : 0;
      const t = taskById(g.task_id);
      g.task = t;
      g.ganttStart = t ? m.ds(t._s) : '';
      g.ganttPct = t ? (t._sum ? Math.round(t._pctC) : t.pct) : null;

      // Variance alerts
      g.alerts = [];
      if (g.qty_remain > 0 && t && t._s <= R + 14) g.alerts.push({ k: 'unord', cls: 'bad', txt: 'Chưa đặt đủ mà sắp thi công' });
      else if (g.qty_remain > 0) g.alerts.push({ k: 'unord', cls: 'warn', txt: 'Còn chưa đặt (' + m.nf(g.qty_remain, 1) + ')' });
      if (g.need_date && t) {
        const nd = m.dn(g.need_date);
        if (nd !== null && nd > t._s) g.alerts.push({ k: 'date', cls: 'bad', txt: `Need Date ERP trễ ${nd - t._s}d so Gantt` });
      }
      if (t && g.ganttPct !== null && Math.abs(g.ganttPct - g.pctErp) > 10 && (g.ganttPct > 0 || g.pctErp > 0)) {
        g.alerts.push({ k: 'pct', cls: 'warn', txt: `Lệch % (Gantt ${g.ganttPct}% vs ERP ${g.pctErp}%)` });
      }
      if (!t) g.alerts.push({ k: 'unmapped', cls: '', txt: 'Chưa ghép Gantt' });
      return g;
    });
  }

  /* =====================================================================
     3. AUTO-MAP & 2-WAY SYNC WITH GANTT + PROCUREMENT + SHOPDRAWING
     ===================================================================== */
  async function autoMapToGantt() {
    const m = M();
    const items = getItems();
    const leaves = m.C.leaves.filter(t => !t.inactive);
    if (!items.length || !leaves.length) return m.toast('Cần có cả dữ liệu ERP và công việc trên Gantt');

    const tokens = s => new Set(norm(s).split(/[^a-z0-9]+/).filter(w => w.length >= 2));
    const leafTokens = leaves.map(t => ({ t, code: norm(t.code || ''), toks: tokens(t.name + ' ' + (t.desc || '')) }));

    let matched = 0;
    const toSave = [];
    items.forEach(it => {
      if (it.task_id && taskById(it.task_id)) return;
      const pc = norm(it.parent_code);
      let best = null, bestScore = 0;
      const itToks = tokens((it.parent_desc || '') + ' ' + (it.group_name || '') + ' ' + (it.description || ''));
      for (const lt of leafTokens) {
        if (pc && lt.code && (lt.code === pc || pc.includes(lt.code))) { best = lt.t; bestScore = 99; break; }
        let hit = 0;
        itToks.forEach(w => { if (lt.toks.has(w)) hit++; });
        const score = itToks.size ? hit / Math.sqrt(itToks.size * Math.max(1, lt.toks.size)) : 0;
        if (score > bestScore) { bestScore = score; best = lt.t; }
      }
      if (best && bestScore >= 0.28) {
        toSave.push({ ...it, task_id: best.id });
        matched++;
      }
    });

    if (!toSave.length) return m.toast('Không tìm thêm cặp ghép mới — anh có thể chọn ghép tay hoặc tạo công việc Gantt từ ERP');
    await S().bulkSaveItems('erp_boq', toSave);
    m.toast(`Đã tự động ghép ${matched} dòng ERP vào công việc Gantt`);
    renderErpPro();
  }

  async function pushBoqToGantt(createMissing) {
    const m = M();
    const items = getItems();
    const groups = buildParentGroups(items);
    if (!groups.length) return m.toast('Chưa có dữ liệu ERP BOQ');

    let updatedTasks = 0, createdTasks = 0;
    const updatedLinks = [];

    m.mutate(() => {
      // 1. Update mapped tasks with BOQ amount, unit, qty, and optionally % from ERP
      groups.forEach(g => {
        if (!g.task_id) return;
        const t = m.P.tasks.find(x => x.id === g.task_id);
        if (!t) return;
        t.code = g.parent_code;
        if (g.uom) t.unit = g.uom;
        t.qty = g.qty_boq || 1;
        t.price = g.qty_boq > 0 ? Math.round(g.amount_boq / g.qty_boq) : Math.round(g.amount_boq);
        if (g.pctErp > 0) t.pct = Math.round(g.pctErp);
        updatedTasks++;
      });

      // 2. Optionally create new Gantt tasks grouped by ERP Group -> Parent Code
      if (createMissing) {
        const unmapped = groups.filter(g => !g.task_id);
        const byGrp = new Map();
        unmapped.forEach(g => {
          const gn = g.group_name || 'BOQ ERP';
          if (!byGrp.has(gn)) byGrp.set(gn, []);
          byGrp.get(gn).push(g);
        });
        for (const [gn, list] of byGrp.entries()) {
          const sumTask = { id: m.uid(), name: `[ERP] ${gn}`, level: 0, dur: 0, preds: [], res: '', pct: 0 };
          m.P.tasks.push(sumTask);
          list.forEach(g => {
            const tid = m.uid();
            const nt = {
              id: tid,
              code: g.parent_code,
              name: g.parent_desc.slice(0, 120),
              level: 1,
              dur: 10,
              preds: [],
              res: '',
              pct: Math.round(g.pctErp || 0),
              unit: g.uom || 'bộ',
              qty: g.qty_boq || 1,
              price: g.qty_boq > 0 ? Math.round(g.amount_boq / g.qty_boq) : Math.round(g.amount_boq)
            };
            if (g.need_date) nt.snet = g.need_date;
            m.P.tasks.push(nt);
            createdTasks++;
            g.lines.forEach(l => updatedLinks.push({ ...l, task_id: tid }));
          });
        }
      }
    });

    if (updatedLinks.length) {
      await S().bulkSaveItems('erp_boq', updatedLinks);
    }
    m.toast(`Đồng bộ Gantt xong: cập nhật ${updatedTasks} việc${createdTasks ? `, tạo mới ${createdTasks} việc WBS từ ERP` : ''}`);
    renderErpPro();
  }

  async function pushRemainToProcurement() {
    const m = M();
    const items = getItems().filter(x => (+x.qty_remain || 0) > 0);
    if (!items.length) return m.toast('Không có dòng ERP nào còn tồn chưa đặt hàng (Remain Qty > 0)');
    const existing = new Set(((S().bundle && S().bundle.procurement) || []).map(x => x.item_code).filter(Boolean));
    let seq = ((S().bundle && S().bundle.procurement) || []).length + 1;

    const toCreate = items.filter(x => !existing.has(x.item_code)).map(x => {
      const isFactory = (x.subgroup || '').toUpperCase() === 'FT';
      const kind = isFactory ? 'wo' : 'pr';
      const prefix = isFactory ? 'WO' : 'PR';
      return {
        kind,
        order_no: `${prefix}-ERP-${String(seq++).padStart(3, '0')}`,
        task_id: x.task_id || '',
        category: isFactory ? 'builtin' : 'other',
        area: x.group_name || '',
        item_code: x.item_code || x.parent_code,
        item_name: `${x.parent_desc || x.description} [${x.subgroup || 'ERP'}]`,
        spec: x.remark || x.description,
        unit: x.uom || 'bộ',
        qty_budget: +x.qty_boq || 0,
        qty_ordered: +x.qty_remain || +x.qty_boq || 0,
        unit_price: +x.unit_price || 0,
        amount_net: Math.round((+x.qty_remain || 0) * (+x.unit_price || 0)),
        amount_gross: Math.round((+x.qty_remain || 0) * (+x.unit_price || 0) * 1.08),
        need_date: x.need_date || '',
        shop_ref: x.drawing_note || '',
        status: isFactory ? 'scheduled' : 'submitted'
      };
    });
    if (!toCreate.length) return m.toast('Tất cả các mã ERP chưa đặt đã được đẩy sang Đặt hàng / Sản xuất trước đó');
    await S().bulkSaveItems('procurement', toCreate);
    m.toast(`Đã đẩy ${toCreate.length} mã ERP sang Đặt hàng (PR) & Lệnh sản xuất (WO)`);
  }

  async function pushDrawingsToShop() {
    const m = M();
    const items = getItems().filter(x => (x.drawing_note || '').trim().length > 0);
    if (!items.length) return m.toast('Không có dòng ERP nào chứa ghi chú bản vẽ (Drawing Note)');
    const existing = new Set(((S().bundle && S().bundle.submittals) || []).filter(s => s.kind === 'shop').map(s => s.code.toLowerCase()));
    const seen = new Set();
    let seq = ((S().bundle && S().bundle.submittals) || []).filter(s => s.kind === 'shop').length + 1;

    const toCreate = [];
    items.forEach(x => {
      const code = `SD-${x.parent_code || seq}`;
      if (existing.has(code.toLowerCase()) || seen.has(code.toLowerCase())) return;
      seen.add(code.toLowerCase());
      toCreate.push({
        kind: 'shop',
        code,
        title: `${x.parent_desc || x.description}`.slice(0, 140),
        discipline: x.group_name || 'ERP BOQ',
        area: x.group_name || '',
        task_id: x.task_id || '',
        spec: x.drawing_note,
        revision: '00',
        need_date: x.need_date || '',
        approval_code: 'NOT_SUBMITTED'
      });
    });
    if (!toCreate.length) return m.toast('Các bản vẽ từ ERP đã tồn tại trong Sổ Shopdrawing');
    await S().bulkSaveItems('submittals', toCreate);
    m.toast(`Đã tạo ${toCreate.length} đầu mục Shopdrawing từ ERP Drawing Note`);
  }

  async function exportErpReport() {
    const m = M();
    await m.lib('xlsx');
    const items = getItems();
    const groups = buildParentGroups(items);
    const wb = window.XLSX.utils.book_new();
    const ws1 = window.XLSX.utils.json_to_sheet(groups.map((g, i) => ({
      'STT': i + 1, 'Parent Code': g.parent_code, 'Nhóm (Group)': g.group_name,
      'Mô tả Hạng mục': g.parent_desc, 'Tổng BOQ': Math.round(g.amount_boq),
      'Xưởng (FT)': Math.round(g.subAmounts.FT), 'Mua ngoài (OS)': Math.round(g.subAmounts.OS),
      'Nhân công (AL)': Math.round(g.subAmounts.AL), 'Phụ kiện (HA)': Math.round(g.subAmounts.HA),
      '% Đã đặt ERP': g.orderPct, 'Còn chưa đặt': g.qty_remain,
      'Need On Date (ERP)': g.need_date, 'BĐ Gantt': g.ganttStart,
      '% ERP': g.pctErp, '% Gantt': g.ganttPct ?? '',
      'Cảnh báo': g.alerts.map(a => a.txt).join(' | ')
    })));
    window.XLSX.utils.book_append_sheet(wb, ws1, 'TongHop_BOQ_ERP');
    const ws2 = window.XLSX.utils.json_to_sheet(items.map((x, i) => ({
      'STT': i + 1, 'Parent Code': x.parent_code, 'Item Code': x.item_code, 'Group': x.group_name,
      'Subgroup': x.subgroup, 'Mô tả': x.description, 'ĐVT': x.uom,
      'KL BOQ': x.qty_boq, 'Đơn giá': x.unit_price, 'Thành tiền BOQ': x.amount_boq,
      'Đã đặt': x.qty_ordered, 'Chưa đặt': x.qty_remain, 'KL Thực hiện': x.qty_actual,
      '% ERP': x.pct_erp, 'Need Date': x.need_date, 'Drawing Note': x.drawing_note
    })));
    window.XLSX.utils.book_append_sheet(wb, ws2, 'ChiTiet_ERP');
    const out = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    m.saveFile(`ERP_BOQ_TienDo_${m.P.name.slice(0, 26)}_${m.ds(m.C.R)}.xlsx`, new Blob([out]));
  }

  /* ---------- Modal: Edit / Add Single ERP Line ---------- */
  function openErpItemModal(existing) {
    const m = M();
    const x = existing || {
      parent_code: 'BOQ-' + String(getItems().length + 1).padStart(3, '0'),
      item_code: '',
      group_name: 'BOQ_ID',
      subgroup: 'FT',
      uom: 'bộ',
      qty_boq: 1,
      unit_price: 0,
      amount_boq: 0,
      qty_ordered: 0,
      qty_remain: 1,
      qty_actual: 0,
      pct_erp: 0,
      need_date: m.ds(m.C.R + 14),
      source_type: 'manual'
    };
    const body = `<div class="pro-form">
      <div><label>Parent Item Code *</label><input id="epPCode" value="${m.esc(x.parent_code)}"></div>
      <div><label>Item Code (chi tiết)</label><input id="epICode" value="${m.esc(x.item_code || '')}" placeholder="VD: DA26041-0001-FT"></div>
      <div><label>Nhóm (Group)</label><input id="epGrp" value="${m.esc(x.group_name || '')}"></div>
      <div><label>Phân loại (Subgroup)</label><select id="epSg">${['FT', 'OS', 'AL', 'HA', 'SC', 'MT', ''].map(k => `<option value="${k}" ${x.subgroup === k ? 'selected' : ''}>${SUBGROUPS[k] || 'Khác'}</option>`).join('')}</select></div>
      <div class="full"><label>Mô tả Hạng mục (Parent Description) *</label><input id="epPDesc" value="${m.esc(x.parent_desc || '')}"></div>
      <div class="full"><label>Mô tả chi tiết dòng ERP</label><input id="epDesc" value="${m.esc(x.description || '')}"></div>
      <div class="full"><label>Ghép công việc trên Tiến độ Gantt</label><select id="epTask">${taskOptions(x.task_id)}</select></div>
      <div class="f3">
        <div><label>ĐVT</label><input id="epUom" value="${m.esc(x.uom || '')}"></div>
        <div><label>KL BOQ</label><input id="epQty" type="number" step="0.01" value="${x.qty_boq || 0}"></div>
        <div><label>Đơn giá (đ)</label><input id="epPrice" type="number" value="${x.unit_price || 0}"></div>
      </div>
      <div class="f3">
        <div><label>KL Đã đặt (ERP)</label><input id="epOrd" type="number" step="0.01" value="${x.qty_ordered || 0}"></div>
        <div><label>KL Chưa đặt (Remain)</label><input id="epRem" type="number" step="0.01" value="${x.qty_remain || 0}"></div>
        <div><label>% Hoàn thành ERP</label><input id="epPct" type="number" min="0" max="100" step="0.5" value="${x.pct_erp || 0}"></div>
      </div>
      <div><label>Need On Date (ERP)</label><input id="epNeed" type="date" value="${m.esc(x.need_date || '')}"></div>
      <div><label>Ghi chú bản vẽ (Drawing Note)</label><input id="epDrw" value="${m.esc(x.drawing_note || '')}"></div>
      <div class="full"><label>Ghi chú</label><textarea id="epRmk">${m.esc(x.remark || '')}</textarea></div>
    </div>`;

    const dlg = m.modal(existing ? 'Sửa dòng ERP BOQ' : 'Thêm dòng BOQ ERP', body, [
      { label: 'Hủy', fn: d => d.remove() },
      {
        label: 'Lưu vào SQLite', pri: true,
        fn: async d => {
          const parent_code = d.querySelector('#epPCode').value.trim();
          const parent_desc = d.querySelector('#epPDesc').value.trim();
          const description = d.querySelector('#epDesc').value.trim() || parent_desc;
          if (!parent_code || !description) return m.toast('Nhập Mã và Mô tả hạng mục');
          const qb = Number(d.querySelector('#epQty').value) || 0;
          const up = Number(d.querySelector('#epPrice').value) || 0;
          await S().saveItem('erp_boq', {
            ...x,
            id: existing ? existing.id : undefined,
            parent_code,
            item_code: d.querySelector('#epICode').value.trim() || `${parent_code}-${d.querySelector('#epSg').value || '1'}`,
            group_name: d.querySelector('#epGrp').value.trim(),
            subgroup: d.querySelector('#epSg').value,
            parent_desc: parent_desc || description,
            description,
            task_id: d.querySelector('#epTask').value,
            uom: d.querySelector('#epUom').value.trim(),
            qty_boq: qb,
            unit_price: up,
            amount_boq: Math.round(qb * up),
            qty_ordered: Number(d.querySelector('#epOrd').value) || 0,
            qty_remain: Number(d.querySelector('#epRem').value) || 0,
            pct_erp: Number(d.querySelector('#epPct').value) || 0,
            need_date: d.querySelector('#epNeed').value,
            drawing_note: d.querySelector('#epDrw').value.trim(),
            remark: d.querySelector('#epRmk').value.trim()
          });
          d.remove();
          renderErpPro();
        }
      }
    ]);
    dlg.querySelector('.mbox').classList.add('wide');
  }

  /* =====================================================================
     4. MAIN RENDER (v-erppro)
     ===================================================================== */
  function renderErpPro() {
    const m = M();
    const el = document.getElementById('v-erppro');
    if (!el || !m || !m.C) return;

    const items = getItems();
    const groups = buildParentGroups(items);
    const groupNames = [...new Set(items.map(x => x.group_name).filter(Boolean))].sort();
    const subGroupNames = [...new Set(items.map(x => x.subgroup).filter(Boolean))].sort();

    const totBoq = items.reduce((a, x) => a + (+x.amount_boq || 0), 0);
    const ftAmt = items.filter(x => x.subgroup === 'FT').reduce((a, x) => a + (+x.amount_boq || 0), 0);
    const osAmt = items.filter(x => x.subgroup === 'OS').reduce((a, x) => a + (+x.amount_boq || 0), 0);
    const alAmt = items.filter(x => x.subgroup === 'AL').reduce((a, x) => a + (+x.amount_boq || 0), 0);
    const haAmt = items.filter(x => x.subgroup === 'HA').reduce((a, x) => a + (+x.amount_boq || 0), 0);
    const unordCnt = items.filter(x => (+x.qty_remain || 0) > 0).length;
    const mappedGrp = groups.filter(g => g.task).length;
    const alertCnt = groups.filter(g => g.alerts.some(a => a.cls === 'bad')).length;

    const q = state.q.trim().toLowerCase();
    let bodyHTML = '';

    if (state.sub === 'summary') {
      const filtered = groups.filter(g => {
        if (state.grp !== 'all' && g.group_name !== state.grp) return false;
        if (state.alert !== 'all' && !g.alerts.some(a => a.k === state.alert)) return false;
        if (q && !`${g.parent_code} ${g.group_name} ${g.parent_desc} ${g.drawing_note}`.toLowerCase().includes(q)) return false;
        return true;
      });

      bodyHTML = `<div class="pro-card">
        <div class="pro-bar">
          <input type="search" id="erSearch" value="${m.esc(state.q)}" placeholder="Tìm mã BOQ, mô tả hạng mục, bản vẽ…">
          <select id="erFiltGrp"><option value="all">Mọi nhóm (Group)</option>${groupNames.map(g => `<option value="${m.esc(g)}" ${state.grp === g ? 'selected' : ''}>${m.esc(g)}</option>`).join('')}</select>
          <select id="erFiltAl">
            <option value="all" ${state.alert === 'all' ? 'selected' : ''}>Mọi tình trạng đối soát</option>
            <option value="unord" ${state.alert === 'unord' ? 'selected' : ''}>Còn chưa đặt hàng (Remain &gt; 0)</option>
            <option value="date" ${state.alert === 'date' ? 'selected' : ''}>Lệch ngày ERP vs Gantt</option>
            <option value="pct" ${state.alert === 'pct' ? 'selected' : ''}>Lệch % sản lượng ERP vs Gantt</option>
            <option value="unmapped" ${state.alert === 'unmapped' ? 'selected' : ''}>Chưa ghép công việc Gantt</option>
          </select>
          <span style="flex:1"></span>
          <button class="btn" id="erAutoMap">🔗 Tự ghép Gantt</button>
          <button class="btn pri" id="erSyncGantt">⚡ Đẩy BOQ lên Gantt</button>
        </div>
        <div class="pro-tbl-wrap">
          <table class="pro-tbl">
            <thead><tr>
              <th>Parent Code · Nhóm</th><th>Hạng mục BOQ</th><th class="r">Tổng BOQ (đ)</th>
              <th>Cơ cấu FT / OS / AL / HA</th><th class="c">Đặt hàng ERP</th>
              <th class="c">Need Date / Gantt</th><th class="c">% ERP / Gantt</th>
              <th>Ghép công việc Gantt</th><th>Cảnh báo kiểm soát</th>
            </tr></thead>
            <tbody>
              ${filtered.map(g => {
                const hasBad = g.alerts.some(a => a.cls === 'bad');
                return `<tr class="${hasBad ? 'row-late' : ''}">
                  <td class="mono"><b>${m.esc(g.parent_code)}</b><br><span class="pbadge">${m.esc(g.group_name)}</span></td>
                  <td><b>${m.esc(g.parent_desc.slice(0, 72))}${g.parent_desc.length > 72 ? '…' : ''}</b><br><small class="muted">${g.lines.length} dòng chi tiết · KL ${m.nf(g.qty_boq, 1)} ${m.esc(g.uom)}</small></td>
                  <td class="num"><b>${m.money(g.amount_boq)}</b></td>
                  <td>
                    ${g.subAmounts.FT ? `<span class="sg-tag sg-FT">FT ${m.moneyS(g.subAmounts.FT)}</span> ` : ''}
                    ${g.subAmounts.OS ? `<span class="sg-tag sg-OS">OS ${m.moneyS(g.subAmounts.OS)}</span> ` : ''}
                    ${g.subAmounts.AL ? `<span class="sg-tag sg-AL">AL ${m.moneyS(g.subAmounts.AL)}</span> ` : ''}
                    ${g.subAmounts.HA ? `<span class="sg-tag sg-HA">HA ${m.moneyS(g.subAmounts.HA)}</span>` : ''}
                  </td>
                  <td class="c"><div class="pbar ${g.qty_remain > 0 ? 'warn' : ''}"><i style="width:${g.orderPct}%"></i></div><br><small class="mono">${g.orderPct}% · Tồn ${m.nf(g.qty_remain, 1)}</small></td>
                  <td class="c mono">${m.esc(g.need_date || '—')}<br><small class="muted">Gantt: ${m.esc(g.ganttStart || '—')}</small></td>
                  <td class="c mono"><b>${g.pctErp}%</b> / <b style="color:var(--accent)">${g.ganttPct !== null ? g.ganttPct + '%' : '—'}</b></td>
                  <td><select data-map-parent="${m.esc(g.parent_code)}" style="max-width:190px;font-size:11.5px;padding:3px 6px;border-radius:6px;border:1px solid var(--line);background:var(--surface-2)">${taskOptions(g.task_id)}</select></td>
                  <td>${g.alerts.map(a => `<span class="pbadge ${a.cls}" style="margin:1px">${m.esc(a.txt)}</span>`).join('') || '<span class="pbadge ok">Khớp chuẩn</span>'}</td>
                </tr>`;
              }).join('') || `<tr><td colspan="9" class="muted c" style="padding:26px">Chưa có dữ liệu ERP — bấm <b>↑ Nhập file ERP (Excel)</b> ở trên hoặc kéo thả file <code>gridTenderOrderDetail.xlsx</code>, <code>gridBlanketFactoryOrderDetail.xlsx</code>, <code>gridBlanketSiteOrderDetail.xlsx</code> vào vùng tải lên.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>`;
    } else if (state.sub === 'detail') {
      const filtered = items.filter(x => {
        if (state.grp !== 'all' && x.group_name !== state.grp) return false;
        if (state.sg !== 'all' && x.subgroup !== state.sg) return false;
        if (q && !`${x.parent_code} ${x.item_code} ${x.parent_desc} ${x.description} ${x.drawing_note}`.toLowerCase().includes(q)) return false;
        return true;
      });
      bodyHTML = `<div class="pro-card">
        <div class="pro-bar">
          <input type="search" id="erSearch" value="${m.esc(state.q)}" placeholder="Tìm Item Code, Parent Code, mô tả…">
          <select id="erFiltGrp"><option value="all">Mọi nhóm (Group)</option>${groupNames.map(g => `<option value="${m.esc(g)}" ${state.grp === g ? 'selected' : ''}>${m.esc(g)}</option>`).join('')}</select>
          <select id="erFiltSg"><option value="all">Mọi Subgroup</option>${subGroupNames.map(s => `<option value="${m.esc(s)}" ${state.sg === s ? 'selected' : ''}>${SUBGROUPS[s] || s}</option>`).join('')}</select>
          <span style="flex:1"></span>
          <button class="btn pri" id="erAddOne">+ Thêm dòng BOQ</button>
        </div>
        <div class="pro-tbl-wrap">
          <table class="pro-tbl">
            <thead><tr>
              <th>Item Code</th><th>Sub</th><th>Mô tả &amp; Hạng mục cha</th><th>ĐVT</th>
              <th class="r">KL BOQ</th><th class="r">Đơn giá</th><th class="r">Thành tiền BOQ</th>
              <th class="r">Đã đặt / Còn lại</th><th class="c">% ERP</th><th class="c">Need Date</th><th class="c">Thao tác</th>
            </tr></thead>
            <tbody>
              ${filtered.slice(0, 400).map(x => `<tr class="${(+x.qty_remain || 0) > 0 ? '' : 'row-done'}">
                <td class="mono"><b>${m.esc(x.item_code || x.parent_code)}</b><br><small class="muted">${m.esc(x.group_name || '')}</small></td>
                <td><span class="sg-tag sg-${m.esc(x.subgroup)}">${m.esc(x.subgroup || '—')}</span></td>
                <td><b>${m.esc(x.description)}</b><br><small class="muted">${m.esc((x.parent_desc || '').slice(0, 70))}</small></td>
                <td class="c">${m.esc(x.uom || '—')}</td>
                <td class="num">${m.nf(x.qty_boq, 2)}</td>
                <td class="num">${m.money(x.unit_price)}</td>
                <td class="num"><b>${m.money(x.amount_boq)}</b></td>
                <td class="num">${m.nf(x.qty_ordered, 1)} / <b style="color:${(+x.qty_remain || 0) > 0 ? '#D97706' : '#059669'}">${m.nf(x.qty_remain, 1)}</b></td>
                <td class="c"><input type="number" min="0" max="100" step="1" data-erp-pct="${x.id}" value="${x.pct_erp || 0}" style="width:54px;text-align:center;border:1px solid var(--line);border-radius:6px;padding:2px;background:var(--surface-2)"></td>
                <td class="c mono">${m.esc(x.need_date || '—')}</td>
                <td class="c"><div class="act-btns"><button data-erp-ed="${x.id}">Sửa</button><button class="del" data-erp-del="${x.id}">✕</button></div></td>
              </tr>`).join('') || '<tr><td colspan="11" class="muted c" style="padding:18px">Chưa có dòng dữ liệu nào</td></tr>'}
            </tbody>
          </table>
        </div>
        ${filtered.length > 400 ? `<p class="help">Đang hiển thị 400 / ${filtered.length} dòng — hãy dùng ô tìm kiếm hoặc bộ lọc Group/Subgroup để thu hẹp.</p>` : ''}
      </div>`;
    } else {
      const apiUrl = `${location.origin}/api/projects/${encodeURIComponent(m.P.id)}/erp_boq/bulk`;
      bodyHTML = `<div class="pro-grid">
        <div class="pro-card s6">
          <div class="pro-card-h"><h3>Đồng bộ từ ERP sang các phân hệ trong phần mềm</h3></div>
          <div style="display:flex;flex-direction:column;gap:10px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px;border:1px solid var(--line);border-radius:10px">
              <div><b>1. Cập nhật BOQ &amp; % ERP vào các việc đã ghép trên Gantt</b><br><small class="muted">Đổ Đơn giá, Khối lượng BOQ và % thực hiện từ ERP vào đúng công việc trên bảng Tiến độ</small></div>
              <button class="btn pri" id="erPushMap">Cập nhật Gantt</button>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px;border:1px solid var(--line);border-radius:10px">
              <div><b>2. Tự tạo mới công việc WBS trên Gantt từ BOQ ERP chưa ghép</b><br><small class="muted">Tự động gom theo Group → Parent Code kèm đầy đủ KL, ĐVT, Đơn giá &amp; Need Date</small></div>
              <button class="btn" id="erPushCreate">Tạo WBS từ ERP</button>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px;border:1px solid var(--line);border-radius:10px">
              <div><b>3. Đẩy các mã chưa đặt hàng (Remain Qty &gt; 0) sang Đặt hàng &amp; SX</b><br><small class="muted">Subgroup FT tự tạo Lệnh sản xuất xưởng (WO); các nhóm khác tạo Yêu cầu đặt hàng (PR)</small></div>
              <button class="btn" id="erPushProc">Đẩy sang PR / WO</button>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px;border:1px solid var(--line);border-radius:10px">
              <div><b>4. Tạo đầu mục Shopdrawing từ cột Drawing Note của ERP</b><br><small class="muted">Tự trích xuất ghi chú bản vẽ vào Sổ Shopdrawing để theo dõi Rev &amp; Code A–D</small></div>
              <button class="btn" id="erPushShop">Đẩy sang Shop</button>
            </div>
          </div>
        </div>
        <div class="pro-card s6">
          <div class="pro-card-h"><h3>Kết nối tự động từ hệ thống ERP (REST API / JSON)</h3></div>
          <p class="help">Ngoài việc kéo-thả nhiều file Excel xuất từ ERP (<code>gridTenderOrderDetail</code>, <code>gridBlanketFactoryOrderDetail</code>, <code>gridBlanketSiteOrderDetail</code>), bộ phận IT hoặc script tự động có thể đẩy thẳng dữ liệu JSON từ ERP vào SQLite qua endpoint sau:</p>
          <pre style="background:var(--surface-2);border:1px solid var(--line);border-radius:9px;padding:10px;font-size:11.5px;overflow:auto;font-family:var(--f-mono)">POST ${m.esc(apiUrl)}
Content-Type: application/json

{
  "items": [
    {
      "parent_code": "DA26041-0001",
      "group_name": "BOQ_CCC",
      "parent_desc": "Hạng mục cửa chống cháy",
      "item_code": "DA26041-0001-FT",
      "subgroup": "FT",
      "description": "XƯỞNG",
      "uom": "SYSTEM",
      "qty_boq": 1, "unit_price": 19708955, "amount_boq": 19708955,
      "qty_ordered": 1, "qty_remain": 0, "pct_erp": 50,
      "need_date": "2026-11-15"
    }
  ]
}</pre>
          <div style="margin-top:10px;display:flex;gap:8px">
            <button class="btn" id="erCopyUrl">Sao chép URL API</button>
            <button class="btn" id="erClearAll" style="color:#E11D48">Xóa toàn bộ dữ liệu ERP dự án này</button>
          </div>
        </div>
      </div>`;
    }

    el.innerHTML = `<div class="pro-wrap">
      <div class="pro-head">
        <div>
          <div class="eyebrow">Tích hợp ERP · Kiểm soát BOQ &amp; Tiến độ Thi công</div>
          <h2>ERP &amp; Kiểm soát BOQ — ${m.esc(m.P.name)}</h2>
          <div class="sub">Hỗ trợ nhập &amp; gộp trực tiếp nhiều file ERP (<b>Tender Order</b>, <b>Factory Order</b>, <b>Site Order</b>, <b>BOQ Excel</b>) để đối soát khối lượng, đặt hàng và tiến độ Gantt</div>
        </div>
        <div class="pro-actions">
          <div class="pro-tabs">
            <button data-esub="summary" aria-pressed="${state.sub === 'summary'}">Đối soát BOQ ↔ Gantt <span class="cnt">${groups.length}</span></button>
            <button data-esub="detail" aria-pressed="${state.sub === 'detail'}">Chi tiết dòng ERP <span class="cnt">${items.length}</span></button>
            <button data-esub="sync" aria-pressed="${state.sub === 'sync'}">Đồng bộ 2 chiều &amp; API</button>
          </div>
          <button class="btn" id="erExp">↓ Xuất Excel</button>
          <button class="btn pri" id="erImpBtn">↑ Nhập file ERP (Excel)</button>
        </div>
      </div>

      <div class="erp-drop" id="erDrop">
        <b>Kéo thả 1 hoặc nhiều file Excel xuất từ ERP vào đây</b> (hoặc bấm để chọn) — Tự nhận diện <code>gridTenderOrderDetail</code>, <code>gridBlanketFactoryOrderDetail</code>, <code>gridBlanketSiteOrderDetail</code> &amp; tự động gộp theo mã <code>Item Code</code>!
      </div>

      <div class="pro-kpis">
        <div class="pro-kpi info"><small>Tổng giá trị BOQ (ERP)</small><b>${m.moneyS(totBoq)}</b><span>${groups.length} hạng mục · ${items.length} dòng chi tiết</span></div>
        <div class="pro-kpi ok"><small>Xưởng (FT) / Mua ngoài (OS)</small><b>${m.moneyS(ftAmt + osAmt)}</b><span>FT ${m.moneyS(ftAmt)} · OS ${m.moneyS(osAmt)}</span></div>
        <div class="pro-kpi"><small>Nhân công (AL) / Phụ kiện (HA)</small><b>${m.moneyS(alAmt + haAmt)}</b><span>AL ${m.moneyS(alAmt)} · HA ${m.moneyS(haAmt)}</span></div>
        <div class="pro-kpi ${unordCnt > 0 ? 'warn' : 'ok'}"><small>Dòng chưa đặt đủ (Remain)</small><b>${unordCnt}</b><span>Đã ghép Gantt: ${mappedGrp}/${groups.length} HM</span></div>
        <div class="pro-kpi ${alertCnt > 0 ? 'bad' : 'ok'}"><small>Cảnh báo nghiêm trọng</small><b>${alertCnt}</b><span>Lệch Need Date hoặc sát ngày thi công</span></div>
      </div>
      ${bodyHTML}
    </div>`;

    el.querySelectorAll('[data-esub]').forEach(b => b.onclick = () => { state.sub = b.dataset.esub; renderErpPro(); });
    el.querySelector('#erImpBtn').onclick = pickErpFiles;
    el.querySelector('#erExp').onclick = exportErpReport;

    const dz = el.querySelector('#erDrop');
    dz.onclick = pickErpFiles;
    dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); };
    dz.ondragleave = () => dz.classList.remove('over');
    dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); if (e.dataTransfer.files.length) parseErpFiles(e.dataTransfer.files); };

    const sr = el.querySelector('#erSearch'); if (sr) sr.oninput = e => { state.q = e.target.value; renderErpPro(); };
    const fg = el.querySelector('#erFiltGrp'); if (fg) fg.onchange = e => { state.grp = e.target.value; renderErpPro(); };
    const fs = el.querySelector('#erFiltSg'); if (fs) fs.onchange = e => { state.sg = e.target.value; renderErpPro(); };
    const fa = el.querySelector('#erFiltAl'); if (fa) fa.onchange = e => { state.alert = e.target.value; renderErpPro(); };

    const bAuto = el.querySelector('#erAutoMap'); if (bAuto) bAuto.onclick = autoMapToGantt;
    const bSync = el.querySelector('#erSyncGantt'); if (bSync) bSync.onclick = () => pushBoqToGantt(false);
    const bAdd = el.querySelector('#erAddOne'); if (bAdd) bAdd.onclick = () => openErpItemModal(null);

    const pMap = el.querySelector('#erPushMap'); if (pMap) pMap.onclick = () => pushBoqToGantt(false);
    const pCre = el.querySelector('#erPushCreate'); if (pCre) pCre.onclick = () => pushBoqToGantt(true);
    const pPro = el.querySelector('#erPushProc'); if (pPro) pPro.onclick = pushRemainToProcurement;
    const pShp = el.querySelector('#erPushShop'); if (pShp) pShp.onclick = pushDrawingsToShop;
    const cUrl = el.querySelector('#erCopyUrl');
    if (cUrl) cUrl.onclick = () => {
      navigator.clipboard && navigator.clipboard.writeText(`${location.origin}/api/projects/${encodeURIComponent(m.P.id)}/erp_boq/bulk`);
      m.toast('Đã sao chép URL API ERP');
    };
    const clr = el.querySelector('#erClearAll');
    if (clr) clr.onclick = async () => {
      if (!confirm('Xóa toàn bộ dữ liệu ERP BOQ của dự án hiện tại?')) return;
      for (const x of items) await S().deleteItem('erp_boq', x.id);
      m.toast('Đã xóa dữ liệu ERP BOQ');
      renderErpPro();
    };

    // Map entire Parent Code group to a Gantt task
    el.querySelectorAll('[data-map-parent]').forEach(sel => sel.onchange = async () => {
      const pc = sel.dataset.mapParent;
      const tid = sel.value;
      const toUpd = items.filter(x => (x.parent_code || x.item_code || x.id) === pc).map(x => ({ ...x, task_id: tid }));
      if (toUpd.length) {
        await S().bulkSaveItems('erp_boq', toUpd);
        renderErpPro();
      }
    });

    // Inline % ERP update
    el.querySelectorAll('[data-erp-pct]').forEach(inp => inp.onchange = async () => {
      const it = items.find(x => x.id === inp.dataset.erpPct);
      if (!it) return;
      const pct = Math.max(0, Math.min(100, Number(inp.value) || 0));
      await S().saveItem('erp_boq', { ...it, pct_erp: pct, qty_actual: it.qty_boq ? Math.round(it.qty_boq * pct / 100 * 100) / 100 : it.qty_actual });
      renderErpPro();
    });

    el.querySelectorAll('[data-erp-ed]').forEach(b => b.onclick = () => {
      const it = items.find(x => x.id === b.dataset.erpEd);
      if (it) openErpItemModal(it);
    });
    el.querySelectorAll('[data-erp-del]').forEach(b => b.onclick = async () => {
      if (!confirm('Xóa dòng ERP này?')) return;
      await S().deleteItem('erp_boq', b.dataset.erpDel);
      renderErpPro();
    });
  }

  window.__cpmViews = window.__cpmViews || {};
  window.__cpmViews.erppro = renderErpPro;
  window.ErpBoqPro = { parseErpFiles, pickErpFiles, pushBoqToGantt, autoMapToGantt };

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-do="erpImp"]');
    if (!b) return;
    e.stopPropagation();
    document.querySelectorAll('.menu,.tgm').forEach(m => { m.hidden = true; });
    window.__switchView('erppro');
    setTimeout(pickErpFiles, 80);
  }, true);
})();
