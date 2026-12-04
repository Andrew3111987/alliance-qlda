/* Gantt & tiến độ gốc */
App.views.gantt = async (page, qs) => {
  const [tasks, an] = await Promise.all([App.tasks(true), App.api(App.P('/analysis'))]);
  const cp = an.cpm?.tasks || {};
  const st = JSON.parse(localStorage.getItem('ct_gantt') || '{"group":"trade","zoom":10}');
  const canEdit = App.can('admin', 'manager');
  page.innerHTML = `<div class="ph"><div><h1>Tiến độ CPM · Gantt</h1><p>Thanh nhạt = tiến độ gốc, phần đậm = % thực tế từ báo cáo ngày. Viền đỏ = đường găng CPM (quan hệ FS/SS/FF/SF). Trọng số theo giá trị BOQ.</p></div><div class="sp"></div>
    <div class="btns">${canEdit ? '<a class="btn" href="#/import">⤒ Nhập từ Excel</a><button class="btn" id="imp">⤒ CSV / MS Project XML</button><button class="btn pri" id="add">＋ Hạng mục</button>' : ''}<a class="btn" href="${App.P('/export/msp.xml')}">⤓ Xuất MS Project</a></div></div>
  <div class="filters">
    <select class="inp" id="grp"><option value="trade">Nhóm theo bộ môn</option><option value="block">Nhóm theo khối / tầng</option><option value="none">Không nhóm</option></select>
    <select class="inp" id="zm"><option value="5">Thu nhỏ</option><option value="10">Vừa</option><option value="18">Phóng to</option></select>
    <select class="inp" id="fst"><option value="">Mọi trạng thái</option>${Object.entries(STATE).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}<option value="crit">Trên đường găng</option></select>
    <input class="inp" id="fq" placeholder="Tìm…" style="flex:1">
  </div>
  <div class="gantt" id="gw"></div>
  <div class="legend" style="margin-top:8px"><span><i style="background:#cfe2d5;height:10px"></i>Kế hoạch gốc</span><span><i style="background:#15803d;height:10px"></i>Thực tế</span><span><i style="background:#c2410c;height:10px"></i>Chậm</span><span><i style="background:#1d4ed8"></i>Hôm nay</span></div>`;
  $('#grp').value = st.group; $('#zm').value = st.zoom;
  const draw = () => {
    const g = $('#grp').value, z = +$('#zm').value, fs = $('#fst').value, fq = $('#fq').value.toLowerCase();
    localStorage.setItem('ct_gantt', JSON.stringify({ group: g, zoom: z }));
    const list = tasks.filter((t) => (!fs || (fs === 'crit' ? cp[t.id]?.critical : t.state === fs)) && (!fq || (t.name + t.wbs).toLowerCase().includes(fq)));
    const s0 = addDays(tasks.reduce((a, t) => (t.start < a ? t.start : a), tasks[0]?.start || todayVN()), -3);
    const f0 = addDays(tasks.reduce((a, t) => (t.finish > a ? t.finish : a), s0), 5);
    const nd = diffDays(f0, s0) + 1, W = nd * z;
    const xOf = (d) => diffDays(d, s0) * z;
    let head = '';
    for (let i = 0; i < nd; i++) {
      const d = addDays(s0, i);
      if (z >= 10 ? new Date(d).getUTCDay() === 1 : d.endsWith('-01')) head += `<span style="position:absolute;left:${i * z}px;top:4px;white-space:nowrap">${d.slice(8, 10)}/${d.slice(5, 7)}</span><span style="position:absolute;left:${i * z}px;top:18px;bottom:0;border-left:1px solid #e3e9e5"></span>`;
    }
    const groups = new Map();
    for (const t of list) { const k = g === 'trade' ? t.trade : g === 'block' ? `${t.block} · ${t.level}` : ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
    const tl = xOf(todayVN());
    const rows = [...groups].map(([k, ts]) => (k ? `<tr class="grp"><td class="gl">${esc(k)} <span class="muted">(${ts.length})</span></td><td class="gc" style="height:26px;background:#f2f7f3"></td></tr>` : '') + ts.map((t) => {
      const c = cp[t.id];
      return `<tr data-id="${t.id}" style="cursor:pointer"><td class="gl" title="${esc(t.name)}"><span class="muted">${esc(t.wbs)}</span> ${esc(t.name)}</td>
        <td class="gc" style="width:${W}px;min-width:${W}px"><div class="gtoday" style="left:${tl}px"></div>
        <div class="gb ${c?.critical && t.pct < 1 ? 'crit' : ''} ${t.state === 'late' ? 'late' : ''}" style="left:${xOf(t.start)}px;width:${(diffDays(t.finish, t.start) + 1) * z}px" title="${esc(t.name)}\n${vnDate(t.start)} → ${vnDate(t.finish)}\nThực tế ${pct(t.pct)} · KH ${pct(t.plan_pct)}${c ? `\nĐộ dự trữ ${c.float} ngày` : ''}"><i style="width:${t.pct * 100}%"></i></div></td></tr>`;
    }).join('')).join('');
    $('#gw').innerHTML = `<table><thead><tr><th class="gl gh" style="z-index:4">Hạng mục</th><th class="gh" style="position:sticky;top:0;height:34px;padding:0"><div style="position:relative;width:${W}px;height:34px">${head}</div></th></tr></thead><tbody>${rows || '<tr><td class="gl">Không có hạng mục</td><td></td></tr>'}</tbody></table>`;
    $$('#gw tr[data-id]').forEach((tr) => (tr.onclick = () => taskModal(tasks.find((t) => t.id === +tr.dataset.id), cp)));
    const gw = $('#gw'); if (!gw.dataset.scrolled) { gw.scrollLeft = Math.max(0, tl - 200); gw.dataset.scrolled = 1; }
  };
  ['#grp', '#zm', '#fst'].forEach((s) => ($(s).onchange = draw));
  $('#fq').oninput = draw;
  draw();
  if (canEdit) { $('#add').onclick = () => taskModal(null, cp); $('#imp').onclick = importModal; }
  if (qs.get('task')) taskModal(tasks.find((t) => t.id === +qs.get('task')), cp);
};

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
      <div class="field"><label>Việc trước (VD: A.L1.VAFS, A.L1.TRSS+3)</label><input name="pred" value="${v('pred')}"></div>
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
