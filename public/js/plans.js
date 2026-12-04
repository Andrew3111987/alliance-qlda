/* Mặt bằng, ghim lỗi, punch list */
const DSTAT = { open: ['Mở', 'r', '#c2410c'], rectified: ['Đã sửa — chờ kiểm', 'a', '#d39b2a'], closed: ['Đã đóng', 'g', '#15803d'] };
const SCOPE = { internal: 'Nội bộ', pmcs: 'PMCS', all: 'All (CĐT)' };
const pinSVG = (color) => `<svg viewBox="0 0 24 24"><path d="M12 23s8-7.4 8-13.2A8 8 0 0 0 4 9.8C4 15.6 12 23 12 23z" fill="${color}" stroke="#fff" stroke-width="1.5"/></svg>`;

App.views.plans = async (page, qs) => {
  if (qs.get('id')) return planView(page, +qs.get('id'));
  const plans = await App.api(App.P('/plans'));
  page.innerHTML = `<div class="ph"><div><h1>Mặt bằng & ghim lỗi</h1><p>Chọn mặt bằng tầng để xem và ghim lỗi trực tiếp trên bản vẽ.</p></div><div class="sp"></div>
    ${App.can('admin', 'manager') ? '<button class="btn pri" id="up">⤒ Tải mặt bằng (ảnh / PDF)</button>' : ''}</div>
  ${plans.length ? `<div class="plans-grid">${plans.map((p) => `<a class="card plan-card" href="#/plans?id=${p.id}"><img src="/uploads/${p.path}" loading="lazy" alt=""><div class="pc"><div class="t1" style="font-weight:600">${esc(p.block)} · ${esc(p.level)}</div><div class="small muted">${esc(p.name)} · ${esc(p.rev)}</div>
    <div style="margin-top:6px">${p.open ? `<span class="chip r">${p.open} lỗi chưa đóng</span>` : '<span class="chip g">Không có lỗi tồn</span>'}</div></div></a>`).join('')}</div>` : '<div class="card empty">Chưa có mặt bằng nào.</div>'}`;
  if ($('#up')) $('#up').onclick = () => uploadPlan();
};

async function pdfToImage(file) {
  if (!window.pdfjsLib) {
    await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'; s.onload = res; s.onerror = () => rej(new Error('Không tải được bộ đọc PDF (cần mạng)')); document.head.append(s); });
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  const pg = await pdf.getPage(1);
  const vp0 = pg.getViewport({ scale: 1 });
  const vp = pg.getViewport({ scale: Math.min(4, 3000 / Math.max(vp0.width, vp0.height)) });
  const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await pg.render({ canvasContext: ctx, viewport: vp }).promise;
  const b = await new Promise((r) => c.toBlob(r, 'image/png'));
  return new File([b], file.name.replace(/\.pdf$/i, '.png'), { type: 'image/png' });
}

function uploadPlan(prev) {
  const p = App.project;
  const m = App.modal(prev ? `Cập nhật phiên bản — ${esc(prev.name)}` : 'Tải mặt bằng', `<form id="pf">
    <div class="row"><div class="field"><label>Khối</label><input name="block" value="${esc(prev?.block || (p.blocks || '').split(',')[0] || '')}" required></div><div class="field"><label>Tầng</label><input name="level" value="${esc(prev?.level || '')}" required></div><div class="field"><label>Phiên bản</label><input name="rev" value="${prev ? 'R' + ((+String(prev.rev).replace(/\D/g, '') || 0) + 1) : 'R0'}"></div></div>
    <div class="field"><label>Tên bản vẽ</label><input name="name" value="${esc(prev?.name || '')}"></div>
    <div class="field"><label>Tệp ảnh hoặc PDF (lấy trang 1)</label><input type="file" name="file" accept="image/*,.pdf" required></div>
    ${prev ? '<p class="small muted">Các ghim lỗi sẽ chuyển sang phiên bản mới; phiên bản cũ vẫn lưu để so sánh.</p>' : ''}</form>`,
  { foot: '<button class="btn" data-close>Huỷ</button><button class="btn pri" id="ps">Tải lên</button>' });
  $('#ps', m.el).onclick = () => App.guard(async () => {
    const f = $('#pf', m.el); if (!f.reportValidity()) return;
    $('#ps', m.el).disabled = true; $('#ps', m.el).textContent = 'Đang xử lý…';
    const fd = new FormData(f);
    let file = f.file.files[0];
    if (/\.pdf$/i.test(file.name)) file = await pdfToImage(file);
    fd.set('file', file, file.name);
    if (prev) fd.append('prev_id', prev.id);
    const r = await App.api(App.P('/plans'), { method: 'POST', body: fd }).finally(() => { $('#ps', m.el).disabled = false; });
    m.close(); App.go('plans?id=' + r.id);
  });
}

async function planView(page, id) {
  const [plans, defs, revs] = await Promise.all([App.api(App.P('/plans')), App.api(App.P(`/defects?plan_id=${id}`)), App.api(`/api/plans/${id}/revisions`)]);
  const plan = revs[0];
  const st = { show: JSON.parse(localStorage.getItem('ct_pinshow') || '["open","rectified"]'), adding: false };
  const canPin = App.me.role !== 'viewer';
  page.innerHTML = `<div class="ph"><div><a href="#/plans" class="small">← Tất cả mặt bằng</a><h1>${esc(plan.block)} · ${esc(plan.level)} <span class="chip">${esc(plan.rev)}</span></h1><p>${esc(plan.name)}</p></div><div class="sp"></div>
    <div class="btns"><select class="inp" id="sw" style="width:auto">${plans.map((p) => `<option value="${p.id}" ${p.id === id ? 'selected' : ''}>${esc(p.block)} · ${esc(p.level)}</option>`).join('')}</select>
    ${revs.length > 1 ? '<button class="btn" id="cmp">So sánh Rev</button>' : ''}
    ${App.can('admin', 'manager') ? '<button class="btn" id="rev">⤒ Phiên bản mới</button>' : ''}
    ${canPin ? '<button class="btn pri" id="addpin">＋ Ghim lỗi</button>' : ''}</div></div>
  <div class="filters">${Object.entries(DSTAT).map(([k, v]) => `<label class="chip ${v[1]}" style="cursor:pointer"><input type="checkbox" value="${k}" ${st.show.includes(k) ? 'checked' : ''}> ${v[0]} (${defs.filter((d) => d.status === k).length})</label>`).join('')}</div>
  <div class="grid g64"><div><div class="planwrap" id="pw"><img src="/uploads/${plan.path}" id="pimg" alt="Mặt bằng"></div><p class="small muted" id="pinhint" hidden>Chạm vào vị trí lỗi trên bản vẽ…</p></div>
    <div class="card" style="max-height:78vh;overflow:auto"><h2>Lỗi trên mặt bằng này</h2><div class="list" id="dl"></div></div></div>`;
  const draw = () => {
    $$('.pin', $('#pw')).forEach((p) => p.remove());
    const vis = defs.filter((d) => st.show.includes(d.status));
    for (const d of vis) {
      if (d.x == null) continue;
      const el = document.createElement('div');
      el.className = 'pin'; el.style.left = d.x * 100 + '%'; el.style.top = d.y * 100 + '%';
      el.innerHTML = pinSVG(d.status === 'open' && d.cat === 'A' ? '#8f1d0b' : DSTAT[d.status][2]) + `<b>${d.cat}</b>`;
      el.title = `${d.code} · ${d.title}`;
      el.onclick = (e) => { e.stopPropagation(); defectModal(d.id); };
      $('#pw').append(el);
    }
    $('#dl').innerHTML = vis.map((d) => `<div class="li" style="cursor:pointer" data-id="${d.id}"><span class="dot" style="background:${DSTAT[d.status][2]}"></span><div class="grow"><div class="t1">${esc(d.code)} · ${esc(d.title)}</div><div class="small muted">Loại ${d.cat} · ${SCOPE[d.scope]} · ${esc(d.assignee || 'chưa giao')} · ${esc(d.location || '')}</div></div></div>`).join('') || '<div class="empty">Không có lỗi</div>';
    $$('#dl [data-id]').forEach((li) => (li.onclick = () => defectModal(+li.dataset.id)));
  };
  draw();
  $$('.filters input').forEach((c) => (c.onchange = () => { st.show = $$('.filters input:checked').map((x) => x.value); localStorage.setItem('ct_pinshow', JSON.stringify(st.show)); draw(); }));
  $('#sw').onchange = (e) => App.go('plans?id=' + e.target.value);
  if ($('#rev')) $('#rev').onclick = () => uploadPlan(plan);
  if ($('#cmp')) $('#cmp').onclick = () => compareRevs(revs);
  if (canPin) {
    $('#addpin').onclick = () => { st.adding = !st.adding; $('#pw').classList.toggle('adding', st.adding); $('#pinhint').hidden = !st.adding; $('#addpin').textContent = st.adding ? 'Huỷ ghim' : '＋ Ghim lỗi'; };
    $('#pw').onclick = (e) => {
      if (!st.adding) return;
      const r = $('#pimg').getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      $('#addpin').click();
      newDefect({ plan, x, y });
    };
  }
}

async function newDefect({ plan, x, y }) {
  const users = await App.users();
  const tasks = await App.tasks();
  const trades = [...new Set(tasks.map((t) => t.trade))];
  const m = App.modal('Ghim lỗi mới', `<form id="df">
    ${plan ? `<div class="small muted" style="margin-bottom:10px">${esc(plan.block)} · ${esc(plan.level)} — vị trí đã ghim trên bản vẽ</div>` : ''}
    <div class="field"><label>Mô tả ngắn</label><input name="title" required placeholder="VD: Mối nối trần bị nứt"></div>
    <div class="field"><label>Chi tiết</label><textarea name="descr"></textarea></div>
    <div class="row"><div class="field"><label>Loại</label><select name="cat"><option value="A">A — nghiêm trọng, chặn bàn giao</option><option value="B" selected>B — phải sửa trước bàn giao</option><option value="C">C — nhỏ, hoàn thiện</option></select></div>
      <div class="field"><label>Phạm vi hiển thị</label><select name="scope"><option value="internal">Nội bộ (nhà thầu, thầu phụ)</option><option value="pmcs">PMCS (+ TVGS)</option><option value="all">All (+ Chủ đầu tư)</option></select></div></div>
    <div class="row"><div class="field"><label>Bộ môn</label><select name="trade"><option value=""></option>${trades.map((t) => `<option>${esc(t)}</option>`).join('')}</select></div><div class="field"><label>Vị trí / phòng</label><input name="location"></div></div>
    <div class="row"><div class="field"><label>Giao cho</label><select name="assignee_id">${userOpts(users, null, (u) => ['contractor', 'sub'].includes(u.party))}</select></div><div class="field"><label>Hạn sửa</label><input type="date" name="due" value="${addDays(todayVN(), 7)}"></div></div>
    <div class="field"><label>Ảnh trước khi sửa</label><input type="file" name="photos" accept="image/*" capture="environment" multiple></div></form>`,
  { foot: '<button class="btn" data-close>Huỷ</button><button class="btn pri" id="ds">Lưu lỗi</button>' });
  $('#ds', m.el).onclick = () => App.guard(async () => {
    const f = $('#df', m.el); if (!f.reportValidity()) return;
    const fd = new FormData(f);
    fd.delete('photos'); (await collectPhotos(f.photos)).forEach((p) => fd.append('photos', p, p.name));
    if (plan) { fd.append('plan_id', plan.id); fd.append('x', x); fd.append('y', y); }
    const r = await App.api(App.P('/defects'), { method: 'POST', body: fd });
    m.close(); App.toast('Đã ghim ' + r.code); App.render();
  });
}

async function defectModal(id) {
  const [d, users] = await Promise.all([App.api(`/api/defects/${id}`), App.users()]);
  const u = App.me;
  const ownerParty = u.party === d.raised_party || u.role === 'admin';
  const canRect = d.status === 'open' && (d.assignee_id === u.id || u.party === 'contractor');
  const canVerify = d.status === 'rectified' && ownerParty;
  const before = d.files.filter((f) => f.tag === 'before'), after = d.files.filter((f) => f.tag === 'after'), other = d.files.filter((f) => !['before', 'after'].includes(f.tag));
  const m = App.modal(`${esc(d.code)} · ${esc(d.title)}`, `
    <div class="btns" style="margin-bottom:10px"><span class="chip ${DSTAT[d.status][1]}">${DSTAT[d.status][0]}</span><span class="chip ${d.cat === 'A' ? 'r' : ''}">Loại ${d.cat}</span><span class="chip b">${SCOPE[d.scope]}</span>${d.trade ? `<span class="chip">${esc(d.trade)}</span>` : ''}</div>
    <div class="grid g2"><div>
      <p style="margin-top:0">${esc(d.descr) || '<span class="muted">Không có mô tả</span>'}</p>
      <table class="t small"><tbody><tr><td>Vị trí</td><td>${esc(d.block || '')} ${esc(d.level || '')} ${esc(d.location || '')}</td></tr><tr><td>Bên phát hiện</td><td>${PARTY[d.raised_party] || ''}</td></tr>
      <tr><td>Người xử lý</td><td>${esc(d.assignee || 'Chưa giao')}</td></tr><tr><td>Hạn</td><td>${vnDate(d.due)}${d.status === 'open' && d.due < todayVN() ? ' <span class="chip r">quá hạn</span>' : ''}</td></tr>
      ${d.fix_note ? `<tr><td>Giải pháp</td><td>${esc(d.fix_note)}</td></tr>` : ''}</tbody></table>
      ${before.length ? '<h3 style="margin:12px 0 6px">Ảnh trước</h3>' + photoHTML(before) : ''}${after.length ? '<h3 style="margin:12px 0 6px">Ảnh sau khi sửa</h3>' + photoHTML(after) : ''}${other.length ? '<h3 style="margin:12px 0 6px">Ảnh khác</h3>' + photoHTML(other) : ''}
    </div><div>
      ${d.plan_path && d.x != null ? `<div class="planwrap" style="margin-bottom:10px"><div style="position:relative"><img src="/uploads/${d.plan_path}"><div class="pin" style="left:${d.x * 100}%;top:${d.y * 100}%">${pinSVG('#c2410c')}<b>${d.cat}</b></div></div></div>` : ''}
      <h3 style="margin-bottom:6px">Lịch sử</h3><div class="tl">${d.log.map((l) => `<div><b>${esc(l.action)}</b> — ${esc(l.full_name || '')}<br><span class="small muted">${vnDT(l.at)}</span>${l.note ? `<div class="small">${esc(l.note)}</div>` : ''}</div>`).join('')}</div>
    </div></div>
    <form id="af" style="margin-top:12px;border-top:1px solid var(--line);padding-top:12px">
      <div class="field"><label>Ghi chú / giải pháp</label><textarea name="note" style="min-height:52px"></textarea></div>
      <div class="row">${u.party === 'contractor' && d.status !== 'closed' ? `<div class="field"><label>Giao lại cho</label><select name="assignee_id">${userOpts(users, d.assignee_id, (x) => ['contractor', 'sub'].includes(x.party))}</select></div>` : ''}
      <div class="field"><label>Ảnh kèm</label><input type="file" name="photos" accept="image/*" capture="environment" multiple></div></div></form>`,
  { wide: true, foot: `<button class="btn" data-a="comment">Ghi chú</button>${u.party === 'contractor' && d.status !== 'closed' ? '<button class="btn" data-a="assign">Giao xử lý</button>' : ''}${canRect ? '<button class="btn pri" data-a="rectify">Báo đã sửa</button>' : ''}${canVerify ? '<button class="btn dan" data-a="reject">Trả lại — chưa đạt</button><button class="btn pri" data-a="close">Kiểm tra đạt — Đóng</button>' : ''}` });
  $$('[data-a]', m.el).forEach((b) => (b.onclick = () => App.guard(async () => {
    const f = $('#af', m.el);
    const fd = new FormData(f); fd.delete('photos');
    (await collectPhotos(f.photos)).forEach((p) => fd.append('photos', p, p.name));
    fd.append('action', b.dataset.a);
    if (b.dataset.a === 'rectify' && !f.note.value && !f.photos.files.length) return App.toast('Nhập giải pháp hoặc ảnh sau khi sửa', true);
    await App.api(App.P(`/defects/${d.id}/action`), { method: 'POST', body: fd });
    m.close(); App.toast('Đã cập nhật'); App.render(); App.refreshInbox();
  })));
}

function compareRevs(revs) {
  const m = App.modal('So sánh phiên bản bản vẽ', `<div class="row" style="margin-bottom:10px"><div class="field"><label>Bản cũ (đỏ)</label><select id="ra">${revs.map((r, i) => `<option value="${i}" ${i === 1 ? 'selected' : ''}>${esc(r.rev)} · ${vnDate(r.created)}</option>`).join('')}</select></div>
    <div class="field"><label>Bản mới (xanh)</label><select id="rb">${revs.map((r, i) => `<option value="${i}" ${i === 0 ? 'selected' : ''}>${esc(r.rev)} · ${vnDate(r.created)}</option>`).join('')}</select></div></div>
    <canvas id="cv" style="width:100%;border:1px solid var(--line);border-radius:8px"></canvas><div class="legend"><span><i style="background:#d62828;height:8px"></i>Chỉ có ở bản cũ (đã xoá)</span><span><i style="background:#1a9e4b;height:8px"></i>Chỉ có ở bản mới (thêm)</span><span><i style="background:#333;height:8px"></i>Không đổi</span></div>`, { wide: true });
  const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const run = async () => {
    const [a, b] = await Promise.all([load('/uploads/' + revs[$('#ra', m.el).value].path), load('/uploads/' + revs[$('#rb', m.el).value].path)]);
    const W = Math.min(2000, b.naturalWidth || 1600), H = Math.round(W * (b.naturalHeight || 900) / (b.naturalWidth || 1600));
    const get = (img) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.drawImage(img, 0, 0, W, H); return x.getImageData(0, 0, W, H).data; };
    const A = get(a), B = get(b);
    const cv = $('#cv', m.el); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d'); const out = ctx.createImageData(W, H);
    for (let i = 0; i < A.length; i += 4) {
      const da = (A[i] + A[i + 1] + A[i + 2]) / 3 < 160, db = (B[i] + B[i + 1] + B[i + 2]) / 3 < 160;
      const c = da && db ? [60, 60, 60] : da ? [214, 40, 40] : db ? [26, 158, 75] : [255, 255, 255];
      out.data.set([...c, 255], i);
    }
    ctx.putImageData(out, 0, 0);
  };
  $('#ra', m.el).onchange = $('#rb', m.el).onchange = () => App.guard(run);
  App.guard(run);
}

/* Punch list dạng bảng */
App.views.defects = async (page, qs) => {
  const defs = await App.api(App.P('/defects'));
  const st = { s: qs.get('status') || '', cat: qs.get('cat') || '', q: '', tr: '' };
  const trades = [...new Set(defs.map((d) => d.trade).filter(Boolean))];
  page.innerHTML = `<div class="ph"><div><h1>Punch list</h1><p>Mở → Đã sửa → Đã đóng. Chỉ bên phát hiện lỗi được đóng hoặc trả lại. Bạn thấy các lỗi trong phạm vi của ${PARTY[App.me.party]}.</p></div><div class="sp"></div>
    <div class="btns"><a class="btn" href="${App.P('/defects.csv')}">⤓ Xuất Excel (CSV)</a>${App.me.role !== 'viewer' ? '<button class="btn pri" id="nd">＋ Lỗi không ghim</button>' : ''}</div></div>
  <div class="filters"><select class="inp" id="fs"><option value="">Mọi trạng thái</option>${Object.entries(DSTAT).map(([k, v]) => `<option value="${k}" ${st.s === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>
    <select class="inp" id="fc"><option value="">Mọi loại</option>${['A', 'B', 'C'].map((c) => `<option ${st.cat === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
    <select class="inp" id="ft"><option value="">Mọi bộ môn</option>${trades.map((t) => `<option>${esc(t)}</option>`).join('')}</select>
    <input class="inp" id="fq" placeholder="Tìm mã, mô tả, người xử lý…" style="flex:1"></div>
  <div class="card" style="padding:0"><div class="tw"><table class="t"><thead><tr><th>Mã</th><th>Mô tả</th><th>Vị trí</th><th>Loại</th><th>Phạm vi</th><th>Người xử lý</th><th>Hạn</th><th>Trạng thái</th></tr></thead><tbody id="tb"></tbody></table></div></div>`;
  const draw = () => {
    const rows = defs.filter((d) => (!st.s || d.status === st.s) && (!st.cat || d.cat === st.cat) && (!st.tr || d.trade === st.tr) && (!st.q || [d.code, d.title, d.assignee, d.location].join(' ').toLowerCase().includes(st.q)));
    $('#tb').innerHTML = rows.map((d) => `<tr class="click" data-id="${d.id}"><td class="nowrap"><b>${esc(d.code)}</b></td><td>${esc(d.title)}<div class="small muted">${esc(d.trade || '')}</div></td><td class="small">${esc(d.block || '')} ${esc(d.level || '')}<br>${esc(d.location || '')}</td>
      <td><span class="chip ${d.cat === 'A' ? 'r' : ''}">${d.cat}</span></td><td class="small">${SCOPE[d.scope]}</td><td class="small">${esc(d.assignee || '—')}</td>
      <td class="small nowrap" style="${d.status === 'open' && d.due < todayVN() ? 'color:var(--red);font-weight:600' : ''}">${vnDate(d.due)}</td><td><span class="chip ${DSTAT[d.status][1]}">${DSTAT[d.status][0]}</span></td></tr>`).join('') || '<tr><td colspan="8" class="empty">Không có lỗi</td></tr>';
    $$('#tb tr[data-id]').forEach((tr) => (tr.onclick = () => defectModal(+tr.dataset.id)));
  };
  $('#fs').onchange = (e) => { st.s = e.target.value; draw(); };
  $('#fc').onchange = (e) => { st.cat = e.target.value; draw(); };
  $('#ft').onchange = (e) => { st.tr = e.target.value; draw(); };
  $('#fq').oninput = (e) => { st.q = e.target.value.toLowerCase(); draw(); };
  if ($('#nd')) $('#nd').onclick = () => newDefect({});
  draw();
  if (qs.get('open')) defectModal(+qs.get('open'));
};
