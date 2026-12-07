/* Hồ sơ trình duyệt · RFI · Đặt hàng & sản xuất · Nhân lực · QS · Tổng quan các dự án · Kế hoạch tuần · Báo cáo · Quản trị */
const RSTAT = { open: ['Chờ duyệt', 'a'], answered: ['Đã trả lời', 'g'], superseded: ['Đã trình lại', ''] };
const SUBRES = { A: 'A — Duyệt', B: 'B — Duyệt có ý kiến', C: 'C — Không duyệt, trình lại' };
const resChip = (r) => (r ? `<span class="chip ${r === 'A' ? 'g' : r === 'B' ? 'a' : 'r'}">${r}</span>` : '');
const canAct = () => App.me.role !== 'viewer';

/* ---------- 1 · Hồ sơ kỹ thuật: shop drawing · mẫu vật liệu · phòng mẫu ---------- */
App.views.submittals = async (page, qs) => {
  const all = await App.api(App.P('/rfis'));
  const kinds = ['shopdrawing', 'sample', 'mockup'];
  const rows = all.filter((r) => kinds.includes(r.kind) && r.status !== 'superseded');
  const kind = qs.get('kind') || '';
  const t = todayVN();
  const baseList = rows.filter((r) => !kind || r.kind === kind);

  const isDone = (r) => r.status === 'answered' || r.status === 'closed' || ['A', 'B', 'C'].includes(String(r.result || '').toUpperCase());
  const resCode = (r) => String(r.result || '').trim().toUpperCase();
  const cntA = baseList.filter((r) => isDone(r) && resCode(r) === 'A').length;
  const cntB = baseList.filter((r) => isDone(r) && resCode(r) === 'B').length;
  const cntC = baseList.filter((r) => isDone(r) && resCode(r) === 'C').length;
  const cntOpen = baseList.filter((r) => !isDone(r)).length;

  let resFilter = qs.get('res') || '';
  let viewMode = localStorage.getItem('ct_sub_view') || 'kanban';
  let searchQ = '';

  page.innerHTML = `<div class="ph"><div><h1>Shop drawing · Mẫu vật liệu · Phòng mẫu</h1><p>Hồ sơ phải được duyệt (A/B) trước khi đặt hàng xưởng và thi công đại trà. Kết quả C phải trình lại (R1, R2…).</p></div><div class="sp"></div>
    <div class="btns">${App.can('admin', 'manager') && App.me.party === 'contractor' ? '<a class="btn" href="#/import">⤒ Nhập từ Excel</a>' : ''}${canAct() && App.me.party === 'contractor' ? '<button class="btn pri" id="nr">＋ Trình hồ sơ</button>' : ''}</div></div>
  <div class="tabs"><button data-k="" class="${!kind ? 'on' : ''}">Tất cả (${rows.length})</button>${kinds.map((k) => `<button data-k="${k}" class="${kind === k ? 'on' : ''}">${KIND[k]} (${rows.filter((r) => r.kind === k).length})</button>`).join('')}</div>
  <div class="filters" style="align-items:center;margin-bottom:12px">
    <div class="btns" style="gap:4px">
      <button class="btn sm ${!resFilter ? 'pri' : ''}" data-rf="" type="button">Tất cả (${baseList.length})</button>
      <button class="btn sm ${resFilter === 'A' ? 'pri' : ''}" data-rf="A" type="button">✔ Đã duyệt A (${cntA})</button>
      <button class="btn sm ${resFilter === 'B' ? 'pri' : ''}" data-rf="B" type="button">✔ Đã duyệt B (${cntB})</button>
      <button class="btn sm ${resFilter === 'C' ? 'pri' : ''}" data-rf="C" type="button">⚠ Trình lại C (${cntC})</button>
      <button class="btn sm ${resFilter === 'OPEN' ? 'pri' : ''}" data-rf="OPEN" type="button">⏳ Chờ / Quá hạn (${cntOpen})</button>
    </div>
    <input class="inp" id="sub-q" placeholder="Tìm mã bản vẽ, tên hạng mục, bộ môn…" style="flex:1;min-width:160px">
    <div class="btns" style="gap:4px">
      <button class="btn sm ${viewMode === 'kanban' ? 'pri' : ''}" id="sv-kb" type="button">Kanban</button>
      <button class="btn sm ${viewMode === 'table' ? 'pri' : ''}" id="sv-tb" type="button">Danh sách</button>
    </div>
  </div>
  <div id="sub-body"></div>`;

  const draw = () => {
    const q = searchQ.toLowerCase();
    const list = baseList.filter((r) => {
      if (resFilter === 'A' && !(isDone(r) && resCode(r) === 'A')) return false;
      if (resFilter === 'B' && !(isDone(r) && resCode(r) === 'B')) return false;
      if (resFilter === 'C' && !(isDone(r) && resCode(r) === 'C')) return false;
      if (resFilter === 'OPEN' && isDone(r)) return false;
      if (q && !(r.code + ' ' + r.title + ' ' + (r.trade || '') + ' ' + (r.area || '')).toLowerCase().includes(q)) return false;
      return true;
    });

    const host = $('#sub-body');
    if (viewMode === 'table') {
      host.innerHTML = `<div class="card" style="padding:0"><div class="tw"><table class="t">
        <thead><tr><th>Mã hồ sơ</th><th>Hạng mục / Tên bản vẽ</th><th>Loại · Bộ môn</th><th>Khu vực</th><th>Hạn duyệt</th><th>Kết quả</th></tr></thead>
        <tbody>${list.map((r) => `<tr class="click" data-id="${r.id}">
          <td class="nowrap"><b>${esc(r.code)}</b></td>
          <td><b>${esc(r.title)}</b>${r.descr ? `<div class="small muted">${esc(r.descr)}</div>` : ''}</td>
          <td class="small">${KIND[r.kind]}${r.trade ? ' · ' + esc(r.trade) : ''}</td>
          <td class="small">${esc(r.area || '—')}</td>
          <td class="small nowrap" style="${!isDone(r) && r.due && r.due < t ? 'color:var(--red);font-weight:600' : ''}">${r.due ? vnDate(r.due) : '—'}</td>
          <td class="nowrap">${resChip(r.result) || (isDone(r) ? '<span class="chip g">Đã duyệt</span>' : '<span class="chip a">Chờ duyệt</span>')}</td>
        </tr>`).join('') || '<tr><td colspan="6" class="empty">Không có hồ sơ phù hợp</td></tr>'}</tbody>
      </table></div></div>`;
      $$('tr[data-id]', host).forEach((tr) => (tr.onclick = () => rfiModal(all.find((r) => r.id === +tr.dataset.id), all)));
      return;
    }

    const approvedList = list
      .filter((r) => isDone(r) && resCode(r) !== 'C')
      .sort((a, b) => (resCode(a) === 'A' ? -1 : 1) - (resCode(b) === 'A' ? -1 : 1));
    const cols = [
      ['Chờ duyệt', list.filter((r) => !isDone(r) && (!r.due || r.due >= t))],
      ['Quá hạn phản hồi', list.filter((r) => !isDone(r) && r.due && r.due < t)],
      ['Phải trình lại (C)', list.filter((r) => isDone(r) && resCode(r) === 'C')],
      ['Đã duyệt (A / B)', approvedList],
    ];

    host.innerHTML = `<div class="kanban">${cols.map(([h, items], i) => `<div class="col"><h3><span>${h}</span><span class="chip ${['a', 'r', 'r', 'g'][i]}">${items.length}</span></h3>
      ${items.map((r) => `<div class="it" data-id="${r.id}"><div style="display:flex;gap:6px;align-items:center;justify-content:space-between"><b class="small">${esc(r.code)}</b>${resChip(r.result)}</div>
        <div style="margin:4px 0;font-weight:500">${esc(r.title)}</div><div class="small muted">${KIND[r.kind]}${r.trade ? ' · ' + esc(r.trade) : ''}${r.area ? ' · ' + esc(r.area) : ''}</div>
        <div class="small" style="margin-top:4px;${!isDone(r) && r.due && r.due < t ? 'color:var(--red);font-weight:600' : 'color:var(--ink3)'}">${!isDone(r) ? (r.due ? 'Hạn duyệt ' + vnDate(r.due) : 'Chờ phản hồi') : (r.answered_at ? 'Trả lời ' + vnDate(r.answered_at) : (r.due ? 'Ngày duyệt ' + vnDate(r.due) : 'Đã duyệt'))}</div></div>`).join('') || '<div class="small muted" style="padding:6px">—</div>'}</div>`).join('')}</div>`;
    $$('.it', host).forEach((el) => (el.onclick = () => rfiModal(all.find((r) => r.id === +el.dataset.id), all)));
  };

  $$('.tabs button', page).forEach((b) => (b.onclick = () => App.go('submittals?kind=' + b.dataset.k)));
  $$('[data-rf]', page).forEach((b) => (b.onclick = () => {
    resFilter = b.dataset.rf;
    $$('[data-rf]', page).forEach((x) => x.classList.toggle('pri', x === b));
    if (resFilter === 'A' || resFilter === 'B') {
      viewMode = 'table';
      localStorage.setItem('ct_sub_view', 'table');
      $('#sv-tb').classList.add('pri'); $('#sv-kb').classList.remove('pri');
    }
    draw();
  }));
  $('#sub-q').oninput = (e) => { searchQ = e.target.value; draw(); };
  $('#sv-kb').onclick = () => { viewMode = 'kanban'; localStorage.setItem('ct_sub_view', 'kanban'); $('#sv-kb').classList.add('pri'); $('#sv-tb').classList.remove('pri'); draw(); };
  $('#sv-tb').onclick = () => { viewMode = 'table'; localStorage.setItem('ct_sub_view', 'table'); $('#sv-tb').classList.add('pri'); $('#sv-kb').classList.remove('pri'); draw(); };
  if ($('#nr')) $('#nr').onclick = () => rfiNew(kind || 'shopdrawing');
  draw();
  if (qs.get('open')) { const r = all.find((x) => x.id === +qs.get('open')); if (r) rfiModal(r, all); }
};

App.views.rfi = async (page, qs) => {
  const all = await App.api(App.P('/rfis'));
  const kind = qs.get('kind') || 'rfi';
  page.innerHTML = `<div class="ph"><div><h1>RFI · Chuyển tài liệu</h1><p>Câu hỏi kỹ thuật gửi TVGS/TVTK và phiếu chuyển tài liệu cho các bên.</p></div><div class="sp"></div>
    ${canAct() ? '<button class="btn pri" id="nr">＋ Tạo mới</button>' : ''}</div>
  <div class="tabs">${['rfi', 'transmittal'].map((k) => `<button data-k="${k}" class="${kind === k ? 'on' : ''}">${KIND[k]} (${all.filter((r) => r.kind === k && r.status === 'open').length} mở)</button>`).join('')}</div>
  <div class="card" style="padding:0"><div class="tw"><table class="t"><thead><tr><th>Số</th><th>Nội dung</th><th>Gửi tới</th><th>Hạn</th><th>Trạng thái</th></tr></thead><tbody>
  ${all.filter((r) => r.kind === kind).map((r) => `<tr class="click" data-id="${r.id}"><td class="nowrap"><b>${esc(r.code)}</b></td><td>${esc(r.title)}<div class="small muted">${esc(r.creator || '')} · ${vnDate(r.created)}${r.area ? ' · ' + esc(r.area) : ''}</div></td><td class="small">${PARTY[r.to_party]}</td>
   <td class="small nowrap" style="${r.status === 'open' && r.due < todayVN() ? 'color:var(--red);font-weight:600' : ''}">${vnDate(r.due)}</td><td><span class="chip ${RSTAT[r.status][1]}">${r.status === 'open' ? 'Chờ trả lời' : RSTAT[r.status][0]}</span></td></tr>`).join('') || '<tr><td colspan="5" class="empty">Chưa có</td></tr>'}</tbody></table></div></div>`;
  $$('.tabs button').forEach((b) => (b.onclick = () => App.go('rfi?kind=' + b.dataset.k)));
  $$('tr[data-id]').forEach((tr) => (tr.onclick = () => rfiModal(all.find((r) => r.id === +tr.dataset.id), all)));
  if ($('#nr')) $('#nr').onclick = () => rfiNew(kind);
  if (qs.get('open')) { const r = all.find((x) => x.id === +qs.get('open')); if (r) rfiModal(r, all); }
};

async function rfiNew(kind, of) {
  const tasks = await App.tasks();
  const trades = [...new Set(tasks.map((t) => t.trade))];
  const m = App.modal(of ? `Trình lại ${esc(of.code)}` : 'Trình hồ sơ / tạo mới', `<form id="rf">
    <div class="row"><div class="field"><label>Loại</label><select name="kind">${Object.entries(KIND).filter(([k]) => k !== 'submittal').map(([k, v]) => `<option value="${k}" ${(of?.kind || kind) === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="field"><label>Gửi tới</label><select name="to_party">${Object.entries(PARTY).filter(([k]) => k !== 'contractor').map(([k, v]) => `<option value="${k}" ${k === (of?.to_party || 'pmcs') ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="field"><label>Hạn trả lời</label><input type="date" name="due" value="${addDays(todayVN(), 7)}"></div></div>
    <div class="field"><label>Tiêu đề</label><input name="title" value="${esc(of?.title || '')}" required placeholder="VD: Shop drawing tủ áo phòng tiêu chuẩn"></div>
    <div class="row"><div class="field"><label>Bộ môn</label><select name="trade"><option value=""></option>${trades.map((t) => `<option ${of?.trade === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div class="field"><label>Mã BOQ liên quan</label><input name="boq" value="${esc(of?.boq || '')}"></div><div class="field"><label>Khu vực</label><input name="area" value="${esc(of?.area || '')}"></div></div>
    <div class="field"><label>Nội dung / ghi chú trình</label><textarea name="descr">${esc(of?.descr || '')}</textarea></div>
    <div class="field"><label>Tệp đính kèm (bản vẽ PDF, ảnh mẫu, catalogue)</label><input type="file" name="files" multiple></div></form>`,
  { foot: '<button class="btn" data-close>Huỷ</button><button class="btn pri" id="rs">Gửi</button>' });
  $('#rs', m.el).onclick = () => App.guard(async () => {
    const f = $('#rf', m.el); if (!f.reportValidity()) return;
    const fd = new FormData(f); if (of) fd.append('resubmit_of', of.id);
    const r = await App.api(App.P('/rfis'), { method: 'POST', body: fd });
    m.close(); App.toast('Đã gửi ' + r.code); App.render();
  });
}
function rfiModal(r, all = []) {
  const canAns = r.status === 'open' && (r.to_party === App.me.party || App.me.role === 'admin') && canAct();
  const isSub = ['shopdrawing', 'sample', 'mockup', 'submittal'].includes(r.kind);
  const atts = r.files.filter((f) => f.tag === 'attach'), resp = r.files.filter((f) => f.tag === 'response');
  const hist = all.filter((x) => x.code.replace(/-R\d+$/, '') === r.code.replace(/-R\d+$/, '') && x.id !== r.id);
  const m = App.modal(`${esc(r.code)} · ${esc(r.title)}`, `<div class="btns" style="margin-bottom:10px"><span class="chip">${KIND[r.kind]}</span><span class="chip ${RSTAT[r.status][1]}">${RSTAT[r.status][0]}</span>${r.rev ? `<span class="chip b">Trình lại lần ${r.rev}</span>` : ''}${resChip(r.result)}</div>
    <table class="t small" style="margin-bottom:10px"><tbody>${r.trade ? `<tr><td>Bộ môn</td><td>${esc(r.trade)}</td></tr>` : ''}${r.boq ? `<tr><td>Mã BOQ</td><td>${esc(r.boq)}</td></tr>` : ''}${r.area ? `<tr><td>Khu vực</td><td>${esc(r.area)}</td></tr>` : ''}
      <tr><td>Gửi bởi</td><td>${esc(r.creator)} · ${vnDT(r.created)}</td></tr><tr><td>Gửi tới · hạn</td><td>${PARTY[r.to_party]} · ${vnDate(r.due)}</td></tr></tbody></table>
    <p style="white-space:pre-wrap;margin-top:0">${esc(r.descr)}</p>${photoHTML(atts)}
    ${r.response ? `<div class="hint" style="margin-top:10px"><b>Trả lời${r.result ? ' · ' + SUBRES[r.result] : ''}</b> — ${esc(r.answerer || '')} · ${vnDT(r.answered_at)}<br>${esc(r.response)}</div>${photoHTML(resp)}` : ''}
    ${hist.length ? `<h3 style="margin:12px 0 6px">Các lần trình khác</h3>${hist.map((x) => `<div class="small">${esc(x.code)} · ${vnDate(x.created)} · ${RSTAT[x.status][0]} ${resChip(x.result)}</div>`).join('')}` : ''}
    ${canAns ? `<form id="af" style="margin-top:12px"><div class="field"><label>Trả lời / ý kiến</label><textarea name="response" required></textarea></div>${isSub ? `<div class="field"><label>Kết quả duyệt</label><select name="result">${Object.entries(SUBRES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>` : ''}<div class="field"><label>Tệp</label><input type="file" name="files" multiple></div></form>` : ''}`,
  { wide: true, foot: `${isSub && r.result === 'C' && r.status === 'answered' && App.me.party === 'contractor' ? '<button class="btn" id="re">Trình lại</button>' : ''}<button class="btn" data-close>Đóng</button>${canAns ? '<button class="btn pri" id="ans">Gửi trả lời</button>' : ''}` });
  if (canAns) $('#ans', m.el).onclick = () => App.guard(async () => { const f = $('#af', m.el); if (!f.reportValidity()) return; await App.api(App.P(`/rfis/${r.id}/respond`), { method: 'POST', body: new FormData(f) }); m.close(); App.render(); App.refreshInbox(); });
  if ($('#re', m.el)) $('#re', m.el).onclick = () => { m.close(); rfiNew(r.kind, r); };
}

/* ---------- 2 · Đặt hàng & sản xuất ---------- */
const OTYPE = { factory: ['Factory Order — xưởng sản xuất', 'FO'], blanket: ['Blanket Order — giao theo đợt', 'BO'], site: ['Site Order — mua tại công trình', 'SO'], purchase: ['Mua ngoài (PO)', 'PO'] };
const SUBM = { pending: ['Chưa trình', ''], submitted: ['Chờ duyệt', 'b'], approved_comments: ['Duyệt có ý kiến (B)', 'a'], approved: ['Đã duyệt (A)', 'g'], rejected: ['Không duyệt (C)', 'r'] };
function orderStages(m) {
  const q = m.qty || 1, subOk = m.sub ? m.sub.result && m.sub.result !== 'C' : ['approved', 'approved_comments'].includes(m.submittal);
  const st = [['Duyệt HS', subOk ? 1 : 0]];
  const steps = m.steps ? JSON.parse(m.steps) : null;
  st.push(steps && m.type !== 'factory' ? ['Mua hàng', steps.reduce((a, x) => a + x, 0) / 8] : ['Đặt hàng', m.ordered / q]);
  if (m.type === 'factory') { st.push(['Sản xuất', prodPct(m)]); st.push(['FAT', m.fat === 'pass' ? 1 : m.fat === 'fail' ? -1 : 0]); }
  st.push(['Về dự án', m.delivered / q]); st.push(['Lắp đặt', m.installed / q]);
  return st;
}
// % sản xuất theo 05 Production Tracking: khâu xa nhất — tạo phôi 60% · hoàn thiện 95% · đóng gói 100%
function prodPct(m) { const q = m.qty || 1, pk = m.st_pack || m.produced || 0, fi = Math.max(pk, m.st_finish || 0), bl = Math.max(fi, m.st_blank || 0); return Math.min(1, (pk + (fi - pk) * 0.95 + (bl - fi) * 0.6) / q); }
const PSTEPS = ['Gửi phiếu đặt hàng', 'Làm rõ gói thầu', 'Duyệt báo giá', 'Ký hợp đồng', 'Tạm ứng', 'Giao hàng / hoàn thành', 'Hồ sơ nghiệm thu', 'Quyết toán'];
const stagesHTML = (m) => `<div class="stages">${orderStages(m).map(([l, v]) => `<div class="${v < 0 ? 'bad' : ''}"><i><b style="width:${v < 0 ? 100 : Math.min(100, v * 100)}%"></b></i><span>${l}${v < 0 ? ' ✗' : v >= 1 ? ' ✓' : v > 0 ? ' ' + Math.round(v * 100) + '%' : ''}</span></div>`).join('')}</div>`;

App.views.orders = async (page, qs) => {
  const mats = await App.api(App.P('/materials'));
  const t = todayVN(), type = qs.get('type') || '';
  const u = App.me, canEdit = u.role === 'admin' || u.role === 'manager' || ['Mua hàng', 'Xưởng'].includes(u.position);
  const list = mats.filter((m) => !type || m.type === type);
  const late = (m) => m.need_date && m.need_date < t && m.delivered < m.qty;
  const fac = mats.filter((m) => m.type === 'factory');
  page.innerHTML = `<div class="ph"><div><h1>Đơn hàng xưởng · Vật tư</h1><p>Duyệt hồ sơ → đặt hàng → sản xuất tại xưởng → FAT → về dự án → lắp đặt. Hàng về trễ so với ngày cần tại dự án hiện màu đỏ.</p></div><div class="sp"></div>
    <div class="btns">${App.can('admin', 'manager') && App.me.party === 'contractor' ? '<a class="btn" href="#/import">⤒ Nhập từ Excel</a>' : ''}${canEdit ? '<button class="btn pri" id="nm">＋ Đơn hàng</button>' : ''}</div></div>
  <div class="grid g4 kpis" style="margin-bottom:14px">
    <div class="card kpi"><div class="l">Đơn hàng xưởng</div><div class="v">${fac.length}</div><div class="s">${fac.filter((m) => m.produced >= m.qty).length} đã sản xuất xong</div></div>
    <div class="card kpi ${fac.some((m) => m.fat === 'fail') ? 'warn' : ''}"><div class="l">FAT không đạt</div><div class="v">${fac.filter((m) => m.fat === 'fail').length}</div><div class="s">${fac.filter((m) => m.fat === 'pass').length} đã đạt FAT</div></div>
    <div class="card kpi ${mats.some(late) ? 'warn' : ''}"><div class="l">Về trễ so với ngày cần</div><div class="v">${mats.filter(late).length}</div><div class="s">trên ${mats.length} đơn hàng</div></div>
    <div class="card kpi ${mats.some((m) => !orderStages(m)[0][1] && m.ordered > 0) ? 'warn' : ''}"><div class="l">Đặt hàng khi hồ sơ chưa duyệt</div><div class="v">${mats.filter((m) => !orderStages(m)[0][1] && m.ordered > 0).length}</div><div class="s">rủi ro làm lại</div></div>
  </div>
  <div class="tabs"><button data-t="" class="${!type ? 'on' : ''}">Tất cả</button>${Object.entries(OTYPE).map(([k, v]) => `<button data-t="${k}" class="${type === k ? 'on' : ''}">${v[1]} · ${v[0].split(' — ')[1] || v[0]} (${mats.filter((m) => m.type === k).length})</button>`).join('')}</div>
  <div class="card" style="padding:0"><div class="tw"><table class="t"><thead><tr><th>Mã BOQ / đơn</th><th>Hạng mục</th><th>Hồ sơ duyệt</th><th class="right">Số lượng</th><th>Giai đoạn</th><th>Cần tại dự án</th><th></th></tr></thead><tbody>
  ${list.map((m) => `<tr><td class="nowrap"><b>${esc(m.boq)}</b><div class="small muted">${OTYPE[m.type]?.[1] || ''} ${esc(m.po || 'chưa đặt')}</div></td>
    <td>${esc(m.name)}<div class="small muted">${esc(m.supplier || '')}${m.order_date ? ' · đặt ' + vnDate(m.order_date) : ''}</div></td>
    <td class="small">${m.sub ? `<a href="#/submittals?open=${m.sub.id}">${esc(m.sub.code)}</a> ${resChip(m.sub.result)}${m.sub.status === 'open' ? ' <span class="chip b">chờ</span>' : ''}` : `<span class="chip ${SUBM[m.submittal]?.[1] || ''}">${SUBM[m.submittal]?.[0] || '—'}</span>`}</td>
    <td class="right num nowrap">${fmt(m.qty)} ${esc(m.unit)}</td><td>${stagesHTML(m)}</td>
    <td class="small nowrap" style="${late(m) ? 'color:var(--red);font-weight:700' : ''}">${vnDate(m.need_date)}${late(m) ? '<br>về trễ' : ''}</td>
    <td class="nowrap"><button class="btn sm" data-mv="${m.id}">Cập nhật</button>${canEdit ? ` <button class="btn sm" data-ed="${m.id}">Sửa</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Chưa có đơn hàng</td></tr>'}</tbody></table></div></div>`;
  $$('.tabs button').forEach((b) => (b.onclick = () => App.go('orders?type=' + b.dataset.t)));
  $$('[data-mv]').forEach((b) => (b.onclick = () => moveModal(mats.find((m) => m.id === +b.dataset.mv))));
  $$('[data-ed]').forEach((b) => (b.onclick = () => matModal(mats.find((m) => m.id === +b.dataset.ed))));
  if ($('#nm')) $('#nm').onclick = () => matModal();
};
App.views.materials = App.views.orders;
async function matModal(x) {
  const tasks = await App.tasks();
  const trades = [...new Set(tasks.map((t) => t.trade))];
  const v = (k) => esc(x?.[k] ?? '');
  const m = App.modal(x ? 'Sửa đơn hàng' : 'Thêm đơn hàng', `<form id="mf">
    <div class="row"><div class="field"><label>Loại đơn</label><select name="type">${Object.entries(OTYPE).map(([k, o]) => `<option value="${k}" ${(x?.type || 'factory') === k ? 'selected' : ''}>${o[0]}</option>`).join('')}</select></div><div class="field"><label>Mã BOQ</label><input name="boq" value="${v('boq')}" required></div></div>
    <div class="field"><label>Tên hạng mục / vật tư</label><input name="name" value="${v('name')}" required></div>
    <div class="row"><div class="field"><label>Đơn vị</label><input name="unit" value="${v('unit')}"></div><div class="field"><label>Số lượng</label><input type="number" step="any" name="qty" value="${v('qty')}"></div><div class="field"><label>Đã đặt</label><input type="number" step="any" name="ordered" value="${v('ordered') || 0}"></div></div>
    <div class="row"><div class="field"><label>Xưởng / nhà cung cấp</label><input name="supplier" value="${v('supplier')}"></div><div class="field"><label>Số đơn (FO/BO/SO/PO)</label><input name="po" value="${v('po')}"></div></div>
    <div class="row"><div class="field"><label>Ngày đặt</label><input type="date" name="order_date" value="${v('order_date')}"></div><div class="field"><label>Cần tại dự án</label><input type="date" name="need_date" value="${v('need_date')}"></div></div>
    <div class="row"><div class="field"><label>Bộ môn</label><select name="trade"><option value=""></option>${trades.map((t) => `<option ${x?.trade === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div class="field"><label>Mã hồ sơ duyệt (SD / MAU)</label><input name="sub_ref" value="${v('sub_ref')}" placeholder="VD: SD-002"></div>
      <div class="field"><label>Tình trạng duyệt (nếu không có mã)</label><select name="submittal">${Object.entries(SUBM).map(([k, s]) => `<option value="${k}" ${x?.submittal === k ? 'selected' : ''}>${s[0]}</option>`).join('')}</select></div></div>
    <div class="field"><label>Ghi chú</label><input name="note" value="${v('note')}"></div></form>`, { wide: true, foot: '<button class="btn" data-close>Huỷ</button><button class="btn pri" id="ms">Lưu</button>' });
  $('#ms', m.el).onclick = () => App.guard(async () => { const f = $('#mf', m.el); if (!f.reportValidity()) return; await App.api(x ? `/api/materials/${x.id}` : App.P('/materials'), { method: x ? 'PUT' : 'POST', body: App.formData(f) }); m.close(); App.render(); });
}
async function moveModal(x) {
  const log = await App.api(`/api/materials/${x.id}/log`);
  const u = App.me, mgr = u.role === 'admin' || u.role === 'manager';
  const kinds = [];
  if (x.type === 'factory' && (mgr || u.position === 'Xưởng')) kinds.push(['produced', 'Xưởng báo sản xuất xong']);
  if (x.type === 'factory' && (mgr || ['QA/QC', 'Xưởng'].includes(u.position))) kinds.push(['fat', 'Kết quả FAT tại xưởng']);
  kinds.push(['delivered', 'Hàng về dự án'], ['installed', 'Đã lắp đặt']);
  const LBL = { produced: ['SX', 'b'], delivered: ['Về', 'b'], installed: ['Lắp', 'g'], fat_pass: ['FAT đạt', 'g'], fat_fail: ['FAT không đạt', 'r'] };
  const canMove = u.party === 'contractor' && u.role !== 'viewer';
  const canStage = x.type === 'factory' && (mgr || ['Xưởng', 'QA/QC'].includes(u.position));
  const canSteps = x.type !== 'factory' && (mgr || ['Mua hàng', 'QS'].includes(u.position));
  const steps = JSON.parse(x.steps || '[0,0,0,0,0,0,0,0]');
  const stageForm = canStage ? `<form id="sf" class="card" style="background:var(--g0);margin-bottom:12px"><h3 style="margin:0 0 8px">Khâu sản xuất (05 Production Tracking) — số lượng đã qua mỗi khâu</h3>
    <div class="row">${[['st_mat', 'Có vật tư (0%)'], ['st_blank', 'Tạo phôi / định hình (60%)'], ['st_finish', 'Hoàn thiện (95%)'], ['st_pack', 'Đóng gói (100%)']].map(([k, l]) => `<div class="field"><label>${l}</label><input type="number" name="${k}" min="0" max="${x.qty}" value="${x[k] || 0}"></div>`).join('')}</div>
    <div class="field"><label>Vướng mắc đang có</label><input name="issue" value="${esc(x.issue || '')}"></div><button class="btn sm pri" type="button" id="ss">Lưu khâu sản xuất</button> <span class="small muted">Hoàn thành ${pct(prodPct(x))}</span></form>` : '';
  const stepForm = x.type !== 'factory' ? `<div class="card" style="background:var(--g0);margin-bottom:12px"><h3 style="margin:0 0 8px">Tiến trình mua hàng (04 Procurement Tracking)</h3>
    <div class="row">${PSTEPS.map((l, i) => `<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-step="${i}" ${steps[i] ? 'checked' : ''} ${canSteps ? '' : 'disabled'}> ${i + 1}. ${l}</label>`).join('')}</div>
    ${canSteps ? `<div class="row" style="margin-top:8px"><div class="field"><label>Mã HĐ NCC / thầu phụ</label><input id="cno" value="${esc(x.contract_no || '')}"></div><div class="field" style="grid-column:span 2"><label>Việc gì đang diễn ra?</label><input id="snote" value="${esc(x.status_note || '')}"></div></div><button class="btn sm pri" type="button" id="stp">Lưu tiến trình</button>` : `<div class="small">${esc(x.status_note || '')}</div>`}</div>` : '';
  const m = App.modal(esc(x.name), `${stagesHTML(x)}<div class="small muted" style="margin:6px 0 12px">Đặt ${fmt(x.ordered)} · ${x.type === 'factory' ? `SX ${fmt(x.produced)} · ` : ''}Về ${fmt(x.delivered)} · Lắp ${fmt(x.installed)} / ${fmt(x.qty)} ${esc(x.unit)}${x.area ? ' · ' + esc(x.area) : ''}</div>${stageForm}${stepForm}
    ${canMove ? `<form id="vf"><div class="row"><div class="field"><label>Cập nhật</label><select name="kind">${kinds.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
    <div class="field"><label>Ngày</label><input type="date" name="date" value="${todayVN()}"></div><div class="field" id="qf"><label>Số lượng (${esc(x.unit)})</label><input type="number" step="any" name="qty"></div>
    <div class="field" id="rf2" hidden><label>Kết quả FAT</label><select name="result"><option value="pass">Đạt — cho xuất hàng</option><option value="fail">Không đạt — khắc phục</option></select></div></div>
    <div class="field"><label>Ghi chú (số phiếu giao hàng, biên bản FAT…)</label><input name="note"></div>
    <div class="field"><label>Ảnh phiếu giao hàng / biên bản FAT</label><input type="file" name="photos" accept="image/*,.pdf" capture="environment" multiple></div></form>` : ''}
    <h3 style="margin:8px 0">Lịch sử</h3><div class="list">${log.map((l) => `<div class="li"><span class="chip ${LBL[l.kind]?.[1] || ''}">${LBL[l.kind]?.[0] || l.kind}</span><div class="grow">${l.qty ? `<b>${fmt(l.qty)} ${esc(x.unit)}</b> · ` : ''}${vnDate(l.date)}<div class="small muted">${esc(l.note || '')} · ${esc(l.full_name || '')}</div>${photoHTML(l.files)}</div></div>`).join('') || '<div class="muted small">Chưa có</div>'}</div>`,
  { foot: `<button class="btn" data-close>Đóng</button>${canMove ? '<button class="btn pri" id="vs">Ghi nhận</button>' : ''}` });
  if ($('#ss', m.el)) $('#ss', m.el).onclick = () => App.guard(async () => { await App.api(App.P(`/materials/${x.id}/stages`), { method: 'PUT', body: App.formData($('#sf', m.el)) }); m.close(); App.toast('Đã cập nhật khâu sản xuất'); App.render(); });
  if ($('#stp', m.el)) $('#stp', m.el).onclick = () => App.guard(async () => { await App.api(App.P(`/materials/${x.id}/steps`), { method: 'PUT', body: { steps: $$('[data-step]', m.el).map((c) => c.checked), contract_no: $('#cno', m.el).value, status_note: $('#snote', m.el).value } }); m.close(); App.toast('Đã cập nhật mua hàng'); App.render(); });
  if (!canMove) return;
  const f = $('#vf', m.el);
  f.kind.onchange = () => { const fat = f.kind.value === 'fat'; $('#qf', m.el).hidden = fat; $('#rf2', m.el).hidden = !fat; };
  $('#vs', m.el).onclick = () => App.guard(async () => {
    if (f.kind.value !== 'fat' && !(+f.qty.value > 0)) return App.toast('Nhập số lượng', true);
    const fd = new FormData(f); fd.delete('photos');
    for (const p of await collectPhotos(f.photos)) fd.append('photos', p, p.name);
    await App.api(App.P(`/materials/${x.id}/move`), { method: 'POST', body: fd }); m.close(); App.toast('Đã cập nhật'); App.render();
  });
}

/* ---------- 3 · Nhân lực & chấm công ---------- */
App.views.manpower = async (page, qs) => {
  const date = qs.get('date') || todayVN();
  const [rows, trend, tasks] = await Promise.all([App.api(App.P(`/manpower?from=${date}&to=${date}`)), App.api(App.P('/manpower/trend')), App.tasks()]);
  const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  const trades = [...new Set(tasks.map((t) => t.trade))];
  const canAdd = canAct() && ['contractor', 'sub'].includes(App.me.party);
  const max = Math.max(1, ...trend.map((d) => d.workers + d.night));
  page.innerHTML = `<div class="ph"><div><h1>Nhân lực · Chấm công</h1><p>Danh sách nhân lực hằng ngày theo tổ đội (ManPower Daily List). Giờ công: sáng 7:30–11:30 · chiều 13:00–17:00 · tăng ca chấm vào 17:30.</p></div><div class="sp"></div>
    <div class="btns"><input type="date" class="inp" id="md" value="${date}" style="width:auto">${App.can('admin', 'manager') && App.me.party === 'contractor' ? '<a class="btn" href="#/import">⤒ Nhập từ Excel</a>' : ''}${canAdd ? '<button class="btn pri" id="na">＋ Khai nhân lực</button>' : ''}</div></div>
  <div class="grid g4 kpis" style="margin-bottom:14px">
    <div class="card kpi"><div class="l">Ca ngày</div><div class="v">${sum('workers')}</div><div class="s">${rows.length} tổ đội</div></div>
    <div class="card kpi"><div class="l">Ca tối</div><div class="v">${sum('night')}</div><div class="s">người</div></div>
    <div class="card kpi"><div class="l">Tăng ca</div><div class="v">${sum('ot_workers')}</div><div class="s">${fmt(sum('ot_hours'))} giờ công tăng ca</div></div>
    <div class="card kpi"><div class="l">Thầu phụ</div><div class="v">${rows.filter((r) => r.party === 'sub').reduce((a, r) => a + r.workers + r.night, 0)}</div><div class="s">trên tổng ${sum('workers') + sum('night')}</div></div>
  </div>
  <div class="grid g64">
    <div class="card"><h2>Ngày ${vnDate(date)}</h2><div class="tw"><table class="t"><thead><tr><th>Tổ đội</th><th>Bộ môn</th><th class="right">Ngày</th><th class="right">Tối</th><th class="right">Tăng ca</th><th>Ghi chú</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><b>${esc(r.team)}</b><div class="small muted">${r.party === 'sub' ? 'Thầu phụ' : 'Alliance'} · ${esc(r.full_name || '')}</div></td><td class="small">${esc(r.trade)}</td><td class="right num">${r.workers}</td><td class="right num">${r.night}</td><td class="right num">${r.ot_workers}${r.ot_hours ? ` <span class="small muted">(${fmt(r.ot_hours)}h)</span>` : ''}</td><td class="small">${esc(r.note)}</td>
        <td>${r.user_id === App.me.id || App.can('admin', 'manager') ? `<button class="btn sm dan" data-del="${r.id}">Xoá</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Chưa khai nhân lực ngày này</td></tr>'}</tbody></table></div></div>
    <div class="card"><h2>30 ngày gần nhất</h2><svg viewBox="0 0 420 180" width="100%">${trend.map((d, i) => { const w = 420 / Math.max(trend.length, 1); const h1 = ((d.workers + d.night - d.sub) / max) * 150, h2 = (d.sub / max) * 150; return `<g><title>${vnDate(d.date)}: ${d.workers + d.night} người (${d.sub} thầu phụ)</title><rect x="${i * w + 1}" y="${160 - h1 - h2}" width="${w - 2}" height="${h2}" fill="#d39b2a"/><rect x="${i * w + 1}" y="${160 - h1}" width="${w - 2}" height="${h1}" fill="#15803d"/></g>`; }).join('')}
      <line x1="0" x2="420" y1="160" y2="160" stroke="#cfd8d2"/>${trend.length ? `<text x="0" y="176" font-size="11" fill="#7d8b83">${vnDate(trend[0].date).slice(0, 5)}</text><text x="420" y="176" font-size="11" fill="#7d8b83" text-anchor="end">${vnDate(trend[trend.length - 1].date).slice(0, 5)}</text>` : ''}</svg>
      <div class="legend"><span><i style="background:#15803d;height:10px"></i>Alliance</span><span><i style="background:#d39b2a;height:10px"></i>Thầu phụ</span></div></div>
  </div>`;
  $('#md').onchange = (e) => App.go('manpower?date=' + e.target.value);
  $$('[data-del]').forEach((b) => (b.onclick = () => App.guard(async () => { if (!confirm('Xoá dòng nhân lực?')) return; await App.api(`/api/manpower/${b.dataset.del}`, { method: 'DELETE' }); App.render(); })));
  if ($('#na')) $('#na').onclick = () => {
    const m = App.modal('Khai nhân lực', `<form id="nf"><div class="row"><div class="field"><label>Ngày</label><input type="date" name="date" value="${date}" required></div><div class="field"><label>Tổ đội</label><input name="team" required placeholder="VD: Tổ sơn bả Alliance" list="teams"><datalist id="teams">${[...new Set(rows.map((r) => r.team))].map((t) => `<option>${esc(t)}</option>`).join('')}</datalist></div></div>
      <div class="row"><div class="field"><label>Bộ môn</label><select name="trade">${trades.map((t) => `<option>${esc(t)}</option>`).join('')}</select></div>${App.me.party === 'contractor' ? '<div class="field"><label>Thuộc</label><select name="party"><option value="contractor">Alliance</option><option value="sub">Thầu phụ</option></select></div>' : ''}</div>
      <div class="row"><div class="field"><label>Ca ngày (người)</label><input type="number" name="workers" min="0" value="0"></div><div class="field"><label>Ca tối (người)</label><input type="number" name="night" min="0" value="0"></div><div class="field"><label>Tăng ca (người)</label><input type="number" name="ot_workers" min="0" value="0"></div><div class="field"><label>Giờ tăng ca</label><input type="number" name="ot_hours" min="0" step="0.5" value="0"></div></div>
      <div class="field"><label>Ghi chú</label><input name="note"></div></form>`, { foot: '<button class="btn" data-close>Huỷ</button><button class="btn pri" id="ns">Lưu</button>' });
    $('#ns', m.el).onclick = () => App.guard(async () => { const f = $('#nf', m.el); if (!f.reportValidity()) return; await App.api(App.P('/manpower'), { method: 'POST', body: App.formData(f) }); m.close(); App.render(); });
  };
};

/* ---------- 5 · Sản lượng & thanh toán (QS) ---------- */
const PSTAT = { draft: ['Nháp', ''], submitted: ['Đã trình', 'b'], approved: ['Đã duyệt', 'a'], paid: ['Đã thanh toán', 'g'] };
App.views.qs = async (page) => {
  const d = await App.api(App.P('/qs'));
  const u = App.me, isQS = u.party === 'contractor' && (u.role === 'admin' || u.role === 'manager' || u.position === 'QS');
  const canApprove = ['pmcs', 'owner'].includes(u.party) && u.role !== 'viewer';
  const maxW = Math.max(1, ...d.weekly.map((w) => w.value));
  page.innerHTML = `<div class="ph"><div><h1>Sản lượng · Thanh toán</h1><p>Sản lượng = khối lượng báo cáo hiện trường × đơn giá BOQ. Hồ sơ thanh toán theo đợt (IPC): trình → TVGS/CĐT duyệt → thanh toán.</p></div><div class="sp"></div>
    ${isQS ? '<button class="btn pri" id="np">＋ Lập đợt thanh toán</button>' : ''}</div>
  <div class="grid g4 kpis" style="margin-bottom:14px">
    <div class="card kpi"><div class="l">Giá trị hợp đồng</div><div class="v">${vnd(d.contract)}</div><div class="s">BOQ hạng mục ${vnd(d.boqValue)}</div></div>
    <div class="card kpi ${d.done < d.planned * 0.95 ? 'warn' : 'good'}"><div class="l">Sản lượng lũy kế</div><div class="v">${vnd(d.done)}</div><div class="s">${pct(d.done / (d.contract || 1), 1)} HĐ · kế hoạch ${vnd(d.planned)}</div></div>
    <div class="card kpi"><div class="l">Đã đề nghị / được duyệt</div><div class="v">${vnd(d.approved)}</div><div class="s">đã trình ${vnd(d.claimed)}</div></div>
    <div class="card kpi"><div class="l">Đã thu</div><div class="v">${vnd(d.paid)}</div><div class="s">công nợ chờ thu ${vnd(d.approved - d.paid)}</div></div>
  </div>
  <div class="grid g64" style="margin-bottom:14px">
    <div class="card"><h2>Sản lượng theo tuần (12 tuần)</h2><svg viewBox="0 0 600 200" width="100%">${d.weekly.map((w, i) => { const h = (w.value / maxW) * 150; return `<g><rect x="${10 + i * 49}" y="${170 - h}" width="38" height="${h}" rx="4" fill="#15803d"/><text x="${29 + i * 49}" y="${165 - h}" font-size="10" text-anchor="middle" font-weight="600">${w.value ? fmt(w.value / 1e9, 1) : ''}</text><text x="${29 + i * 49}" y="188" font-size="10" text-anchor="middle" fill="#7d8b83">${vnDate(w.week).slice(0, 5)}</text></g>`; }).join('')}</svg><div class="small muted">Đơn vị: tỷ đồng · tuần bắt đầu thứ Hai</div></div>
    <div class="card"><h2>Theo bộ môn</h2><div class="tw"><table class="t small"><thead><tr><th>Bộ môn</th><th class="right">Giá trị</th><th>Thực hiện</th></tr></thead><tbody>${d.trades.map((t) => `<tr><td>${esc(t.trade)}</td><td class="right num">${vnd(t.value)}</td><td style="min-width:110px">${progBar(t.done / (t.value || 1), t.plan / (t.value || 1), t.done < t.plan * 0.9)}<div class="muted">${vnd(t.done)}</div></td></tr>`).join('')}</tbody></table></div></div>
  </div>
  <div class="card"><h2>Dòng tiền vào theo đợt (08 IPC Register)<span class="sp"></span><a class="btn sm" href="${App.P('/tracker/ipc.xlsx')}">⤓ Xuất 08 IPC Register</a></h2><div class="tw"><table class="t small"><thead><tr><th>Kỳ</th><th>Tình trạng</th><th>KH trình · TT</th><th class="right">Sản lượng (không VAT)</th><th class="right">Gồm VAT</th><th class="right">Hoàn ứng</th><th class="right">Giữ lại</th><th class="right">Được duyệt</th><th class="right">Thực thu KH</th><th class="right">Thực thu TT</th><th>Ngày TT</th><th>Ghi chú</th><th></th></tr></thead><tbody>
    ${d.payments.map((p) => `<tr><td><b>${esc(p.label || 'IPC ' + p.no)}</b><div class="muted">${p.period_to ? 'đến ' + vnDate(p.period_to) : ''}</div></td><td><span class="chip ${PSTAT[p.status][1]}">${PSTAT[p.status][0]}</span></td>
      <td class="nowrap">${vnDate(p.plan_submit_date || p.submit_date)}<div class="muted">${vnDate(p.plan_pay_date)}</div></td><td class="right num">${p.value_novat != null ? vnd(p.value_novat) : ''}</td><td class="right num">${vnd(p.claimed)}</td>
      <td class="right num">${p.advance_recovery ? vnd(p.advance_recovery) : ''}</td><td class="right num">${p.retention ? vnd(p.retention) : ''}</td><td class="right num">${p.approved != null ? vnd(p.approved) : '—'}</td>
      <td class="right num">${p.plan_receive != null ? vnd(p.plan_receive) : ''}</td><td class="right num"><b>${p.paid ? vnd(p.paid) : '—'}</b></td><td class="nowrap">${vnDate(p.paid_date)}</td><td>${esc(p.note || '')}</td>
      <td class="nowrap">${isQS && p.status === 'draft' ? `<button class="btn sm" data-pa="submit" data-id="${p.id}" data-v="${p.claimed}">Trình</button>` : ''}${canApprove && p.status === 'submitted' ? `<button class="btn sm pri" data-pa="approve" data-id="${p.id}" data-v="${p.claimed}">Duyệt</button>` : ''}${isQS && p.status === 'approved' ? `<button class="btn sm" data-pa="paid" data-id="${p.id}" data-v="${p.plan_receive ?? p.approved}">Ghi nhận thu</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="13" class="empty">Chưa có đợt thanh toán</td></tr>'}</tbody></table></div>
    <p class="small muted" style="margin-bottom:0">Thực thu = sản lượng gồm VAT − hoàn trả tạm ứng − tiền giữ lại. Nhập nhanh cả bảng bằng file 08 IPC REGISTER ở trang Nhập / xuất dữ liệu.</p></div>`;
  const prevClaimed = d.payments.reduce((a, p) => a + p.claimed, 0);
  if ($('#np')) $('#np').onclick = () => {
    const m = App.modal('Lập đợt thanh toán', `<form id="pf"><div class="hint">Sản lượng lũy kế đến nay <b>${vnd(d.done)}</b> · đã đề nghị các đợt trước <b>${vnd(prevClaimed)}</b> → đề xuất đợt này <b>${vnd(Math.max(0, d.done - prevClaimed))}</b></div>
      <div class="row"><div class="field"><label>Khối lượng tính đến ngày</label><input type="date" name="period_to" value="${todayVN()}" required></div><div class="field"><label>Giá trị đề nghị (đồng)</label><input type="number" name="claimed" value="${Math.round(Math.max(0, d.done - prevClaimed))}" required></div></div>
      <div class="field"><label>Ngày trình (để trống = lưu nháp)</label><input type="date" name="submit_date"></div><div class="field"><label>Ghi chú</label><input name="note"></div></form>`,
    { foot: '<button class="btn" data-close>Huỷ</button><button class="btn pri" id="ps">Lưu</button>' });
    $('#ps', m.el).onclick = () => App.guard(async () => { const f = $('#pf', m.el); if (!f.reportValidity()) return; await App.api(App.P('/payments'), { method: 'POST', body: App.formData(f) }); m.close(); App.render(); });
  };
  $$('[data-pa]').forEach((b) => (b.onclick = () => App.guard(async () => {
    const a = b.dataset.pa, label = { submit: 'Giá trị trình (đồng)', approve: 'Giá trị duyệt (đồng)', paid: 'Số tiền đã thu (đồng)' }[a];
    const v = prompt(label, Math.round(+b.dataset.v || 0)); if (v == null) return;
    await App.api(`/api/payments/${b.dataset.id}`, { method: 'PUT', body: { action: a, claimed: v, approved: v, paid: v } });
    App.toast('Đã cập nhật'); App.render(); App.refreshInbox();
  })));
};

/* ---------- Chia sẻ dự án kiểu Google Drive (Link riêng + Mật khẩu riêng) ---------- */
async function shareProjectModal(p, onDone) {
  if (!p?.id) return;
  const info = await App.api(`/api/p/${p.id}/share`);
  const makeRandPass = () => {
    const pre = String(info.code || 'ALL').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6) || 'ALL';
    const num = Math.floor(1000 + Math.random() * 9000);
    return `${pre}@${num}`;
  };
  const buildLink = (tok) => `${location.origin}/?p=${encodeURIComponent(tok)}`;
  let cur = { ...info };
  let justSetPass = '';

  const m = App.modal(`🔗 Chia sẻ dự án — ${esc(info.code)}`, '<div id="shm-body"></div>', { wide: true });
  const renderBody = () => {
    const link = buildLink(cur.share_token);
    const roleText = cur.share_role === 'viewer' ? 'Chỉ xem (không sửa dữ liệu)' : 'Kiểm tra & Cập nhật dữ liệu';
    $('#shm-body', m.el).innerHTML = `
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
        <span class="chip ${cur.share_enabled ? 'g' : 'r'}">${cur.share_enabled ? '🟢 Link đang bật' : '🔴 Link đang khoá'}</span>
        <span class="chip ${cur.has_password ? 'g' : 'a'}">${cur.has_password ? '🔒 Đã đặt mật khẩu riêng' : '⚠ Chưa đặt mật khẩu'}</span>
        <span class="chip b">${cur.share_role === 'viewer' ? '👁 Chỉ xem' : '✎ Kiểm tra & Cập nhật'}</span>
        <span class="small muted">(${cur.active_sessions || 0} phiên đang mở bằng link)</span>
      </div>
      <div class="share-box">
        <div class="small" style="font-weight:700;color:var(--ink2)">Đường link riêng của dự án ${esc(cur.code)} — ${esc(cur.name)}</div>
        <div class="share-url">
          <input id="sh-url" readonly value="${esc(link)}" onclick="this.select()">
          <button class="btn pri sm" id="sh-copy" type="button">📋 Copy link</button>
          <button class="btn sm" id="sh-zalo" type="button">💬 Copy tin gửi Zalo</button>
        </div>
        <div class="small muted" style="margin-top:6px">Người nhận mở đúng link này và nhập mật khẩu dự án bên dưới. Họ chỉ thấy & cập nhật đúng dữ liệu của dự án <b>${esc(cur.code)}</b>, không thấy các dự án khác.</div>
      </div>
      ${justSetPass ? `<div class="hint" style="background:#ecfdf5;border:1px solid #86efac;margin-bottom:14px">
        <b>✅ Đã lưu mật khẩu dự án mới:</b> <code style="font-size:15px;font-weight:700;background:#fff;padding:2px 8px;border-radius:6px;border:1px solid #bbf7d0">${esc(justSetPass)}</code>
        <button class="btn sm" id="sh-copy-pw" type="button" style="margin-left:8px">Copy mật khẩu</button>
        <div class="small muted" style="margin-top:4px">Bấm <b>"💬 Copy tin gửi Zalo"</b> ở trên để copy trọn bộ (Link + Mã dự án + Mật khẩu) gửi cho nhóm thi công dự án này.</div>
      </div>` : ''}
      <form id="sh-form">
        <div class="row">
          <div class="field">
            <label>Trạng thái chia sẻ link</label>
            <select name="share_enabled">
              <option value="1" ${cur.share_enabled ? 'selected' : ''}>🟢 Cho phép truy cập bằng link + mật khẩu</option>
              <option value="0" ${!cur.share_enabled ? 'selected' : ''}>🔴 Tạm khoá link (chặn mọi truy cập mới & đăng xuất ngay)</option>
            </select>
          </div>
          <div class="field">
            <label>Quyền khi vào bằng link dự án</label>
            <select name="share_role">
              <option value="manager" ${cur.share_role !== 'viewer' ? 'selected' : ''}>✎ Kiểm tra & Cập nhật dữ liệu (Báo cáo, Tiến độ, ITP, Hồ sơ…)</option>
              <option value="viewer" ${cur.share_role === 'viewer' ? 'selected' : ''}>👁 Chỉ xem (Chủ đầu tư / TVGS kiểm tra, không sửa dữ liệu)</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label>${cur.has_password ? 'Đổi mật khẩu mới cho dự án (để trống nếu giữ nguyên mật khẩu hiện tại)' : 'Đặt mật khẩu riêng cho dự án * (bắt buộc để mở link)'}</label>
          <div style="display:flex;gap:8px">
            <input name="password" id="sh-pw" placeholder="VD: ${esc(cur.code)}@2026 (tối thiểu 4 ký tự)" autocomplete="new-password" style="flex:1">
            <button class="btn" id="sh-gen" type="button">🎲 Tạo ngẫu nhiên</button>
          </div>
          <div class="small muted" style="margin-top:4px">Khi đổi mật khẩu, các thiết bị đang đăng nhập cũ vào dự án này sẽ tự động bị đăng xuất để đảm bảo bảo mật.</div>
        </div>
        <div class="btns" style="margin-top:14px">
          <button class="btn pri" type="submit">💾 Lưu cài đặt chia sẻ</button>
          <button class="btn" id="sh-regen" type="button" title="Tạo đường link ngẫu nhiên mới — đường link cũ sẽ hết hiệu lực ngay lập tức">↻ Đổi đường link mới</button>
          ${cur.active_sessions > 0 ? '<button class="btn dan" id="sh-kick" type="button">🚪 Đăng xuất tất cả phiên đang mở</button>' : ''}
          <span style="flex:1"></span>
          <button class="btn" data-close type="button">Đóng</button>
        </div>
      </form>`;

    $('#sh-copy', m.el).onclick = async () => {
      await navigator.clipboard.writeText(link).catch(() => {});
      App.toast('Đã copy đường link dự án!');
    };
    $('#sh-zalo', m.el).onclick = async () => {
      const msg = `📁 DỰ ÁN: ${cur.code} — ${cur.name}\n🔗 Link truy cập: ${link}\n🔑 Mật khẩu dự án: ${justSetPass || '(nhập mật khẩu đã được cấp)'}\n👤 Quyền: ${roleText}\n(Chỉ cần mở link, nhập Họ tên và Mật khẩu dự án để kiểm tra & cập nhật dữ liệu)`;
      await navigator.clipboard.writeText(msg).catch(() => {});
      App.toast('Đã copy tin nhắn chia sẻ — dán trực tiếp vào Zalo/Email!');
    };
    if ($('#sh-copy-pw', m.el)) {
      $('#sh-copy-pw', m.el).onclick = async () => {
        await navigator.clipboard.writeText(justSetPass).catch(() => {});
        App.toast('Đã copy mật khẩu dự án!');
      };
    }
    $('#sh-gen', m.el).onclick = () => { $('#sh-pw', m.el).value = makeRandPass(); };
    $('#sh-form', m.el).onsubmit = (e) => {
      e.preventDefault();
      App.guard(async () => {
        const fd = App.formData(e.target);
        const pw = String(fd.password || '').trim();
        const res = await App.api(`/api/p/${p.id}/share`, {
          method: 'PUT',
          body: {
            share_enabled: fd.share_enabled === '1',
            share_role: fd.share_role,
            password: pw || undefined,
          },
        });
        cur = res;
        if (pw) justSetPass = pw;
        await App.loadProjects();
        App.toast(pw ? 'Đã cập nhật mật khẩu & cài đặt chia sẻ dự án!' : 'Đã lưu cài đặt chia sẻ!');
        renderBody();
        if (onDone) onDone();
      });
    };
    $('#sh-regen', m.el).onclick = () => App.guard(async () => {
      if (!confirm('Tạo đường link mới? Đường link cũ đã gửi trước đây sẽ KHÔNG còn truy cập được nữa!')) return;
      cur = await App.api(`/api/p/${p.id}/share`, { method: 'PUT', body: { regenerate: true } });
      await App.loadProjects();
      App.toast('Đã tạo đường link chia sẻ mới (link cũ đã vô hiệu hóa)!');
      renderBody();
      if (onDone) onDone();
    });
    if ($('#sh-kick', m.el)) {
      $('#sh-kick', m.el).onclick = () => App.guard(async () => {
        cur = await App.api(`/api/p/${p.id}/share`, { method: 'PUT', body: { revoke_sessions: true } });
        App.toast('Đã đăng xuất toàn bộ phiên đang mở qua link của dự án này!');
        renderBody();
      });
    }
  };
  renderBody();
}

/* ---------- Tổng quan các dự án (BGĐ) ---------- */
function projectModal(p, onDone) {
  const isNew = !p || !p.id;
  const v = (k, def = '') => esc(p?.[k] ?? def);
  const m = App.modal(isNew ? '＋ Tạo dự án mới' : `✎ Điều chỉnh thông tin dự án — ${esc(p.code)}`, `
    <div style="background:#f0fdf4;border:1.5px solid #bbf7d0;border-radius:12px;padding:12px 14px;margin-bottom:14px">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px">
        <b style="color:#14532d">📄 Nhập thông tin tự động từ Hợp đồng / LOA</b>
        <span class="small muted">(PDF, Word .docx, Excel, Ảnh chụp trang hợp đồng)</span>
        <span style="flex:1"></span>
        <button class="btn sm" id="pm-ct-toggle-txt" type="button">📋 Dán văn bản</button>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <input type="file" id="pm-ct-files" multiple accept=".pdf,.docx,.xlsx,.xlsm,.xls,.csv,.png,.jpg,.jpeg,.webp,.txt" style="flex:1;min-width:200px;background:#fff;padding:6px 8px;border:1px solid #cfd8d2;border-radius:8px;font-size:13px">
        <button class="btn pri sm" id="pm-ct-run" type="button">✦ Đọc hợp đồng &amp; Tự điền</button>
      </div>
      <div id="pm-ct-txt-wrap" style="display:none;margin-top:8px">
        <textarea id="pm-ct-text" rows="4" placeholder="Dán nhanh đoạn trích Hợp đồng / Thư trúng thầu LOA (Số HĐ, Tên dự án, Chủ đầu tư, Giá trị, Tạm ứng, Bảo hành, Tiến độ…)" style="width:100%;border:1px solid #cfd8d2;border-radius:8px;padding:8px;font-size:13px"></textarea>
      </div>
      <div id="pm-ct-res" class="small" style="margin-top:6px;display:none"></div>
    </div>
    <form id="pmf">
    <div class="row">
      <div class="field"><label>Mã dự án *</label><input name="code" value="${v('code')}" required placeholder="VD: DA26041"></div>
      <div class="field" style="grid-column:span 2"><label>Tên dự án *</label><input name="name" value="${v('name')}" required placeholder="VD: SONASEA PREMIER NHA TRANG - KHU PUBLIC"></div>
    </div>
    <div class="row">
      <div class="field" style="grid-column:span 2"><label>Gói thầu / Phạm vi hợp đồng</label><input name="package" value="${v('package')}" placeholder="VD: Gói thầu thi công hoàn thiện nội thất"></div>
      <div class="field"><label>Chủ đầu tư</label><input name="client" value="${v('client')}" placeholder="Tên Chủ đầu tư"></div>
    </div>
    <div class="row">
      <div class="field"><label>Địa điểm</label><input name="location" value="${v('location')}" placeholder="TP.HCM / Nha Trang / Hạ Long…"></div>
      <div class="field"><label>Ngày khởi công *</label><input type="date" name="start" value="${v('start', todayVN())}" required></div>
      <div class="field"><label>Ngày hoàn thành cam kết *</label><input type="date" name="finish" value="${v('finish', addDays(todayVN(), 90))}" required></div>
    </div>
    <div class="row">
      <div class="field"><label>Giá trị HĐ trước VAT (đồng)</label><input type="number" step="any" name="contract_value" value="${p?.contract_value || ''}" placeholder="VD: 35000000000"></div>
      <div class="field"><label>Giá trị HĐ gồm VAT (đồng)</label><input type="number" step="any" name="contract_vat" value="${p?.contract_vat || ''}"></div>
      <div class="field"><label>Ngân sách dự toán (đồng)</label><input type="number" step="any" name="budget" value="${p?.budget || ''}"></div>
    </div>
    <div class="row">
      <div class="field"><label>Tạm ứng (%)</label><input type="number" step="any" name="advance_pct" value="${p?.advance_pct ?? ''}" placeholder="20"></div>
      <div class="field"><label>Giữ lại bảo hành (%)</label><input type="number" step="any" name="retention_pct" value="${p?.retention_pct ?? ''}" placeholder="5"></div>
      <div class="field"><label>Hạn thanh toán (ngày)</label><input type="number" name="pay_days" value="${p?.pay_days ?? ''}" placeholder="30"></div>
      <div class="field"><label>Giờ chốt báo cáo</label><input type="time" name="cutoff" value="${v('cutoff', '20:30')}"></div>
    </div>
    <div class="row">
      <div class="field"><label>Các khối / khu vực (cách nhau dấu phẩy)</label><input name="blocks" value="${v('blocks')}" placeholder="VD: Tháp A, Tháp B, Khu Public"></div>
      <div class="field"><label>Các tầng (cách nhau dấu phẩy)</label><input name="levels" value="${v('levels')}" placeholder="VD: L1, L2, L3, L4"></div>
    </div>
    <div class="row">
      <div class="field"><label>${isNew ? '🔒 Mật khẩu riêng cho dự án * (bắt buộc)' : '🔒 Đổi mật khẩu dự án (để trống nếu giữ nguyên)'}</label>
        <div style="display:flex;gap:6px"><input name="access_pass" id="pm-pw" ${isNew ? 'required minlength="4"' : 'minlength="4"'} placeholder="VD: DA26041@2026" autocomplete="new-password" style="flex:1"><button class="btn sm" id="pm-gen" type="button">🎲 Ngẫu nhiên</button></div>
      </div>
      ${isNew ? `<div class="field"><label>Quyền khi vào qua link chia sẻ</label><select name="share_role"><option value="manager">✎ Kiểm tra & Cập nhật dữ liệu</option><option value="viewer">👁 Chỉ xem</option></select></div>` : ''}
    </div>
    <div class="field"><label>Ghi chú phạm vi công việc (SOW)</label><textarea name="sow" rows="2" placeholder="Mô tả ngắn phạm vi Fit-out, Built-in, Loose…">${v('sow')}</textarea></div>
  </form>`, {
    wide: true,
    foot: `${!isNew ? '<button class="btn dan" id="pm-del" type="button">🗑 Xoá dự án</button><button class="btn" id="pm-share" type="button">🔗 Chia sẻ & Mật khẩu</button><span style="flex:1"></span>' : ''}<button class="btn" data-close>Huỷ</button><button class="btn pri" id="pm-save" type="button">${isNew ? 'Tạo dự án' : 'Lưu thay đổi'}</button>`,
  });

  if ($('#pm-ct-toggle-txt', m.el)) {
    $('#pm-ct-toggle-txt', m.el).onclick = () => {
      const w = $('#pm-ct-txt-wrap', m.el);
      w.style.display = w.style.display === 'none' ? '' : 'none';
      if (w.style.display === '') $('#pm-ct-text', m.el).focus();
    };
  }
  if ($('#pm-ct-run', m.el)) {
    $('#pm-ct-run', m.el).onclick = () => App.guard(async () => {
      const fi = $('#pm-ct-files', m.el);
      const txt = ($('#pm-ct-text', m.el)?.value || '').trim();
      if (!fi.files?.length && !txt) {
        App.toast('Vui lòng chọn file Hợp đồng (PDF, Word .docx, Excel, Ảnh) hoặc bấm "Dán văn bản"!', true);
        return;
      }
      const btn = $('#pm-ct-run', m.el);
      const box = $('#pm-ct-res', m.el);
      btn.disabled = true;
      btn.textContent = '⏳ Đang đọc hợp đồng…';
      box.style.display = '';
      box.innerHTML = '<span class="muted">Đang trích xuất thông tin từ tài liệu hợp đồng…</span>';
      try {
        const fd = new FormData();
        for (const f of fi.files || []) fd.append('files', f);
        if (txt) fd.append('rawText', txt);
        const r = await App.api('/api/projects/parse-contract', { method: 'POST', body: fd });
        const pr = r.project || {};
        const form = $('#pmf', m.el);
        const fields = ['code', 'name', 'package', 'client', 'location', 'start', 'finish', 'contract_value', 'contract_vat', 'budget', 'advance_pct', 'retention_pct', 'pay_days', 'blocks', 'levels', 'sow'];
        let filled = 0;
        for (const k of fields) {
          const val = pr[k];
          if (val !== undefined && val !== null && val !== '') {
            const inp = form.elements[k];
            if (inp) {
              inp.value = val;
              inp.style.background = '#ecfdf5';
              inp.style.borderColor = '#22c55e';
              filled++;
            }
          }
        }
        // Nếu tạo mới và chưa có mật khẩu dự án → gợi ý mật khẩu theo mã dự án
        if (isNew && $('#pm-pw', m.el) && !$('#pm-pw', m.el).value && pr.code) {
          const pre = String(pr.code).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8) || 'ALL';
          $('#pm-pw', m.el).value = `${pre}@${Math.floor(1000 + Math.random() * 9000)}`;
        }
        const modeLbl = r.mode === 'claude' ? `Claude AI (${r.model})` : r.mode === 'gemini' ? `Gemini AI (${r.model})` : 'Bộ phân tích nội bộ';
        box.innerHTML = `<div style="color:#14532d"><b>✅ Đã tự điền ${filled} mục từ Hợp đồng</b> (${esc(modeLbl)}): ${esc(r.summary || '')}</div>`
          + (r.calculations?.length ? `<div class="muted" style="margin-top:3px">• ${r.calculations.map(esc).join('<br>• ')}</div>` : '')
          + (r.warnings?.length ? `<div style="color:#a35a07;margin-top:3px">⚠ ${r.warnings.map(esc).join(' · ')}</div>` : '');
        App.toast(`Đã trích xuất & điền ${filled} thông tin từ Hợp đồng — kiểm tra lại rồi bấm Lưu!`);
      } catch (e) {
        box.innerHTML = `<span style="color:var(--red)">${esc(e.message)}</span>`;
        throw e;
      } finally {
        btn.disabled = false;
        btn.textContent = '✦ Đọc hợp đồng & Tự điền';
      }
    });
  }
  if ($('#pm-gen', m.el)) {
    $('#pm-gen', m.el).onclick = () => {
      const code = ($('#pmf [name=code]', m.el).value || 'ALL').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6) || 'ALL';
      $('#pm-pw', m.el).value = `${code}@${Math.floor(1000 + Math.random() * 9000)}`;
    };
  }
  if (!isNew && $('#pm-share', m.el)) {
    $('#pm-share', m.el).onclick = () => { m.close(); shareProjectModal(p, onDone); };
  }
  $('#pm-save', m.el).onclick = () => App.guard(async () => {
    const f = $('#pmf', m.el);
    if (!f.reportValidity()) return;
    const data = App.formData(f);
    let created = null;
    if (isNew) {
      created = await App.api('/api/projects', { method: 'POST', body: data });
      App.pid = created.id;
      localStorage.setItem('ct_pid', created.id);
    } else {
      await App.api(`/api/p/${p.id}`, { method: 'PUT', body: data });
    }
    await App.loadProjects();
    App.cache = {};
    m.close();
    App.toast(isNew ? 'Đã tạo dự án mới với đường link chia sẻ riêng!' : 'Đã cập nhật thông tin dự án!');
    if (onDone) onDone(); else App.render();
  });

  if (!isNew && $('#pm-del', m.el)) {
    $('#pm-del', m.el).onclick = () => App.guard(async () => {
      if (!confirm(`Xoá vĩnh viễn dự án "${p.code} — ${p.name}" cùng toàn bộ dữ liệu bên trong?`)) return;
      await App.api(`/api/p/${p.id}`, { method: 'DELETE' });
      await App.loadProjects();
      App.cache = {};
      m.close();
      App.toast(`Đã xoá dự án ${p.code}`);
      if (onDone) onDone(); else App.render();
    });
  }
}

App.views.portfolio = async (page) => {
  const [rows, fullProjects] = await Promise.all([App.api('/api/portfolio'), App.api('/api/projects')]);
  const byId = new Map(fullProjects.map((x) => [x.id, x]));
  const canEdit = App.canManageProjects();
  const demoCount = fullProjects.filter((x) => String(x.code || '').startsWith('DEMO')).length;
  const tot = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);

  page.innerHTML = `<div class="ph">
    <div>
      <h1>Tổng quan các dự án</h1>
      <p>Dành cho Quản trị tổng / BGĐ — theo dõi tất cả dự án, lấy đường link chia sẻ & đặt mật khẩu riêng cho từng dự án.</p>
    </div>
    <div class="sp"></div>
    <div class="btns">
      ${canEdit && demoCount > 1 ? `<button class="btn" id="pf-dedupe" type="button">🧹 Dọn ${demoCount - 1} dự án DEMO trùng</button>` : ''}
      ${canEdit ? '<button class="btn pri" id="pf-new" type="button">＋ Tạo dự án mới</button>' : ''}
    </div>
  </div>
  <div class="grid g4 kpis" style="margin-bottom:14px">
    <div class="card kpi"><div class="l">Dự án đang triển khai</div><div class="v">${rows.length}</div><div class="s">${rows.filter((r) => r.spi < 0.95).length} dự án SPI(t) &lt; 0,95</div></div>
    <div class="card kpi"><div class="l">Tổng giá trị hợp đồng</div><div class="v">${vnd(tot('contract'))}</div></div>
    <div class="card kpi"><div class="l">Sản lượng lũy kế</div><div class="v">${vnd(tot('done'))}</div><div class="s">${pct(tot('done') / (tot('contract') || 1), 1)}</div></div>
    <div class="card kpi"><div class="l">Đã thu / được duyệt</div><div class="v">${vnd(tot('paid'))}</div><div class="s">được duyệt ${vnd(tot('approved'))}</div></div>
  </div>
  <div class="card" style="padding:0"><div class="tw"><table class="t"><thead><tr><th>Dự án</th><th>Tiến độ thực tế / KH</th><th class="right">SPI(t)</th><th class="right">Dự báo xong</th><th class="right">Sản lượng</th><th class="right">Đã thu</th><th class="right">Lỗi A</th><th class="right">HS quá hạn</th><th class="right">Đơn hàng trễ</th><th class="right">Nhân lực</th>${canEdit ? '<th class="right">Chia sẻ & Thao tác</th>' : ''}</tr></thead><tbody>
    ${rows.map((r) => {
      const fp = byId.get(r.id);
      const pwBadge = fp?.has_password
        ? (fp.share_enabled ? '<span class="chip g" style="font-size:10px">🔒 Đã đặt MK</span>' : '<span class="chip r" style="font-size:10px">🔴 Khoá link</span>')
        : '<span class="chip a" style="font-size:10px">⚠ Chưa đặt MK</span>';
      return `<tr class="click" data-id="${r.id}"><td><b>${esc(r.code)}</b> ${pwBadge}<div class="small">${esc(r.name)}</div><div class="small muted">${esc(r.package || '')}</div></td>
      <td style="min-width:130px">${progBar(r.ev, r.pv, r.spi < 0.9)}<div class="small muted">${pct(r.ev)} / ${pct(r.pv)}</div></td>
      <td class="right"><span class="chip ${r.spi >= 0.98 ? 'g' : r.spi >= 0.9 ? 'a' : 'r'}">${r.spi.toFixed(2)}</span></td>
      <td class="right small">${vnDate(r.forecast)}<div style="${r.slip > 0 ? 'color:var(--red)' : ''}">${r.slip > 0 ? 'trễ ' + r.slip + ' ngày' : 'đúng hạn'}</div></td>
      <td class="right num">${vnd(r.done)}<div class="small muted">${pct(r.done / (r.contract || 1))} HĐ</div></td><td class="right num">${vnd(r.paid)}</td>
      <td class="right ${r.catA ? '' : 'muted'}" style="${r.catA ? 'color:var(--red);font-weight:700' : ''}">${r.catA}</td><td class="right" style="${r.sub_over ? 'color:var(--red);font-weight:700' : ''}">${r.sub_over}</td>
      <td class="right" style="${r.ord_late ? 'color:var(--red);font-weight:700' : ''}">${r.ord_late}</td><td class="right num">${r.man}</td>
      ${canEdit ? `<td class="right nowrap"><button class="btn sm pri" data-pshare="${r.id}" type="button">🔗 Chia sẻ</button> <button class="btn sm" data-pedit="${r.id}" type="button">✎ Sửa</button> ${rows.length > 1 ? `<button class="btn sm dan" data-pdel="${r.id}" type="button">Xoá</button>` : ''}</td>` : ''}</tr>`;
    }).join('')}</tbody></table></div></div>`;

  $$('tr[data-id]', page).forEach((tr) => (tr.onclick = () => { App.pid = +tr.dataset.id; localStorage.setItem('ct_pid', App.pid); App.go('dash'); }));
  if (canEdit) {
    $('#pf-new').onclick = () => projectModal(null);
    if ($('#pf-dedupe')) {
      $('#pf-dedupe').onclick = () => App.guard(async () => {
        if (!confirm('Xoá các dự án DEMO bị trùng lặp và chỉ giữ lại 1 bản mẫu?')) return;
        const r = await App.api('/api/projects/dedupe-demo', { method: 'POST' });
        await App.loadProjects();
        App.cache = {};
        App.toast(`Đã dọn sạch ${r.deleted} dự án DEMO trùng!`);
        App.render();
      });
    }
    $$('[data-pshare]', page).forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      shareProjectModal(byId.get(+b.dataset.pshare), () => App.render());
    }));
    $$('[data-pedit]', page).forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      projectModal(byId.get(+b.dataset.pedit));
    }));
    $$('[data-pdel]', page).forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      const proj = byId.get(+b.dataset.pdel);
      if (!proj) return;
      App.guard(async () => {
        if (!confirm(`Xoá vĩnh viễn dự án "${proj.code} — ${proj.name}"?`)) return;
        await App.api(`/api/p/${proj.id}`, { method: 'DELETE' });
        await App.loadProjects();
        App.cache = {};
        App.toast(`Đã xoá dự án ${proj.code}`);
        App.render();
      });
    }));
  }
};

/* ---------- Kế hoạch 3 tuần (Last Planner) ---------- */
App.views.weekly = async (page) => {
  const [la, ppc, cons, tasks] = await Promise.all([App.api(App.P('/lookahead')), App.api(App.P('/ppc')), App.api(App.P('/constraints')), App.tasks()]);
  const canEdit = App.can('admin', 'manager');
  const w = la.weeks;
  const reasons = ['Thiếu nhân lực', 'Vật tư / đồ gỗ về trễ', 'Chờ nghiệm thu bước trước', 'Mặt bằng chưa bàn giao', 'Chờ shop drawing / mẫu duyệt', 'FAT không đạt', 'Thời tiết', 'Khác'];
  const last = ppc.weeks[ppc.weeks.length - 1];
  page.innerHTML = `<div class="ph"><div><h1>Kế hoạch 3 tuần · PPC</h1><p>Ban chỉ huy cam kết khối lượng theo tuần. PPC = số cam kết hoàn thành ÷ tổng cam kết, mục tiêu ≥ 80%.</p></div></div>
  <div class="grid g64" style="margin-bottom:14px">
    <div class="card"><h2>Kế hoạch 3 tuần tới</h2><div class="tw" style="max-height:540px"><table class="t"><thead><tr><th>Hạng mục</th><th class="right">Còn lại</th><th class="right">Cần/ngày</th>${w.map((x) => `<th class="right nowrap">Tuần ${vnDate(x).slice(0, 5)}</th>`).join('')}</tr></thead><tbody>
      ${la.rows.map((r) => `<tr><td><b>${esc(r.name)}</b><div class="small muted">${esc(r.wbs)} · hạn ${vnDate(r.finish)} ${stateChip(r.state)}</div></td><td class="right num">${fmt(r.remain, 1)} ${esc(r.unit)}</td><td class="right num"><b>${fmt(r.per_day, 1)}</b></td>
        ${w.map((x) => `<td class="right">${canEdit ? `<input class="inp num" style="width:80px;padding:4px 6px;text-align:right" data-t="${r.id}" data-w="${x}" value="${r.commit[x]?.qty ?? ''}" placeholder="${fmt(Math.min(r.remain, r.per_day * 6), 0)}">` : fmt(r.commit[x]?.qty)}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="6" class="empty">Không có việc trong 3 tuần tới</td></tr>'}
    </tbody></table></div></div>
    <div class="card"><h2>PPC 8 tuần</h2>${ppcChart(ppc)}</div>
  </div>
  ${last && last.misses.length ? `<div class="card" style="margin-bottom:14px"><h2>Tuần ${vnDate(last.week)}: cam kết không đạt — ghi lý do</h2><div class="tw"><table class="t"><thead><tr><th>Hạng mục</th><th class="right">Cam kết</th><th class="right">Thực tế</th><th>Lý do</th></tr></thead><tbody>
    ${last.misses.map((c) => `<tr><td>${esc(c.name)}</td><td class="right num">${fmt(c.qty)} ${esc(c.unit)}</td><td class="right num" style="color:var(--red)">${fmt(c.actual, 1)}</td><td>${canEdit ? `<select class="inp" style="padding:4px 6px" data-rt="${c.task_id}" data-rw="${c.week}" data-q="${c.qty}"><option value=""></option>${reasons.map((x) => `<option ${c.reason === x ? 'selected' : ''}>${x}</option>`).join('')}</select>` : esc(c.reason || '')}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
  <div class="card"><h2>Khó khăn — có người chịu trách nhiệm và hạn xử lý<span class="sp"></span>${canAct() ? '<button class="btn sm pri" id="nc">＋ Khó khăn</button>' : ''}</h2>
    <div class="tw"><table class="t"><thead><tr><th>Khó khăn</th><th>Loại</th><th>Người xử lý</th><th>Hạn</th><th>Hạng mục</th><th></th></tr></thead><tbody>
    ${cons.map((c) => `<tr style="${c.status === 'closed' ? 'opacity:.5' : ''}"><td><b>${esc(c.title)}</b></td><td class="small">${esc(c.kind || '')}</td><td class="small">${esc(c.owner || '—')}</td><td class="small nowrap" style="${c.status === 'open' && c.due < todayVN() ? 'color:var(--red);font-weight:700' : ''}">${vnDate(c.due)}</td><td class="small">${esc(c.wbs || '')}</td>
      <td>${c.status === 'open' ? `<button class="btn sm" data-cl="${c.id}">✓ Đã gỡ</button>` : '<span class="chip g">Đã gỡ</span>'}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Không có</td></tr>'}</tbody></table></div></div>`;
  $$('[data-t]').forEach((i) => (i.onchange = () => App.guard(async () => { await App.api(App.P('/commitments'), { method: 'POST', body: { task_id: i.dataset.t, week: i.dataset.w, qty: i.value } }); App.toast('Đã lưu cam kết'); })));
  $$('[data-rt]').forEach((s) => (s.onchange = () => App.guard(async () => { await App.api(App.P('/commitments'), { method: 'POST', body: { task_id: s.dataset.rt, week: s.dataset.rw, qty: s.dataset.q, reason: s.value } }); App.toast('Đã ghi lý do'); })));
  $$('[data-cl]').forEach((b) => (b.onclick = () => App.guard(async () => { await App.api(`/api/constraints/${b.dataset.cl}`, { method: 'PUT', body: { status: 'closed' } }); App.render(); })));
  if ($('#nc')) $('#nc').onclick = () => {
    const m = App.modal('Thêm khó khăn', `<form id="cf"><div class="field"><label>Khó khăn</label><input name="title" required></div>
      <div class="row"><div class="field"><label>Loại</label><select name="kind">${['Mặt bằng', 'Hồ sơ / phê duyệt', 'Sản xuất', 'Vật tư', 'Nhân lực', 'Phối hợp', 'Khác'].map((x) => `<option>${x}</option>`).join('')}</select></div><div class="field"><label>Hạn xử lý</label><input type="date" name="due" value="${addDays(todayVN(), 3)}" required></div></div>
      <div class="field"><label>Người / bên chịu trách nhiệm</label><input name="owner" required></div>
      <div class="field"><label>Hạng mục bị ảnh hưởng</label><select name="task_id"><option value=""></option>${tasks.filter((t) => t.pct < 1).map((t) => `<option value="${t.id}">${esc(t.wbs)} · ${esc(t.name)}</option>`).join('')}</select></div></form>`,
    { foot: '<button class="btn" data-close>Huỷ</button><button class="btn pri" id="cs">Lưu</button>' });
    $('#cs', m.el).onclick = () => App.guard(async () => { const f = $('#cf', m.el); if (!f.reportValidity()) return; await App.api(App.P('/constraints'), { method: 'POST', body: App.formData(f) }); m.close(); App.render(); });
  };
};

/* ---------- Báo cáo tuần / ngày / tháng ---------- */
App.views.summary = async (page, qs) => {
  const period = qs.get('period') || 'week', date = qs.get('date') || todayVN();
  const s = await App.api(App.P(`/summary?period=${period}&date=${date}`));
  const P = { day: 'NGÀY', week: 'TUẦN', month: 'THÁNG' }[period];
  let n = 0, sec = 0;
  const T = (t) => `<h4 style="margin:12px 0 6px;font-size:13px">Bảng ${++n}. ${t}</h4>`;
  const H = (t) => `<h3 style="margin:18px 0 6px">${++sec}. ${t}</h3>`;
  const S = s.summary, Q = s.qs;
  const sub = `Báo cáo ${P.toLowerCase()} ${vnDate(date)} — ${s.project.code}`;
  const tbl = (head, rows, empty = 'Không có.') => rows.length ? `<div class="tw"><table class="t small"><thead><tr>${head.map((h) => `<th${h.startsWith('>') ? ' class="right"' : ''}>${h.replace('>', '')}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : `<p class="small">${empty}</p>`;
  const prog = {};
  for (const r of s.progress) { const k = r.task_id; prog[k] = prog[k] || { ...r, qty: 0, man: 0 }; prog[k].qty += r.qty; prog[k].man += r.man_day + r.man_night; }
  page.innerHTML = `<div class="ph no-print"><div><h1>Báo cáo tuần · ngày</h1><p>Tự tổng hợp từ số liệu hiện trường, hồ sơ, đơn hàng, nhân lực và QS. In / lưu PDF hoặc sao chép vào email gửi Ban giám đốc.</p></div><div class="sp"></div>
    <div class="btns"><select class="inp" id="pp" style="width:auto"><option value="day">Ngày</option><option value="week">Tuần (7 ngày)</option><option value="month">Tháng (30 ngày)</option></select><input type="date" class="inp" id="pd" value="${date}" style="width:auto">
    <button class="btn" id="cp">⧉ Sao chép</button><a class="btn" href="mailto:?subject=${encodeURIComponent(sub)}">✉ Email</a><button class="btn pri" onclick="window.print()">🖨 In / PDF</button></div></div>
  <div class="card" id="rep" style="max-width:980px">
    <div style="border-bottom:3px solid var(--g7);padding-bottom:10px;margin-bottom:12px;display:flex;gap:12px;align-items:center"><div class="rep-logo">${LOGO.full}</div><div><b>ALLIANCE CONSTRUCTION & INTERIOR</b><div class="small muted">${esc(s.project.code)} · ${esc(s.project.name)}${s.project.package ? ' · ' + esc(s.project.package) : ''}</div></div></div>
    <h2 style="font-size:18px">BÁO CÁO ${P} — ${period === 'day' ? vnDate(date) : `${vnDate(s.from)} – ${vnDate(date)}`}</h2>
    ${H('Tóm tắt')}
    <ul style="margin:0;padding-left:20px;line-height:1.8">
      <li>Tiến độ thực tế <b>${pct(S.ev, 1)}</b> / kế hoạch <b>${pct(S.pv, 1)}</b> — SPI(t) <b style="${S.spi < 0.95 ? 'color:var(--red)' : ''}">${S.spi.toFixed(2)}</b>; dự báo hoàn thành <b>${vnDate(S.forecast)}</b> (mốc ${vnDate(S.finish)}${S.slip > 0 ? `, <b style="color:var(--red)">trễ ${S.slip} ngày</b>` : ', đúng hạn'}).</li>
      ${Q ? `<li>Sản lượng trong kỳ <b>${vnd(Q.prodPeriod)}</b>; lũy kế <b>${vnd(Q.prodCum)}</b> (${pct(Q.prodCum / (Q.contract || 1), 1)} HĐ ${vnd(Q.contract)}) so với kế hoạch ${vnd(Q.prodPlan)}. Đã thu ${vnd(Q.paid)}.</li>` : ''}
      <li>${s.subs.filter((x) => x.status === 'open').length} hồ sơ đang chờ duyệt (${s.subs.filter((x) => x.status === 'open' && x.due < date).length} quá hạn) · ${s.orders.length} đơn hàng cần theo dõi · ${s.defects?.open || 0} lỗi mở (${s.defects?.catA || 0} loại A) · ${S.late} hạng mục chậm.</li></ul>
    ${H('Tiến độ thi công')}
    ${T('Dự báo theo bộ môn')}${tbl(['Bộ môn', '>Thực tế', '>KH', '>SPI(t)', '>Dự báo xong', '>Trễ'], s.byTrade.map((t) => `<tr><td>${esc(t.trade)}</td><td class="right">${pct(t.ev)}</td><td class="right">${pct(t.pv)}</td><td class="right" style="${t.spi < 0.95 ? 'color:var(--red);font-weight:700' : ''}">${t.spi.toFixed(2)}</td><td class="right">${vnDate(t.forecast)}</td><td class="right">${t.slip > 0 ? t.slip + ' ngày' : '—'}</td></tr>`))}
    ${T('Khối lượng thực hiện trong kỳ')}${tbl(['Bộ môn', 'Hạng mục', '>Khối lượng', Q ? '>Giá trị' : '>Công'], Object.values(prog).sort((a, b) => (a.trade + a.wbs).localeCompare(b.trade + b.wbs)).map((r) => `<tr><td>${esc(r.trade)}</td><td>${esc(r.name)}</td><td class="right">${fmt(r.qty, 1)} ${esc(r.unit)}</td><td class="right">${Q ? vnd(r.qty * (r.unit_price || 0)) : r.man}</td></tr>`), 'Không có báo cáo trong kỳ.')}
    ${s.late.length ? T('Hạng mục chậm nhất') + tbl(['WBS', 'Hạng mục', '>Thực tế / KH', 'Hạn'], s.late.map((t) => `<tr><td>${esc(t.wbs)}</td><td>${esc(t.name)}</td><td class="right">${pct(t.pct)} / ${pct(t.plan)}</td><td>${vnDate(t.finish)}</td></tr>`)) : ''}
    ${Q ? H('Sản lượng & thanh toán') + T('Các đợt thanh toán') + tbl(['Đợt', 'Đến ngày', '>Đề nghị', '>Duyệt', '>Đã thu', 'Trạng thái'], Q.payments.map((p) => `<tr><td>IPC ${p.no}</td><td>${vnDate(p.period_to)}</td><td class="right">${vnd(p.claimed)}</td><td class="right">${p.approved != null ? vnd(p.approved) : '—'}</td><td class="right">${p.paid ? vnd(p.paid) : '—'}</td><td>${PSTAT[p.status][0]}</td></tr>`)) : ''}
    ${H('Nhân lực')}
    ${T('Nhân lực bình quân / ngày theo tổ đội')}${tbl(['Tổ đội', 'Bộ môn', '>Ca ngày', '>Ca tối', '>Tăng ca'], s.manpower.map((r) => `<tr><td>${esc(r.team)}${r.party === 'sub' ? ' <span class="muted">(TP)</span>' : ''}</td><td>${esc(r.trade)}</td><td class="right">${r.day}</td><td class="right">${r.night}</td><td class="right">${r.ot}</td></tr>`), 'Chưa khai nhân lực trong kỳ.')}
    ${H('Hồ sơ kỹ thuật (shop drawing · mẫu · phòng mẫu · RFI)')}
    ${tbl(['Số', 'Nội dung', 'Loại', 'Hạn', 'Tình trạng'], s.subs.map((x) => `<tr><td>${esc(x.code)}</td><td>${esc(x.title)}</td><td>${KIND[x.kind]}</td><td style="${x.status === 'open' && x.due < date ? 'color:var(--red);font-weight:700' : ''}">${vnDate(x.due)}</td><td>${x.status === 'open' ? 'Chờ duyệt' : 'Đã trả lời ' + (x.result || '')}</td></tr>`))}
    ${H('Đặt hàng & sản xuất')}
    ${tbl(['BOQ', 'Hạng mục', 'Loại', '>SX / Về / BOQ', 'FAT', 'Cần ngày'], s.orders.map((m) => `<tr><td>${esc(m.boq)}</td><td>${esc(m.name)}</td><td>${OTYPE[m.type]?.[1] || ''}</td><td class="right">${m.type === 'factory' ? fmt(m.produced) + ' / ' : ''}${fmt(m.delivered)} / ${fmt(m.qty)} ${esc(m.unit)}</td><td>${m.fat === 'pass' ? 'Đạt' : m.fat === 'fail' ? '<b style="color:var(--red)">Không đạt</b>' : '—'}</td><td style="${m.need_date < date ? 'color:var(--red);font-weight:700' : ''}">${vnDate(m.need_date)}</td></tr>`))}
    ${H('Chất lượng & nghiệm thu')}
    <p class="small" style="margin:0">Lỗi mở ${s.defects?.open || 0} · chờ kiểm tra ${s.defects?.rect || 0} · loại A chưa đóng <b>${s.defects?.catA || 0}</b> · mới trong kỳ ${s.defects?.new || 0} · đóng trong kỳ ${s.defects?.closed || 0}. Biên bản ký đủ trong kỳ ${s.records?.done || 0}, đang chờ ký ${s.records?.signing || 0}.</p>
    ${s.overdueDef.length ? T('Lỗi quá hạn sửa') + tbl(['Mã', 'Lỗi', 'Loại', 'Người xử lý', 'Hạn'], s.overdueDef.map((d) => `<tr><td>${esc(d.code)}</td><td>${esc(d.title)}</td><td>${d.cat}</td><td>${esc(d.full_name || '')}</td><td style="color:var(--red)">${vnDate(d.due)}</td></tr>`)) : ''}
    ${H('Khó khăn, vướng mắc')}
    ${tbl(['Khó khăn', 'Người xử lý', 'Hạn'], s.constraints.map((c) => `<tr><td>${esc(c.title)}</td><td>${esc(c.owner)}</td><td style="${c.due < date ? 'color:var(--red);font-weight:700' : ''}">${vnDate(c.due)}</td></tr>`))}
    ${H('Kiến nghị')}
    ${s.recommendations.length ? `<ol style="margin:0;padding-left:20px;line-height:1.8">${s.recommendations.map((r) => `<li>${esc(r)}</li>`).join('')}</ol>` : '<p>Không có kiến nghị — dự án đang đúng kế hoạch.</p>'}
  </div>`;
  $('#pp').value = period;
  $('#pp').onchange = $('#pd').onchange = () => App.go(`summary?period=${$('#pp').value}&date=${$('#pd').value}`);
  $('#cp').onclick = async () => {
    const html = $('#rep').innerHTML;
    try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([`<div style="font-family:Arial,sans-serif">${html}</div>`], { type: 'text/html' }), 'text/plain': new Blob([$('#rep').innerText], { type: 'text/plain' }) })]); }
    catch { await navigator.clipboard.writeText($('#rep').innerText); }
    App.toast('Đã sao chép — dán vào thân email');
  };
};

/* ---------- Quản trị ---------- */
const POSITIONS = ['BGĐ', 'PM', 'CHT', 'Kỹ sư', 'QA/QC', 'QS', 'Xưởng', 'Mua hàng', 'Phòng mẫu', 'Thầu phụ', 'TVGS', 'CĐT', 'Vận hành'];
App.views.admin = async (page, qs) => {
  const tab = qs.get('tab') || 'project';
  const isAdmin = App.can('admin') && !App.me.is_project_guest;
  page.innerHTML = `<div class="ph"><div><h1>Dự án, Link chia sẻ & Quản trị tổng</h1><p>Mỗi dự án có 1 đường link & mật khẩu riêng (giống Google Drive). Tài khoản Quản trị tổng (<b>${esc(App.me.username)}</b>) đăng nhập được vào tất cả các dự án.</p></div></div>
    <div class="tabs"><button data-t="project" class="${tab === 'project' ? 'on' : ''}">🔗 Dự án & Link chia sẻ</button><button data-t="users" class="${tab === 'users' ? 'on' : ''}">👑 Tài khoản Quản trị</button><button data-t="me" class="${tab === 'me' ? 'on' : ''}">🔑 Mật khẩu của tôi</button>${isAdmin ? `<button data-t="audit" class="${tab === 'audit' ? 'on' : ''}">Nhật ký</button>` : ''}</div><div id="ac"></div>`;
  $$('.tabs button').forEach((b) => (b.onclick = () => App.go('admin?tab=' + b.dataset.t)));
  const el = $('#ac');
  if (tab === 'users') {
    App.cache.users = null;
    const users = await App.users();
    el.innerHTML = `<div class="hint" style="margin-bottom:12px">
        <b>👑 Tài khoản Quản trị tổng:</b> Chỉ giữ thông tin người quản trị (truy cập được <b>tất cả dự án</b> khi đăng nhập vào link tổng). Từng dự án riêng biệt sẽ dùng <b>Link chia sẻ + Mật khẩu dự án</b> tại tab <b>"🔗 Dự án & Link chia sẻ"</b>.
      </div>
      ${isAdmin ? '<div class="btns" style="margin-bottom:12px"><button class="btn pri" id="nu">＋ Thêm tài khoản Quản trị tổng</button></div>' : ''}
      <div class="card" style="padding:0"><div class="tw"><table class="t"><thead><tr><th>Họ tên</th><th>Tài khoản</th><th>Chức danh</th><th>Quyền truy cập</th><th>Trạng thái</th>${isAdmin ? '<th class="right">Thao tác</th>' : ''}</tr></thead><tbody>
      ${users.map((u) => `<tr><td><b>${esc(u.full_name)}</b> ${u.role === 'admin' ? '<span class="chip g">Quản trị tổng · Tất cả dự án</span>' : ''}</td><td><code>${esc(u.username)}</code></td><td><i class="pb ${POSC[u.position] || ''}">${esc(u.position || '—')}</i></td><td>${ROLE[u.role]}</td><td>${u.active ? '<span class="chip g">Hoạt động</span>' : '<span class="chip">Đã khoá</span>'}</td>${isAdmin ? `<td class="right nowrap"><button class="btn sm" data-ue="${u.id}" type="button">✎ Sửa</button>${u.id !== App.me.id ? ` <button class="btn sm dan" data-ud="${u.id}" type="button">Xoá</button>` : ''}</td>` : ''}</tr>`).join('')}</tbody></table></div></div>`;
    if (isAdmin) {
      $('#nu').onclick = () => userModal();
      $$('[data-ue]', el).forEach((b) => (b.onclick = () => userModal(users.find((u) => u.id === +b.dataset.ue))));
      $$('[data-ud]', el).forEach((b) => (b.onclick = () => {
        const u = users.find((x) => x.id === +b.dataset.ud);
        if (!u) return;
        App.guard(async () => {
          if (!confirm(`Xoá vĩnh viễn tài khoản "${u.full_name} (${u.username})"?`)) return;
          await App.api(`/api/users/${u.id}`, { method: 'DELETE' });
          App.toast(`Đã xoá tài khoản ${u.username}`);
          App.render();
        });
      }));
    }
  } else if (tab === 'project') {
    const canManage = App.canManageProjects();
    const projs = await App.api('/api/projects');
    el.innerHTML = `${canManage ? '<div class="btns" style="margin-bottom:12px"><button class="btn pri" id="ap-new" type="button">＋ Tạo dự án mới</button></div>' : ''}
      <div class="card" style="padding:0"><div class="tw"><table class="t">
        <thead><tr><th>Mã & Tên dự án</th><th>Link chia sẻ riêng (giống Drive)</th><th>Bảo mật & Quyền</th><th class="right">Giá trị HĐ</th>${canManage ? '<th class="right">Thao tác</th>' : ''}</tr></thead>
        <tbody>${projs.map((p) => {
          const link = App.projectLink(p);
          return `<tr style="${p.id === App.pid ? 'background:#f0fdf4' : ''}">
          <td><b>${esc(p.code)}</b> ${p.id === App.pid ? '<span class="chip g">Đang chọn</span>' : ''}<div class="small">${esc(p.name)}</div><div class="small muted">${vnDate(p.start)} → ${vnDate(p.finish)}${p.location ? ' · ' + esc(p.location) : ''}</div></td>
          <td class="small" style="min-width:220px">
            <div style="display:flex;gap:6px;align-items:center">
              <code style="font-size:11.5px;background:#f4f7f5;padding:3px 7px;border-radius:6px;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:inline-block" title="${esc(link)}">${esc(link)}</code>
              <button class="btn sm" data-acopy="${esc(link)}" type="button">📋</button>
            </div>
          </td>
          <td class="small">
            <div>${p.has_password ? (p.share_enabled ? '<span class="chip g">🔒 Đã đặt mật khẩu</span>' : '<span class="chip r">🔴 Link tạm khoá</span>') : '<span class="chip a">⚠ Chưa đặt mật khẩu</span>'}</div>
            <div class="muted" style="margin-top:3px">${p.share_role === 'viewer' ? '👁 Chỉ xem' : '✎ Kiểm tra & Cập nhật'}</div>
          </td>
          <td class="right num">${vnd(p.contract_value || 0)}</td>
          ${canManage ? `<td class="right nowrap"><button class="btn sm pri" data-ashare="${p.id}" type="button">🔗 Chia sẻ & MK</button> <button class="btn sm" data-ae="${p.id}" type="button">✎ Sửa</button> ${projs.length > 1 ? `<button class="btn sm dan" data-ad="${p.id}" type="button">Xoá</button>` : ''}</td>` : ''}
        </tr>`;
        }).join('')}</tbody>
      </table></div></div>`;
    $$('[data-acopy]', el).forEach((b) => (b.onclick = async () => {
      await navigator.clipboard.writeText(b.dataset.acopy).catch(() => {});
      App.toast('Đã copy đường link chia sẻ dự án!');
    }));
    if (canManage) {
      $('#ap-new').onclick = () => projectModal(null);
      $$('[data-ashare]', el).forEach((b) => (b.onclick = () => shareProjectModal(projs.find((x) => x.id === +b.dataset.ashare), () => App.render())));
      $$('[data-ae]', el).forEach((b) => (b.onclick = () => projectModal(projs.find((x) => x.id === +b.dataset.ae))));
      $$('[data-ad]', el).forEach((b) => (b.onclick = () => {
        const p = projs.find((x) => x.id === +b.dataset.ad);
        if (!p) return;
        App.guard(async () => {
          if (!confirm(`Xoá vĩnh viễn dự án "${p.code} — ${p.name}"?`)) return;
          await App.api(`/api/p/${p.id}`, { method: 'DELETE' });
          await App.loadProjects();
          App.cache = {};
          App.toast(`Đã xoá dự án ${p.code}`);
          App.render();
        });
      }));
    }
  } else if (tab === 'me') {
    el.innerHTML = `<div class="card" style="max-width:440px">
      <h3 style="margin-top:0">Đổi mật khẩu tài khoản Quản trị tổng (${esc(App.me.username)})</h3>
      <p class="small muted">Khuyến nghị đổi mật khẩu mặc định ngay để bảo vệ quyền truy cập toàn bộ dự án.</p>
      <form id="mf"><div class="field"><label>Mật khẩu hiện tại</label><input type="password" name="old" required></div><div class="field"><label>Mật khẩu mới (≥ 6 ký tự)</label><input type="password" name="new" minlength="6" required></div><button class="btn pri">Đổi mật khẩu</button></form>
    </div>`;
    $('#mf').onsubmit = (e) => { e.preventDefault(); App.guard(async () => { await App.api('/api/me/password', { method: 'POST', body: App.formData(e.target) }); e.target.reset(); App.toast('Đã đổi mật khẩu Quản trị tổng thành công!'); }); };
  } else if (tab === 'audit') {
    const rows = await App.api('/api/audit');
    el.innerHTML = `<div class="card" style="padding:0"><div class="tw"><table class="t small"><thead><tr><th>Thời điểm</th><th>Người</th><th>Thao tác</th><th>Chi tiết</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="nowrap">${esc(r.at)}</td><td>${esc(r.full_name || '')}</td><td>${esc(r.action)}</td><td style="word-break:break-all">${esc(r.detail)}</td></tr>`).join('')}</tbody></table></div></div>`;
  }
};
function userModal(u) {
  const m = App.modal(u ? 'Sửa thành viên' : 'Thêm thành viên', `<form id="uf">
    <div class="row"><div class="field"><label>Họ tên</label><input name="full_name" value="${esc(u?.full_name || '')}" required></div><div class="field"><label>Tài khoản</label><input name="username" value="${esc(u?.username || '')}" ${u ? 'disabled' : 'required'}></div></div>
    <div class="row"><div class="field"><label>Chức danh</label><select name="position">${POSITIONS.map((p) => `<option ${u?.position === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
      <div class="field"><label>Bên</label><select name="party">${Object.entries(PARTY).map(([k, v]) => `<option value="${k}" ${u?.party === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label>Quyền</label><select name="role">${Object.entries(ROLE).map(([k, v]) => `<option value="${k}" ${(u?.role || 'engineer') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    <div class="row"><div class="field"><label>Bộ môn</label><input name="trade" value="${esc(u?.trade || '')}"></div><div class="field"><label>Điện thoại</label><input name="phone" value="${esc(u?.phone || '')}"></div><div class="field"><label>Email</label><input name="email" value="${esc(u?.email || '')}"></div></div>
    <div class="field"><label>${u ? 'Đặt lại mật khẩu (để trống nếu giữ nguyên)' : 'Mật khẩu ban đầu'}</label><input name="password" ${u ? '' : 'value="123456"'}></div>
    ${u ? `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="active" value="1" ${u.active ? 'checked' : ''}> Đang hoạt động (bỏ chọn = cho nghỉ, thu hồi phiên ngay)</label>` : ''}</form>`,
  { foot: '<button class="btn" data-close>Huỷ</button><button class="btn pri" id="us">Lưu</button>' });
  const f = $('#uf', m.el);
  f.position.onchange = () => { const p = f.position.value; f.party.value = p === 'Thầu phụ' ? 'sub' : p === 'TVGS' ? 'pmcs' : ['CĐT', 'Vận hành'].includes(p) ? 'owner' : 'contractor'; };
  $('#us', m.el).onclick = () => App.guard(async () => {
    if (!f.reportValidity()) return;
    const b = App.formData(f); if (u) b.active = f.active.checked;
    await App.api(u ? `/api/users/${u.id}` : '/api/users', { method: u ? 'PUT' : 'POST', body: b });
    m.close(); App.cache.users = null; App.toast('Đã lưu'); App.render();
  });
}
