/* =========================================================================
   SUBMITTALS-PRO.JS — Sổ Shopdrawing (Rev/Code A-D), Sổ Mẫu vật liệu chi tiết
   & Cổng Sẵn sàng Thi công (Readiness Gate [S·M·P·X]) trên bảng WBS/Gantt
   ========================================================================= */
(function () {
  'use strict';

  const CODES = {
    NOT_SUBMITTED: ['Chưa trình', ''],
    DRAFTING:      ['Đang lập / Chuẩn bị', 'info'],
    SUBMITTED:     ['Đã trình – Chờ duyệt', 'warn'],
    A:             ['Code A – Duyệt', 'codeA'],
    B:             ['Code B – Duyệt có ghi chú', 'codeB'],
    C:             ['Code C – Sửa & trình lại', 'codeC'],
    D:             ['Code D – Từ chối', 'codeD']
  };

  const DISCIPLINES = [
    'Trần & Vách thạch cao', 'Sơn bả & Sơn hiệu ứng', 'Ốp lát Gạch & Đá',
    'Sàn gỗ & Len chân tường', 'Đồ gỗ liền tường (Built-in)', 'Cửa gỗ & Phụ kiện',
    'Kính, Gương & Kim loại', 'Đồ rời (FF&E)', 'Rèm, Thảm & Giấy dán tường',
    'Đèn & Thiết bị', 'MEP / PCCC', 'Khác'
  ];

  const LOCATIONS = ['Phòng mẫu công trường', 'Văn phòng CĐT / TVGS', 'Xưởng sản xuất', 'Văn phòng công ty', 'Chưa lưu mẫu'];

  const state = { sub: 'shop', q: '', disc: 'all', code: 'all' };

  const M = () => window.__cpm;
  const S = () => window.ServerSync;
  const getAll = () => (S() && S().bundle && S().bundle.submittals) || [];
  const getByKind = k => getAll().filter(x => x.kind === k);
  const getProc = () => (S() && S().bundle && S().bundle.procurement) || [];

  const isApproved = code => code === 'A' || code === 'B';

  function taskOptions(selId) {
    const m = M();
    if (!m || !m.C) return '';
    return '<option value="">— Chung toàn dự án —</option>' +
      m.C.T.filter(t => !t._sum).map(t => `<option value="${t.id}" ${t.id === selId ? 'selected' : ''}>${m.esc(t._wbs + ' ' + t.name.slice(0, 58))} (BĐ ${m.fmtS(t._s)})</option>`).join('');
  }

  function taskInfo(taskId) {
    const m = M();
    if (!taskId || !m || !m.C) return null;
    const idx = m.C.idx[taskId];
    return idx !== undefined ? m.C.T[idx] : null;
  }

  /* ---------- Modal: Create / Edit Shopdrawing or Sample ---------- */
  function openSubModal(kind, existing, preset) {
    const m = M();
    const isShop = kind === 'shop';
    const nextCode = isShop
      ? 'SD-' + String(getByKind('shop').length + 1).padStart(3, '0')
      : 'MAT-' + String(getByKind('sample').length + 1).padStart(3, '0');

    const it = Object.assign({
      kind,
      code: nextCode,
      discipline: DISCIPLINES[4],
      area: 'Toàn dự án',
      revision: '00',
      plan_submit: m.ds(m.C.R + 5),
      plan_approve: m.ds(m.C.R + 12),
      need_date: m.ds(m.C.R + 20),
      approval_code: 'NOT_SUBMITTED',
      location: LOCATIONS[0],
      revisions: []
    }, preset || {}, existing || {});

    const revs = Array.isArray(it.revisions) ? it.revisions : [];

    const body = `<div class="pro-form">
      <div><label>${isShop ? 'Mã bản vẽ (Drawing No) *' : 'Mã vật liệu / Code (VD: WD-01, ST-02) *'}</label><input id="sbCode" value="${m.esc(it.code)}"></div>
      <div><label>Phiên bản hiện tại (Rev)</label><input id="sbRev" value="${m.esc(it.revision || '00')}" placeholder="00, 01, 02…"></div>
      <div class="full"><label>${isShop ? 'Tên bản vẽ Shopdrawing *' : 'Tên vật liệu / Mẫu đệ trình *'}</label><input id="sbTitle" value="${m.esc(it.title || '')}" placeholder="${isShop ? 'VD: Mặt bằng bố trí trần thạch cao & đèn khu F1' : 'VD: Veneer gỗ sồi tự nhiên sơn mờ 30%'}"></div>
      <div><label>Bộ môn / Hạng mục</label><select id="sbDisc">${DISCIPLINES.map(d => `<option value="${m.esc(d)}" ${it.discipline === d ? 'selected' : ''}>${d}</option>`).join('')}</select></div>
      <div><label>Khu vực áp dụng</label><input id="sbArea" value="${m.esc(it.area || '')}" placeholder="VD: Căn mẫu, F1–F3, Khu Public"></div>
      <div class="full"><label>${isShop ? 'Phạm vi / Ghi chú kỹ thuật' : 'Quy cách / Xuất xứ / Mã màu / Nhà SX'}</label><input id="sbSpec" value="${m.esc(it.spec || '')}" placeholder="${isShop ? 'Chi tiết mặt cắt, cao độ, phụ kiện…' : 'VD: An Cường MS-432, dày 18mm, chống ẩm'}"></div>
      <div><label>${isShop ? 'Kỹ sư triển khai vẽ' : 'Nhà cung cấp mẫu'}</label><input id="sbVend" value="${m.esc(it.vendor || '')}"></div>
      <div><label>${isShop ? 'Kết quả duyệt (Code A–D)' : 'Vị trí lưu mẫu vật liệu'}</label>${isShop
        ? `<select id="sbAppr">${Object.entries(CODES).map(([k, [l]]) => `<option value="${k}" ${it.approval_code === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`
        : `<select id="sbLoc">${LOCATIONS.map(l => `<option value="${m.esc(l)}" ${it.location === l ? 'selected' : ''}>${l}</option>`).join('')}</select>`}</div>
      ${!isShop ? `<div class="full"><label>Kết quả duyệt mẫu (Code A–D)</label><select id="sbAppr">${Object.entries(CODES).map(([k, [l]]) => `<option value="${k}" ${it.approval_code === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>` : ''}
      <div class="full"><label>Gắn công việc trên tiến độ Gantt (tự tính hạn cần duyệt &amp; bật cờ trên WBS)</label><select id="sbTask">${taskOptions(it.task_id)}</select></div>
      <div class="f3">
        <div><label>Ngày nộp KH</label><input id="sbPSub" type="date" value="${m.esc(it.plan_submit || '')}"></div>
        <div><label>Ngày nộp Thực tế</label><input id="sbASub" type="date" value="${m.esc(it.actual_submit || '')}"></div>
        <div><label>Hạn cần duyệt trước (Gantt)</label><input id="sbNeed" type="date" value="${m.esc(it.need_date || '')}"></div>
      </div>
      <div class="f3">
        <div><label>Ngày duyệt KH</label><input id="sbPApp" type="date" value="${m.esc(it.plan_approve || '')}"></div>
        <div><label>Ngày duyệt Thực tế</label><input id="sbAApp" type="date" value="${m.esc(it.actual_approve || '')}"></div>
        <div></div>
      </div>
      <div class="full"><label>Góp ý của TVGS / CĐT / Ghi chú</label><textarea id="sbNote">${m.esc(it.note || '')}</textarea></div>
      ${revs.length ? `<div class="full"><h4 class="cch" style="margin:6px 0">Lịch sử các phiên bản trước (${revs.length})</h4>
        <div class="pro-tbl-wrap"><table class="pro-tbl"><thead><tr><th>Rev</th><th>Ngày nộp</th><th>Ngày trả</th><th>Kết quả</th><th>Góp ý</th></tr></thead><tbody>
        ${revs.map(r => `<tr><td class="mono"><b>Rev ${m.esc(r.rev)}</b></td><td class="mono">${m.esc(r.submit || '—')}</td><td class="mono">${m.esc(r.reply || '—')}</td><td><span class="pbadge ${(CODES[r.code] || ['', ''])[1]}">${(CODES[r.code] || [r.code])[0]}</span></td><td>${m.esc(r.note || '')}</td></tr>`).join('')}
        </tbody></table></div></div>` : ''}
    </div>`;

    const dlg = m.modal(existing ? `Sửa ${isShop ? 'Shopdrawing' : 'Mẫu vật liệu'} · ${it.code}` : `Thêm ${isShop ? 'Shopdrawing' : 'Mẫu vật liệu'}`, body, [
      { label: 'Hủy', fn: x => x.remove() },
      {
        label: 'Lưu vào SQLite', pri: true,
        fn: async x => {
          const code = x.querySelector('#sbCode').value.trim();
          const title = x.querySelector('#sbTitle').value.trim();
          if (!code || !title) return m.toast('Vui lòng nhập Mã và Tên');
          await S().saveItem('submittals', {
            ...it,
            id: existing ? existing.id : undefined,
            kind,
            code,
            title,
            revision: x.querySelector('#sbRev').value.trim() || '00',
            discipline: x.querySelector('#sbDisc').value,
            area: x.querySelector('#sbArea').value.trim(),
            spec: x.querySelector('#sbSpec').value.trim(),
            vendor: x.querySelector('#sbVend').value.trim(),
            location: x.querySelector('#sbLoc') ? x.querySelector('#sbLoc').value : (it.location || ''),
            approval_code: x.querySelector('#sbAppr').value,
            task_id: x.querySelector('#sbTask').value,
            plan_submit: x.querySelector('#sbPSub').value,
            actual_submit: x.querySelector('#sbASub').value,
            need_date: x.querySelector('#sbNeed').value,
            plan_approve: x.querySelector('#sbPApp').value,
            actual_approve: x.querySelector('#sbAApp').value,
            note: x.querySelector('#sbNote').value.trim()
          });
          x.remove();
          m.toast('Đã lưu ' + code);
          m.render();
        }
      }
    ]);
    dlg.querySelector('.mbox').classList.add('wide');
    dlg.querySelector('#sbTask').addEventListener('change', e => {
      const t = taskInfo(e.target.value);
      if (t) dlg.querySelector('#sbNeed').value = m.ds(t._s - (isShop ? 14 : 25));
    });
  }

  /* ---------- Increment Revision (Rev 00 -> 01 -> 02) ---------- */
  async function bumpRevision(item) {
    const m = M();
    const curRev = item.revision || '00';
    const nextNum = (parseInt(curRev, 10) || 0) + 1;
    const nextRev = String(nextNum).padStart(2, '0');
    const history = Array.isArray(item.revisions) ? [...item.revisions] : [];
    history.push({
      rev: curRev,
      submit: item.actual_submit || item.plan_submit || '',
      reply: item.actual_approve || m.ds(m.C.R),
      code: item.approval_code || 'C',
      note: item.note || ''
    });
    await S().saveItem('submittals', {
      ...item,
      revision: nextRev,
      revisions: history,
      actual_submit: m.ds(m.C.R),
      actual_approve: '',
      approval_code: 'SUBMITTED',
      note: `Trình lại Rev ${nextRev}`
    });
    m.toast(`Đã tạo Rev ${nextRev} cho ${item.code} (lưu lịch sử Rev ${curRev})`);
    renderSubPro();
  }

  /* ---------- Auto-generate from Schedule ---------- */
  async function generateSubmittals(kind) {
    const m = M();
    const pl = m.prPlans ? m.prPlans() : null;
    if (!pl) return m.toast('Không có dữ liệu kế hoạch cung ứng từ tiến độ');
    const existing = new Set(getByKind(kind).map(x => x.title.toLowerCase()));
    let seq = getByKind(kind).length + 1;
    const toCreate = [];

    if (kind === 'shop') {
      (pl.SP.stages || []).forEach(st => {
        const title = `Shopdrawing ${st.label}`;
        if (existing.has(title.toLowerCase())) return;
        toCreate.push({
          kind: 'shop',
          code: `SD-${String(seq++).padStart(3, '0')}`,
          title,
          discipline: st.label,
          area: (st.areas || []).map(a => a[0]).slice(0, 3).join(', ') || 'Toàn dự án',
          task_id: st.needTask ? st.needTask.id : (st.tasks && st.tasks[0] ? st.tasks[0].id : ''),
          spec: st.desc || '',
          revision: '00',
          plan_submit: m.ds(st.sub),
          plan_approve: m.ds(st.a),
          need_date: m.ds(st.need),
          approval_code: st.st >= 4 ? 'A' : st.st >= 2 ? 'SUBMITTED' : 'NOT_SUBMITTED'
        });
      });
    } else {
      (pl.MP.items || []).forEach(it => {
        const title = `Mẫu vật liệu: ${it.c.short}`;
        if (existing.has(title.toLowerCase())) return;
        toCreate.push({
          kind: 'sample',
          code: `MAT-${String(seq++).padStart(3, '0')}`,
          title,
          discipline: it.c.short,
          area: it.area || 'Toàn dự án',
          task_id: it.tasks && it.tasks[0] ? it.tasks[0].id : '',
          spec: (it.mats || []).join(', '),
          revision: '00',
          plan_submit: m.ds(it.sub),
          plan_approve: m.ds(it.a),
          need_date: m.ds(it.need),
          approval_code: it.st >= 4 ? 'A' : it.st >= 2 ? 'SUBMITTED' : 'NOT_SUBMITTED',
          location: LOCATIONS[0]
        });
      });
    }
    if (!toCreate.length) return m.toast('Tất cả hạng mục từ tiến độ đã tồn tại trong sổ');
    await S().bulkSaveItems('submittals', toCreate);
    m.toast(`Đã sinh tự động ${toCreate.length} ${kind === 'shop' ? 'bản vẽ Shopdrawing' : 'mã Mẫu vật liệu'}`);
    renderSubPro();
  }

  /* ---------- Import / Export Excel (supports Material Code / Shop Lists) ---------- */
  async function importSubExcel(kind) {
    const m = M();
    const f = await m.pickFile('.xlsx,.xlsm,.xls,.csv');
    if (!f) return;
    await m.lib('xlsx');
    const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = window.XLSX.utils.sheet_to_json(ws, { defval: '' });
    if (!rows.length) return m.toast('File Excel trống');

    const pick = (r, keys) => {
      for (const k of Object.keys(r)) {
        const nk = k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (keys.some(re => re.test(nk))) return String(r[k] ?? '').trim();
      }
      return '';
    };
    const parseCode = s => {
      const u = String(s || '').toUpperCase();
      if (/^A\b|DUYET$|APPROVED/.test(u) && !/NOTE|GHI CHU|CHUA/.test(u)) return 'A';
      if (/^B\b|GHI CHU|NOTED/.test(u)) return 'B';
      if (/^C\b|SUA|TRINH LAI|REVISE/.test(u)) return 'C';
      if (/^D\b|TU CHOI|REJECT/.test(u)) return 'D';
      if (/DA TRINH|CHO DUYET|SUBMIT/.test(u)) return 'SUBMITTED';
      return 'NOT_SUBMITTED';
    };

    let seq = getByKind(kind).length + 1;
    const toCreate = rows.map(r => {
      const code = pick(r, [/^ma/, /code/, /drawing/, /so bv/]) || `${kind === 'shop' ? 'SD' : 'MAT'}-${String(seq++).padStart(3, '0')}`;
      const title = pick(r, [/ten/, /noi dung/, /mo ta/, /description/, /title/, /vat lieu/]);
      if (!title) return null;
      return {
        kind,
        code,
        title,
        discipline: pick(r, [/bo mon/, /hang muc/, /discipline/, /nhom/]) || DISCIPLINES[11],
        area: pick(r, [/khu vuc/, /tang/, /area/, /vi tri ap dung/]) || 'Toàn dự án',
        spec: pick(r, [/quy cach/, /xuat xu/, /spec/, /nha sx/]),
        vendor: pick(r, [/ncc/, /nha cung cap/, /nguoi ve/, /vendor/]),
        revision: pick(r, [/^rev/, /phien ban/]) || '00',
        approval_code: parseCode(pick(r, [/ket qua/, /tinh trang/, /trang thai/, /status/, /code duyet/])),
        note: pick(r, [/ghi chu/, /gop y/, /note/, /remark/])
      };
    }).filter(Boolean);

    if (!toCreate.length) return m.toast('Không tìm thấy cột Tên / Mô tả trong sheet đầu tiên');
    await S().bulkSaveItems('submittals', toCreate);
    m.toast(`Đã nhập ${toCreate.length} dòng từ ${f.name}`);
    renderSubPro();
  }

  async function exportSubExcel() {
    const m = M();
    await m.lib('xlsx');
    const wb = window.XLSX.utils.book_new();
    const mapR = arr => arr.map((x, i) => ({
      'STT': i + 1, 'Mã': x.code, 'Tên / Nội dung': x.title, 'Bộ môn / Hạng mục': x.discipline,
      'Khu vực': x.area, 'Quy cách / Xuất xứ': x.spec, 'Người vẽ / NCC': x.vendor, 'Lưu mẫu': x.location,
      'Rev': x.revision, 'Nộp KH': x.plan_submit, 'Nộp TT': x.actual_submit,
      'Duyệt KH': x.plan_approve, 'Duyệt TT': x.actual_approve, 'Hạn cần (Gantt)': x.need_date,
      'Kết quả duyệt': (CODES[x.approval_code] || [x.approval_code])[0], 'Ghi chú': x.note
    }));
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(mapR(getByKind('shop'))), 'Shopdrawing');
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(mapR(getByKind('sample'))), 'Mau_Vat_Lieu');
    const out = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    m.saveFile(`Shopdrawing_Mau_${m.P.name.slice(0, 28)}_${m.ds(m.C.R)}.xlsx`, new Blob([out]));
  }

  /* =====================================================================
     READINESS GATE ON WBS TABLE & GANTT: [S · M · P · X] per Task
     ===================================================================== */
  function taskGateStatus(t) {
    const m = M();
    const R = m.C.R;
    const subs = getAll().filter(x => x.task_id === t.id);
    const procs = getProc().filter(x => x.task_id === t.id);
    const shops = subs.filter(x => x.kind === 'shop');
    const samps = subs.filter(x => x.kind === 'sample');
    const pos = procs.filter(x => x.kind === 'po' || x.kind === 'pr');
    const wos = procs.filter(x => x.kind === 'wo');

    const evalSub = arr => {
      if (!arr.length) return 'na';
      if (arr.every(x => isApproved(x.approval_code))) return 'ok';
      if (arr.some(x => x.approval_code === 'C' || x.approval_code === 'D' || (x.need_date && m.dn(x.need_date) < R))) return 'bad';
      if (t._s <= R + 7) return 'bad';
      return 'warn';
    };
    const evalPO = arr => {
      if (!arr.length) return 'na';
      const activePO = arr.filter(x => x.kind === 'po');
      if (activePO.length && activePO.every(x => x.status === 'delivered')) return 'ok';
      if (arr.some(x => x.eta_date && m.dn(x.eta_date) > t._s)) return 'bad';
      if (t._s <= R + 5) return 'bad';
      return 'warn';
    };
    const evalWO = arr => {
      if (!arr.length) return 'na';
      if (arr.every(x => x.status === 'shipped')) return 'ok';
      if (arr.some(x => x.eta_date && m.dn(x.eta_date) > t._s)) return 'bad';
      if (t._s <= R + 5) return 'bad';
      return 'warn';
    };

    return {
      s: evalSub(shops), m: evalSub(samps), p: evalPO(pos), x: evalWO(wos),
      shops, samps, pos, wos
    };
  }

  function openGatePopup(taskId) {
    const m = M();
    const t = taskInfo(taskId);
    if (!t) return;
    const g = taskGateStatus(t);
    const sec = (title, items, renderItem, addBtnId, addLbl) => `
      <div style="margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
          <b>${title} (${items.length})</b>
          <button class="btn" id="${addBtnId}" style="padding:3px 8px;font-size:11.5px">${addLbl}</button>
        </div>
        ${items.length ? `<ul style="margin:0;padding-left:18px;font-size:12.5px">${items.map(renderItem).join('')}</ul>` : '<small class="muted">Chưa gắn hồ sơ nào cho công việc này</small>'}
      </div>`;

    const body = `<p class="help"><b>${m.esc(t._wbs)} · ${m.esc(t.name)}</b><br>Bắt đầu thi công trên Gantt: <b class="mono">${m.fmt(t._s)}</b> → Kết thúc: <b class="mono">${m.fmt(t._f)}</b></p>
      ${sec('1. Shopdrawing', g.shops, x => `<li><code>${m.esc(x.code)}</code> Rev ${m.esc(x.revision)} — ${m.esc(x.title)} · <span class="pbadge ${(CODES[x.approval_code] || ['', ''])[1]}">${(CODES[x.approval_code] || [x.approval_code])[0]}</span></li>`, 'gtAddShop', '+ Gắn Shop')}
      ${sec('2. Mẫu vật liệu', g.samps, x => `<li><code>${m.esc(x.code)}</code> Rev ${m.esc(x.revision)} — ${m.esc(x.title)} · <span class="pbadge ${(CODES[x.approval_code] || ['', ''])[1]}">${(CODES[x.approval_code] || [x.approval_code])[0]}</span></li>`, 'gtAddSamp', '+ Gắn Mẫu')}
      ${sec('3. Đặt hàng (PR) & Mua hàng (PO)', g.pos, x => `<li><code>${m.esc(x.order_no)}</code> — ${m.esc(x.item_name)} (Giao ${x.qty_delivered}/${x.qty_ordered}, ETA ${m.esc(x.eta_date || '—')})</li>`, 'gtAddPO', '+ Lập PO')}
      ${sec('4. Sản xuất xưởng (WO)', g.wos, x => `<li><code>${m.esc(x.order_no)}</code> — ${m.esc(x.item_name)} (${window.ProcurementPro ? window.ProcurementPro.woProgress(x) : 0}%, ETA ${m.esc(x.eta_date || '—')})</li>`, 'gtAddWO', '+ Phát lệnh SX')}`;

    const dlg = m.modal('Cổng Sẵn sàng Thi công (Readiness Gate)', body, [{ label: 'Đóng', fn: x => x.remove() }]);
    dlg.querySelector('.mbox').classList.add('wide');
    const pre = { task_id: t.id, title: t.name, item_name: t.name, need_date: m.ds(t._s - 3) };
    dlg.querySelector('#gtAddShop').onclick = () => { dlg.remove(); openSubModal('shop', null, { ...pre, need_date: m.ds(t._s - 14) }); };
    dlg.querySelector('#gtAddSamp').onclick = () => { dlg.remove(); openSubModal('sample', null, { ...pre, need_date: m.ds(t._s - 25) }); };
    dlg.querySelector('#gtAddPO').onclick = () => { dlg.remove(); window.ProcurementPro && window.ProcurementPro.openOrderModal('po', null, pre); };
    dlg.querySelector('#gtAddWO').onclick = () => { dlg.remove(); window.ProcurementPro && window.ProcurementPro.openOrderModal('wo', null, pre); };
  }

  function registerGateColumn() {
    const m = M();
    if (!m || !m.COLDEFS) return;
    m.COLDEFS.gate = { l: 'Sẵn sàng (S·M·P·X)', w: 96, c: 1 };
    if (Array.isArray(m.COLS_DEFAULT) && !m.COLS_DEFAULT.includes('gate')) {
      m.COLS_DEFAULT.push('gate');
    }
    if (typeof window.costCell === 'function') {
      const prev = window.costCell;
      window.costCell = function (t, k) {
        if (k === 'gate') {
          if (t._sum) return '<td class="c"><span class="muted">—</span></td>';
          const g = taskGateStatus(t);
          return `<td class="c"><span class="gate-cell" data-gate-task="${t.id}" title="Cổng sẵn sàng: S=Shopdrawing · M=Mẫu · P=Đặt/Mua hàng · X=Sản xuất (bấm để xem / gắn hồ sơ)">
            <i class="gdot ${g.s}">S</i><i class="gdot ${g.m}">M</i><i class="gdot ${g.p}">P</i><i class="gdot ${g.x}">X</i>
          </span></td>`;
        }
        return prev(t, k);
      };
    }
    document.addEventListener('click', e => {
      const gc = e.target.closest('[data-gate-task]');
      if (gc) { e.stopPropagation(); openGatePopup(gc.dataset.gateTask); }
    });
  }

  /* ---------- Main View Render (v-subpro) ---------- */
  function renderSubPro() {
    const m = M();
    const el = document.getElementById('v-subpro');
    if (!el || !m || !m.C) return;

    const shops = getByKind('shop'), samps = getByKind('sample');
    const list = state.sub === 'shop' ? shops : samps;
    const isShop = state.sub === 'shop';
    const q = state.q.trim().toLowerCase();
    const filtered = list.filter(x => {
      if (state.disc !== 'all' && x.discipline !== state.disc) return false;
      if (state.code !== 'all' && x.approval_code !== state.code) return false;
      if (q && !`${x.code} ${x.title} ${x.area} ${x.spec} ${x.vendor} ${x.note}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const apprCnt = list.filter(x => isApproved(x.approval_code)).length;
    const revCnt = list.filter(x => x.approval_code === 'C' || x.approval_code === 'D').length;
    const lateCnt = list.filter(x => !isApproved(x.approval_code) && x.need_date && m.dn(x.need_date) < m.C.R).length;
    const waitCnt = list.filter(x => x.approval_code === 'SUBMITTED').length;

    el.innerHTML = `<div class="pro-wrap">
      <div class="pro-head">
        <div>
          <div class="eyebrow">Quản lý Trình duyệt Kỹ thuật · Submittal Registers</div>
          <h2>Sổ Shopdrawing &amp; Sổ Mẫu vật liệu — ${m.esc(m.P.name)}</h2>
          <div class="sub">Quản lý chi tiết từng mã bản vẽ &amp; mã vật liệu · Lịch sử phiên bản Rev 00→01→02 · Mã duyệt chuẩn A/B/C/D · Tự động bật Cổng Sẵn sàng trên Gantt</div>
        </div>
        <div class="pro-actions">
          <div class="pro-tabs">
            <button data-ssub="shop" aria-pressed="${isShop}">Sổ Shopdrawing <span class="cnt">${shops.length}</span></button>
            <button data-ssub="sample" aria-pressed="${!isShop}">Sổ Mẫu vật liệu <span class="cnt">${samps.length}</span></button>
          </div>
          <button class="btn" id="sbImp">↑ Nhập Excel</button>
          <button class="btn" id="sbExp">↓ Xuất Excel</button>
          <button class="btn pri" id="sbAddTop">+ Thêm ${isShop ? 'Shopdrawing' : 'Mẫu'}</button>
        </div>
      </div>
      <div class="pro-kpis">
        <div class="pro-kpi info"><small>Tổng ${isShop ? 'bản vẽ Shop' : 'mã Mẫu vật liệu'}</small><b>${list.length}</b><span>${isShop ? 'Sổ Shopdrawing' : 'Sổ Mẫu vật liệu'}</span></div>
        <div class="pro-kpi ok"><small>Đã duyệt (Code A / B)</small><b>${apprCnt}</b><span>${list.length ? Math.round(apprCnt / list.length * 100) + '% hoàn tất' : '—'}</span></div>
        <div class="pro-kpi warn"><small>Đã trình – Chờ duyệt</small><b>${waitCnt}</b><span>Cần bám sát TVGS/CĐT</span></div>
        <div class="pro-kpi ${revCnt > 0 ? 'bad' : ''}"><small>Phải sửa trình lại (C / D)</small><b>${revCnt}</b><span>Bấm +Rev để nộp lại</span></div>
        <div class="pro-kpi ${lateCnt > 0 ? 'bad' : 'ok'}"><small>Quá hạn cần duyệt (Gantt)</small><b>${lateCnt}</b><span>Ảnh hưởng SX / Thi công</span></div>
      </div>
      <div class="pro-card">
        <div class="pro-bar">
          <input type="search" id="sbSearch" value="${m.esc(state.q)}" placeholder="Tìm mã ${isShop ? 'SD' : 'vật liệu'}, tên, khu vực, quy cách…">
          <select id="sbFiltDisc"><option value="all">Mọi bộ môn / hạng mục</option>${DISCIPLINES.map(d => `<option value="${m.esc(d)}" ${state.disc === d ? 'selected' : ''}>${d}</option>`).join('')}</select>
          <select id="sbFiltCode"><option value="all">Mọi kết quả duyệt</option>${Object.entries(CODES).map(([k, [l]]) => `<option value="${k}" ${state.code === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <span style="flex:1"></span>
          <button class="btn" id="sbGen">⚡ Sinh từ Tiến độ</button>
          <button class="btn pri" id="sbAdd">+ Thêm ${isShop ? 'bản vẽ' : 'mẫu'}</button>
        </div>
        <div class="pro-tbl-wrap">
          <table class="pro-tbl">
            <thead><tr>
              <th>Mã / Rev</th><th>${isShop ? 'Tên bản vẽ Shopdrawing' : 'Tên vật liệu &amp; Quy cách'}</th><th>Bộ môn · Khu vực</th>
              <th>${isShop ? 'Người vẽ' : 'NCC &amp; Lưu mẫu'}</th><th class="c">Nộp (KH / TT)</th><th class="c">Duyệt (KH / TT)</th>
              <th class="c">Cần trước (Gantt)</th><th class="c">Kết quả duyệt</th><th class="c">Thao tác</th>
            </tr></thead>
            <tbody>
              ${filtered.map(x => {
                const cd = CODES[x.approval_code] || [x.approval_code, ''];
                const t = taskInfo(x.task_id);
                const late = !isApproved(x.approval_code) && x.need_date && m.dn(x.need_date) < m.C.R;
                const revHist = (x.revisions || []).length;
                return `<tr class="${late || x.approval_code === 'C' || x.approval_code === 'D' ? 'row-late' : isApproved(x.approval_code) ? 'row-done' : ''}">
                  <td class="mono"><b>${m.esc(x.code)}</b><br><span class="pbadge">Rev ${m.esc(x.revision || '00')}</span>${revHist ? ` <small class="muted">(${revHist} cũ)</small>` : ''}</td>
                  <td><b>${m.esc(x.title)}</b>${x.spec ? `<br><small class="muted">${m.esc(x.spec)}</small>` : ''}${t ? `<br><small class="muted">WBS ${t._wbs}: ${m.esc(t.name.slice(0, 44))}</small>` : ''}</td>
                  <td><span class="pbadge">${m.esc(x.discipline || '—')}</span><br><small class="muted">${m.esc(x.area || '')}</small></td>
                  <td>${m.esc(x.vendor || '—')}${!isShop && x.location ? `<br><small class="muted">Lưu: ${m.esc(x.location)}</small>` : ''}</td>
                  <td class="c mono">${m.esc(x.plan_submit || '—')}<br><b style="color:#1F5546">${m.esc(x.actual_submit || '—')}</b></td>
                  <td class="c mono">${m.esc(x.plan_approve || '—')}<br><b style="color:#2C8A55">${m.esc(x.actual_approve || '—')}</b></td>
                  <td class="c mono" style="color:${late ? '#C8323C' : 'inherit'}"><b>${m.esc(x.need_date || '—')}</b></td>
                  <td class="c"><span class="pbadge ${cd[1]}">${cd[0]}</span>${x.note ? `<br><small class="muted" title="${m.esc(x.note)}">${m.esc(x.note.slice(0, 26))}${x.note.length > 26 ? '…' : ''}</small>` : ''}</td>
                  <td class="c"><div class="act-btns">
                    ${!isApproved(x.approval_code) ? `<button data-sb-rev="${x.id}" title="Lưu Rev hiện tại &amp; nâng phiên bản trình lại">+Rev</button>` : ''}
                    <button data-sb-ed="${x.id}">Sửa</button>
                    <button class="del" data-sb-del="${x.id}">✕</button>
                  </div></td>
                </tr>`;
              }).join('') || `<tr><td colspan="9" class="muted c" style="padding:18px">Chưa có dữ liệu — bấm <b>⚡ Sinh từ Tiến độ</b>, <b>↑ Nhập Excel</b> hoặc <b>+ Thêm</b></td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    </div>`;

    el.querySelectorAll('[data-ssub]').forEach(b => b.onclick = () => { state.sub = b.dataset.ssub; renderSubPro(); });
    el.querySelector('#sbAddTop').onclick = () => openSubModal(state.sub, null);
    el.querySelector('#sbAdd').onclick = () => openSubModal(state.sub, null);
    el.querySelector('#sbGen').onclick = () => generateSubmittals(state.sub);
    el.querySelector('#sbImp').onclick = () => importSubExcel(state.sub);
    el.querySelector('#sbExp').onclick = exportSubExcel;
    el.querySelector('#sbSearch').oninput = e => { state.q = e.target.value; renderSubPro(); };
    el.querySelector('#sbFiltDisc').onchange = e => { state.disc = e.target.value; renderSubPro(); };
    el.querySelector('#sbFiltCode').onchange = e => { state.code = e.target.value; renderSubPro(); };

    el.querySelectorAll('[data-sb-rev]').forEach(b => b.onclick = () => {
      const it = list.find(x => x.id === b.dataset.sbRev);
      if (it) bumpRevision(it);
    });
    el.querySelectorAll('[data-sb-ed]').forEach(b => b.onclick = () => {
      const it = list.find(x => x.id === b.dataset.sbEd);
      if (it) openSubModal(it.kind, it);
    });
    el.querySelectorAll('[data-sb-del]').forEach(b => b.onclick = async () => {
      if (!confirm('Xóa mục này khỏi SQLite?')) return;
      await S().deleteItem('submittals', b.dataset.sbDel);
      m.render();
    });
  }

  window.__cpmViews = window.__cpmViews || {};
  window.__cpmViews.subpro = renderSubPro;
  window.SubmittalsPro = { openSubModal, openGatePopup, taskGateStatus };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', registerGateColumn);
  else registerGateColumn();
})();
