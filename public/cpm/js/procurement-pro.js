/* =========================================================================
   PROCUREMENT-PRO.JS — Quản lý Đặt hàng (PR), Mua hàng (PO & Giao nhiều đợt)
   và Sản xuất xưởng (WO — 8 công đoạn gia công & kiểm tra điều kiện Shop/Mẫu)
   ========================================================================= */
(function () {
  'use strict';

  const CATS = {
    builtin:  'Đồ gỗ liền tường / Built-in',
    door:     'Cửa gỗ & Phụ kiện',
    loose:    'Đồ rời (FF&E)',
    stone:    'Đá ốp lát',
    tile:     'Gạch ốp lát',
    woodfl:   'Sàn gỗ / Sàn vinyl',
    glass:    'Kính / Cabin / Gương',
    metal:    'Kim loại / Inox / Nhôm',
    gyp:      'Trần & Vách thạch cao',
    paint:    'Sơn nước / Sơn hiệu ứng',
    curtain:  'Rèm / Giấy dán tường',
    carpet:   'Thảm',
    fixture:  'Đèn & Thiết bị',
    mep:      'Vật tư MEP',
    other:    'Hạng mục khác'
  };

  const PR_ST = {
    draft:     ['Đang lập', ''],
    submitted: ['Chờ duyệt đặt', 'warn'],
    approved:  ['Đã duyệt PR', 'info'],
    converted: ['Đã lập PO / SX', 'ok'],
    cancelled: ['Hủy', '']
  };

  const PO_ST = {
    draft:     ['Đang chào giá', ''],
    ordered:   ['Đã ký PO', 'info'],
    transit:   ['Đang nhập / Vận chuyển', 'warn'],
    partial:   ['Giao một phần', 'warn'],
    delivered: ['Đã giao đủ', 'ok'],
    cancelled: ['Hủy', '']
  };

  const WO_ST = {
    waiting:   ['Chờ điều kiện (Shop/Mẫu/VT)', 'warn'],
    scheduled: ['Đã phát lệnh SX', 'info'],
    producing: ['Đang sản xuất xưởng', 'info'],
    qc:        ['Đang QC / Đóng gói', 'warn'],
    shipped:   ['Đã xuất xưởng / Giao CT', 'ok'],
    cancelled: ['Hủy', '']
  };

  const QC_ST = {
    pending: ['Chờ QC', ''],
    passed:  ['Đạt QC', 'ok'],
    failed:  ['Không đạt', 'bad'],
    rework:  ['Sửa / Làm lại', 'warn']
  };

  const WO_STAGES = [
    ['measure', 'M', 'Đo đạc thực tế công trường'],
    ['draw',    'S', 'Ra bản vẽ SX / Cutting list'],
    ['cut',     'C', 'Cắt phôi / Gia công thô'],
    ['assem',   'A', 'Lắp ráp thử'],
    ['finish',  'F', 'Sơn / Hoàn thiện bề mặt'],
    ['qc',      'Q', 'Kiểm tra QC xưởng'],
    ['pack',    'P', 'Đóng gói bảo vệ'],
    ['ship',    'D', 'Xuất xưởng & Giao công trường']
  ];

  const state = { sub: 'pr', q: '', cat: 'all', st: 'all' };

  const M = () => window.__cpm;
  const S = () => window.ServerSync;
  const getAll = () => (S() && S().bundle && S().bundle.procurement) || [];
  const getByKind = k => getAll().filter(x => x.kind === k);
  const getSubmittals = () => (S() && S().bundle && S().bundle.submittals) || [];

  function taskStartInfo(taskId) {
    const m = M();
    if (!taskId || !m || !m.C) return null;
    const idx = m.C.idx[taskId];
    if (idx === undefined) return null;
    const t = m.C.T[idx];
    return { wbs: t._wbs, name: t.name, start: m.ds(t._s), startN: t._s };
  }

  function taskOptions(selId) {
    const m = M();
    if (!m || !m.C) return '';
    return '<option value="">— Không gắn công việc —</option>' +
      m.C.T.filter(t => !t._sum).map(t => `<option value="${t.id}" ${t.id === selId ? 'selected' : ''}>${m.esc(t._wbs + ' ' + t.name.slice(0, 58))} (BĐ ${m.fmtS(t._s)})</option>`).join('');
  }

  function woProgress(wo) {
    const st = wo.stages || {};
    let score = 0;
    WO_STAGES.forEach(([k]) => {
      if (st[k] === 2) score += 1;
      else if (st[k] === 1) score += 0.5;
    });
    return Math.round((score / WO_STAGES.length) * 100);
  }

  function checkPreconditions(wo) {
    const subs = getSubmittals();
    const warns = [];
    if (wo.shop_ref) {
      const sd = subs.find(s => s.kind === 'shop' && s.code.toLowerCase() === wo.shop_ref.toLowerCase());
      if (!sd || !['A', 'B'].includes(sd.approval_code)) warns.push('Shop ' + wo.shop_ref + ' chưa duyệt');
    } else if (wo.task_id) {
      const sds = subs.filter(s => s.kind === 'shop' && s.task_id === wo.task_id);
      if (sds.length && sds.some(s => !['A', 'B'].includes(s.approval_code))) warns.push('Shop WBS chưa duyệt');
    }
    if (wo.sample_ref) {
      const sp = subs.find(s => s.kind === 'sample' && s.code.toLowerCase() === wo.sample_ref.toLowerCase());
      if (!sp || !['A', 'B'].includes(sp.approval_code)) warns.push('Mẫu ' + wo.sample_ref + ' chưa duyệt');
    }
    return warns;
  }

  /* ---------- Modal: Create / Edit PR, PO, or WO ---------- */
  function openOrderModal(kind, existing, preset) {
    const m = M();
    const prefix = kind === 'pr' ? 'PR' : kind === 'po' ? 'PO' : 'WO';
    const nextNo = prefix + '-' + String(getByKind(kind).length + 1).padStart(3, '0');
    const o = Object.assign({
      kind,
      order_no: nextNo,
      category: 'builtin',
      unit: 'bộ',
      qty_budget: 1,
      qty_ordered: 1,
      qty_delivered: 0,
      unit_price: 0,
      vat_pct: 8,
      order_date: m.ds(m.C.R),
      need_date: m.ds(m.C.R + 21),
      eta_date: m.ds(m.C.R + 18),
      status: kind === 'pr' ? 'submitted' : kind === 'po' ? 'ordered' : 'scheduled',
      qc_status: 'pending',
      stages: {},
      deliveries: []
    }, preset || {}, existing || {});

    const stMap = kind === 'pr' ? PR_ST : kind === 'po' ? PO_ST : WO_ST;
    const titleLbl = kind === 'pr' ? 'Yêu cầu Đặt hàng (PR)' : kind === 'po' ? 'Đơn Mua hàng (PO)' : 'Lệnh Sản xuất Xưởng (WO)';

    const body = `<div class="pro-form">
      <div><label>Số ${prefix} *</label><input id="poNo" value="${m.esc(o.order_no)}"></div>
      <div><label>Trạng thái</label><select id="poSt">${Object.entries(stMap).map(([k, [l]]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div><label>Hạng mục</label><select id="poCat">${Object.entries(CATS).map(([k, l]) => `<option value="${k}" ${o.category === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div><label>Khu vực / Tầng</label><input id="poArea" value="${m.esc(o.area || '')}" placeholder="VD: F1–F2, Căn mẫu, Sảnh"></div>
      <div><label>Mã vật tư / Mã sản phẩm</label><input id="poCode" value="${m.esc(o.item_code || '')}" placeholder="VD: WD-01, CUA-D01"></div>
      <div><label>${kind === 'wo' ? 'Xưởng / Tổ sản xuất' : 'Nhà cung cấp (NCC)'}</label><input id="poVend" value="${m.esc(o.vendor || '')}" placeholder="${kind === 'wo' ? 'VD: Xưởng mộc Alliance Bình Dương' : 'Tên NCC'}"></div>
      <div class="full"><label>Tên vật tư / Hạng mục đặt hàng / Sản phẩm *</label><input id="poName" value="${m.esc(o.item_name || '')}" placeholder="VD: Tủ quần áo MDF chống ẩm phủ Veneer sồi"></div>
      <div class="full"><label>Quy cách / Kích thước / Chủng loại</label><input id="poSpec" value="${m.esc(o.spec || '')}" placeholder="VD: H2400xW1800xD600, phụ kiện Hafele"></div>
      <div class="full"><label>Gắn công việc trên tiến độ Gantt (tự lấy ngày cần lắp đặt)</label><select id="poTask">${taskOptions(o.task_id)}</select></div>
      <div class="f3">
        <div><label>ĐVT</label><input id="poUnit" value="${m.esc(o.unit || '')}"></div>
        <div><label>KL Dự toán</label><input id="poQB" type="number" step="0.01" value="${o.qty_budget || 0}"></div>
        <div><label>KL Đặt / Sản xuất</label><input id="poQO" type="number" step="0.01" value="${o.qty_ordered || 0}"></div>
      </div>
      ${kind !== 'pr' ? `<div class="f3">
        <div><label>Đơn giá (trước VAT)</label><input id="poPrice" type="number" min="0" value="${o.unit_price || 0}"></div>
        <div><label>VAT (%)</label><input id="poVat" type="number" min="0" max="20" value="${o.vat_pct !== undefined ? o.vat_pct : 8}"></div>
        <div><label>Tổng sau VAT (đ)</label><input id="poGross" type="number" min="0" value="${o.amount_gross || 0}"></div>
      </div>` : ''}
      <div class="f3">
        <div><label>Ngày lập ${prefix}</label><input id="poOrdD" type="date" value="${m.esc(o.order_date || '')}"></div>
        <div><label>Ngày giao dự kiến (ETA)</label><input id="poEtaD" type="date" value="${m.esc(o.eta_date || '')}"></div>
        <div><label>Ngày cần tại CT (Gantt)</label><input id="poNeedD" type="date" value="${m.esc(o.need_date || '')}"></div>
      </div>
      ${kind === 'po' ? `<div class="f3">
        <div><label>Điều khoản thanh toán PO</label><input id="poTerms" value="${m.esc(o.payment_terms || '')}" placeholder="30% cọc - 50% trước giao - 20% NT"></div>
        <div><label>Đã thanh toán NCC (đ)</label><input id="poPaid" type="number" min="0" value="${o.paid_amount || 0}"></div>
        <div><label>Kết quả QC đầu vào</label><select id="poQc">${Object.entries(QC_ST).map(([k, [l]]) => `<option value="${k}" ${o.qc_status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      </div>` : ''}
      ${kind === 'wo' ? `<div class="f3">
        <div><label>Mã bản vẽ Shop liên quan</label><input id="poShop" value="${m.esc(o.shop_ref || '')}" placeholder="VD: SD-INT-001"></div>
        <div><label>Mã Mẫu vật liệu liên quan</label><input id="poSamp" value="${m.esc(o.sample_ref || '')}" placeholder="VD: WD-01"></div>
        <div><label>QC Xưởng</label><select id="poQc">${Object.entries(QC_ST).map(([k, [l]]) => `<option value="${k}" ${o.qc_status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      </div>` : ''}
      <div class="full"><label>Ghi chú</label><textarea id="poNote">${m.esc(o.note || '')}</textarea></div>
    </div>`;

    const dlg = m.modal(existing ? `Sửa ${titleLbl} · ${o.order_no}` : `Thêm ${titleLbl}`, body, [
      { label: 'Hủy', fn: x => x.remove() },
      {
        label: 'Lưu vào SQLite', pri: true,
        fn: async x => {
          const item_name = x.querySelector('#poName').value.trim();
          const order_no = x.querySelector('#poNo').value.trim();
          if (!item_name || !order_no) return m.toast('Nhập Số chứng từ và Tên vật tư / sản phẩm');
          const qo = Number(x.querySelector('#poQO').value) || 0;
          const up = x.querySelector('#poPrice') ? (Number(x.querySelector('#poPrice').value) || 0) : (o.unit_price || 0);
          const vat = x.querySelector('#poVat') ? (Number(x.querySelector('#poVat').value) || 0) : (o.vat_pct || 8);
          const net = Math.round(qo * up);
          const gross = x.querySelector('#poGross') ? (Number(x.querySelector('#poGross').value) || Math.round(net * (1 + vat / 100))) : Math.round(net * (1 + vat / 100));

          const payload = {
            ...o,
            id: existing ? existing.id : undefined,
            kind,
            order_no,
            status: x.querySelector('#poSt').value,
            category: x.querySelector('#poCat').value,
            area: x.querySelector('#poArea').value.trim(),
            item_code: x.querySelector('#poCode').value.trim(),
            vendor: x.querySelector('#poVend').value.trim(),
            item_name,
            spec: x.querySelector('#poSpec').value.trim(),
            task_id: x.querySelector('#poTask').value,
            unit: x.querySelector('#poUnit').value.trim(),
            qty_budget: Number(x.querySelector('#poQB').value) || 0,
            qty_ordered: qo,
            unit_price: up,
            amount_net: net,
            vat_pct: vat,
            amount_gross: gross,
            order_date: x.querySelector('#poOrdD').value,
            eta_date: x.querySelector('#poEtaD').value,
            need_date: x.querySelector('#poNeedD').value,
            payment_terms: x.querySelector('#poTerms') ? x.querySelector('#poTerms').value.trim() : o.payment_terms,
            paid_amount: x.querySelector('#poPaid') ? (Number(x.querySelector('#poPaid').value) || 0) : o.paid_amount,
            qc_status: x.querySelector('#poQc') ? x.querySelector('#poQc').value : o.qc_status,
            shop_ref: x.querySelector('#poShop') ? x.querySelector('#poShop').value.trim() : o.shop_ref,
            sample_ref: x.querySelector('#poSamp') ? x.querySelector('#poSamp').value.trim() : o.sample_ref,
            note: x.querySelector('#poNote').value.trim()
          };
          await S().saveItem('procurement', payload);
          x.remove();
          m.toast(`Đã lưu ${order_no}`);
          renderProcPro();
        }
      }
    ]);
    dlg.querySelector('.mbox').classList.add('wide');

    // Auto-calculate gross & auto-fill need_date from Gantt task
    const recalc = () => {
      const pEl = dlg.querySelector('#poPrice'), gEl = dlg.querySelector('#poGross');
      if (!pEl || !gEl) return;
      const qo = Number(dlg.querySelector('#poQO').value) || 0;
      const up = Number(pEl.value) || 0;
      const vat = Number(dlg.querySelector('#poVat').value) || 0;
      gEl.value = Math.round(qo * up * (1 + vat / 100));
    };
    ['#poQO', '#poPrice', '#poVat'].forEach(sel => {
      const el = dlg.querySelector(sel);
      if (el) el.addEventListener('input', recalc);
    });
    dlg.querySelector('#poTask').addEventListener('change', e => {
      const info = taskStartInfo(e.target.value);
      if (info) {
        const need = m.ds(info.startN - 2);
        dlg.querySelector('#poNeedD').value = need;
      }
    });
  }

  /* ---------- Modal: Record Partial / Full Delivery Receiving ---------- */
  function openDeliveryModal(po) {
    const m = M();
    const dels = Array.isArray(po.deliveries) ? [...po.deliveries] : [];
    const remain = Math.max(0, (+po.qty_ordered || 0) - (+po.qty_delivered || 0));

    const body = `
      <p class="help"><b>${m.esc(po.order_no)} · ${m.esc(po.item_name)}</b><br>
      SL đặt: <b>${po.qty_ordered} ${m.esc(po.unit)}</b> · Đã giao: <b style="color:#2C8A55">${po.qty_delivered}</b> · Còn lại: <b style="color:#C8323C">${remain}</b></p>
      <div class="pro-form" style="margin-bottom:12px">
        <div><label>Ngày giao về công trường *</label><input type="date" id="dlDate" value="${m.ds(m.C.R)}"></div>
        <div><label>Số lượng giao đợt này *</label><input type="number" id="dlQty" step="0.01" min="0" value="${remain}"></div>
        <div><label>Số phiếu giao hàng / DO</label><input id="dlDoc" placeholder="VD: DO-2026-088"></div>
        <div><label>QC đầu vào</label><select id="dlQc">${Object.entries(QC_ST).map(([k, [l]]) => `<option value="${k}" ${k === 'passed' ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      </div>
      <h4 class="cch">Lịch sử giao nhận (${dels.length} đợt)</h4>
      <div class="pro-tbl-wrap">
        <table class="pro-tbl">
          <thead><tr><th>Ngày</th><th class="r">SL giao</th><th>Phiếu giao</th><th>QC</th><th></th></tr></thead>
          <tbody>${dels.map((d, i) => `<tr><td class="mono">${m.esc(d.date)}</td><td class="num"><b>${d.qty}</b></td><td>${m.esc(d.doc || '—')}</td><td><span class="pbadge ${(QC_ST[d.qc] || ['', ''])[1]}">${(QC_ST[d.qc] || [d.qc])[0]}</span></td><td class="c"><button class="xbtn" data-ddel="${i}">✕</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted c">Chưa có đợt giao nào</td></tr>'}</tbody>
        </table>
      </div>`;

    const dlg = m.modal('Nhập giao hàng / Nhập kho', body, [
      { label: 'Đóng', fn: x => x.remove() },
      {
        label: '+ Xác nhận giao đợt này', pri: true,
        fn: async x => {
          const qty = Number(x.querySelector('#dlQty').value) || 0;
          const date = x.querySelector('#dlDate').value || m.ds(m.C.R);
          if (!(qty > 0)) return m.toast('Số lượng giao phải lớn hơn 0');
          const qc = x.querySelector('#dlQc').value;
          dels.push({ date, qty, doc: x.querySelector('#dlDoc').value.trim(), qc });
          const tot = dels.reduce((a, d) => a + (+d.qty || 0), 0);
          const done = tot >= (+po.qty_ordered || 0) - 1e-6;
          await S().saveItem('procurement', {
            ...po,
            deliveries: dels,
            qty_delivered: tot,
            qc_status: qc,
            actual_date: done ? date : (po.actual_date || ''),
            status: po.kind === 'po' ? (done ? 'delivered' : 'partial') : (done ? 'shipped' : 'producing')
          });
          x.remove();
          m.toast(`Đã nhập giao ${qty} ${po.unit} cho ${po.order_no}`);
          renderProcPro();
        }
      }
    ]);
    dlg.querySelector('.mbox').classList.add('wide');
    dlg.querySelectorAll('[data-ddel]').forEach(btn => btn.onclick = async () => {
      dels.splice(+btn.dataset.ddel, 1);
      const tot = dels.reduce((a, d) => a + (+d.qty || 0), 0);
      await S().saveItem('procurement', { ...po, deliveries: dels, qty_delivered: tot });
      dlg.remove();
      renderProcPro();
    });
  }

  /* ---------- Auto-generate PRs / WOs from Schedule Packages ---------- */
  async function generateFromSchedule(kind) {
    const m = M();
    const pkgs = m.prPackages ? m.prPackages() : [];
    if (!pkgs.length) return m.toast('Chưa nhận diện được hạng mục vật tư/lắp đặt từ tiến độ');
    const existingKeys = new Set(getByKind(kind).map(x => `${x.category}|${x.area}`));
    let seq = getByKind(kind).length + 1;
    const prefix = kind === 'pr' ? 'PR' : kind === 'po' ? 'PO' : 'WO';
    const toCreate = [];

    pkgs.forEach(p => {
      if (kind === 'wo' && !(p.prod > 0)) return; // Only items needing factory production
      const key = `${p.cat}|${p.gname}`;
      if (existingKeys.has(key)) return;
      const firstTask = p.tasks && p.tasks[0];
      toCreate.push({
        kind,
        order_no: `${prefix}-${String(seq++).padStart(3, '0')}`,
        task_id: firstTask ? firstTask.id : '',
        category: CATS[p.cat] ? p.cat : 'other',
        area: p.gname || 'Toàn dự án',
        item_name: `${p.c.short} — ${p.gname}`,
        spec: (p.lines || []).map(l => l.nm).join(', '),
        unit: 'gói',
        qty_budget: p.tasks ? p.tasks.length : 1,
        qty_ordered: p.tasks ? p.tasks.length : 1,
        vendor: (p.o && p.o.ncc) || '',
        order_date: m.ds(p.po || m.C.R),
        eta_date: m.ds(p.eta || p.need),
        need_date: m.ds(p.need),
        status: kind === 'pr' ? 'submitted' : kind === 'po' ? 'ordered' : 'scheduled'
      });
    });

    if (!toCreate.length) return m.toast('Các gói phù hợp đã được tạo trước đó');
    await S().bulkSaveItems('procurement', toCreate);
    m.toast(`Đã sinh tự động ${toCreate.length} ${prefix} từ tiến độ CPM`);
    renderProcPro();
  }

  async function exportProcExcel() {
    const m = M();
    await m.lib('xlsx');
    const wb = window.XLSX.utils.book_new();
    const mapRows = (arr, stMap) => arr.map((x, i) => ({
      'STT': i + 1, 'Số CT': x.order_no, 'Hạng mục': CATS[x.category] || x.category,
      'Khu vực': x.area, 'Mã VT': x.item_code, 'Tên vật tư / Sản phẩm': x.item_name,
      'Quy cách': x.spec, 'ĐVT': x.unit, 'KL Đặt': x.qty_ordered, 'KL Đã giao': x.qty_delivered,
      'Đơn giá': x.unit_price, 'Tổng sau VAT': x.amount_gross, 'NCC / Xưởng': x.vendor,
      'Ngày lập': x.order_date, 'ETA Giao': x.eta_date, 'Ngày cần (Gantt)': x.need_date,
      'Trạng thái': (stMap[x.status] || [x.status])[0], 'Ghi chú': x.note
    }));
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(mapRows(getByKind('pr'), PR_ST)), 'Dat_Hang_PR');
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(mapRows(getByKind('po'), PO_ST)), 'Mua_Hang_PO');
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(mapRows(getByKind('wo'), WO_ST)), 'San_Xuat_WO');
    const out = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    m.saveFile(`DatHang_MuaHang_SX_${m.P.name.slice(0, 28)}_${m.ds(m.C.R)}.xlsx`, new Blob([out]));
  }

  /* ---------- Main Render ---------- */
  function renderProcPro() {
    const m = M();
    const el = document.getElementById('v-procpro');
    if (!el || !m || !m.C) return;

    const prs = getByKind('pr'), pos = getByKind('po'), wos = getByKind('wo');
    const list = state.sub === 'pr' ? prs : state.sub === 'po' ? pos : wos;
    const stMap = state.sub === 'pr' ? PR_ST : state.sub === 'po' ? PO_ST : WO_ST;

    const q = state.q.trim().toLowerCase();
    const filtered = list.filter(x => {
      if (state.cat !== 'all' && x.category !== state.cat) return false;
      if (state.st !== 'all' && x.status !== state.st) return false;
      if (q && !`${x.order_no} ${x.item_code} ${x.item_name} ${x.vendor} ${x.area} ${x.spec}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const poVal = pos.filter(p => p.status !== 'cancelled').reduce((a, p) => a + (+p.amount_gross || +p.amount_net || 0), 0);
    const lateCnt = [...pos, ...wos].filter(x => {
      if (['delivered', 'shipped', 'cancelled'].includes(x.status)) return false;
      const need = m.dn(x.need_date), eta = m.dn(x.eta_date);
      return (need !== null && eta !== null && eta > need) || (need !== null && need < m.C.R);
    }).length;
    const woAvgPct = wos.length ? Math.round(wos.reduce((a, w) => a + woProgress(w), 0) / wos.length) : 0;

    let tableHTML = '';
    if (state.sub === 'pr') {
      tableHTML = `<table class="pro-tbl">
        <thead><tr><th>Số PR</th><th>Hạng mục · Khu vực</th><th>Mã &amp; Tên vật tư / Quy cách</th><th class="r">KL Dự toán / Đặt</th><th class="c">Ngày cần (Gantt)</th><th class="c">Trạng thái</th><th class="c">Thao tác</th></tr></thead>
        <tbody>
          ${filtered.map(x => {
            const st = PR_ST[x.status] || [x.status, ''];
            const ti = taskStartInfo(x.task_id);
            const late = !['converted', 'cancelled'].includes(x.status) && x.need_date && m.dn(x.need_date) < m.C.R;
            return `<tr class="${late ? 'row-late' : ''}">
              <td class="mono"><b>${m.esc(x.order_no)}</b><br><small class="muted">${m.esc(x.order_date || '')}</small></td>
              <td><span class="pbadge">${CATS[x.category] || x.category}</span><br><small class="muted">${m.esc(x.area || 'Toàn dự án')}</small></td>
              <td>${x.item_code ? `<code style="margin-right:4px">${m.esc(x.item_code)}</code>` : ''}<b>${m.esc(x.item_name)}</b>${x.spec ? `<br><small class="muted">${m.esc(x.spec)}</small>` : ''}${ti ? `<br><small class="muted">WBS ${ti.wbs}: ${m.esc(ti.name.slice(0, 42))}</small>` : ''}</td>
              <td class="num">${x.qty_budget} / <b>${x.qty_ordered}</b> ${m.esc(x.unit)}</td>
              <td class="c mono" style="color:${late ? '#C8323C' : 'inherit'}"><b>${m.esc(x.need_date || '—')}</b></td>
              <td class="c"><span class="pbadge ${st[1]}">${st[0]}</span></td>
              <td class="c"><div class="act-btns">
                ${x.status !== 'converted' ? `<button data-to-po="${x.id}" title="Chuyển thành Đơn mua hàng PO">→ PO</button><button data-to-wo="${x.id}" title="Phát lệnh sản xuất xưởng WO">→ SX</button>` : ''}
                <button data-pr-ed="${x.id}">Sửa</button>
                <button class="del" data-pr-del="${x.id}">✕</button>
              </div></td>
            </tr>`;
          }).join('') || '<tr><td colspan="7" class="muted c" style="padding:18px">Chưa có Yêu cầu đặt hàng (PR) — bấm <b>⚡ Sinh từ Tiến độ</b> hoặc <b>+ Tạo PR</b></td></tr>'}
        </tbody>
      </table>`;
    } else if (state.sub === 'po') {
      tableHTML = `<table class="pro-tbl">
        <thead><tr><th>Số PO</th><th>Vật tư &amp; NCC</th><th class="r">Giá trị (Sau VAT)</th><th class="c">Tiến độ giao hàng</th><th class="c">ETA / Cần (Gantt)</th><th class="c">QC / Trạng thái</th><th class="c">Thao tác</th></tr></thead>
        <tbody>
          ${filtered.map(x => {
            const st = PO_ST[x.status] || [x.status, ''];
            const qc = QC_ST[x.qc_status] || ['—', ''];
            const pct = x.qty_ordered > 0 ? Math.min(100, Math.round((+x.qty_delivered || 0) / x.qty_ordered * 100)) : 0;
            const need = m.dn(x.need_date), eta = m.dn(x.eta_date);
            const lateD = (x.status !== 'delivered' && need !== null && eta !== null && eta > need) ? (eta - need) : 0;
            return `<tr class="${lateD ? 'row-late' : x.status === 'delivered' ? 'row-done' : ''}">
              <td class="mono"><b>${m.esc(x.order_no)}</b><br><small class="muted">${m.esc(x.order_date || '')}</small></td>
              <td>${x.item_code ? `<code>${m.esc(x.item_code)}</code> ` : ''}<b>${m.esc(x.item_name)}</b><br><small class="muted">NCC: <b>${m.esc(x.vendor || 'Chưa chọn')}</b> · ${m.esc(x.area || '')}</small></td>
              <td class="num"><b>${m.money(x.amount_gross)}</b><br><small class="muted">Đã TT: ${m.moneyS(x.paid_amount)}</small></td>
              <td class="c"><div class="pbar ${lateD ? 'bad' : ''}"><i style="width:${pct}%"></i></div><br><small class="mono">${x.qty_delivered}/${x.qty_ordered} ${m.esc(x.unit)} (${pct}%)</small></td>
              <td class="c mono">${m.esc(x.eta_date || '—')}<br><small style="color:${lateD ? '#C8323C' : 'var(--muted)'}">Cần ${m.esc(x.need_date || '—')}${lateD ? ` (Trễ ${lateD}d)` : ''}</small></td>
              <td class="c"><span class="pbadge ${st[1]}">${st[0]}</span><br><span class="pbadge ${qc[1]}" style="margin-top:3px">${qc[0]}</span></td>
              <td class="c"><div class="act-btns">
                ${x.status !== 'delivered' ? `<button data-po-dl="${x.id}" style="color:#1E6E42;font-weight:600">+ Giao hàng</button>` : ''}
                <button data-pr-ed="${x.id}">Sửa</button>
                <button class="del" data-pr-del="${x.id}">✕</button>
              </div></td>
            </tr>`;
          }).join('') || '<tr><td colspan="7" class="muted c" style="padding:18px">Chưa có Đơn mua hàng (PO)</td></tr>'}
        </tbody>
      </table>`;
    } else {
      tableHTML = `<table class="pro-tbl">
        <thead><tr><th>Lệnh SX</th><th>Sản phẩm &amp; Xưởng</th><th>8 Công đoạn sản xuất (bấm để cập nhật)</th><th class="c">% SX</th><th class="c">Xuất xưởng / Cần lắp</th><th class="c">Điều kiện &amp; Trạng thái</th><th class="c">Thao tác</th></tr></thead>
        <tbody>
          ${filtered.map(x => {
            const st = WO_ST[x.status] || [x.status, ''];
            const pct = woProgress(x);
            const stages = x.stages || {};
            const warns = checkPreconditions(x);
            const need = m.dn(x.need_date), eta = m.dn(x.eta_date);
            const lateD = (x.status !== 'shipped' && need !== null && eta !== null && eta > need) ? (eta - need) : 0;
            return `<tr class="${lateD || warns.length ? 'row-late' : x.status === 'shipped' ? 'row-done' : ''}">
              <td class="mono"><b>${m.esc(x.order_no)}</b><br><small class="muted">${m.esc(x.area || '')}</small></td>
              <td><b>${m.esc(x.item_name)}</b><br><small class="muted">Xưởng: <b>${m.esc(x.vendor || 'Chưa phân xưởng')}</b> · SL ${x.qty_ordered} ${m.esc(x.unit)}</small>${x.shop_ref || x.sample_ref ? `<br><small class="muted">SD: ${m.esc(x.shop_ref || '—')} · Mẫu: ${m.esc(x.sample_ref || '—')}</small>` : ''}</td>
              <td><div class="wo-pipe">${WO_STAGES.map(([k, ch, tip]) => {
                const v = stages[k] || 0;
                return `<span class="wo-step ${v === 2 ? 'done' : v === 1 ? 'doing' : ''}" data-wo-id="${x.id}" data-wo-stg="${k}" title="${tip}: ${v === 2 ? 'Xong' : v === 1 ? 'Đang làm' : 'Chưa làm'} (bấm để đổi)">${ch}</span>`;
              }).join('')}</div></td>
              <td class="c"><div class="pbar"><i style="width:${pct}%"></i></div><br><small class="mono"><b>${pct}%</b></small></td>
              <td class="c mono">${m.esc(x.eta_date || '—')}<br><small style="color:${lateD ? '#C8323C' : 'var(--muted)'}">Cần ${m.esc(x.need_date || '—')}${lateD ? ` (Trễ ${lateD}d)` : ''}</small></td>
              <td class="c"><span class="pbadge ${st[1]}">${st[0]}</span>${warns.map(w => `<br><span class="pbadge bad" style="margin-top:3px">⚠ ${m.esc(w)}</span>`).join('')}</td>
              <td class="c"><div class="act-btns">
                <button data-po-dl="${x.id}">+ Xuất giao</button>
                <button data-pr-ed="${x.id}">Sửa</button>
                <button class="del" data-pr-del="${x.id}">✕</button>
              </div></td>
            </tr>`;
          }).join('') || '<tr><td colspan="7" class="muted c" style="padding:18px">Chưa có Lệnh sản xuất (WO) — bấm <b>⚡ Sinh từ Tiến độ</b> hoặc <b>+ Lệnh SX</b></td></tr>'}
        </tbody>
      </table>`;
    }

    el.innerHTML = `<div class="pro-wrap">
      <div class="pro-head">
        <div>
          <div class="eyebrow">Chuỗi Cung ứng Thực thi · PR → PO → Sản xuất Xưởng</div>
          <h2>Đặt hàng · Mua hàng · Sản xuất — ${m.esc(m.P.name)}</h2>
          <div class="sub">Liên kết trực tiếp với Tiến độ Gantt, Ngân sách Chi phí (Cam kết PO) và Điều kiện duyệt Shopdrawing &amp; Mẫu</div>
        </div>
        <div class="pro-actions">
          <div class="pro-tabs">
            <button data-psub="pr" aria-pressed="${state.sub === 'pr'}">1. Đặt hàng (PR) <span class="cnt">${prs.length}</span></button>
            <button data-psub="po" aria-pressed="${state.sub === 'po'}">2. Mua hàng (PO) <span class="cnt">${pos.length}</span></button>
            <button data-psub="wo" aria-pressed="${state.sub === 'wo'}">3. Sản xuất xưởng (WO) <span class="cnt">${wos.length}</span></button>
          </div>
          <button class="btn" id="prExp">Xuất Excel</button>
          <button class="btn pri" id="prAddTop">+ Tạo ${state.sub.toUpperCase()}</button>
        </div>
      </div>
      <div class="pro-kpis">
        <div class="pro-kpi info"><small>Yêu cầu đặt hàng (PR)</small><b>${prs.length}</b><span>${prs.filter(x => x.status === 'submitted').length} chờ duyệt</span></div>
        <div class="pro-kpi"><small>Đơn mua hàng (PO)</small><b>${pos.length}</b><span>Tổng giá trị: ${m.moneyS(poVal)}</span></div>
        <div class="pro-kpi ok"><small>Lệnh sản xuất xưởng (WO)</small><b>${wos.length}</b><span>Tiến độ xưởng TB: ${woAvgPct}%</span></div>
        <div class="pro-kpi ${lateCnt > 0 ? 'bad' : 'ok'}"><small>Nguy cơ trễ lắp đặt Gantt</small><b>${lateCnt}</b><span>ETA &gt; Ngày cần tại CT</span></div>
      </div>
      <div class="pro-card">
        <div class="pro-bar">
          <input type="search" id="prSearch" value="${m.esc(state.q)}" placeholder="Tìm số PR/PO/WO, mã VT, tên sản phẩm, NCC/xưởng…">
          <select id="prFiltCat"><option value="all">Mọi hạng mục</option>${Object.entries(CATS).map(([k, l]) => `<option value="${k}" ${state.cat === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <select id="prFiltSt"><option value="all">Mọi trạng thái</option>${Object.entries(stMap).map(([k, [l]]) => `<option value="${k}" ${state.st === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <span style="flex:1"></span>
          <button class="btn" id="prGen">⚡ Sinh từ Tiến độ</button>
          <button class="btn pri" id="prAdd">+ Tạo ${state.sub.toUpperCase()}</button>
        </div>
        <div class="pro-tbl-wrap">${tableHTML}</div>
        ${state.sub === 'wo' ? `<p class="help">Chú thích 8 công đoạn xưởng: <b>M</b> Đo đạc · <b>S</b> Bản vẽ SX · <b>C</b> Cắt/Thô · <b>A</b> Lắp thử · <b>F</b> Sơn/Hoàn thiện · <b>Q</b> QC xưởng · <b>P</b> Đóng gói · <b>D</b> Giao CT. Bấm trực tiếp lên ô chữ cái để đổi trạng thái (Trắng = Chưa làm · Vàng = Đang làm · Xanh = Xong).</p>` : ''}
      </div>
    </div>`;

    el.querySelectorAll('[data-psub]').forEach(b => b.onclick = () => { state.sub = b.dataset.psub; state.st = 'all'; renderProcPro(); });
    el.querySelector('#prAddTop').onclick = () => openOrderModal(state.sub, null);
    el.querySelector('#prAdd').onclick = () => openOrderModal(state.sub, null);
    el.querySelector('#prGen').onclick = () => generateFromSchedule(state.sub);
    el.querySelector('#prExp').onclick = exportProcExcel;
    el.querySelector('#prSearch').oninput = e => { state.q = e.target.value; renderProcPro(); };
    el.querySelector('#prFiltCat').onchange = e => { state.cat = e.target.value; renderProcPro(); };
    el.querySelector('#prFiltSt').onchange = e => { state.st = e.target.value; renderProcPro(); };

    el.querySelectorAll('[data-pr-ed]').forEach(b => b.onclick = () => {
      const it = list.find(x => x.id === b.dataset.prEd);
      if (it) openOrderModal(it.kind, it);
    });
    el.querySelectorAll('[data-po-dl]').forEach(b => b.onclick = () => {
      const it = list.find(x => x.id === b.dataset.poDl);
      if (it) openDeliveryModal(it);
    });
    el.querySelectorAll('[data-pr-del]').forEach(b => b.onclick = async () => {
      if (!confirm('Xóa chứng từ này khỏi SQLite?')) return;
      await S().deleteItem('procurement', b.dataset.prDel);
      renderProcPro();
    });

    // Convert PR -> PO or WO
    el.querySelectorAll('[data-to-po]').forEach(b => b.onclick = async () => {
      const pr = prs.find(x => x.id === b.dataset.toPo);
      if (!pr) return;
      await S().saveItem('procurement', { ...pr, status: 'converted' });
      state.sub = 'po';
      openOrderModal('po', null, {
        parent_id: pr.id, task_id: pr.task_id, category: pr.category, area: pr.area,
        item_code: pr.item_code, item_name: pr.item_name, spec: pr.spec, unit: pr.unit,
        qty_budget: pr.qty_budget, qty_ordered: pr.qty_ordered, need_date: pr.need_date
      });
    });
    el.querySelectorAll('[data-to-wo]').forEach(b => b.onclick = async () => {
      const pr = prs.find(x => x.id === b.dataset.toWo);
      if (!pr) return;
      await S().saveItem('procurement', { ...pr, status: 'converted' });
      state.sub = 'wo';
      openOrderModal('wo', null, {
        parent_id: pr.id, task_id: pr.task_id, category: pr.category, area: pr.area,
        item_code: pr.item_code, item_name: pr.item_name, spec: pr.spec, unit: pr.unit,
        qty_budget: pr.qty_budget, qty_ordered: pr.qty_ordered, need_date: pr.need_date
      });
    });

    // Clickable 8-stage WO stepper
    el.querySelectorAll('[data-wo-stg]').forEach(sp => sp.onclick = async () => {
      const wo = wos.find(x => x.id === sp.dataset.woId);
      if (!wo) return;
      const k = sp.dataset.woStg;
      const stages = Object.assign({}, wo.stages || {});
      stages[k] = ((stages[k] || 0) + 1) % 3;
      const pct = woProgress({ stages });
      const nextSt = pct === 100 ? 'shipped' : stages.qc >= 1 || stages.pack >= 1 ? 'qc' : pct > 0 ? 'producing' : wo.status;
      await S().saveItem('procurement', { ...wo, stages, status: nextSt });
      renderProcPro();
    });
  }

  window.__cpmViews = window.__cpmViews || {};
  window.__cpmViews.procpro = renderProcPro;
  window.ProcurementPro = { openOrderModal, woProgress };
})();
