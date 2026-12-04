/* Biên bản theo ITP & ký điện tử */
App.views.records = async (page, qs) => {
  if (qs.get('id')) return recordView(page, +qs.get('id'));
  if (qs.get('open')) return App.go('records?id=' + qs.get('open'));
  const tab = qs.get('tab') || 'list';
  const [recs, types] = await Promise.all([App.api(App.P('/records')), App.api('/api/record-types')]);
  page.innerHTML = `<div class="ph"><div><h1>Biên bản ITP · Phòng mẫu · Bàn giao</h1><p>Nghiệm thu phòng mẫu, nghiệm thu công việc theo checklist ITP, bàn giao khu vực — ký điện tử nhiều bên, in PDF đủ chữ ký.</p></div><div class="sp"></div>
    ${App.can('admin', 'manager', 'engineer') ? '<button class="btn pri" id="nr">＋ Lập biên bản</button>' : ''}</div>
  <div class="tabs"><button data-t="list" class="${tab === 'list' ? 'on' : ''}">Biên bản (${recs.length})</button><button data-t="itp" class="${tab === 'itp' ? 'on' : ''}">Mẫu checklist ITP</button></div><div id="tc"></div>`;
  $$('.tabs button').forEach((b) => (b.onclick = () => App.go('records?tab=' + b.dataset.t)));
  if ($('#nr')) $('#nr').onclick = () => newRecord(types);
  if (tab === 'itp') return itpTab($('#tc'), types);
  $('#tc').innerHTML = `<div class="filters"><select class="inp" id="ft"><option value="">Mọi loại</option>${Object.entries(types).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('')}</select>
    <select class="inp" id="fs"><option value="">Mọi trạng thái</option><option value="signing">Chờ ký</option><option value="done">Đã ký đủ</option></select></div>
    <div class="card" style="padding:0"><div class="tw"><table class="t"><thead><tr><th>Số</th><th>Nội dung</th><th>Loại</th><th>Người lập</th><th>Ngày</th><th>Chữ ký</th></tr></thead><tbody id="tb"></tbody></table></div></div>`;
  const draw = () => {
    const t = $('#ft').value, s = $('#fs').value;
    $('#tb').innerHTML = recs.filter((r) => (!t || r.type === t) && (!s || r.status === s)).map((r) => `<tr class="click" data-id="${r.id}"><td class="nowrap"><b>${esc(r.code)}</b></td><td>${esc(r.title)}<div class="small muted">${esc(r.conclusion || '')}</div></td><td class="small">${types[r.type]?.name}</td><td class="small">${esc(r.creator || '')}</td><td class="small nowrap">${vnDate(r.created)}</td>
      <td><span class="chip ${r.status === 'done' ? 'g' : 'a'}">${r.status === 'done' ? '✔ Đủ' : 'Chờ ký'} ${r.n_signed}/${r.n_sign}</span></td></tr>`).join('') || '<tr><td colspan="6" class="empty">Chưa có biên bản</td></tr>';
    $$('#tb tr').forEach((tr) => (tr.onclick = () => App.go('records?id=' + tr.dataset.id)));
  };
  $('#ft').onchange = $('#fs').onchange = draw;
  draw();
};

async function newRecord(types, presetItpId) {
  const [itps, plans, tasks] = await Promise.all([App.api(App.P('/itps')), App.api(App.P('/plans')), App.tasks()]);
  const preset = presetItpId ? itps.find((x) => x.id === +presetItpId) : null;
  const m = App.modal('Lập biên bản', `<form id="nf">
    <div class="field"><label>Loại biên bản</label><select name="type" required>${Object.entries(types).map(([k, v]) => `<option value="${k}">${v.name} — ký: ${v.signers.map((s) => s[1]).join(', ')}</option>`).join('')}</select></div>
    <div class="field"><label>Nội dung / tiêu đề</label><input name="title" required value="${preset ? esc('Nghiệm thu ' + preset.name) : ''}" placeholder="VD: Nghiệm thu khung trần — Khối A L3"></div>
    <div class="row"><div class="field"><label>Checklist ITP (${itps.length} mẫu)</label><select name="itp_id"><option value="">— không dùng —</option>${itps.map((i) => `<option value="${i.id}" ${preset && preset.id === i.id ? 'selected' : ''}>${esc(i.code)} · ${esc(i.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Hạng mục liên quan</label><select name="task_id"><option value=""></option>${tasks.map((t) => `<option value="${t.id}">${esc(t.wbs)} · ${esc(t.name)}</option>`).join('')}</select></div></div>
    <div class="row"><div class="field"><label>Khu vực (mặt bằng)</label><select name="plan_id"><option value=""></option>${plans.map((p) => `<option value="${p.id}">${esc(p.block)} · ${esc(p.level)}${p.open ? ` — ${p.open} lỗi chưa đóng` : ''}</option>`).join('')}</select></div>
      <div class="field"><label>Vị trí cụ thể</label><input name="location"></div></div>
    <div class="field"><label>Ghi chú</label><textarea name="note"></textarea></div>
    <p class="small muted" id="hint">Biên bản bàn giao khu vực tự lấy tình trạng lỗi của mặt bằng — còn lỗi loại A thì kết luận “Không đồng ý bàn giao”.</p>
    <div class="field"><label>Ảnh / tài liệu kèm</label><input type="file" name="photos" accept="image/*,.pdf" multiple></div></form>`,
  { foot: '<button class="btn" data-close>Huỷ</button><button class="btn pri" id="ns">Lập biên bản</button>' });
  const f = $('#nf', m.el);
  f.task_id.onchange = () => { const t = tasks.find((x) => x.id === +f.task_id.value); if (!t) return; const i = itps.find((x) => x.trade === t.trade); if (i && !f.itp_id.value) f.itp_id.value = i.id; const p = plans.find((x) => x.block === t.block && x.level === t.level); if (p && !f.plan_id.value) f.plan_id.value = p.id; if (!f.title.value) f.title.value = `Nghiệm thu ${t.name.toLowerCase()}`; };
  $('#ns', m.el).onclick = () => App.guard(async () => {
    if (!f.reportValidity()) return;
    const fd = new FormData(f); fd.delete('photos');
    for (const p of await collectPhotos(f.photos)) fd.append('photos', p, p.name);
    const r = await App.api(App.P('/records'), { method: 'POST', body: fd });
    m.close(); App.go('records?id=' + r.id);
  });
}

async function recordView(page, id) {
  const r = await App.api(`/api/records/${id}`);
  const anySigned = r.signers.some((s) => s.signed_at);
  const editable = !anySigned && App.me.role !== 'viewer';
  const res = ['', 'Đạt', 'Không đạt', 'Không áp dụng'];
  page.innerHTML = `<div class="ph no-print"><div><a href="#/records" class="small">← Danh sách biên bản</a><h1>${esc(r.code)}</h1></div><div class="sp"></div>
    <div class="btns">${editable ? '<button class="btn" id="sv">Lưu checklist</button>' : ''}<button class="btn pri" onclick="window.print()">🖨 In / Lưu PDF</button></div></div>
  <div class="card" id="doc" style="max-width:900px">
    <div style="display:flex;gap:12px;align-items:flex-start;border-bottom:2px solid var(--g7);padding-bottom:10px;margin-bottom:14px">
      <div class="rep-logo">${LOGO.full}</div>
      <div style="flex:1"><div class="small muted">${esc(r.project_code)} · ${esc(r.project_name)}</div><div class="small muted">Chủ đầu tư: ${esc(r.client || '')}</div></div>
      <div class="right small">Số: <b>${esc(r.code)}</b><br>Ngày lập: ${vnDT(r.created)}<br>${r.status === 'done' ? '<span class="chip g">✔ Đã ký đủ</span>' : '<span class="chip a">Đang chờ ký</span>'}</div></div>
    <h2 style="text-align:center;text-transform:uppercase;margin-bottom:2px">Biên bản ${esc(r.type_name)}</h2>
    <p style="text-align:center;margin:0 0 14px" class="muted">${esc(r.title)}${r.location ? ' · ' + esc(r.location) : ''}</p>
    ${r.checklist.length ? `<table class="t checklist"><thead><tr><th style="width:36px">TT</th><th>Nội dung kiểm tra (theo ITP)</th><th style="width:140px">Kết quả</th><th>Ghi chú</th></tr></thead><tbody>
      ${r.checklist.map((c, i) => `<tr><td>${i + 1}</td><td>${esc(c.item)}</td><td>${editable ? `<select data-i="${i}" data-k="result">${res.map((x) => `<option ${c.result === x ? 'selected' : ''}>${x}</option>`).join('')}</select>` : `<b style="${c.result === 'Không đạt' ? 'color:var(--red)' : ''}">${esc(c.result || '—')}</b>`}</td>
      <td>${editable ? `<input class="inp" style="padding:4px 6px" data-i="${i}" data-k="note" value="${esc(c.note)}">` : esc(c.note)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${r.defects ? `<h3 style="margin:14px 0 6px">Tình trạng lỗi tại khu vực (tự động)</h3>${r.defects.length ? `<table class="t small"><tbody>${r.defects.map((d) => `<tr><td>${esc(d.code)}</td><td>${esc(d.title)}</td><td><span class="chip ${d.cat === 'A' ? 'r' : ''}">${d.cat}</span></td><td>${DSTAT[d.status][0]}</td></tr>`).join('')}</tbody></table>` : '<p class="small">Không còn lỗi chưa đóng.</p>'}` : ''}
    <h3 style="margin:14px 0 6px">Kết luận</h3>
    ${editable ? `<textarea class="inp" id="concl" style="min-height:60px">${esc(r.conclusion)}</textarea>` : `<p style="margin:0;font-weight:600;${/Không/.test(r.conclusion) ? 'color:var(--red)' : ''}">${esc(r.conclusion || '—')}</p>`}
    ${r.note ? `<p class="small">Ghi chú: ${esc(r.note)}</p>` : ''}
    ${r.files.length ? `<div class="no-print" style="margin-top:10px">${photoHTML(r.files)}</div>` : ''}
    <h3 style="margin:18px 0 8px">Chữ ký các bên</h3>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">${r.signers.map((s) => `<div class="sigbox"><div class="small muted">${PARTY[s.party]}</div><b>${esc(s.label)}</b>
      ${s.signed_at ? `<img src="${s.sig}" alt="chữ ký"><div>${esc(s.full_name)}</div><div class="small muted">${esc(s.decision)} · ${vnDT(s.signed_at)}</div><div class="small">Mã xác thực: <b>${esc(s.verify)}</b></div>`
        : (s.party === App.me.party && App.me.role !== 'viewer' ? `<div style="flex:1"></div><button class="btn pri no-print" data-sign="${s.id}">✍ Ký</button>` : '<div style="flex:1"></div><span class="small muted">Chờ ký</span>')}</div>`).join('')}</div>
    <p class="small muted" style="margin-top:14px">Biên bản lập trên hệ thống Quản lý dự án. Mã xác thực sinh từ nội dung biên bản, người ký và thời điểm ký — mọi thay đổi nội dung sau khi ký sẽ làm sai mã.</p>
  </div>`;
  if (editable) {
    $('#sv').onclick = () => App.guard(async () => {
      $$('[data-i]').forEach((el) => (r.checklist[+el.dataset.i][el.dataset.k] = el.value));
      await App.api(`/api/records/${id}/checklist`, { method: 'PUT', body: { checklist: r.checklist, conclusion: $('#concl').value } });
      App.toast('Đã lưu');
    });
  }
  $$('[data-sign]').forEach((b) => (b.onclick = () => signModal(r, +b.dataset.sign, editable)));
}

function signModal(r, signerId, needSave) {
  const m = App.modal('Ký điện tử — ' + esc(r.code), `<p class="small" style="margin-top:0">Ký bằng ngón tay hoặc chuột vào ô dưới. Sau khi ký, nội dung biên bản bị khoá.</p>
    <canvas class="sigpad" id="pad"></canvas><div class="field" style="margin-top:10px"><label>Ý kiến</label><select id="dec"><option>Đồng ý</option><option>Đồng ý có ý kiến</option><option>Không đồng ý</option></select></div>`,
  { foot: '<button class="btn" id="clr">Ký lại</button><span style="flex:1"></span><button class="btn" data-close>Huỷ</button><button class="btn pri" id="ok">Xác nhận ký</button>' });
  const cv = $('#pad', m.el);
  const ratio = window.devicePixelRatio || 1;
  cv.width = cv.clientWidth * ratio; cv.height = cv.clientHeight * ratio;
  const ctx = cv.getContext('2d'); ctx.scale(ratio, ratio); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.strokeStyle = '#10233f';
  let drawing = false, dirty = false;
  const pt = (e) => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  cv.onpointerdown = (e) => { drawing = true; cv.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.moveTo(...pt(e)); };
  cv.onpointermove = (e) => { if (!drawing) return; ctx.lineTo(...pt(e)); ctx.stroke(); dirty = true; };
  cv.onpointerup = () => (drawing = false);
  $('#clr', m.el).onclick = () => { ctx.clearRect(0, 0, cv.width, cv.height); dirty = false; };
  $('#ok', m.el).onclick = () => App.guard(async () => {
    if (!dirty) return App.toast('Chưa có chữ ký', true);
    if (needSave && $('#sv')) $('#sv').click();
    await new Promise((res) => setTimeout(res, 300));
    const out = await App.api(`/api/records/${r.id}/sign`, { method: 'POST', body: { signer_id: signerId, sig: cv.toDataURL('image/png'), decision: $('#dec', m.el).value } });
    m.close(); App.toast(`Đã ký · mã ${out.verify}${out.done ? ' · biên bản đã đủ chữ ký' : ''}`); App.render(); App.refreshInbox();
  });
}

async function itpTab(el, types) {
  const itps = await App.api(App.P('/itps'));
  const trades = [...new Set(itps.map((i) => i.trade).filter(Boolean))].sort();
  const canEdit = App.can('admin', 'manager');
  const canRec = App.can('admin', 'manager', 'engineer');

  el.innerHTML = `<div class="filters" style="align-items:center;margin-bottom:12px">
      <select class="inp" id="itp-tr"><option value="">Tất cả bộ môn (${itps.length} mẫu)</option>${trades.map((t) => `<option value="${esc(t)}">${esc(t)} (${itps.filter((i) => i.trade === t).length})</option>`).join('')}</select>
      <input class="inp" id="itp-q" placeholder="Tìm theo tên hạng mục, mã ITP hoặc nội dung kiểm tra…" style="flex:1;min-width:180px">
      ${canEdit ? '<button class="btn" id="itp-hb" type="button">↻ Đồng bộ Sổ tay chuẩn (66 mẫu)</button><button class="btn pri" id="ni" type="button">＋ Mẫu ITP mới</button>' : ''}
    </div>
    <div class="grid g3" id="itp-grid"></div>`;

  const openEditModal = (it) => {
    const m = App.modal(it ? `Sửa mẫu ${esc(it.code)}` : 'Thêm mẫu checklist ITP', `<form id="itf">
      <div class="row"><div class="field"><label>Mã ITP</label><input name="code" required value="${esc(it?.code || '')}" placeholder="ITP-ST-59"></div>
        <div class="field"><label>Bộ môn</label><input name="trade" required value="${esc(it?.trade || '')}" placeholder="Đồ gỗ / Trần vách / Sơn bả…"></div></div>
      <div class="field"><label>Tên hạng mục tiêu chuẩn</label><input name="name" required value="${esc(it?.name || '')}"></div>
      <div class="field"><label>Các tiêu chí kiểm tra chất lượng (mỗi dòng một tiêu chí)</label><textarea name="items" style="min-height:220px" required>${esc((it?.items || []).join('\n'))}</textarea></div></form>`,
    { wide: true, foot: `${it ? '<button class="btn dan" id="idel">Xoá</button><span style="flex:1"></span>' : ''}<button class="btn" data-close>Huỷ</button><button class="btn pri" id="is">Lưu mẫu</button>` });
    $('#is', m.el).onclick = () => App.guard(async () => {
      const f = $('#itf', m.el); if (!f.reportValidity()) return;
      await App.api(it ? `/api/itps/${it.id}` : App.P('/itps'), { method: it ? 'PUT' : 'POST', body: App.formData(f) });
      m.close(); App.toast('Đã lưu mẫu ITP'); App.render();
    });
    if (it) $('#idel', m.el).onclick = () => App.guard(async () => {
      if (!confirm(`Xoá mẫu ${it.code}?`)) return;
      await App.api(`/api/itps/${it.id}`, { method: 'DELETE' });
      m.close(); App.render();
    });
  };

  const draw = () => {
    const tr = $('#itp-tr').value;
    const q = $('#itp-q').value.trim().toLowerCase();
    const list = itps.filter((i) => (!tr || i.trade === tr) && (!q || (i.code + ' ' + i.name + ' ' + i.trade + ' ' + i.items.join(' ')).toLowerCase().includes(q)));
    $('#itp-grid').innerHTML = list.map((i) => {
      const preview = i.items.slice(0, 5);
      const more = i.items.length - preview.length;
      return `<div class="card" style="display:flex;flex-direction:column">
        <h2>${esc(i.code)}<span class="sp"></span><span class="chip">${esc(i.trade)}</span></h2>
        <div class="small" style="font-weight:700;margin:-4px 0 8px;color:var(--ink)">${esc(i.name)} <span class="muted" style="font-weight:400">(${i.items.length} tiêu chí)</span></div>
        <ol class="small" style="padding-left:18px;margin:0 0 10px;line-height:1.65;flex:1">${preview.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
        ${more > 0 ? `<details style="margin-bottom:10px"><summary class="small" style="cursor:pointer;color:var(--pri);font-weight:600">Xem thêm ${more} tiêu chí nữa…</summary><ol start="6" class="small" style="padding-left:18px;margin:6px 0 0;line-height:1.65">${i.items.slice(5).map((x) => `<li>${esc(x)}</li>`).join('')}</ol></details>` : ''}
        <div class="btns" style="margin-top:auto">
          ${canRec ? `<button class="btn sm pri" data-use="${i.id}" type="button">＋ Lập biên bản</button>` : ''}
          ${canEdit ? `<button class="btn sm" data-edit="${i.id}" type="button">✎ Sửa</button>` : ''}
        </div>
      </div>`;
    }).join('') || '<div class="card empty" style="grid-column:1/-1">Không tìm thấy mẫu ITP phù hợp</div>';

    $$('[data-use]', $('#itp-grid')).forEach((b) => (b.onclick = () => newRecord(types, +b.dataset.use)));
    $$('[data-edit]', $('#itp-grid')).forEach((b) => (b.onclick = () => openEditModal(itps.find((x) => x.id === +b.dataset.edit))));
  };

  $('#itp-tr').onchange = draw;
  $('#itp-q').oninput = draw;
  if ($('#ni')) $('#ni').onclick = () => openEditModal(null);
  if ($('#itp-hb')) $('#itp-hb').onclick = () => App.guard(async () => {
    const r = await App.api(App.P('/itps/load-handbook'), { method: 'POST' });
    App.toast(`Đã đồng bộ Sổ tay Tiêu chuẩn Chất lượng: +${r.added} mới, ${r.updated} cập nhật (${r.total} mẫu)`);
    App.render();
  });
  draw();
}
