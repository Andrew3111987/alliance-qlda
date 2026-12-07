/* =========================================================================
   COST-CASHFLOW.JS — Quản lý Chi phí, P&L Lãi gộp, Sổ Phiếu chi (AP) &
   Biểu đồ Dòng tiền Thu – Chi – Ròng (Project Cashflow)
   ========================================================================= */
(function () {
  'use strict';

  const CATS = {
    material:    'Vật tư & Thiết bị',
    labor:       'Nhân công trực tiếp',
    subcontract: 'Nhà thầu phụ',
    equipment:   'Máy móc & Vận chuyển',
    overhead:    'Quản lý chung / Gián tiếp',
    variation:   'Chi phí phát sinh',
    other:       'Chi phí khác'
  };

  const STATUSES = {
    budget:    ['Dự kiến', ''],
    committed: ['Đã cam kết (HĐ/PO)', 'info'],
    requested: ['Đề nghị chi', 'warn'],
    approved:  ['Đã duyệt chi', 'info'],
    paid:      ['Đã thanh toán', 'ok']
  };

  const state = {
    sub: 'pnl', // pnl | ledger | cashflow
    q: '',
    cat: 'all',
    st: 'all'
  };

  const M = () => window.__cpm;
  const S = () => window.ServerSync;

  function getCosts() { return (S() && S().bundle && S().bundle.costs) || []; }
  function getPOs() { return ((S() && S().bundle && S().bundle.procurement) || []).filter(x => x.kind === 'po' && x.status !== 'cancelled'); }
  function getVOs() { return (S() && S().bundle && S().bundle.variations) || []; }
  function getBills() { return (S() && S().bundle && S().bundle.billing) || []; }

  function taskLabel(taskId) {
    const m = M();
    if (!taskId || !m || !m.C) return '';
    const idx = m.C.idx[taskId];
    if (idx === undefined) return '';
    const t = m.C.T[idx];
    return `${t._wbs} · ${t.name}`;
  }

  function taskOptions(selectedId) {
    const m = M();
    if (!m || !m.C) return '';
    return '<option value="">— Chung toàn dự án —</option>' +
      m.C.T.map(t => `<option value="${t.id}" ${t.id === selectedId ? 'selected' : ''}>${m.esc(t._wbs + ' ' + t.name.slice(0, 62))}</option>`).join('');
  }

  function computeFinancials() {
    const m = M();
    const costs = getCosts();
    const pos = getPOs();
    const vos = getVOs();

    const boqRev = (m && m.CC && m.CC.bac) || 0;
    const voApproved = vos.filter(v => v.status === 'approved').reduce((a, v) => a + (+v.approved_value || 0), 0);
    const totalRevenue = boqRev + voApproved;
    const budgetCost = (m && m.BB && m.BB.bac) || 0;

    // Committed = POs + cost entries (committed/requested/approved/paid) avoiding double-counting PO contract_no
    const poNos = new Set(pos.map(p => p.order_no).filter(Boolean));
    const poCommitted = pos.reduce((a, p) => a + (+p.amount_gross || +p.amount_net || 0), 0);
    const poPaid = pos.reduce((a, p) => a + (+p.paid_amount || 0), 0);

    let ledgerCommitted = 0, ledgerIncurred = 0, ledgerPaid = 0, ledgerPayable = 0, ledgerRet = 0;
    const byCat = {};
    Object.keys(CATS).forEach(k => { byCat[k] = { committed: 0, incurred: 0, paid: 0, payable: 0, count: 0 }; });

    costs.forEach(c => {
      const cat = byCat[c.category] ? c.category : 'other';
      const gross = +c.amount_gross || (+c.amount_net || 0) * (1 + (+c.vat_pct || 0) / 100);
      const ret = +c.retention || 0;
      const paid = +c.paid_amount || 0;
      const netDue = Math.max(0, gross - ret);
      const payable = Math.max(0, netDue - paid);

      if (c.status !== 'budget') {
        // Avoid double-counting if contract_no already in POs
        if (!c.contract_no || !poNos.has(c.contract_no)) {
          ledgerCommitted += gross;
          byCat[cat].committed += gross;
        }
      }
      if (['requested', 'approved', 'paid'].includes(c.status)) {
        ledgerIncurred += gross;
        byCat[cat].incurred += gross;
      }
      ledgerPaid += paid;
      ledgerPayable += payable;
      ledgerRet += ret;
      byCat[cat].paid += paid;
      byCat[cat].payable += payable;
      byCat[cat].count++;
    });

    // Fold POs into material/subcontract committed & paid
    pos.forEach(p => {
      const g = +p.amount_gross || +p.amount_net || 0;
      const pd = +p.paid_amount || 0;
      byCat.material.committed += g;
      byCat.material.paid += pd;
      byCat.material.payable += Math.max(0, g - pd);
      byCat.material.count++;
    });

    const totalCommitted = poCommitted + ledgerCommitted;
    const totalPaid = poPaid + ledgerPaid;
    const totalPayable = Math.max(0, poCommitted - poPaid) + ledgerPayable;
    const projectedCost = Math.max(budgetCost, totalCommitted, ledgerIncurred);
    const grossProfit = totalRevenue - projectedCost;
    const marginPct = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : null;

    return {
      boqRev, voApproved, totalRevenue, budgetCost,
      poCommitted, ledgerCommitted, totalCommitted,
      ledgerIncurred, totalPaid, totalPayable, ledgerRet,
      projectedCost, grossProfit, marginPct, byCat
    };
  }

  /* ---------- Cashflow Monthly Series ---------- */
  function buildCashflow() {
    const m = M();
    const costs = getCosts();
    const pos = getPOs();
    const bills = getBills();
    const months = new Map();

    const addM = (ym, field, val) => {
      if (!ym || !/^\d{4}-\d{2}/.test(ym) || !val) return;
      const k = ym.slice(0, 7);
      if (!months.has(k)) months.set(k, { ym: k, inPlan: 0, inAct: 0, outPlan: 0, outAct: 0 });
      months.get(k)[field] += Number(val) || 0;
    };

    // Cash IN: use custom billing_items if present, else FIDIC billPlan
    if (bills.length > 0) {
      bills.forEach(b => {
        const net = +b.net_receivable || +b.amount_gross || +b.amount_net || 0;
        addM(b.due_date || b.plan_date || b.claim_date, 'inPlan', net);
        const pays = Array.isArray(b.payments) ? b.payments : [];
        if (pays.length) {
          pays.forEach(p => addM(p.date || b.received_date, 'inAct', +p.amount || 0));
        } else if (+b.received_amount > 0) {
          addM(b.received_date || b.due_date || b.plan_date, 'inAct', +b.received_amount);
        }
      });
    } else if (m && m.billPlan && m.CC && m.CC.bac > 0) {
      const bp = m.billPlan();
      (bp.items || []).forEach(it => {
        if (it.due !== undefined) addM(m.ds(it.due), 'inPlan', it.net || 0);
        if (it.a && +it.a.recv > 0) addM(it.a.date || (it.due !== undefined ? m.ds(it.due) : ''), 'inAct', +it.a.recv);
      });
    }

    // Cash OUT: Cost entries + POs + schedule resource budget fallback
    costs.forEach(c => {
      const g = +c.amount_gross || +c.amount_net || 0;
      addM(c.due_date || c.entry_date, 'outPlan', Math.max(0, g - (+c.retention || 0)));
      if (+c.paid_amount > 0) addM(c.paid_date || c.due_date || c.entry_date, 'outAct', +c.paid_amount);
    });
    pos.forEach(p => {
      const g = +p.amount_gross || +p.amount_net || 0;
      addM(p.eta_date || p.need_date || p.order_date, 'outPlan', g);
      if (+p.paid_amount > 0) addM(p.order_date || p.eta_date, 'outAct', +p.paid_amount);
    });

    // If no cost entries or POs yet, spread schedule budget across months
    if (costs.length === 0 && pos.length === 0 && m && m.C && m.BB && m.BB.bac > 0) {
      m.C.leaves.forEach(t => {
        if (!(t._bcost > 0)) return;
        const ym = m.ds(t._f).slice(0, 7);
        addM(ym, 'outPlan', t._bcost);
        if (t._acC > 0) addM(ym, 'outAct', t._acC);
      });
    }

    // Fill continuous month range
    const keys = [...months.keys()].sort();
    if (keys.length >= 2) {
      let [y, mo] = keys[0].split('-').map(Number);
      const endKey = keys[keys.length - 1];
      for (let guard = 0; guard < 48; guard++) {
        const k = `${y}-${String(mo).padStart(2, '0')}`;
        if (!months.has(k)) months.set(k, { ym: k, inPlan: 0, inAct: 0, outPlan: 0, outAct: 0 });
        if (k >= endKey) break;
        mo++; if (mo > 12) { mo = 1; y++; }
      }
    }

    const rows = [...months.values()].sort((a, b) => a.ym.localeCompare(b.ym));
    let cumPlan = 0, cumAct = 0, minCum = 0, minMonth = '';
    rows.forEach(r => {
      r.netPlan = r.inPlan - r.outPlan;
      r.netAct = r.inAct - r.outAct;
      cumPlan += r.netPlan;
      cumAct += r.netAct;
      r.cumPlan = cumPlan;
      r.cumAct = cumAct;
      if (cumPlan < minCum) { minCum = cumPlan; minMonth = r.ym; }
    });
    return { rows, minCum, minMonth };
  }

  function cashflowSVG(cf) {
    const m = M();
    if (!cf.rows.length) return '<p class="muted">Chưa có dữ liệu thu / chi để vẽ biểu đồ dòng tiền.</p>';
    const W = 1040, H = 290, padL = 78, padR = 20, padT = 20, padB = 38;
    const rows = cf.rows;
    const maxPos = Math.max(1, ...rows.map(r => Math.max(r.inPlan, r.outPlan, r.cumPlan, 0)));
    const minNeg = Math.min(0, ...rows.map(r => Math.min(r.cumPlan, r.cumAct, 0)));
    const span = (maxPos - minNeg) * 1.12 || 1;
    const Y = v => padT + ((maxPos * 1.06 - v) / span) * (H - padT - padB);
    const y0 = Y(0);
    const stepW = (W - padL - padR) / rows.length;
    const bw = Math.max(6, Math.min(20, stepW * 0.34));

    let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block" role="img" aria-label="Biểu đồ dòng tiền Thu Chi Ròng">`;
    for (let k = 0; k <= 4; k++) {
      const v = minNeg + (maxPos - minNeg) * (k / 4);
      const y = Y(v);
      s += `<line x1="${padL}" x2="${W - padR}" y1="${y}" y2="${y}" stroke="#E5DFD3"/><text x="${padL - 8}" y="${y + 4}" font-size="10.5" text-anchor="end" fill="#6A6F69" font-family="monospace">${m.moneyS(v)}</text>`;
    }
    s += `<line x1="${padL}" x2="${W - padR}" y1="${y0}" y2="${y0}" stroke="#1F2A26" stroke-width="1.2"/>`;

    const pts = [];
    rows.forEach((r, i) => {
      const cx = padL + i * stepW + stepW / 2;
      const hIn = Math.abs(y0 - Y(r.inPlan));
      const hOut = Math.abs(y0 - Y(r.outPlan));
      s += `<rect x="${cx - bw - 1}" y="${y0 - hIn}" width="${bw}" height="${hIn}" rx="2" fill="#2C8A55" opacity=".82"><title>${r.ym} · Thu KH: ${m.money(r.inPlan)}</title></rect>`;
      s += `<rect x="${cx + 1}" y="${y0 - hOut}" width="${bw}" height="${hOut}" rx="2" fill="#C8323C" opacity=".78"><title>${r.ym} · Chi KH: ${m.money(r.outPlan)}</title></rect>`;
      s += `<text x="${cx}" y="${H - 12}" font-size="10" text-anchor="middle" fill="#6A6F69">${r.ym.slice(5)}/${r.ym.slice(2, 4)}</text>`;
      pts.push([cx, Y(r.cumPlan), r]);
    });

    const lineD = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
    s += `<path d="${lineD}" fill="none" stroke="#B06A22" stroke-width="2.5" stroke-linejoin="round"/>`;
    pts.forEach(([x, y, r]) => {
      s += `<circle cx="${x}" cy="${y}" r="4" fill="${r.cumPlan < 0 ? '#C8323C' : '#B06A22'}"><title>${r.ym} · Dòng tiền lũy kế: ${m.money(r.cumPlan)}</title></circle>`;
    });
    s += '</svg>';
    return s + `<div class="dleg"><span><i style="background:#2C8A55"></i>Thu kế hoạch (AR)</span><span><i style="background:#C8323C"></i>Chi kế hoạch/cam kết (AP)</span><span><i style="background:#B06A22;height:3px"></i>Dòng tiền lũy kế ròng</span></div>`;
  }

  /* ---------- Modal Add / Edit Cost Entry ---------- */
  function openCostModal(existing) {
    const m = M();
    const c = existing || {
      code: 'PC-' + String(getCosts().length + 1).padStart(3, '0'),
      entry_date: m.ds(m.C.R),
      due_date: m.ds(m.C.R + 15),
      category: 'material',
      vat_pct: 8,
      status: 'requested'
    };
    const body = `<div class="pro-form">
      <div><label>Số phiếu / Chứng từ</label><input id="ceCode" value="${m.esc(c.code || '')}"></div>
      <div><label>Nhóm chi phí</label><select id="ceCat">${Object.entries(CATS).map(([k, l]) => `<option value="${k}" ${c.category === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="full"><label>Nội dung khoản chi *</label><input id="ceDesc" value="${m.esc(c.description || '')}" placeholder="VD: Thanh toán đợt 1 vật tư tấm thạch cao / Nhân công lắp đặt F1"></div>
      <div><label>Nhà cung cấp / Thầu phụ / Đội</label><input id="ceVendor" value="${m.esc(c.vendor || '')}" placeholder="Tên NCC / NTP"></div>
      <div><label>Số Hợp đồng / Số PO</label><input id="ceCont" value="${m.esc(c.contract_no || '')}" placeholder="VD: PO-001, HĐ-NTP-02"></div>
      <div class="full"><label>Gắn công việc trên tiến độ (WBS)</label><select id="ceTask">${taskOptions(c.task_id)}</select></div>
      <div class="f3">
        <div><label>Giá trị trước VAT (đ)</label><input id="ceNet" type="number" min="0" value="${c.amount_net || 0}"></div>
        <div><label>VAT (%)</label><input id="ceVat" type="number" min="0" max="20" step="1" value="${c.vat_pct !== undefined ? c.vat_pct : 8}"></div>
        <div><label>Tổng sau VAT (đ)</label><input id="ceGross" type="number" min="0" value="${c.amount_gross || 0}"></div>
      </div>
      <div class="f3">
        <div><label>Giữ lại bảo hành (đ)</label><input id="ceRet" type="number" min="0" value="${c.retention || 0}"></div>
        <div><label>Đã thanh toán (đ)</label><input id="cePaid" type="number" min="0" value="${c.paid_amount || 0}"></div>
        <div><label>Trạng thái</label><select id="ceSt">${Object.entries(STATUSES).map(([k, [l]]) => `<option value="${k}" ${c.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      </div>
      <div class="f3">
        <div><label>Ngày chứng từ</label><input id="ceDate" type="date" value="${m.esc(c.entry_date || '')}"></div>
        <div><label>Hạn thanh toán</label><input id="ceDue" type="date" value="${m.esc(c.due_date || '')}"></div>
        <div><label>Ngày đã chi</label><input id="cePaidDate" type="date" value="${m.esc(c.paid_date || '')}"></div>
      </div>
      <div class="full"><label>Ghi chú</label><textarea id="ceNote">${m.esc(c.note || '')}</textarea></div>
    </div>`;

    const dlg = m.modal(existing ? 'Sửa khoản chi · ' + c.code : 'Thêm khoản chi / Phiếu chi (AP)', body, [
      { label: 'Hủy', fn: x => x.remove() },
      {
        label: 'Lưu vào SQLite', pri: true,
        fn: async x => {
          const desc = x.querySelector('#ceDesc').value.trim();
          if (!desc) return m.toast('Vui lòng nhập nội dung khoản chi');
          const net = Number(x.querySelector('#ceNet').value) || 0;
          const vat = Number(x.querySelector('#ceVat').value) || 0;
          const gross = Number(x.querySelector('#ceGross').value) || Math.round(net * (1 + vat / 100));
          const item = {
            id: existing ? existing.id : undefined,
            code: x.querySelector('#ceCode').value.trim(),
            category: x.querySelector('#ceCat').value,
            description: desc,
            vendor: x.querySelector('#ceVendor').value.trim(),
            contract_no: x.querySelector('#ceCont').value.trim(),
            task_id: x.querySelector('#ceTask').value,
            amount_net: net,
            vat_pct: vat,
            amount_gross: gross,
            retention: Number(x.querySelector('#ceRet').value) || 0,
            paid_amount: Number(x.querySelector('#cePaid').value) || 0,
            status: x.querySelector('#ceSt').value,
            entry_date: x.querySelector('#ceDate').value,
            due_date: x.querySelector('#ceDue').value,
            paid_date: x.querySelector('#cePaidDate').value,
            note: x.querySelector('#ceNote').value.trim(),
            created_by: S().user
          };
          await S().saveItem('costs', item);
          x.remove();
          m.toast('Đã lưu khoản chi vào cơ sở dữ liệu');
          renderCostPro();
        }
      }
    ]);
    dlg.querySelector('.mbox').classList.add('wide');
    const netEl = dlg.querySelector('#ceNet'), vatEl = dlg.querySelector('#ceVat'), grossEl = dlg.querySelector('#ceGross');
    const recalc = () => { grossEl.value = Math.round((Number(netEl.value) || 0) * (1 + (Number(vatEl.value) || 0) / 100)); };
    netEl.addEventListener('input', recalc);
    vatEl.addEventListener('input', recalc);
  }

  async function syncFromPOs() {
    const m = M();
    const pos = getPOs();
    const existingRefs = new Set(getCosts().map(c => c.contract_no).filter(Boolean));
    const toCreate = pos.filter(p => p.order_no && !existingRefs.has(p.order_no)).map(p => ({
      code: 'AP-' + p.order_no,
      entry_date: p.order_date || m.ds(m.C.R),
      due_date: p.eta_date || p.need_date || m.ds(m.C.R + 15),
      category: 'material',
      task_id: p.task_id || '',
      vendor: p.vendor || '',
      contract_no: p.order_no,
      description: `Đơn mua hàng ${p.order_no}: ${p.item_name}`,
      amount_net: +p.amount_net || 0,
      vat_pct: +p.vat_pct || 8,
      amount_gross: +p.amount_gross || +p.amount_net || 0,
      paid_amount: +p.paid_amount || 0,
      status: (+p.paid_amount || 0) >= (+p.amount_gross || +p.amount_net || 1) ? 'paid' : 'committed',
      created_by: S().user
    }));
    if (!toCreate.length) return m.toast('Tất cả PO đã được đồng bộ vào Sổ chi phí (hoặc chưa có PO nào)');
    await S().bulkSaveItems('costs', toCreate);
    m.toast(`Đã tạo ${toCreate.length} khoản chi từ Đơn mua hàng (PO)`);
    renderCostPro();
  }

  async function exportCostsExcel() {
    const m = M();
    await m.lib('xlsx');
    const rows = getCosts().map((c, idx) => ({
      'STT': idx + 1,
      'Số chứng từ': c.code,
      'Ngày': c.entry_date,
      'Hạn TT': c.due_date,
      'Nhóm chi phí': CATS[c.category] || c.category,
      'Nội dung': c.description,
      'NCC / NTP': c.vendor,
      'Số HĐ/PO': c.contract_no,
      'Công việc WBS': taskLabel(c.task_id),
      'Trước VAT': +c.amount_net || 0,
      'VAT %': +c.vat_pct || 0,
      'Sau VAT': +c.amount_gross || 0,
      'Giữ lại': +c.retention || 0,
      'Đã chi': +c.paid_amount || 0,
      'Còn phải trả': Math.max(0, (+c.amount_gross || 0) - (+c.retention || 0) - (+c.paid_amount || 0)),
      'Trạng thái': (STATUSES[c.status] || [c.status])[0],
      'Ghi chú': c.note || ''
    }));
    const wb = window.XLSX.utils.book_new();
    const ws = window.XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'Thông báo': 'Chưa có khoản chi' }]);
    window.XLSX.utils.book_append_sheet(wb, ws, 'So_Chi_Phi');
    const cf = buildCashflow();
    const ws2 = window.XLSX.utils.json_to_sheet(cf.rows.map(r => ({
      'Tháng': r.ym, 'Thu KH': Math.round(r.inPlan), 'Thu TT': Math.round(r.inAct),
      'Chi KH/Cam kết': Math.round(r.outPlan), 'Chi TT': Math.round(r.outAct),
      'Ròng tháng (KH)': Math.round(r.netPlan), 'Lũy kế (KH)': Math.round(r.cumPlan)
    })));
    window.XLSX.utils.book_append_sheet(wb, ws2, 'Dong_Tien');
    const out = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    m.saveFile(`ChiPhi_DongTien_${m.P.name.slice(0, 30)}_${m.ds(m.C.R)}.xlsx`, new Blob([out]));
  }

  /* ---------- Main Render ---------- */
  function renderCostPro() {
    const m = M();
    const el = document.getElementById('v-costpro');
    if (!el || !m || !m.C) return;

    const F = computeFinancials();
    const costs = getCosts();
    const cf = buildCashflow();

    let bodyHTML = '';
    if (state.sub === 'pnl') {
      const catRows = Object.entries(CATS).map(([k, label]) => {
        const d = F.byCat[k];
        const share = F.totalCommitted > 0 ? (d.committed / F.totalCommitted * 100) : 0;
        return `<tr>
          <td><b>${label}</b></td>
          <td class="c">${d.count}</td>
          <td class="num">${m.money(d.committed)}</td>
          <td class="num">${m.money(d.incurred)}</td>
          <td class="num">${m.money(d.paid)}</td>
          <td class="num" style="color:${d.payable > 0 ? '#C98320' : 'inherit'}">${m.money(d.payable)}</td>
          <td class="num">${m.nf(share, 1)}%</td>
        </tr>`;
      }).join('');

      // WBS group cost vs revenue comparison
      const groups = (m.costGroups ? m.costGroups() : []).map(g => {
        const ids = new Set(g._sum ? g._leaves.map(j => m.C.T[j].id).concat([g.id]) : [g.id]);
        const cSum = costs.filter(c => ids.has(c.task_id)).reduce((a, c) => a + (+c.amount_gross || +c.amount_net || 0), 0);
        const pSum = getPOs().filter(p => ids.has(p.task_id)).reduce((a, p) => a + (+p.amount_gross || +p.amount_net || 0), 0);
        const rev = g._bac || 0;
        const bud = g._bcost || 0;
        const act = cSum + pSum;
        const gp = rev - Math.max(bud, act);
        return `<tr>
          <td class="mono">${m.esc(g._wbs)}</td>
          <td><b>${m.esc(g.name)}</b></td>
          <td class="num">${m.money(rev)}</td>
          <td class="num">${m.money(bud)}</td>
          <td class="num">${m.money(act)}</td>
          <td class="num" style="color:${gp < 0 ? '#C8323C' : '#2C8A55'}"><b>${m.money(gp)}</b></td>
          <td class="c">${rev > 0 ? `<span class="pbadge ${gp / rev < 0.1 ? 'bad' : gp / rev < 0.2 ? 'warn' : 'ok'}">${m.nf(gp / rev * 100, 1)}%</span>` : '—'}</td>
        </tr>`;
      }).join('');

      bodyHTML = `<div class="pro-grid">
        <div class="pro-card s7">
          <div class="pro-card-h"><h3>Cơ cấu chi phí theo nhóm khoản mục (AP &amp; PO)</h3></div>
          <div class="pro-tbl-wrap">
            <table class="pro-tbl">
              <thead><tr><th>Nhóm chi phí</th><th class="c">Số mục</th><th class="r">Đã cam kết</th><th class="r">Đã phát sinh</th><th class="r">Đã thanh toán</th><th class="r">Còn phải trả</th><th class="r">Tỷ trọng</th></tr></thead>
              <tbody>${catRows}</tbody>
              <tfoot><tr><td>TỔNG CỘNG</td><td class="c">${costs.length + getPOs().length}</td><td class="num">${m.money(F.totalCommitted)}</td><td class="num">${m.money(F.ledgerIncurred)}</td><td class="num">${m.money(F.totalPaid)}</td><td class="num">${m.money(F.totalPayable)}</td><td class="num">100%</td></tr></tfoot>
            </table>
          </div>
        </div>
        <div class="pro-card s5">
          <div class="pro-card-h"><h3>Tóm tắt Hiệu quả Dự án (P&amp;L)</h3></div>
          <table class="pro-tbl">
            <tbody>
              <tr><td>Giá trị Hợp đồng gốc (BOQ)</td><td class="num"><b>${m.money(F.boqRev)} đ</b></td></tr>
              <tr><td>Phát sinh đã duyệt (Approved VO)</td><td class="num" style="color:#2C8A55">+${m.money(F.voApproved)} đ</td></tr>
              <tr><td><b>Tổng doanh thu dự kiến</b></td><td class="num"><b>${m.money(F.totalRevenue)} đ</b></td></tr>
              <tr><td>Ngân sách thi công (Budget từ tiến độ)</td><td class="num">${m.money(F.budgetCost)} đ</td></tr>
              <tr><td>Chi phí đã cam kết (PO + HĐ NTP)</td><td class="num">${m.money(F.totalCommitted)} đ</td></tr>
              <tr><td>Đã thực chi (Cash Out)</td><td class="num">${m.money(F.totalPaid)} đ</td></tr>
              <tr><td>Công nợ phải trả NCC/NTP (AP)</td><td class="num" style="color:#C98320">${m.money(F.totalPayable)} đ</td></tr>
              <tr><td>Giữ lại bảo hành NTP</td><td class="num">${m.money(F.ledgerRet)} đ</td></tr>
              <tr><td><b>Lãi gộp dự báo (Gross Profit)</b></td><td class="num" style="color:${F.grossProfit < 0 ? '#C8323C' : '#2C8A55'}"><b>${m.money(F.grossProfit)} đ (${F.marginPct === null ? '—' : m.nf(F.marginPct, 1) + '%'})</b></td></tr>
            </tbody>
          </table>
        </div>
        <div class="pro-card">
          <div class="pro-card-h"><h3>Đối chiếu Doanh thu – Ngân sách – Cam kết/Thực chi theo Hạng mục WBS</h3></div>
          <div class="pro-tbl-wrap">
            <table class="pro-tbl">
              <thead><tr><th>WBS</th><th>Hạng mục</th><th class="r">Giá trị bán (BOQ)</th><th class="r">Ngân sách KH</th><th class="r">Đã cam kết / Chi</th><th class="r">Lãi gộp dự kiến</th><th class="c">Biên LN</th></tr></thead>
              <tbody>${groups || '<tr><td colspan="7" class="muted c">Nhập đơn giá bán ở tab Giá trị &amp; nhân công hoặc nhập BOQ để xem đối chiếu theo hạng mục</td></tr>'}</tbody>
            </table>
          </div>
        </div>
      </div>`;
    } else if (state.sub === 'ledger') {
      const q = state.q.trim().toLowerCase();
      const filtered = costs.filter(c => {
        if (state.cat !== 'all' && c.category !== state.cat) return false;
        if (state.st !== 'all' && c.status !== state.st) return false;
        if (q && !`${c.code} ${c.description} ${c.vendor} ${c.contract_no} ${c.note}`.toLowerCase().includes(q)) return false;
        return true;
      });
      const sumG = filtered.reduce((a, c) => a + (+c.amount_gross || 0), 0);
      const sumP = filtered.reduce((a, c) => a + (+c.paid_amount || 0), 0);
      const sumAP = filtered.reduce((a, c) => a + Math.max(0, (+c.amount_gross || 0) - (+c.retention || 0) - (+c.paid_amount || 0)), 0);

      bodyHTML = `<div class="pro-card">
        <div class="pro-bar">
          <input type="search" id="ceSearch" value="${m.esc(state.q)}" placeholder="Tìm chứng từ, nội dung, NCC, số PO…">
          <select id="ceFiltCat"><option value="all">Mọi nhóm chi phí</option>${Object.entries(CATS).map(([k, l]) => `<option value="${k}" ${state.cat === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <select id="ceFiltSt"><option value="all">Mọi trạng thái</option>${Object.entries(STATUSES).map(([k, [l]]) => `<option value="${k}" ${state.st === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <span style="flex:1"></span>
          <button class="btn" id="ceSyncPO">↓ Đồng bộ từ PO</button>
          <button class="btn pri" id="ceAdd">+ Thêm khoản chi</button>
        </div>
        <div class="pro-tbl-wrap">
          <table class="pro-tbl">
            <thead><tr>
              <th>Số CT</th><th>Ngày / Hạn TT</th><th>Nhóm</th><th>Nội dung &amp; WBS</th><th>NCC / NTP</th>
              <th class="r">Sau VAT</th><th class="r">Đã chi</th><th class="r">Còn phải trả</th><th class="c">Trạng thái</th><th class="c">Thao tác</th>
            </tr></thead>
            <tbody>
              ${filtered.map(c => {
                const st = STATUSES[c.status] || [c.status, ''];
                const ap = Math.max(0, (+c.amount_gross || 0) - (+c.retention || 0) - (+c.paid_amount || 0));
                const overdue = ap > 1 && c.due_date && m.dn(c.due_date) < m.C.R;
                const tl = taskLabel(c.task_id);
                return `<tr class="${overdue ? 'row-late' : c.status === 'paid' ? 'row-done' : ''}">
                  <td class="mono"><b>${m.esc(c.code || '—')}</b>${c.contract_no ? `<br><small class="muted">${m.esc(c.contract_no)}</small>` : ''}</td>
                  <td class="mono">${m.esc(c.entry_date || '—')}${c.due_date ? `<br><small style="color:${overdue ? '#C8323C' : 'var(--muted)'}">Hạn ${m.esc(c.due_date)}</small>` : ''}</td>
                  <td><span class="pbadge">${CATS[c.category] || c.category}</span></td>
                  <td><b>${m.esc(c.description)}</b>${tl ? `<br><small class="muted">${m.esc(tl)}</small>` : ''}</td>
                  <td>${m.esc(c.vendor || '—')}</td>
                  <td class="num">${m.money(c.amount_gross)}</td>
                  <td class="num" style="color:#2C8A55">${m.money(c.paid_amount)}</td>
                  <td class="num" style="color:${ap > 0 ? '#C98320' : 'inherit'}"><b>${m.money(ap)}</b></td>
                  <td class="c"><span class="pbadge ${st[1]}">${st[0]}</span></td>
                  <td class="c"><div class="act-btns">
                    ${c.status !== 'paid' ? `<button data-ce-pay="${c.id}" title="Đánh dấu đã thanh toán đủ">✓ Chi đủ</button>` : ''}
                    <button data-ce-ed="${c.id}">Sửa</button>
                    <button class="del" data-ce-del="${c.id}">✕</button>
                  </div></td>
                </tr>`;
              }).join('') || '<tr><td colspan="10" class="muted c" style="padding:18px">Chưa có khoản chi nào — bấm <b>+ Thêm khoản chi</b> hoặc <b>↓ Đồng bộ từ PO</b></td></tr>'}
            </tbody>
            ${filtered.length ? `<tfoot><tr><td colspan="5">TỔNG (${filtered.length} khoản)</td><td class="num">${m.money(sumG)}</td><td class="num">${m.money(sumP)}</td><td class="num">${m.money(sumAP)}</td><td colspan="2"></td></tr></tfoot>` : ''}
          </table>
        </div>
      </div>`;
    } else {
      bodyHTML = `<div class="pro-grid">
        <div class="pro-card">
          <div class="pro-card-h">
            <h3>Biểu đồ Dòng tiền Dự án (Thu – Chi – Lũy kế ròng theo tháng)</h3>
            <span class="pbadge ${cf.minCum < 0 ? 'bad' : 'ok'}">${cf.minCum < 0 ? `Đỉnh cần vốn lưu động: ${m.moneyS(Math.abs(cf.minCum))} (tháng ${cf.minMonth})` : 'Dòng tiền dự án dương toàn kỳ'}</span>
          </div>
          ${cashflowSVG(cf)}
        </div>
        <div class="pro-card">
          <div class="pro-card-h"><h3>Bảng Dòng tiền Chi tiết theo Tháng</h3></div>
          <div class="pro-tbl-wrap">
            <table class="pro-tbl">
              <thead><tr><th>Tháng</th><th class="r">Thu kế hoạch (AR)</th><th class="r">Thu thực tế</th><th class="r">Chi kế hoạch/Cam kết (AP)</th><th class="r">Chi thực tế</th><th class="r">Ròng tháng (KH)</th><th class="r">Lũy kế ròng (KH)</th><th class="r">Lũy kế thực tế</th></tr></thead>
              <tbody>
                ${cf.rows.map(r => `<tr>
                  <td class="mono"><b>${r.ym}</b></td>
                  <td class="num" style="color:#2C8A55">${m.money(r.inPlan)}</td>
                  <td class="num">${m.money(r.inAct)}</td>
                  <td class="num" style="color:#C8323C">${m.money(r.outPlan)}</td>
                  <td class="num">${m.money(r.outAct)}</td>
                  <td class="num" style="color:${r.netPlan < 0 ? '#C8323C' : '#2C8A55'}">${r.netPlan > 0 ? '+' : ''}${m.money(r.netPlan)}</td>
                  <td class="num" style="color:${r.cumPlan < 0 ? '#C8323C' : '#1F5546'}"><b>${r.cumPlan > 0 ? '+' : ''}${m.money(r.cumPlan)}</b></td>
                  <td class="num">${r.cumAct > 0 ? '+' : ''}${m.money(r.cumAct)}</td>
                </tr>`).join('') || '<tr><td colspan="8" class="muted c" style="padding:18px">Chưa có dữ liệu dòng tiền</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>`;
    }

    el.innerHTML = `<div class="pro-wrap">
      <div class="pro-head">
        <div>
          <div class="eyebrow">Quản lý Tài chính · Chi phí &amp; Dòng tiền</div>
          <h2>Chi phí, Lãi gộp (P&amp;L) &amp; Dòng tiền — ${m.esc(m.P.name)}</h2>
          <div class="sub">Tích hợp tự động với Tiến độ (EVM), Đơn mua hàng (PO), Phát sinh (VO) và Lịch Thu tiền (AR)</div>
        </div>
        <div class="pro-actions">
          <div class="pro-tabs">
            <button data-csub="pnl" aria-pressed="${state.sub === 'pnl'}">Tổng hợp P&amp;L</button>
            <button data-csub="ledger" aria-pressed="${state.sub === 'ledger'}">Sổ Chi phí &amp; Phiếu chi <span class="cnt">${costs.length}</span></button>
            <button data-csub="cashflow" aria-pressed="${state.sub === 'cashflow'}">Dòng tiền Thu–Chi</button>
          </div>
          <button class="btn" id="ceExp">Xuất Excel</button>
          <button class="btn pri" id="ceAddTop">+ Phiếu chi</button>
        </div>
      </div>
      <div class="pro-kpis">
        <div class="pro-kpi info"><small>Doanh thu HĐ + VO duyệt</small><b>${m.moneyS(F.totalRevenue)}</b><span>BOQ ${m.moneyS(F.boqRev)} · VO +${m.moneyS(F.voApproved)}</span></div>
        <div class="pro-kpi"><small>Ngân sách chi phí (Budget)</small><b>${m.moneyS(F.budgetCost)}</b><span>Từ tài nguyên &amp; CP cố định</span></div>
        <div class="pro-kpi warn"><small>Đã cam kết (PO + HĐ NTP)</small><b>${m.moneyS(F.totalCommitted)}</b><span>PO: ${m.moneyS(F.poCommitted)}</span></div>
        <div class="pro-kpi ok"><small>Đã thực chi (Cash Out)</small><b>${m.moneyS(F.totalPaid)}</b><span>Còn phải trả (AP): ${m.moneyS(F.totalPayable)}</span></div>
        <div class="pro-kpi ${F.grossProfit < 0 ? 'bad' : 'ok'}"><small>Lãi gộp dự báo (Margin)</small><b>${F.marginPct === null ? '—' : m.nf(F.marginPct, 1) + '%'}</b><span>${m.moneyS(F.grossProfit)}</span></div>
      </div>
      ${bodyHTML}
    </div>`;

    el.querySelectorAll('[data-csub]').forEach(b => b.onclick = () => { state.sub = b.dataset.csub; renderCostPro(); });
    el.querySelector('#ceAddTop').onclick = () => openCostModal(null);
    el.querySelector('#ceExp').onclick = exportCostsExcel;

    const addB = el.querySelector('#ceAdd'); if (addB) addB.onclick = () => openCostModal(null);
    const syncB = el.querySelector('#ceSyncPO'); if (syncB) syncB.onclick = syncFromPOs;
    const sr = el.querySelector('#ceSearch'); if (sr) sr.oninput = e => { state.q = e.target.value; renderCostPro(); };
    const fc = el.querySelector('#ceFiltCat'); if (fc) fc.onchange = e => { state.cat = e.target.value; renderCostPro(); };
    const fs = el.querySelector('#ceFiltSt'); if (fs) fs.onchange = e => { state.st = e.target.value; renderCostPro(); };

    el.querySelectorAll('[data-ce-ed]').forEach(b => b.onclick = () => {
      const it = costs.find(x => x.id === b.dataset.ceEd);
      if (it) openCostModal(it);
    });
    el.querySelectorAll('[data-ce-pay]').forEach(b => b.onclick = async () => {
      const it = costs.find(x => x.id === b.dataset.cePay);
      if (!it) return;
      const netDue = Math.max(0, (+it.amount_gross || 0) - (+it.retention || 0));
      await S().saveItem('costs', { ...it, paid_amount: netDue, paid_date: m.ds(m.C.R), status: 'paid' });
      m.toast('Đã xác nhận thanh toán đủ ' + it.code);
      renderCostPro();
    });
    el.querySelectorAll('[data-ce-del]').forEach(b => b.onclick = async () => {
      if (!confirm('Xóa khoản chi này khỏi SQLite?')) return;
      await S().deleteItem('costs', b.dataset.ceDel);
      m.toast('Đã xóa khoản chi');
      renderCostPro();
    });
  }

  window.__cpmViews = window.__cpmViews || {};
  window.__cpmViews.costpro = renderCostPro;
  window.CostPro = { computeFinancials, buildCashflow, openCostModal };
})();
