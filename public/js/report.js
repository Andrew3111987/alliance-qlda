/* Báo cáo hằng ngày — thiết kế cho điện thoại, chạy được khi mất sóng */
App.views.report = async (page, qs) => {
  const date = qs.get('date') || todayVN();
  const tasks = await App.tasks(true);
  let reps = [];
  try { reps = await App.api(App.P(`/reports?date=${date}`)); } catch {}
  const queued = (await Offline.all().catch(() => [])).filter((x) => x.pid === App.pid);
  const st = JSON.parse(localStorage.getItem('ct_rep_f') || '{"mine":true}');
  const trades = [...new Set(tasks.map((t) => t.trade))];
  const levels = [...new Set(tasks.map((t) => t.level))];
  const reported = new Set([...reps.map((r) => r.task_id), ...queued.map((q) => +q.fields.task_id)]);

  page.innerHTML = `<div class="ph"><div><h1>Báo cáo ngày</h1><p>Chọn việc → nhập khối lượng, nhân lực, khó khăn, ảnh. Giờ chốt ${esc(App.project.cutoff)}.</p></div><div class="sp"></div>
    <input type="date" class="inp" id="rd" value="${date}" max="${todayVN()}" style="width:auto"></div>
  ${queued.length ? `<div class="card" style="margin-bottom:12px;background:var(--amb1);border-color:#f0d9a8"><b>${queued.length} báo cáo lưu trên máy, chưa gửi.</b> <button class="btn sm" id="sync">Gửi ngay</button></div>` : ''}
  <div class="grid g64">
    <div>
      <div class="filters">
        <button type="button" class="chip ${st.mine ? 'g' : ''}" id="fmine" style="cursor:pointer;padding:7px 12px;border:0">${st.mine ? '✓ ' : ''}Việc của tôi</button>
        <select class="inp" id="ftr"><option value="">Mọi bộ môn</option>${trades.map((t) => `<option ${st.tr === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
        <select class="inp" id="flv"><option value="">Mọi tầng</option>${levels.map((t) => `<option ${st.lv === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
        <input class="inp" id="fq" placeholder="Tìm hạng mục…" value="${esc(st.q || '')}" style="flex:1">
      </div>
      <div class="task-pick" id="tp"></div>
    </div>
    <div class="card"><h2>Đã gửi ngày ${vnDate(date)} (${reps.length + queued.length})</h2><div class="list" id="done"></div></div>
  </div>`;

  let mine = !!st.mine;
  const draw = () => {
    const f = { mine, tr: $('#ftr').value, lv: $('#flv').value, q: $('#fq').value.trim().toLowerCase() };
    localStorage.setItem('ct_rep_f', JSON.stringify(f));
    const soon = addDays(date, 7);
    const list = tasks.filter((t) => (t.pct < 1 || reported.has(t.id)) && t.start <= soon && (!f.mine || t.engineer_id === App.me.id || App.me.role !== 'engineer')
      && (!f.tr || t.trade === f.tr) && (!f.lv || t.level === f.lv) && (!f.q || (t.name + ' ' + t.wbs).toLowerCase().includes(f.q)));
    $('#tp').innerHTML = list.length ? list.map((t) => `<div class="tp ${reported.has(t.id) ? 'done-today' : ''}" data-id="${t.id}">
      <div class="grow"><div class="t1">${esc(t.name)}</div><div class="small muted">${esc(t.wbs)} · ${fmt(t.done_qty, 1)}/${fmt(t.qty)} ${esc(t.unit)} · hạn ${vnDate(t.finish)}</div>
      <div style="margin-top:6px">${progBar(t.pct, t.plan_pct, t.state === 'late')}</div></div>
      <div class="right">${stateChip(t.state)}${reported.has(t.id) ? '<div class="small" style="color:var(--g6);margin-top:4px">✓ đã báo cáo</div>' : ''}</div></div>`).join('')
      : `<div class="card empty">Không có việc phù hợp bộ lọc.${f.mine ? ' Bỏ chọn “Việc của tôi” để xem tất cả.' : ''}</div>`;
    $$('.tp').forEach((el) => (el.onclick = () => reportForm(tasks.find((t) => t.id === +el.dataset.id), date)));
  };
  $('#fmine').onclick = (e) => { mine = !mine; e.currentTarget.classList.toggle('g', mine); e.currentTarget.textContent = (mine ? '✓ ' : '') + 'Việc của tôi'; draw(); };
  ['#ftr', '#flv'].forEach((s) => ($(s).onchange = draw));
  $('#fq').oninput = draw;
  $('#rd').onchange = (e) => App.go('report?date=' + e.target.value);
  if ($('#sync')) $('#sync').onclick = async () => { await Offline.sync(); App.render(); };
  draw();

  const cutoffPassed = date < todayVN() || new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 16) > App.project.cutoff;
  $('#done').innerHTML = [...queued.map((q) => { const t = tasks.find((x) => x.id === +q.fields.task_id) || {}; return `<div class="li"><span class="chip a">Chờ gửi</span><div class="grow"><div class="t1">${esc(t.name)}</div><div class="small muted">${q.fields.qty} ${esc(t.unit)} · ${q.fields.man_day}+${q.fields.man_night} người</div></div></div>`; }),
    ...reps.map((r) => `<div class="li"><div class="grow"><div class="t1">${esc(r.task_name)}</div><div class="small muted">${fmt(r.qty, 1)} ${esc(r.unit)} · ngày ${r.man_day} · tối ${r.man_night} · ${esc(r.full_name || '')}</div>${r.issue ? `<div class="small" style="color:var(--amb)">⚠ ${esc(r.issue)}</div>` : ''}${photoHTML(r.files)}</div>
      ${r.user_id === App.me.id && !cutoffPassed ? `<button class="btn sm" data-edit="${r.id}">Sửa</button>` : ''}</div>`)].join('') || '<div class="empty">Chưa có báo cáo</div>';
  $$('[data-edit]').forEach((b) => (b.onclick = () => editReport(reps.find((r) => r.id === +b.dataset.edit))));
};

function reportForm(t, date) {
  const remain = Math.max(0, t.qty - t.done_qty);
  const daysLeft = Math.max(1, diffDays(t.finish, date) + 1);
  const need = remain / daysLeft;
  const ahead = t.pct - t.plan_pct;
  const m = App.modal(esc(t.name), `<form id="rf">
    <div class="hint ${t.state === 'late' ? 'late' : ''}">
      Luỹ kế <b>${fmt(t.done_qty, 1)} / ${fmt(t.qty)} ${esc(t.unit)}</b> (${pct(t.pct)}) · kế hoạch gốc đến hôm nay ${pct(t.plan_pct)}<br>
      Tiến độ gốc: ${vnDate(t.start)} → <b>${vnDate(t.finish)}</b> · ${ahead >= 0 ? `<b style="color:var(--g6)">đang sớm ${pct(ahead)}</b>` : `<b style="color:var(--red)">đang trễ ${pct(-ahead)}</b>`}<br>
      Cần đạt <b>${fmt(need, 1)} ${esc(t.unit)}/ngày</b> để kịp hạn (còn ${daysLeft} ngày)
    </div>
    <div class="field"><label>Khối lượng hôm nay (${esc(t.unit)})</label>
      <div class="stepper"><button type="button" data-s="-1">−</button><input name="qty" type="number" inputmode="decimal" step="any" min="0" class="inp" value="" placeholder="${fmt(need, 1)}" required><button type="button" data-s="1">+</button></div></div>
    <div class="row"><div class="field"><label>Nhân lực ca ngày</label><input name="man_day" type="number" inputmode="numeric" min="0" value="0"></div>
      <div class="field"><label>Nhân lực ca tối</label><input name="man_night" type="number" inputmode="numeric" min="0" value="0"></div></div>
    <div class="field"><label>Khó khăn / ghi chú</label><textarea name="issue" placeholder="VD: thiếu tấm chống ẩm, chờ TVGS nghiệm thu khung…"></textarea></div>
    <label class="small" style="display:flex;gap:8px;align-items:center;margin:-4px 0 10px"><input type="checkbox" name="constraint" value="1"> Ghi thành khó khăn cần người xử lý</label>
    <div class="row" id="cons" hidden><div class="field"><label>Người / bên xử lý</label><input name="owner"></div><div class="field"><label>Hạn xử lý</label><input type="date" name="due" value="${addDays(date, 3)}"></div></div>
    <div class="field"><label>Ảnh hiện trường</label><input type="file" name="photos" accept="image/*" capture="environment" multiple></div>
  </form>`, { foot: '<button class="btn" data-close>Huỷ</button><button class="btn pri" id="rs">Gửi báo cáo</button>' });
  const f = $('#rf', m.el);
  f.constraint.onchange = () => ($('#cons', m.el).hidden = !f.constraint.checked);
  $$('[data-s]', m.el).forEach((b) => (b.onclick = () => { f.qty.value = Math.max(0, (+f.qty.value || 0) + +b.dataset.s); }));
  $('#rs', m.el).onclick = async () => {
    if (f.qty.value === '') return App.toast('Nhập khối lượng (0 nếu không làm)', true);
    if (+f.qty.value > remain * 1.05 + 0.01 && !confirm(`Khối lượng vượt phần còn lại (${fmt(remain, 1)}). Vẫn gửi?`)) return;
    const fields = { ...App.formData(f), task_id: t.id, date };
    if (!fields.constraint) { delete fields.owner; delete fields.due; }
    const item = { client_uuid: uuid(), pid: App.pid, fields, photos: await collectPhotos(f.photos), at: Date.now() };
    $('#rs', m.el).disabled = true;
    try {
      if (!navigator.onLine) throw new Error('offline');
      await Offline.send(item);
      App.toast('Đã gửi báo cáo');
    } catch (e) {
      if (navigator.onLine && !/fetch|offline|network/i.test(e.message)) { $('#rs', m.el).disabled = false; return App.toast(e.message, true); }
      await Offline.put(item);
      App.toast('Mất sóng — đã lưu trên máy, sẽ tự gửi khi có mạng');
    }
    m.close(); App.cache = {}; App.render();
  };
}

function editReport(r) {
  const m = App.modal('Sửa báo cáo — ' + esc(r.task_name), `<form id="ef"><p class="small muted" style="margin-top:0">Chỉ người gửi được sửa, trước giờ chốt ${esc(App.project.cutoff)}.</p>
    <div class="row"><div class="field"><label>Khối lượng (${esc(r.unit)})</label><input name="qty" type="number" step="any" value="${r.qty}"></div>
    <div class="field"><label>Ca ngày</label><input name="man_day" type="number" value="${r.man_day}"></div><div class="field"><label>Ca tối</label><input name="man_night" type="number" value="${r.man_night}"></div></div>
    <div class="field"><label>Khó khăn</label><textarea name="issue">${esc(r.issue)}</textarea></div></form>`,
  { foot: '<button class="btn" data-close>Huỷ</button><button class="btn pri" id="es">Lưu</button>' });
  $('#es', m.el).onclick = () => App.guard(async () => { await App.api(`/api/reports/${r.id}`, { method: 'PUT', body: App.formData($('#ef', m.el)) }); m.close(); App.toast('Đã sửa'); App.render(); });
}
