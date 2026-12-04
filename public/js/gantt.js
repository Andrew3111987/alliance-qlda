/* Gantt, Lập tiến độ theo mẫu / BOQ & Bảng điều chỉnh tiến độ CPM */
App.views.gantt = async (page, qs) => {
  const [tasks, an] = await Promise.all([App.tasks(true), App.api(App.P('/analysis'))]);
  const cp = an.cpm?.tasks || {};
  const st = JSON.parse(localStorage.getItem('ct_gantt') || '{"group":"trade","zoom":10,"view":"gantt"}');
  const canEdit = App.can('admin', 'manager');
  let viewMode = st.view === 'edit' && canEdit ? 'edit' : 'gantt';

  page.innerHTML = `<div class="ph">
    <div>
      <h1>Tiến độ CPM · Gantt</h1>
      <p>Lập tiến độ từ mẫu chuẩn Alliance / BOQ, điều chỉnh trực tiếp ngày & quan hệ CPM (FS/SS/FF/SF), tự tính lại đường găng và đồng bộ toàn dự án.</p>
    </div>
    <div class="sp"></div>
    <div class="btns">
      ${canEdit ? '<button class="btn pri" id="btn-tpl">✦ Lập tiến độ theo mẫu / BOQ</button><button class="btn" id="add">＋ Hạng mục</button><button class="btn" id="imp">⤒ CSV / XML</button>' : ''}
      <a class="btn" href="${App.P('/export/msp.xml')}">⤓ MS Project</a>
    </div>
  </div>
  <div class="filters" style="align-items:center">
    ${canEdit ? `<div class="btns" style="gap:4px">
      <button class="btn sm ${viewMode === 'gantt' ? 'pri' : ''}" id="vm-gantt" type="button">📊 Biểu đồ Gantt</button>
      <button class="btn sm ${viewMode === 'edit' ? 'pri' : ''}" id="vm-edit" type="button">✎ Điều chỉnh tiến độ</button>
    </div>` : ''}
    <select class="inp" id="grp"><option value="trade">Nhóm theo bộ môn</option><option value="block">Nhóm theo khối / tầng</option><option value="none">Không nhóm</option></select>
    <select class="inp" id="zm"><option value="5">Thu nhỏ</option><option value="10">Vừa</option><option value="18">Phóng to</option></select>
    <select class="inp" id="fst"><option value="">Mọi trạng thái</option>${Object.entries(STATE).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}<option value="crit">Trên đường găng</option></select>
    <input class="inp" id="fq" placeholder="Tìm tên hoặc WBS…" style="flex:1;min-width:140px">
  </div>
  <div id="edit-bar" style="display:none;margin-bottom:10px" class="card">
    <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;justify-content:space-between">
      <div class="small"><b>Chế độ điều chỉnh nhanh:</b> Sửa trực tiếp Tên, Số ngày, Bắt đầu, Kết thúc, Việc trước (<code>1.1FS</code>, <code>2.1SS+5</code>) hoặc % Thực tế rồi bấm Lưu.</div>
      <div class="btns">
        <button class="btn sm" id="eb-shift" type="button">⇄ Dời toàn bộ (+/- ngày)</button>
        <button class="btn sm" id="eb-recalc" type="button">⚡ Lưu & Tự tính lại dây chuyền CPM</button>
        <button class="btn sm pri" id="eb-save" type="button">💾 Lưu thay đổi</button>
      </div>
    </div>
  </div>
  <div id="gw-wrap"></div>
  <div class="legend" id="g-legend" style="margin-top:8px"><span><i style="background:#cfe2d5;height:10px"></i>Kế hoạch gốc</span><span><i style="background:#15803d;height:10px"></i>Thực tế</span><span><i style="background:#c2410c;height:10px"></i>Chậm</span><span><i style="background:#1d4ed8"></i>Hôm nay</span></div>`;

  $('#grp').value = st.group || 'trade';
  $('#zm').value = st.zoom || 10;

  const filteredList = () => {
    const fs = $('#fst').value, fq = $('#fq').value.toLowerCase();
    return tasks.filter((t) => (!fs || (fs === 'crit' ? cp[t.id]?.critical : t.state === fs)) && (!fq || (t.name + ' ' + t.wbs + ' ' + (t.trade || '')).toLowerCase().includes(fq)));
  };

  const drawGantt = () => {
    $('#edit-bar').style.display = 'none';
    $('#g-legend').style.display = '';
    $('#grp').style.display = '';
    $('#zm').style.display = '';
    const g = $('#grp').value, z = +$('#zm').value;
    localStorage.setItem('ct_gantt', JSON.stringify({ group: g, zoom: z, view: 'gantt' }));
    const list = filteredList();
    const s0 = addDays(tasks.reduce((a, t) => (t.start && t.start < a ? t.start : a), tasks[0]?.start || todayVN()), -3);
    const f0 = addDays(tasks.reduce((a, t) => (t.finish && t.finish > a ? t.finish : a), s0), 5);
    const nd = Math.max(14, diffDays(f0, s0) + 1), W = nd * z;
    const xOf = (d) => diffDays(d, s0) * z;
    let head = '';
    for (let i = 0; i < nd; i++) {
      const d = addDays(s0, i);
      if (z >= 10 ? new Date(d).getUTCDay() === 1 : d.endsWith('-01')) head += `<span style="position:absolute;left:${i * z}px;top:4px;white-space:nowrap">${d.slice(8, 10)}/${d.slice(5, 7)}</span><span style="position:absolute;left:${i * z}px;top:18px;bottom:0;border-left:1px solid #e3e9e5"></span>`;
    }
    const groups = new Map();
    for (const t of list) { const k = g === 'trade' ? (t.trade || 'Khác') : g === 'block' ? `${t.block || ''} · ${t.level || ''}` : ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
    const tl = xOf(todayVN());
    const rows = [...groups].map(([k, ts]) => (k ? `<tr class="grp"><td class="gl">${esc(k)} <span class="muted">(${ts.length})</span></td><td class="gc" style="height:26px;background:#f2f7f3"></td></tr>` : '') + ts.map((t) => {
      const c = cp[t.id];
      const dur = t.start && t.finish ? Math.max(1, diffDays(t.finish, t.start) + 1) : 1;
      return `<tr data-id="${t.id}" style="cursor:pointer"><td class="gl" title="${esc(t.name)}"><span class="muted">${esc(t.wbs)}</span> ${esc(t.name)}</td>
        <td class="gc" style="width:${W}px;min-width:${W}px"><div class="gtoday" style="left:${tl}px"></div>
        <div class="gb ${c?.critical && t.pct < 1 ? 'crit' : ''} ${t.state === 'late' ? 'late' : ''}" style="left:${xOf(t.start || s0)}px;width:${dur * z}px" title="${esc(t.name)}\n${vnDate(t.start)} → ${vnDate(t.finish)} (${dur} ngày)\nThực tế ${pct(t.pct)} · KH ${pct(t.plan_pct)}${c ? `\nĐộ dự trữ ${c.float} ngày` : ''}"><i style="width:${t.pct * 100}%"></i></div></td></tr>`;
    }).join('')).join('');
    $('#gw-wrap').innerHTML = `<div class="gantt" id="gw"><table><thead><tr><th class="gl gh" style="z-index:4">Hạng mục (${list.length})</th><th class="gh" style="position:sticky;top:0;height:34px;padding:0"><div style="position:relative;width:${W}px;height:34px">${head}</div></th></tr></thead><tbody>${rows || '<tr><td class="gl">Chưa có hạng mục — bấm "✦ Lập tiến độ theo mẫu / BOQ" để tạo nhanh!</td><td></td></tr>'}</tbody></table></div>`;
    $$('#gw tr[data-id]').forEach((tr) => (tr.onclick = () => taskModal(tasks.find((t) => t.id === +tr.dataset.id), cp)));
    const gw = $('#gw'); if (gw && !gw.dataset.scrolled) { gw.scrollLeft = Math.max(0, tl - 200); gw.dataset.scrolled = 1; }
  };

  const dirty = new Map();
  const drawEditor = () => {
    $('#edit-bar').style.display = '';
    $('#g-legend').style.display = 'none';
    $('#grp').style.display = 'none';
    $('#zm').style.display = 'none';
    localStorage.setItem('ct_gantt', JSON.stringify({ group: $('#grp').value, zoom: +$('#zm').value, view: 'edit' }));
    const list = filteredList();
    $('#gw-wrap').innerHTML = `<div class="card" style="padding:0;overflow:hidden"><div class="tw" style="max-height:68vh"><table class="t">
      <thead><tr>
        <th style="width:78px">WBS</th>
        <th style="min-width:220px">Tên hạng mục</th>
        <th style="width:120px">Bộ môn</th>
        <th style="width:68px" class="right">Ngày</th>
        <th style="width:132px">Bắt đầu</th>
        <th style="width:132px">Kết thúc</th>
        <th style="width:125px">Việc trước (CPM)</th>
        <th style="width:72px" class="right">% TT</th>
        <th style="width:52px" class="center">CPM</th>
        <th style="width:42px"></th>
      </tr></thead>
      <tbody>
        ${list.map((t) => {
          const c = cp[t.id];
          const dur = t.start && t.finish ? Math.max(1, diffDays(t.finish, t.start) + 1) : 1;
          const curPct = Math.round((t.pct || 0) * 100);
          return `<tr data-eid="${t.id}">
            <td><input class="inp ed-i" data-f="wbs" value="${esc(t.wbs)}" style="width:70px;padding:4px 6px"></td>
            <td><input class="inp ed-i" data-f="name" value="${esc(t.name)}" style="width:100%;padding:4px 6px"></td>
            <td><input class="inp ed-i" data-f="trade" value="${esc(t.trade || '')}" style="width:112px;padding:4px 6px"></td>
            <td><input class="inp ed-i" data-f="dur" type="number" min="1" value="${dur}" style="width:58px;padding:4px 6px;text-align:right"></td>
            <td><input class="inp ed-i" data-f="start" type="date" value="${esc(t.start || '')}" style="width:128px;padding:4px"></td>
            <td><input class="inp ed-i" data-f="finish" type="date" value="${esc(t.finish || '')}" style="width:128px;padding:4px"></td>
            <td><input class="inp ed-i" data-f="pred" value="${esc(t.pred || '')}" placeholder="1.1FS" style="width:118px;padding:4px 6px"></td>
            <td><input class="inp ed-i" data-f="pct" type="number" min="0" max="100" value="${curPct}" style="width:62px;padding:4px 6px;text-align:right"></td>
            <td class="center">${c?.critical ? '<span class="chip r" title="Đường găng">Găng</span>' : `<span class="small muted">${c ? c.float + 'd' : '—'}</span>`}</td>
            <td class="center"><button class="btn sm" data-open="${t.id}" type="button" title="Mở chi tiết">⋯</button></td>
          </tr>`;
        }).join('') || '<tr><td colspan="10" class="center muted" style="padding:20px">Chưa có hạng mục — bấm "✦ Lập tiến độ theo mẫu / BOQ" để tạo tiến độ!</td></tr>'}
      </tbody>
    </table></div></div>`;

    $$('tr[data-eid]', $('#gw-wrap')).forEach((tr) => {
      const id = +tr.dataset.eid;
      const getRec = () => {
        if (!dirty.has(id)) {
          const orig = tasks.find((x) => x.id === id);
          dirty.set(id, { id, wbs: orig.wbs, name: orig.name, trade: orig.trade, start: orig.start, finish: orig.finish, pred: orig.pred });
        }
        return dirty.get(id);
      };
      $$('.ed-i', tr).forEach((inp) => {
        inp.onchange = () => {
          const f = inp.dataset.f;
          const rec = getRec();
          tr.style.background = '#fefce8';
          if (f === 'dur') {
            const d = Math.max(1, +inp.value || 1);
            rec.dur = d;
            rec.finishChanged = false;
            const stInp = $('[data-f="start"]', tr);
            const fnInp = $('[data-f="finish"]', tr);
            if (stInp.value) {
              const nf = addDays(stInp.value, d - 1);
              fnInp.value = nf;
              rec.finish = nf;
            }
          } else if (f === 'start') {
            rec.start = inp.value;
            const d = Math.max(1, +$('[data-f="dur"]', tr).value || 1);
            const nf = addDays(inp.value, d - 1);
            $('[data-f="finish"]', tr).value = nf;
            rec.finish = nf;
          } else if (f === 'finish') {
            rec.finish = inp.value;
            rec.finishChanged = true;
            const stVal = $('[data-f="start"]', tr).value;
            if (stVal && inp.value >= stVal) {
              $('[data-f="dur"]', tr).value = diffDays(inp.value, stVal) + 1;
            }
          } else if (f === 'pct') {
            rec.pct = Math.max(0, Math.min(100, +inp.value || 0));
          } else {
            rec[f] = inp.value;
          }
        };
      });
      const openBtn = $('[data-open]', tr);
      if (openBtn) openBtn.onclick = () => taskModal(tasks.find((x) => x.id === id), cp);
    });
  };

  const renderMode = () => (viewMode === 'edit' ? drawEditor() : drawGantt());

  ['#grp', '#zm', '#fst'].forEach((s) => ($(s).onchange = renderMode));
  $('#fq').oninput = renderMode;

  if (canEdit) {
    $('#vm-gantt').onclick = () => { viewMode = 'gantt'; $('#vm-gantt').classList.add('pri'); $('#vm-edit').classList.remove('pri'); renderMode(); };
    $('#vm-edit').onclick = () => { viewMode = 'edit'; $('#vm-edit').classList.add('pri'); $('#vm-gantt').classList.remove('pri'); renderMode(); };
    $('#add').onclick = () => taskModal(null, cp);
    $('#imp').onclick = importModal;
    $('#btn-tpl').onclick = () => scheduleWizardModal();

    $('#eb-save').onclick = () => App.guard(async () => {
      const items = [...dirty.values()];
      if (!items.length) { App.toast('Chưa có dòng nào thay đổi'); return; }
      await App.api(App.P('/schedule/bulk-adjust'), { method: 'POST', body: { items, recalcCpm: false } });
      dirty.clear();
      App.cache = {};
      App.toast(`Đã lưu ${items.length} hạng mục!`);
      App.render();
    });

    $('#eb-recalc').onclick = () => App.guard(async () => {
      const items = [...dirty.values()];
      const r = await App.api(App.P('/schedule/bulk-adjust'), { method: 'POST', body: { items, recalcCpm: true, cal7: true } });
      dirty.clear();
      App.cache = {};
      App.toast(`Đã cập nhật & tính lại dây chuyền CPM (kết thúc: ${vnDate(r.finish)})!`);
      App.render();
    });

    $('#eb-shift').onclick = () => {
      const m = App.modal('Dời toàn bộ tiến độ (+/- ngày)', `
        <p class="small" style="margin-top:0">Nhập số ngày muốn dời cho toàn bộ hạng mục trong dự án (VD: <b>+7</b> để lùi lại 1 tuần, <b>-5</b> để đẩy sớm 5 ngày).</p>
        <div class="field"><label>Số ngày dịch chuyển</label><input id="sh-days" type="number" value="7"></div>
      `, { foot: '<button class="btn" data-close>Huỷ</button><button class="btn pri" id="sh-go">Áp dụng dời lịch</button>' });
      $('#sh-go', m.el).onclick = () => App.guard(async () => {
        const shiftDays = +$('#sh-days', m.el).value || 0;
        if (!shiftDays) return;
        const r = await App.api(App.P('/schedule/bulk-adjust'), { method: 'POST', body: { items: [...dirty.values()], shiftDays } });
        m.close();
        App.cache = {};
        App.toast(`Đã dời toàn bộ tiến độ ${shiftDays > 0 ? '+' : ''}${shiftDays} ngày (xong ${vnDate(r.finish)})`);
        App.render();
      });
    };
  }

  renderMode();
  if (qs.get('task')) taskModal(tasks.find((t) => t.id === +qs.get('task')), cp);
};

/* ---------- Modal Lập tiến độ theo mẫu chuẩn Alliance / BOQ ---------- */
async function scheduleWizardModal() {
  const tpls = await App.api('/api/schedule/templates');
  const p = App.project;
  let tab = 'tpl';
  let previewData = null;

  const m = App.modal('✦ Tạo & Lập Tiến Độ Thi Công CPM (Theo Mẫu / BOQ)', `
    <div class="btns" style="margin-bottom:12px">
      <button class="btn sm pri" id="wz-t1" type="button">1 · Lập từ Mẫu chuẩn Alliance (${tpls.length} mẫu)</button>
      <button class="btn sm" id="wz-t2" type="button">2 · Lập tự động từ File BOQ Excel</button>
    </div>

    <div id="wz-p1">
      <div class="grid g2" style="margin-bottom:12px">
        ${tpls.map((t, i) => `
          <label class="card" style="cursor:pointer;margin:0;padding:10px 12px;border:2px solid ${i === 0 ? 'var(--pri)' : 'var(--line)'}" data-tplcard="${t.id}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
              <div style="display:flex;align-items:center;gap:8px">
                <input type="radio" name="wz_tpl" value="${t.id}" ${i === 0 ? 'checked' : ''}>
                <b style="font-size:13px">${esc(t.name)}</b>
              </div>
              <span class="chip g">${esc(t.badge)}</span>
            </div>
            <p class="small muted" style="margin:6px 0 0 22px">${esc(t.desc)}</p>
          </label>
        `).join('')}
      </div>
      <div class="grid g3" style="margin-bottom:10px">
        <div class="field"><label>Ngày bắt đầu (LOA / Khởi công)</label><input id="wz-start" type="date" value="${esc(p.start || todayVN())}"></div>
        <div class="field"><label>Ngày kết thúc mục tiêu (tùy chọn)</label><input id="wz-end" type="date" value="${esc(p.finish || '')}"></div>
        <div class="field"><label>Lịch làm việc</label><select id="wz-cal"><option value="1">7 ngày/tuần (Master Schedule)</option><option value="0">6 ngày/tuần (Nghỉ CN)</option></select></div>
        <div class="field"><label>Số khu / tầng cuốn chiếu</label><input id="wz-zones" type="number" min="1" max="8" value="2"></div>
        <div class="field"><label>Khu sau trễ khu trước (ngày)</label><input id="wz-stag" type="number" min="0" value="14"></div>
        <div class="field"><label>Hệ số tốc độ (khi không tự co giãn)</label><select id="wz-fac"><option value="0.7">Gấp ×0.7</option><option value="0.85">Nhanh ×0.85</option><option value="1" selected>Chuẩn ×1.0</option><option value="1.2">Dài ×1.2</option></select></div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:16px;align-items:center;margin-bottom:10px">
        <label class="small" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" id="wz-fit" checked> <b>Tự động co giãn thời lượng</b> để hoàn thành đúng ngày kết thúc mục tiêu</label>
        <div class="field" style="margin:0;display:flex;align-items:center;gap:6px">
          <span class="small"><b>Cách nạp:</b></span>
          <select id="wz-mode" style="width:auto"><option value="replace">Thay tiến độ hiện tại</option><option value="append">Bổ sung thêm vào cuối</option></select>
        </div>
        <button class="btn pri sm" id="wz-run" type="button">↻ Tính toán & Xem trước tiến độ</button>
      </div>
    </div>

    <div id="wz-p2" style="display:none">
      <p class="small" style="margin-top:0">Tải lên file <b>BOQ Excel (.xlsx / .xls)</b> — hệ thống tự phân loại 12 nhóm công tác chuẩn Alliance (Trần vách, Đá, Đồ gỗ Built-in, Đồ rời, MEP, Kính...) và dựng cây tiến độ CPM kèm đơn giá.</p>
      <div class="grid g3" style="margin-bottom:10px">
        <div class="field"><label>File BOQ Excel</label><input id="wz-boq-file" type="file" accept=".xlsx,.xlsm,.xls"></div>
        <div class="field"><label>Ngày bắt đầu</label><input id="wz-boq-start" type="date" value="${esc(p.start || todayVN())}"></div>
        <div class="field"><label>Hệ số tốc độ</label><select id="wz-boq-fac"><option value="0.75">Nhanh ×0.75</option><option value="1" selected>Chuẩn ×1.0</option><option value="1.25">Dài ×1.25</option></select></div>
      </div>
      <div class="btns" style="margin-bottom:10px">
        <button class="btn pri sm" id="wz-boq-run" type="button">✦ Đọc BOQ & Lập tiến độ dự kiến</button>
      </div>
    </div>

    <div id="wz-preview"></div>
  `, {
    wide: true,
    foot: '<button class="btn" data-close>Đóng</button><button class="btn pri" id="wz-apply" disabled>✔ Áp dụng tiến độ vào dự án</button>',
  });

  const renderPreview = (d) => {
    previewData = d;
    $('#wz-apply', m.el).disabled = !(d && d.tasks && d.tasks.length);
    $('#wz-preview', m.el).innerHTML = `<div class="card" style="background:#f8fafc;margin-top:6px">
      <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;margin-bottom:8px" class="small">
        <span><b>Số hạng mục:</b> ${d.tasks.length}</span>
        <span><b>Thời gian:</b> ${vnDate(d.start)} → <b>${vnDate(d.finish)}</b> (${d.totalDays} ngày)</span>
        ${d.factor ? `<span><b>Hệ số co giãn:</b> ×${d.factor}</span>` : ''}
        ${d.totalValue ? `<span><b>Tổng BOQ:</b> ${vnd(d.totalValue)}</span>` : ''}
        ${d.overTarget ? '<span class="chip r">⚠ Rất gấp — đã nén tối đa!</span>' : '<span class="chip g">✔ Khớp tiến độ CPM</span>'}
      </div>
      <div class="tw" style="max-height:260px"><table class="t">
        <thead><tr><th>WBS</th><th>Tên hạng mục</th><th>Bộ môn</th><th class="right">Ngày</th><th>Bắt đầu</th><th>Kết thúc</th><th>Việc trước</th></tr></thead>
        <tbody>${d.tasks.map((t) => `<tr><td class="small muted">${esc(t.wbs)}</td><td><b>${esc(t.name)}</b></td><td class="small">${esc(t.trade)}</td><td class="right num">${t.dur}</td><td class="small">${vnDate(t.start)}</td><td class="small">${vnDate(t.finish)}</td><td class="small muted">${esc(t.pred)}</td></tr>`).join('')}</tbody>
      </table></div>
    </div>`;
  };

  const runTplPreview = () => App.guard(async () => {
    const sel = m.el.querySelector('input[name="wz_tpl"]:checked')?.value || 'master_hotel';
    const body = {
      templateId: sel,
      start: $('#wz-start', m.el).value || todayVN(),
      targetEnd: $('#wz-end', m.el).value || '',
      autoFit: $('#wz-fit', m.el).checked,
      cal7: $('#wz-cal', m.el).value === '1',
      zones: +$('#wz-zones', m.el).value || 1,
      stagger: +$('#wz-stag', m.el).value || 14,
      factor: +$('#wz-fac', m.el).value || 1,
    };
    const d = await App.api(App.P('/schedule/preview'), { method: 'POST', body });
    renderPreview(d);
  });

  $$('input[name="wz_tpl"]', m.el).forEach((r) => {
    r.onchange = () => {
      $$('[data-tplcard]', m.el).forEach((c) => { c.style.borderColor = c.dataset.tplcard === r.value ? 'var(--pri)' : 'var(--line)'; });
      const meta = tpls.find((x) => x.id === r.value);
      if (meta) {
        $('#wz-zones', m.el).value = meta.defaultZones;
        $('#wz-stag', m.el).value = meta.defaultStagger;
      }
      runTplPreview();
    };
  });

  $('#wz-t1', m.el).onclick = () => {
    tab = 'tpl';
    $('#wz-t1', m.el).classList.add('pri'); $('#wz-t2', m.el).classList.remove('pri');
    $('#wz-p1', m.el).style.display = ''; $('#wz-p2', m.el).style.display = 'none';
  };
  $('#wz-t2', m.el).onclick = () => {
    tab = 'boq';
    $('#wz-t2', m.el).classList.add('pri'); $('#wz-t1', m.el).classList.remove('pri');
    $('#wz-p2', m.el).style.display = ''; $('#wz-p1', m.el).style.display = 'none';
  };

  $('#wz-run', m.el).onclick = runTplPreview;
  $('#wz-boq-run', m.el).onclick = () => App.guard(async () => {
    const f = $('#wz-boq-file', m.el).files?.[0];
    if (!f) { App.toast('Vui lòng chọn file BOQ Excel!', true); return; }
    const fd = new FormData();
    fd.append('file', f);
    fd.append('start', $('#wz-boq-start', m.el).value || todayVN());
    fd.append('factor', $('#wz-boq-fac', m.el).value || '1');
    const d = await App.api(App.P('/schedule/boq-preview'), { method: 'POST', body: fd });
    renderPreview(d);
  });

  $('#wz-apply', m.el).onclick = () => App.guard(async () => {
    if (!previewData?.tasks?.length) return;
    const mode = tab === 'tpl' ? $('#wz-mode', m.el).value : 'replace';
    if (mode === 'replace' && !confirm(`Thay thế tiến độ hiện tại của dự án ${p.code} bằng ${previewData.tasks.length} hạng mục vừa lập?`)) return;
    await App.api(App.P('/schedule/apply'), { method: 'POST', body: { tasks: previewData.tasks, mode } });
    m.close();
    App.cache = {};
    App.toast(`Đã áp dụng ${previewData.tasks.length} hạng mục tiến độ CPM!`);
    App.render();
  });

  // Auto-preview template 1 on open
  runTplPreview();
}

async function taskModal(t, cp) {
  const users = await App.users();
  const canEdit = App.can('admin', 'manager');
  const reps = t ? await App.api(App.P(`/reports?task_id=${t.id}`)) : [];
  const c = t && cp[t.id];
  const v = (k) => esc(t?.[k] ?? '');
  const m = App.modal(t ? esc(t.name) : 'Thêm hạng mục', `
    ${t ? `<div class="grid g3" style="margin-bottom:12px"><div class="card kpi"><div class="l">Thực tế</div><div class="v">${pct(t.pct)}</div><div class="s">${fmt(t.done_qty, 1)}/${fmt(t.qty)} ${esc(t.unit)}</div></div>
      <div class="card kpi"><div class="l">Kế hoạch đến nay</div><div class="v">${pct(t.plan_pct)}</div><div class="s">${stateChip(t.state)}</div></div>
      <div class="card kpi"><div class="l">Độ dự trữ (CPM)</div><div class="v">${c ? c.float : '—'}</div><div class="s">${c?.critical ? '<b style="color:var(--red)">Trên đường găng</b>' : 'ngày'}</div></div></div>` : ''}
    <form id="tf"><fieldset ${canEdit ? '' : 'disabled'} style="border:0;padding:0;margin:0">
      <div class="row"><div class="field"><label>Mã WBS</label><input name="wbs" value="${v('wbs')}" required></div><div class="field" style="grid-column:span 2"><label>Tên hạng mục</label><input name="name" value="${v('name')}" required></div></div>
      <div class="row"><div class="field"><label>Bộ môn</label><input name="trade" value="${v('trade')}" list="trades"></div><div class="field"><label>Khối</label><input name="block" value="${v('block')}"></div><div class="field"><label>Tầng</label><input name="level" value="${v('level')}"></div></div>
      <div class="row"><div class="field"><label>Đơn vị</label><input name="unit" value="${v('unit')}"></div><div class="field"><label>Khối lượng</label><input name="qty" type="number" step="any" value="${v('qty')}"></div><div class="field"><label>Đơn giá BOQ (đồng)</label><input name="unit_price" type="number" step="any" value="${t?.unit_price || ''}"></div></div>
      <div class="row"><div class="field"><label>Giai đoạn</label><select name="phase"><option value="mockup" ${t?.phase === 'mockup' ? 'selected' : ''}>Phòng mẫu</option><option value="mass" ${t?.phase !== 'mockup' ? 'selected' : ''}>Thi công đại trà</option></select></div><div class="field"><label>Trọng số (dùng khi chưa có đơn giá)</label><input name="weight" type="number" step="any" value="${t?.weight ?? 1}"></div></div>
      <div class="row"><div class="field"><label>Bắt đầu (gốc)</label><input name="start" type="date" value="${v('start')}" required></div><div class="field"><label>Kết thúc (gốc)</label><input name="finish" type="date" value="${v('finish')}" required></div></div>
      <div class="field"><label>Việc trước (VD: 1.1FS, 2.1SS+3)</label><input name="pred" value="${v('pred')}"></div>
      <div class="field"><label>Kỹ sư phụ trách</label><select name="engineer_id">${userOpts(users, t?.engineer_id, (u) => u.party === 'contractor')}</select></div>
    </fieldset></form>
    ${t ? `<h3 style="margin:8px 0">Lịch sử báo cáo (${reps.length})</h3><div class="tw" style="max-height:220px"><table class="t"><thead><tr><th>Ngày</th><th class="right">KL</th><th class="right">Ngày/Tối</th><th>Ghi chú</th><th>Người gửi</th></tr></thead><tbody>${reps.map((r) => `<tr><td>${vnDate(r.date)}</td><td class="right num">${fmt(r.qty, 1)}</td><td class="right">${r.man_day}/${r.man_night}</td><td class="small">${esc(r.issue)}</td><td class="small">${esc(r.full_name)}</td></tr>`).join('')}</tbody></table></div>` : ''}`,
  { wide: true, foot: canEdit ? `${t ? '<button class="btn dan" id="tdel">Xoá</button><span style="flex:1"></span>' : ''}<button class="btn" data-close>Đóng</button><button class="btn pri" id="tsave">Lưu</button>` : '<button class="btn" data-close>Đóng</button>' });
  if (!canEdit) return;
  $('#tsave', m.el).onclick = () => App.guard(async () => {
    const f = $('#tf', m.el); if (!f.reportValidity()) return;
    await App.api(t ? `/api/tasks/${t.id}` : App.P('/tasks'), { method: t ? 'PUT' : 'POST', body: App.formData(f) });
    m.close(); App.toast('Đã lưu'); App.render();
  });
  if (t) $('#tdel', m.el).onclick = () => App.guard(async () => { if (!confirm('Xoá hạng mục?')) return; await App.api(`/api/tasks/${t.id}`, { method: 'DELETE' }); m.close(); App.render(); });
}

function importModal() {
  const m = App.modal('Nạp tiến độ gốc', `<form id="if">
    <p class="small" style="margin-top:0">Hỗ trợ <b>.csv</b> (Excel → Lưu dưới dạng CSV UTF-8) với các cột: <code>WBS, Tên hạng mục, Bộ môn, Khối, Tầng, Đơn vị, Khối lượng, Đơn giá, Bắt đầu, Kết thúc, Việc trước</code> — hoặc tệp <b>.xml</b> xuất từ Microsoft Project.</p>
    <div class="field"><label>Tệp</label><input type="file" name="file" accept=".csv,.xml" required></div>
    <div class="field"><label>Cách nạp</label><select name="mode"><option value="append">Bổ sung vào danh mục hiện có</option><option value="replace">Thay toàn bộ (chỉ khi chưa có báo cáo)</option></select></div>
    <a class="small" href="#" id="tpl">⤓ Tải tệp CSV mẫu</a></form>`, { foot: '<button class="btn" data-close>Huỷ</button><button class="btn pri" id="ig">Nạp</button>' });
  $('#tpl', m.el).onclick = (e) => {
    e.preventDefault();
    const csv = '﻿WBS,Tên hạng mục,Bộ môn,Khối,Tầng,Đơn vị,Khối lượng,Đơn giá,Bắt đầu,Kết thúc,Việc trước\nN.L5.VA,Vách thạch cao — Tháp Bắc L5,Vách thạch cao,Tháp Bắc,L5,m²,600,420000,01/12/2026,12/12/2026,\nN.L5.TR,Trần thạch cao — Tháp Bắc L5,Trần thạch cao,Tháp Bắc,L5,m²,800,380000,06/12/2026,19/12/2026,N.L5.VASS+5\nN.L5.FX,Đồ gỗ fixed — Tháp Bắc L5,"Đồ gỗ fixed (tủ, ốp gỗ)",Tháp Bắc,L5,bộ,24,28000000,15/12/2026,24/12/2026,N.L5.TRFS\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'mau-tien-do.csv'; a.click();
  };
  $('#ig', m.el).onclick = () => App.guard(async () => {
    const f = $('#if', m.el); if (!f.reportValidity()) return;
    const r = await App.api(App.P('/tasks/import'), { method: 'POST', body: new FormData(f) });
    m.close(); App.toast(`Đã nạp ${r.imported} hạng mục`); App.render();
  });
}
