/* =========================================================================
   BILLING-PRO.JS — Quản lý Thu tiền đa chế độ (Mốc tiến độ + FIDIC),
   Hóa đơn VAT, Lịch sử thu nhiều lần, Sổ Phát sinh (VO/PMI) & Tuổi nợ (AR)
   ========================================================================= */
(function () {
  'use strict';

  const KINDS = {
    advance:   'Tạm ứng hợp đồng',
    milestone: 'Theo mốc tiến độ',
    ipc:       'Nghiệm thu / IPC tháng',
    vo:        'Thanh toán Phát sinh (VO)',
    retention: 'Hoàn tiền giữ lại',
    final:     'Quyết toán cuối cùng'
  };

  const BSTATUS = {
    planned:   ['Kế hoạch', ''],
    claimed:   ['Đã nộp Claim', 'info'],
    certified: ['Đã duyệt IPC', 'info'],
    invoiced:  ['Đã xuất HĐ VAT', 'warn'],
    partial:   ['Thu một phần', 'warn'],
    paid:      ['Đã thu đủ', 'ok'],
    overdue:   ['Quá hạn thu', 'bad']
  };

  const VO_STATUS = {
    draft:       ['Đang lập', ''],
    submitted:   ['Đã trình CĐT/QS', 'info'],
    negotiating: ['Đang thương thảo', 'warn'],
    approved:    ['Đã duyệt / PLHĐ', 'ok'],
    rejected:    ['Từ chối', 'bad'],
    cancelled:   ['Hủy', '']
  };

  const state = { sub: 'ar', q: '', st: 'all' };

  const M = () => window.__cpm;
  const S = () => window.ServerSync;
  const getBills = () => (S() && S().bundle && S().bundle.billing) || [];
  const getVOs = () => (S() && S().bundle && S().bundle.variations) || [];

  function taskFinishDate(taskId) {
    const m = M();
    if (!taskId || !m || !m.C) return null;
    const idx = m.C.idx[taskId];
    return idx !== undefined ? m.ds(m.C.T[idx]._f) : null;
  }

  function taskOptions(selId) {
    const m = M();
    if (!m || !m.C) return '';
    return '<option value="">— Không gắn mốc công việc —</option>' +
      m.C.T.map(t => `<option value="${t.id}" ${t.id === selId ? 'selected' : ''}>${m.esc(t._wbs + ' ' + t.name.slice(0, 58))} (${m.fmtS(t._f)})</option>`).join('');
  }

  function effectiveStatus(b) {
    const m = M();
    const net = +b.net_receivable || +b.amount_gross || +b.amount_net || 0;
    const rec = +b.received_amount || 0;
    if (net > 0 && rec >= net - 1) return 'paid';
    const due = m.dn(b.due_date || b.plan_date);
    if (due !== null && due < m.C.R && net - rec > 1) return 'overdue';
    if (rec > 0) return 'partial';
    return b.status || 'planned';
  }

  /* ---------- Modals: Billing Item ---------- */
  function openBillModal(existing) {
    const m = M();
    const baseContract = (m.CC && m.CC.bac) || 0;
    const b = existing || {
      code: 'DOT-' + String(getBills().length + 1).padStart(2, '0'),
      kind: 'milestone',
      pct_contract: 20,
      vat_pct: 8,
      plan_date: m.ds(m.C.R + 15),
      due_date: m.ds(m.C.R + 30),
      status: 'planned'
    };

    const body = `<div class="pro-form">
      <div><label>Mã đợt thu</label><input id="biCode" value="${m.esc(b.code || '')}"></div>
      <div><label>Loại đợt thanh toán</label><select id="biKind">${Object.entries(KINDS).map(([k, l]) => `<option value="${k}" ${b.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="full"><label>Tên đợt nghiệm thu / Điều kiện thanh toán *</label><input id="biTitle" value="${m.esc(b.title || '')}" placeholder="VD: Đợt 2 — Hoàn thành lắp đặt đồ gỗ liền tường F1–F2"></div>
      <div class="full"><label>Gắn mốc / công việc trên Gantt (tự cập nhật ngày dự kiến theo tiến độ)</label><select id="biTask">${taskOptions(b.task_id)}</select></div>
      <div class="f3">
        <div><label>% Giá trị HĐ</label><input id="biPct" type="number" min="0" max="100" step="0.5" value="${b.pct_contract || 0}"></div>
        <div><label>Giá trị trước VAT (đ)</label><input id="biNet" type="number" min="0" value="${b.amount_net || Math.round(baseContract * (b.pct_contract || 0) / 100)}"></div>
        <div><label>VAT (%)</label><input id="biVat" type="number" min="0" max="20" value="${b.vat_pct !== undefined ? b.vat_pct : 8}"></div>
      </div>
      <div class="f3">
        <div><label>Khấu trừ tạm ứng (đ)</label><input id="biAdv" type="number" min="0" value="${b.deduct_adv || 0}"></div>
        <div><label>Giữ lại bảo hành (đ)</label><input id="biRet" type="number" min="0" value="${b.deduct_ret || 0}"></div>
        <div><label>Thực phải thu (đ)</label><input id="biRecvPlan" type="number" min="0" value="${b.net_receivable || 0}"></div>
      </div>
      <div class="f3">
        <div><label>Ngày đạt mốc / KH</label><input id="biPlan" type="date" value="${m.esc(b.plan_date || '')}"></div>
        <div><label>Ngày nộp Claim</label><input id="biClaim" type="date" value="${m.esc(b.claim_date || '')}"></div>
        <div><label>Hạn thanh toán</label><input id="biDue" type="date" value="${m.esc(b.due_date || '')}"></div>
      </div>
      <div class="f3">
        <div><label>Số Hóa đơn VAT</label><input id="biInvNo" value="${m.esc(b.invoice_no || '')}" placeholder="VD: 0000128"></div>
        <div><label>Ngày xuất HĐ</label><input id="biInvDate" type="date" value="${m.esc(b.invoice_date || '')}"></div>
        <div><label>Trạng thái</label><select id="biSt">${Object.entries(BSTATUS).map(([k, [l]]) => `<option value="${k}" ${b.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      </div>
      <div class="full"><label>Ghi chú / Điều kiện hồ sơ</label><textarea id="biNote">${m.esc(b.note || '')}</textarea></div>
    </div>`;

    const dlg = m.modal(existing ? 'Sửa đợt thu · ' + b.code : 'Thêm đợt thanh toán / Thu tiền (AR)', body, [
      { label: 'Hủy', fn: x => x.remove() },
      {
        label: 'Lưu đợt thu', pri: true,
        fn: async x => {
          const title = x.querySelector('#biTitle').value.trim();
          if (!title) return m.toast('Vui lòng nhập tên đợt thanh toán');
          const net = Number(x.querySelector('#biNet').value) || 0;
          const vat = Number(x.querySelector('#biVat').value) || 0;
          const gross = Math.round(net * (1 + vat / 100));
          const adv = Number(x.querySelector('#biAdv').value) || 0;
          const ret = Number(x.querySelector('#biRet').value) || 0;
          const netRecv = Number(x.querySelector('#biRecvPlan').value) || Math.max(0, gross - adv - ret);
          const item = {
            id: existing ? existing.id : undefined,
            code: x.querySelector('#biCode').value.trim(),
            kind: x.querySelector('#biKind').value,
            title,
            task_id: x.querySelector('#biTask').value,
            pct_contract: Number(x.querySelector('#biPct').value) || 0,
            plan_date: x.querySelector('#biPlan').value,
            claim_date: x.querySelector('#biClaim').value,
            due_date: x.querySelector('#biDue').value,
            amount_net: net,
            vat_pct: vat,
            amount_gross: gross,
            deduct_adv: adv,
            deduct_ret: ret,
            net_receivable: netRecv,
            invoice_no: x.querySelector('#biInvNo').value.trim(),
            invoice_date: x.querySelector('#biInvDate').value,
            received_amount: existing ? (+existing.received_amount || 0) : 0,
            received_date: existing ? (existing.received_date || '') : '',
            payments: existing ? (existing.payments || []) : [],
            status: x.querySelector('#biSt').value,
            note: x.querySelector('#biNote').value.trim()
          };
          await S().saveItem('billing', item);
          x.remove();
          m.toast('Đã lưu đợt thu tiền');
          renderBillPro();
        }
      }
    ]);
    dlg.querySelector('.mbox').classList.add('wide');

    const recalc = () => {
      const net = Number(dlg.querySelector('#biNet').value) || 0;
      const vat = Number(dlg.querySelector('#biVat').value) || 0;
      const adv = Number(dlg.querySelector('#biAdv').value) || 0;
      const ret = Number(dlg.querySelector('#biRet').value) || 0;
      dlg.querySelector('#biRecvPlan').value = Math.max(0, Math.round(net * (1 + vat / 100)) - adv - ret);
    };
    dlg.querySelector('#biPct').addEventListener('input', e => {
      if (baseContract > 0) {
        dlg.querySelector('#biNet').value = Math.round(baseContract * (Number(e.target.value) || 0) / 100);
        recalc();
      }
    });
    ['#biNet', '#biVat', '#biAdv', '#biRet'].forEach(sel => dlg.querySelector(sel).addEventListener('input', recalc));
    dlg.querySelector('#biTask').addEventListener('change', e => {
      const fd = taskFinishDate(e.target.value);
      if (fd) {
        dlg.querySelector('#biPlan').value = fd;
        const d = m.dn(fd);
        if (d !== null) dlg.querySelector('#biDue').value = m.ds(d + 15);
      }
    });
    if (!existing) recalc();
  }

  /* ---------- Modal: Record Partial / Full Payment Receipt ---------- */
  function openPaymentModal(b) {
    const m = M();
    const pays = Array.isArray(b.payments) ? [...b.payments] : [];
    const remain = Math.max(0, (+b.net_receivable || 0) - (+b.received_amount || 0));

    const body = `
      <p class="help"><b>${m.esc(b.code)} · ${m.esc(b.title)}</b><br>
      Phải thu: <b>${m.money(b.net_receivable)} đ</b> · Đã thu: <b style="color:#2C8A55">${m.money(b.received_amount)} đ</b> · Còn lại: <b style="color:#C8323C">${m.money(remain)} đ</b></p>
      <div class="pro-form" style="margin-bottom:12px">
        <div><label>Ngày tiền về tài khoản *</label><input type="date" id="pmDate" value="${m.ds(m.C.R)}"></div>
        <div><label>Số tiền thực nhận (đ) *</label><input type="number" id="pmAmt" min="0" value="${remain}"></div>
        <div><label>Số UNC / Tham chiếu ngân hàng</label><input id="pmRef" placeholder="VD: FT261205..."></div>
        <div><label>Ghi chú</label><input id="pmNote" placeholder="VD: Chuyển khoản đợt 1"></div>
      </div>
      <h4 class="cch">Lịch sử các lần tiền về của đợt này (${pays.length})</h4>
      <div class="pro-tbl-wrap">
        <table class="pro-tbl">
          <thead><tr><th>Ngày</th><th class="r">Số tiền</th><th>Mã UNC / Ghi chú</th><th></th></tr></thead>
          <tbody>${pays.map((p, idx) => `<tr><td class="mono">${m.esc(p.date)}</td><td class="num"><b>${m.money(p.amount)}</b></td><td>${m.esc([p.ref, p.note].filter(Boolean).join(' · '))}</td><td class="c"><button class="xbtn" data-pdel="${idx}">✕</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted c">Chưa có lần thu nào</td></tr>'}</tbody>
        </table>
      </div>`;

    const dlg = m.modal('Ghi nhận tiền về (Thu tiền)', body, [
      { label: 'Đóng', fn: x => x.remove() },
      {
        label: '+ Ghi nhận lần thu này', pri: true,
        fn: async x => {
          const amt = Number(x.querySelector('#pmAmt').value) || 0;
          const date = x.querySelector('#pmDate').value || m.ds(m.C.R);
          if (!(amt > 0)) return m.toast('Số tiền thu phải lớn hơn 0');
          pays.push({ date, amount: amt, ref: x.querySelector('#pmRef').value.trim(), note: x.querySelector('#pmNote').value.trim() });
          const tot = pays.reduce((a, p) => a + (+p.amount || 0), 0);
          const nextSt = tot >= (+b.net_receivable || 0) - 1 ? 'paid' : 'partial';
          await S().saveItem('billing', { ...b, payments: pays, received_amount: tot, received_date: date, status: nextSt });
          x.remove();
          m.toast(`Đã ghi nhận thu ${m.moneyS(amt)} cho ${b.code}`);
          renderBillPro();
        }
      }
    ]);
    dlg.querySelector('.mbox').classList.add('wide');
    dlg.querySelectorAll('[data-pdel]').forEach(btn => btn.onclick = async () => {
      pays.splice(+btn.dataset.pdel, 1);
      const tot = pays.reduce((a, p) => a + (+p.amount || 0), 0);
      const lastD = pays.length ? pays[pays.length - 1].date : '';
      const nextSt = tot >= (+b.net_receivable || 0) - 1 ? 'paid' : tot > 0 ? 'partial' : 'invoiced';
      await S().saveItem('billing', { ...b, payments: pays, received_amount: tot, received_date: lastD, status: nextSt });
      dlg.remove();
      renderBillPro();
    });
  }

  /* ---------- Auto-Generate Payment Schedule (Milestone or FIDIC) ---------- */
  async function generateMilestones(mode) {
    const m = M();
    const bac = (m.CC && m.CC.bac) || 0;
    const vat = 8;
    let items = [];
    if (mode === 'fidic') {
      const bp = m.billPlan ? m.billPlan() : null;
      if (!bp || !bp.items.length) return m.toast('Chưa có lịch FIDIC — kiểm tra lại tiến độ & giá trị HĐ');
      items = bp.items.map((it, idx) => ({
        code: it.type === 'adv' ? 'TU-01' : it.type === 'ret' ? 'GL-' + idx : 'CLM-' + String(it.n || idx).padStart(2, '0'),
        kind: it.type === 'adv' ? 'advance' : it.type === 'ret' ? 'retention' : 'ipc',
        title: it.label,
        pct_contract: bac > 0 ? Math.round((it.gross || it.net) / bac * 1000) / 10 : 0,
        plan_date: it.to !== undefined ? m.ds(it.to) : m.ds(it.due),
        claim_date: it.claim !== undefined ? m.ds(it.claim) : '',
        due_date: m.ds(it.due),
        amount_net: Math.round(it.gross || it.net || 0),
        vat_pct: vat,
        amount_gross: Math.round((it.gross || it.net || 0) * (1 + vat / 100)),
        deduct_adv: Math.round(it.am || 0),
        deduct_ret: Math.round(it.ret || 0),
        net_receivable: Math.round((it.net || 0) * (1 + vat / 100)),
        received_amount: +(it.a && it.a.recv) || 0,
        received_date: (it.a && it.a.date) || '',
        status: 'planned'
      }));
    } else {
      // Standard Fit-out / Construction Milestone Template (20 / 25 / 25 / 20 / 10)
      const s = m.C.start, f = m.C.finish, span = Math.max(30, f - s);
      const tpl = [
        ['TU-01', 'advance',   'Tạm ứng hợp đồng (sau ký HĐ & bảo lãnh)', 20, s, s + 10],
        ['DOT-01','milestone', 'Đợt 1 — Hoàn thành công tác hoàn thiện phần thô / khung trần vách', 25, Math.round(s + span * 0.35), Math.round(s + span * 0.35) + 14],
        ['DOT-02','milestone', 'Đợt 2 — Tập kết vật tư hoàn thiện & giao hàng đồ gỗ xưởng về CT', 25, Math.round(s + span * 0.65), Math.round(s + span * 0.65) + 14],
        ['DOT-03','milestone', 'Đợt 3 — Hoàn thành lắp đặt & nghiệm thu bàn giao (TOC)', 20, f, f + 14],
        ['QT-01', 'retention', 'Đợt cuối — Quyết toán & hoàn giữ lại bảo hành', 10, f + 45, f + 60]
      ];
      items = tpl.map(([code, kind, title, pct, pd, dd]) => {
        const net = Math.round(bac * pct / 100);
        const gross = Math.round(net * (1 + vat / 100));
        return {
          code, kind, title, pct_contract: pct,
          plan_date: m.ds(pd), due_date: m.ds(dd),
          amount_net: net, vat_pct: vat, amount_gross: gross,
          net_receivable: gross, status: 'planned'
        };
      });
    }
    await S().bulkSaveItems('billing', items);
    m.toast(`Đã sinh ${items.length} đợt thu tiền (${mode === 'fidic' ? 'FIDIC' : 'Mốc tiến độ'})`);
    renderBillPro();
  }

  /* ---------- Modal: VO / PMI ---------- */
  function openVOModal(existing) {
    const m = M();
    const v = existing || {
      vo_no: 'VO-' + String(getVOs().length + 1).padStart(3, '0'),
      submit_date: m.ds(m.C.R),
      status: 'submitted'
    };
    const body = `<div class="pro-form">
      <div><label>Số VO / PMI *</label><input id="voNo" value="${m.esc(v.vo_no || '')}"></div>
      <div><label>Trạng thái</label><select id="voSt">${Object.entries(VO_STATUS).map(([k, [l]]) => `<option value="${k}" ${v.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="full"><label>Nội dung phát sinh *</label><input id="voTitle" value="${m.esc(v.title || '')}" placeholder="VD: Bổ sung vách ốp gỗ khu sảnh lễ tân theo SI-014"></div>
      <div><label>Căn cứ (SI / RFI / CV CĐT)</label><input id="voBasis" value="${m.esc(v.basis || '')}"></div>
      <div><label>Gắn công việc WBS</label><select id="voTask">${taskOptions(v.task_id)}</select></div>
      <div class="f3">
        <div><label>Giá trị trình (đ)</label><input id="voSub" type="number" value="${v.submitted_value || 0}"></div>
        <div><label>Giá trị được duyệt (đ)</label><input id="voApp" type="number" value="${v.approved_value || 0}"></div>
        <div><label>Chi phí thực hiện dự kiến (đ)</label><input id="voCost" type="number" value="${v.cost_impact || 0}"></div>
      </div>
      <div class="f3">
        <div><label>Ngày trình</label><input id="voSubD" type="date" value="${m.esc(v.submit_date || '')}"></div>
        <div><label>Ngày duyệt / ký PLHĐ</label><input id="voAppD" type="date" value="${m.esc(v.approve_date || '')}"></div>
        <div><label>Ảnh hưởng tiến độ (ngày)</label><input id="voDays" type="number" value="${v.time_impact_days || 0}"></div>
      </div>
      <div class="full"><label>Ghi chú</label><textarea id="voNote">${m.esc(v.note || '')}</textarea></div>
    </div>`;

    const dlg = m.modal(existing ? 'Sửa Phát sinh · ' + v.vo_no : 'Thêm Phát sinh (VO / PMI)', body, [
      { label: 'Hủy', fn: x => x.remove() },
      {
        label: 'Lưu VO', pri: true,
        fn: async x => {
          const title = x.querySelector('#voTitle').value.trim();
          const vo_no = x.querySelector('#voNo').value.trim();
          if (!title || !vo_no) return m.toast('Nhập Số VO và Nội dung phát sinh');
          await S().saveItem('variations', {
            id: existing ? existing.id : undefined,
            vo_no, title,
            basis: x.querySelector('#voBasis').value.trim(),
            task_id: x.querySelector('#voTask').value,
            submitted_value: Number(x.querySelector('#voSub').value) || 0,
            approved_value: Number(x.querySelector('#voApp').value) || 0,
            cost_impact: Number(x.querySelector('#voCost').value) || 0,
            time_impact_days: Math.round(Number(x.querySelector('#voDays').value) || 0),
            submit_date: x.querySelector('#voSubD').value,
            approve_date: x.querySelector('#voAppD').value,
            status: x.querySelector('#voSt').value,
            note: x.querySelector('#voNote').value.trim()
          });
          x.remove();
          m.toast('Đã lưu Phát sinh ' + vo_no);
          renderBillPro();
        }
      }
    ]);
    dlg.querySelector('.mbox').classList.add('wide');
  }

  async function exportBillingExcel() {
    const m = M();
    await m.lib('xlsx');
    const wb = window.XLSX.utils.book_new();
    const ws1 = window.XLSX.utils.json_to_sheet(getBills().map((b, i) => ({
      'STT': i + 1, 'Mã đợt': b.code, 'Loại': KINDS[b.kind] || b.kind, 'Nội dung': b.title,
      '% HĐ': b.pct_contract, 'Ngày KH': b.plan_date, 'Hạn TT': b.due_date, 'Số HĐ VAT': b.invoice_no,
      'Trước VAT': +b.amount_net || 0, 'VAT %': +b.vat_pct || 0, 'Phải thu (Net)': +b.net_receivable || 0,
      'Đã thu': +b.received_amount || 0, 'Còn phải thu': Math.max(0, (+b.net_receivable || 0) - (+b.received_amount || 0)),
      'Trạng thái': (BSTATUS[effectiveStatus(b)] || [b.status])[0]
    })));
    window.XLSX.utils.book_append_sheet(wb, ws1, 'Thu_Tien_AR');
    const ws2 = window.XLSX.utils.json_to_sheet(getVOs().map((v, i) => ({
      'STT': i + 1, 'Số VO': v.vo_no, 'Nội dung': v.title, 'Căn cứ': v.basis,
      'GT Trình': +v.submitted_value || 0, 'GT Duyệt': +v.approved_value || 0,
      'Ảnh hưởng ngày': +v.time_impact_days || 0, 'Trạng thái': (VO_STATUS[v.status] || [v.status])[0]
    })));
    window.XLSX.utils.book_append_sheet(wb, ws2, 'Phat_Sinh_VO');
    const out = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    m.saveFile(`ThuTien_VO_${m.P.name.slice(0, 30)}_${m.ds(m.C.R)}.xlsx`, new Blob([out]));
  }

  /* ---------- Main Render ---------- */
  function renderBillPro() {
    const m = M();
    const el = document.getElementById('v-billpro');
    if (!el || !m || !m.C) return;

    const bills = getBills();
    const vos = getVOs();
    const R = m.C.R;

    const totRecvPlan = bills.reduce((a, b) => a + (+b.net_receivable || 0), 0);
    const totReceived = bills.reduce((a, b) => a + (+b.received_amount || 0), 0);
    const totRemain = Math.max(0, totRecvPlan - totReceived);
    const overdueItems = bills.filter(b => effectiveStatus(b) === 'overdue');
    const totOverdue = overdueItems.reduce((a, b) => a + Math.max(0, (+b.net_receivable || 0) - (+b.received_amount || 0)), 0);
    const voApproved = vos.filter(v => v.status === 'approved').reduce((a, v) => a + (+v.approved_value || 0), 0);
    const voPending = vos.filter(v => ['submitted', 'negotiating'].includes(v.status)).reduce((a, v) => a + (+v.submitted_value || 0), 0);

    let bodyHTML = '';
    if (state.sub === 'ar') {
      const q = state.q.trim().toLowerCase();
      const filtered = bills.filter(b => {
        const st = effectiveStatus(b);
        if (state.st !== 'all' && st !== state.st) return false;
        if (q && !`${b.code} ${b.title} ${b.invoice_no} ${b.note}`.toLowerCase().includes(q)) return false;
        return true;
      });

      bodyHTML = `<div class="pro-card">
        <div class="pro-bar">
          <input type="search" id="arSearch" value="${m.esc(state.q)}" placeholder="Tìm mã đợt, nội dung, số hóa đơn…">
          <select id="arFiltSt"><option value="all">Mọi trạng thái</option>${Object.entries(BSTATUS).map(([k, [l]]) => `<option value="${k}" ${state.st === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <span style="flex:1"></span>
          <button class="btn" id="arGenMs">⚡ Sinh lịch Mốc tiến độ</button>
          <button class="btn" id="arGenFidic">↓ Lấy từ lịch FIDIC</button>
          <button class="btn pri" id="arAdd">+ Thêm đợt thu</button>
        </div>
        <div class="pro-tbl-wrap">
          <table class="pro-tbl">
            <thead><tr>
              <th>Mã</th><th>Loại &amp; Nội dung đợt thu</th><th class="c">% HĐ</th>
              <th class="c">Ngày mốc / Hạn TT</th><th>Hóa đơn VAT</th>
              <th class="r">Phải thu (Net)</th><th class="r">Đã thu</th><th class="r">Còn lại</th>
              <th class="c">Trạng thái</th><th class="c">Thao tác</th>
            </tr></thead>
            <tbody>
              ${filtered.map(b => {
                const stKey = effectiveStatus(b);
                const st = BSTATUS[stKey] || [stKey, ''];
                const rem = Math.max(0, (+b.net_receivable || 0) - (+b.received_amount || 0));
                const ganttD = taskFinishDate(b.task_id);
                const dueD = m.dn(b.due_date || b.plan_date);
                const lateD = stKey === 'overdue' && dueD !== null ? (R - dueD) : 0;
                const pCnt = (b.payments || []).length;
                return `<tr class="${stKey === 'overdue' ? 'row-late' : stKey === 'paid' ? 'row-done' : ''}">
                  <td class="mono"><b>${m.esc(b.code)}</b></td>
                  <td><span class="pbadge">${KINDS[b.kind] || b.kind}</span> <b>${m.esc(b.title)}</b>${ganttD ? `<br><small class="muted">Mốc Gantt hiện tại: ${ganttD}</small>` : ''}</td>
                  <td class="c mono">${b.pct_contract ? m.nf(b.pct_contract, 1) + '%' : '—'}</td>
                  <td class="c mono">${m.esc(b.plan_date || '—')}<br><small style="color:${lateD ? '#C8323C' : 'var(--muted)'}">Hạn ${m.esc(b.due_date || '—')}</small></td>
                  <td class="mono">${b.invoice_no ? `<b>${m.esc(b.invoice_no)}</b><br><small class="muted">${m.esc(b.invoice_date || '')}</small>` : '<span class="muted">Chưa xuất</span>'}</td>
                  <td class="num"><b>${m.money(b.net_receivable)}</b></td>
                  <td class="num" style="color:#2C8A55">${m.money(b.received_amount)}${pCnt > 1 ? `<br><small class="muted">${pCnt} lần CK</small>` : ''}</td>
                  <td class="num" style="color:${rem > 0 ? '#C8323C' : 'inherit'}"><b>${m.money(rem)}</b></td>
                  <td class="c"><span class="pbadge ${st[1]}">${st[0]}${lateD ? ' ' + lateD + 'd' : ''}</span></td>
                  <td class="c"><div class="act-btns">
                    ${rem > 1 ? `<button data-ar-pay="${b.id}" style="color:#1E6E42;font-weight:600">+ Thu tiền</button>` : ''}
                    <button data-ar-ed="${b.id}">Sửa</button>
                    <button class="del" data-ar-del="${b.id}">✕</button>
                  </div></td>
                </tr>`;
              }).join('') || '<tr><td colspan="10" class="muted c" style="padding:18px">Chưa có đợt thu tiền — bấm <b>⚡ Sinh lịch Mốc tiến độ</b>, <b>↓ Lấy từ lịch FIDIC</b> hoặc <b>+ Thêm đợt thu</b></td></tr>'}
            </tbody>
            ${filtered.length ? `<tfoot><tr><td colspan="5">TỔNG (${filtered.length} đợt)</td><td class="num">${m.money(totRecvPlan)}</td><td class="num">${m.money(totReceived)}</td><td class="num">${m.money(totRemain)}</td><td colspan="2"></td></tr></tfoot>` : ''}
          </table>
        </div>
      </div>`;
    } else if (state.sub === 'vo') {
      bodyHTML = `<div class="pro-card">
        <div class="pro-bar">
          <span style="font-weight:600">Sổ theo dõi Phát sinh (VO / PMI) — Giá trị duyệt tự động cộng vào Doanh thu P&amp;L</span>
          <span style="flex:1"></span>
          <button class="btn pri" id="voAdd">+ Thêm Phát sinh (VO)</button>
        </div>
        <div class="pro-tbl-wrap">
          <table class="pro-tbl">
            <thead><tr>
              <th>Số VO</th><th>Nội dung &amp; Căn cứ</th><th class="c">Ngày trình / Duyệt</th>
              <th class="r">GT Trình</th><th class="r">GT Duyệt</th><th class="r">CP Thực hiện</th><th class="c">Tiến độ (d)</th><th class="c">Trạng thái</th><th class="c">Thao tác</th>
            </tr></thead>
            <tbody>
              ${vos.map(v => {
                const st = VO_STATUS[v.status] || [v.status, ''];
                return `<tr>
                  <td class="mono"><b>${m.esc(v.vo_no)}</b></td>
                  <td><b>${m.esc(v.title)}</b>${v.basis ? `<br><small class="muted">Căn cứ: ${m.esc(v.basis)}</small>` : ''}</td>
                  <td class="c mono">${m.esc(v.submit_date || '—')}${v.approve_date ? `<br><small style="color:#2C8A55">Duyệt ${m.esc(v.approve_date)}</small>` : ''}</td>
                  <td class="num">${m.money(v.submitted_value)}</td>
                  <td class="num" style="color:#2C8A55"><b>${m.money(v.approved_value)}</b></td>
                  <td class="num">${m.money(v.cost_impact)}</td>
                  <td class="c mono">${v.time_impact_days ? (v.time_impact_days > 0 ? '+' : '') + v.time_impact_days + 'd' : '—'}</td>
                  <td class="c"><span class="pbadge ${st[1]}">${st[0]}</span></td>
                  <td class="c"><div class="act-btns">
                    ${v.status === 'approved' ? `<button data-vo-bill="${v.id}" title="Tạo đợt thu tiền từ VO đã duyệt">→ Tạo đợt thu</button>` : ''}
                    <button data-vo-ed="${v.id}">Sửa</button>
                    <button class="del" data-vo-del="${v.id}">✕</button>
                  </div></td>
                </tr>`;
              }).join('') || '<tr><td colspan="9" class="muted c" style="padding:18px">Chưa có phát sinh (VO/PMI) nào</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;
    } else {
      // AR Aging Report
      const buckets = { cur: 0, d30: 0, d60: 0, d90: 0, d90p: 0 };
      const openBills = bills.map(b => {
        const rem = Math.max(0, (+b.net_receivable || 0) - (+b.received_amount || 0));
        const due = m.dn(b.due_date || b.plan_date);
        const days = due !== null ? (R - due) : -999;
        return { b, rem, days };
      }).filter(x => x.rem > 1);

      openBills.forEach(({ rem, days }) => {
        if (days <= 0) buckets.cur += rem;
        else if (days <= 30) buckets.d30 += rem;
        else if (days <= 60) buckets.d60 += rem;
        else if (days <= 90) buckets.d90 += rem;
        else buckets.d90p += rem;
      });

      bodyHTML = `<div class="pro-card">
        <div class="pro-card-h"><h3>Phân tích Tuổi nợ Phải thu (AR Aging — tính tại ngày báo cáo ${m.fmt(R)})</h3></div>
        <div class="aging-bar" style="margin-bottom:14px">
          <div class="aging-box"><small>Quá hạn 1–30 ngày</small><b style="color:#C98320">${m.moneyS(buckets.d30)}</b></div>
          <div class="aging-box"><small>Quá hạn 31–60 ngày</small><b style="color:#C8323C">${m.moneyS(buckets.d60)}</b></div>
          <div class="aging-box"><small>Quá hạn 61–90 ngày</small><b style="color:#A61F28">${m.moneyS(buckets.d90)}</b></div>
          <div class="aging-box"><small>Quá hạn &gt;90 ngày</small><b style="color:#7A1118">${m.moneyS(buckets.d90p)}</b></div>
        </div>
        <div class="pro-tbl-wrap">
          <table class="pro-tbl">
            <thead><tr><th>Mã đợt</th><th>Nội dung</th><th class="c">Hạn TT</th><th class="c">Số ngày quá hạn</th><th class="r">Còn phải thu</th><th class="c">Hành động</th></tr></thead>
            <tbody>
              ${openBills.sort((a, b) => b.days - a.days).map(({ b, rem, days }) => `<tr class="${days > 0 ? 'row-late' : ''}">
                <td class="mono"><b>${m.esc(b.code)}</b></td>
                <td>${m.esc(b.title)}</td>
                <td class="c mono">${m.esc(b.due_date || b.plan_date || '—')}</td>
                <td class="c">${days > 0 ? `<span class="pbadge bad">Quá hạn ${days} ngày</span>` : `<span class="pbadge ok">Còn ${-days} ngày</span>`}</td>
                <td class="num"><b>${m.money(rem)}</b></td>
                <td class="c"><button class="btn" data-ar-pay="${b.id}">+ Ghi nhận thu</button></td>
              </tr>`).join('') || '<tr><td colspan="6" class="muted c" style="padding:18px">Không có công nợ phải thu tồn đọng</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;
    }

    el.innerHTML = `<div class="pro-wrap">
      <div class="pro-head">
        <div>
          <div class="eyebrow">Quản lý Tài chính · Thu tiền &amp; Công nợ Phải thu (AR)</div>
          <h2>Thu tiền, Hóa đơn VAT &amp; Phát sinh (VO) — ${m.esc(m.P.name)}</h2>
          <div class="sub">Hỗ trợ thanh toán theo Mốc tiến độ lẫn chu kỳ FIDIC · Ghi nhận thu nhiều lần · Quản lý Phát sinh VO/PMI độc lập</div>
        </div>
        <div class="pro-actions">
          <div class="pro-tabs">
            <button data-bsub="ar" aria-pressed="${state.sub === 'ar'}">Đợt thu &amp; Hóa đơn <span class="cnt">${bills.length}</span></button>
            <button data-bsub="vo" aria-pressed="${state.sub === 'vo'}">Phát sinh (VO/PMI) <span class="cnt">${vos.length}</span></button>
            <button data-bsub="aging" aria-pressed="${state.sub === 'aging'}">Tuổi nợ phải thu</button>
          </div>
          <button class="btn" id="arExp">Xuất Excel</button>
          <button class="btn pri" id="arAddTop">+ Đợt thu</button>
        </div>
      </div>
      <div class="pro-kpis">
        <div class="pro-kpi info"><small>Tổng phải thu theo lịch</small><b>${m.moneyS(totRecvPlan)}</b><span>${bills.length} đợt thanh toán</span></div>
        <div class="pro-kpi ok"><small>Đã thực thu về TK</small><b>${m.moneyS(totReceived)}</b><span>${totRecvPlan > 0 ? m.nf(totReceived / totRecvPlan * 100, 1) + '% kế hoạch' : '—'}</span></div>
        <div class="pro-kpi warn"><small>Còn phải thu (AR)</small><b>${m.moneyS(totRemain)}</b><span>Gồm chưa đến hạn &amp; quá hạn</span></div>
        <div class="pro-kpi ${totOverdue > 0 ? 'bad' : 'ok'}"><small>Quá hạn chưa thu</small><b>${m.moneyS(totOverdue)}</b><span>${overdueItems.length} đợt quá hạn</span></div>
        <div class="pro-kpi"><small>Phát sinh (VO) đã duyệt</small><b>${m.moneyS(voApproved)}</b><span>Đang chờ duyệt: ${m.moneyS(voPending)}</span></div>
      </div>
      ${bodyHTML}
    </div>`;

    el.querySelectorAll('[data-bsub]').forEach(b => b.onclick = () => { state.sub = b.dataset.bsub; renderBillPro(); });
    el.querySelector('#arAddTop').onclick = () => openBillModal(null);
    el.querySelector('#arExp').onclick = exportBillingExcel;

    const addB = el.querySelector('#arAdd'); if (addB) addB.onclick = () => openBillModal(null);
    const gm = el.querySelector('#arGenMs'); if (gm) gm.onclick = () => generateMilestones('milestone');
    const gf = el.querySelector('#arGenFidic'); if (gf) gf.onclick = () => generateMilestones('fidic');
    const sr = el.querySelector('#arSearch'); if (sr) sr.oninput = e => { state.q = e.target.value; renderBillPro(); };
    const fs = el.querySelector('#arFiltSt'); if (fs) fs.onchange = e => { state.st = e.target.value; renderBillPro(); };
    const voAdd = el.querySelector('#voAdd'); if (voAdd) voAdd.onclick = () => openVOModal(null);

    el.querySelectorAll('[data-ar-ed]').forEach(b => b.onclick = () => {
      const it = bills.find(x => x.id === b.dataset.arEd);
      if (it) openBillModal(it);
    });
    el.querySelectorAll('[data-ar-pay]').forEach(b => b.onclick = () => {
      const it = bills.find(x => x.id === b.dataset.arPay);
      if (it) openPaymentModal(it);
    });
    el.querySelectorAll('[data-ar-del]').forEach(b => b.onclick = async () => {
      if (!confirm('Xóa đợt thu tiền này?')) return;
      await S().deleteItem('billing', b.dataset.arDel);
      renderBillPro();
    });
    el.querySelectorAll('[data-vo-ed]').forEach(b => b.onclick = () => {
      const it = vos.find(x => x.id === b.dataset.voEd);
      if (it) openVOModal(it);
    });
    el.querySelectorAll('[data-vo-del]').forEach(b => b.onclick = async () => {
      if (!confirm('Xóa phát sinh (VO) này?')) return;
      await S().deleteItem('variations', b.dataset.voDel);
      renderBillPro();
    });
    el.querySelectorAll('[data-vo-bill]').forEach(b => b.onclick = async () => {
      const v = vos.find(x => x.id === b.dataset.voBill);
      if (!v) return;
      const gross = Math.round((+v.approved_value || 0) * 1.08);
      await S().saveItem('billing', {
        code: 'AR-' + v.vo_no,
        kind: 'vo',
        title: `Thanh toán phát sinh ${v.vo_no}: ${v.title}`,
        task_id: v.task_id || '',
        plan_date: v.approve_date || m.ds(m.C.R),
        due_date: m.ds(m.C.R + 21),
        amount_net: +v.approved_value || 0,
        vat_pct: 8,
        amount_gross: gross,
        net_receivable: gross,
        status: 'planned'
      });
      m.toast('Đã tạo đợt thu tiền từ ' + v.vo_no);
      state.sub = 'ar';
      renderBillPro();
    });
  }

  window.__cpmViews = window.__cpmViews || {};
  window.__cpmViews.billpro = renderBillPro;
  window.BillingPro = { openBillModal, openVOModal };
})();
