/* Project Performance Report (form Alliance) · Phát sinh VO · Nhập tracker Alliance */
const PTABS = [['GEN', 'General Infos'], ['CRT', 'Critical Tasks'], ['SCH', 'Schedule'], ['FIN', 'Finance'], ['MAT', 'Material Submission'], ['PRO', 'Procurement'], ['SHO', 'Shop Drawing'], ['PRD', 'Production'], ['HAO', 'Hand-over from Owner'], ['HOO', 'Hand-over to Owner']];
const bn = (v) => (v == null ? '—' : fmt(v / 1e9, 2));
const pc = (v) => (v == null ? 'N/A' : pct(v, 1));

App.views.perf = async (page, qs) => {
  const date = qs.get('date') || todayVN(), tab = qs.get('tab') || 'GEN';
  const d = await App.api(App.P(`/perf?date=${date}`));
  const edit = App.me.party === 'contractor' && (['admin', 'manager'].includes(App.me.role) || ['PM', 'BGĐ', 'CHT', 'QS'].includes(App.me.position));
  const N = d.notes || {};
  const ta = (k, v, rows = 4, ph = '') => edit ? `<textarea class="inp" data-k="${k}" rows="${rows}" placeholder="${esc(ph)}" style="width:100%">${esc(v ?? '')}</textarea>` : `<div style="white-space:pre-wrap">${esc(v || '—')}</div>`;
  const numbered = (s) => String(s || '').split('\n').filter(Boolean).map((x, i) => `<div class="li" style="padding:6px 0"><b style="width:22px">${i + 1}</b><div class="grow">${esc(x)}</div></div>`).join('') || '<div class="muted small">—</div>';
  const kv = (rows) => `<table class="t"><tbody>${rows.map(([a, b, c]) => `<tr><td class="muted">${a}</td><td class="right num"><b>${b}</b></td>${c != null ? `<td class="small muted">${c}</td>` : ''}</tr>`).join('')}</tbody></table>`;
  const g = d.gen, s = d.sch, f = d.fin;
  const body = {
    GEN: () => `<div class="grid g3"><div class="card"><h2>Project Information</h2>${kv([['Project ID', esc(d.project.code)], ['Location', esc(d.project.location || '')], ['SOW', esc(g.sow)]])}
        <h3 style="margin:14px 0 6px">Project Management Team</h3>${kv(g.team.map((t) => [t.role, esc(t.names)]))}</div>
      <div class="card"><h2>Overview (tỷ đồng)</h2>${kv([['Contract Amount', bn(g.contract)], ['VOs (Approved)', bn(g.vo_approved)], ['Total Amount', bn(g.total)], ['Budget', g.budget ? bn(g.budget) : '—'], ['Profit', g.profit != null ? bn(g.profit) : '—']])}</div>
      <div class="card"><h2>Schedule</h2>${kv([['Contract', `${vnDate(g.start)} → ${vnDate(g.finish)}`, g.duration + ' ngày'], ['Update (dự báo)', `${vnDate(g.start)} → ${vnDate(g.update_finish)}`, g.update_duration + ' ngày'], ['EOT (days)', edit ? `<input class="inp num" data-k="eot" value="${N.eot || ''}" style="width:80px;text-align:right">` : g.eot || '-'], ['Elapsed', g.elapsed + ' ngày', pct(g.elapsed_pct)]])}</div></div>
      <div class="card" style="margin-top:14px"><h2>Proportion among Trades</h2><div class="tw"><table class="t"><thead><tr><th>Hạng mục</th><th class="right">Amount (tỷ)</th><th class="right">Percentage</th><th>% Completed</th></tr></thead><tbody>
      ${g.proportion.map((r) => `<tr><td><b>${r.cat}</b></td><td class="right num">${bn(r.amount)}</td><td class="right">${pct(r.pct, 1)}</td><td style="min-width:160px">${progBar(r.done, null)}<div class="small muted">${pct(r.done, 1)}</div></td></tr>`).join('')}
      <tr><td><b>TOTAL</b></td><td class="right num"><b>${bn(g.proportion.reduce((a, r) => a + r.amount, 0))}</b></td><td class="right">100%</td><td><b>${pct(g.total_done, 1)}</b></td></tr></tbody></table></div></div>`,
    CRT: () => `<div class="card" style="padding:0"><div class="tw"><table class="t"><thead><tr><th>Task</th><th>Category</th><th>Description</th><th class="right">% Complete</th><th>Deadline</th><th>Issues</th><th>Solution</th></tr></thead><tbody>
      ${d.crt.map((r) => `<tr data-crit="${r.id}"><td><b>${esc(r.task)}</b></td><td class="small">${esc(r.category)}</td><td class="small">${esc(r.descr)}</td>
        ${edit ? `<td class="right"><input class="inp num" data-c="pct" value="${Math.round(r.pct * 100)}" style="width:60px;text-align:right">%</td><td><input type="date" class="inp" data-c="deadline" value="${r.deadline || ''}" style="width:140px"></td><td><input class="inp" data-c="issue" value="${esc(r.issue || '')}"></td><td><input class="inp" data-c="solution" value="${esc(r.solution || '')}"></td>`
          : `<td class="right">${pct(r.pct)}</td><td>${vnDate(r.deadline)}</td><td class="small">${esc(r.issue || '')}</td><td class="small">${esc(r.solution || '')}</td>`}</tr>`).join('')}</tbody></table></div></div>`,
    SCH: () => `<div class="grid g3"><div class="card kpi ${s.status === 'On' ? 'good' : 'warn'}"><div class="l">Schedule</div><div class="v">${s.status === 'On' ? 'On' : 'Behind'}</div><div class="s">SPI(t) ${s.spi} · dự báo xong ${vnDate(s.forecast)}</div></div>
      <div class="card kpi"><div class="l">Elapsed / % Completion</div><div class="v">${pct(s.elapsed_pct)} / ${pct(s.completion, 1)}</div><div class="s">Kế hoạch ${pct(s.plan, 1)}</div></div>
      <div class="card kpi ${s.variance < 0 ? 'warn' : 'good'}"><div class="l">Variance</div><div class="v">${pct(s.variance, 1)}</div><div class="s">so với kế hoạch gốc</div></div></div>
      <div class="grid g2" style="margin-top:14px"><div class="card"><h2>Roots Causes of Variances</h2>${ta('root_causes', s.root_causes, 3)}</div><div class="card"><h2>Impact to upcoming Milestones or project Due Date</h2>${edit ? ta('impacts', s.impacts, 5, 'Mỗi dòng một ý') : numbered(s.impacts)}</div>
      <div class="card"><h2>Accomplishments in this reporting period</h2>${edit ? ta('accomplished', s.accomplished, 6, 'Mỗi dòng một ý') : numbered(s.accomplished)}<p class="small muted">Tự điền từ báo cáo ngày ${vnDate(d.from)} → ${vnDate(d.date)}; sửa lại nếu cần.</p></div>
      <div class="card"><h2>Accomplishments planned but not Completed</h2>${edit ? ta('not_completed', s.not_completed, 6, 'Mỗi dòng một ý') : numbered(s.not_completed)}</div></div>`,
    FIN: () => `<div class="grid g2"><div class="card"><h2>EVM Report (tỷ đồng)</h2><div class="tw"><table class="t"><thead><tr><th></th><th class="right">ACC.</th><th class="right">PREVIOUS</th><th class="right">THIS PERIOD</th></tr></thead><tbody>
        <tr><td>EV (sản lượng)</td><td class="right num">${bn(f.ev)}</td><td class="right num">${bn(f.ev_prev)}</td><td class="right num">${bn(f.ev - f.ev_prev)}</td></tr>
        <tr><td>AC (chi phí thực tế)</td><td class="right num">${bn(f.ac)}</td><td class="right num">${bn(f.ac_prev)}</td><td class="right num">${bn(f.ac - f.ac_prev)}</td></tr>
        <tr><td>PV (kế hoạch)</td><td class="right num">${bn(f.pv)}</td><td></td><td></td></tr>
        <tr><td>CASH IN</td><td class="right num">${bn(f.cash_in)}</td><td class="right num">${bn(f.cash_prev)}</td><td class="right num">${bn(f.cash_in - f.cash_prev)}</td></tr>
        <tr><td>SPI · CPI</td><td class="right"><span class="chip ${f.spi >= 1 ? 'g' : 'r'}">${f.spi == null ? '—' : fmt(f.spi, 2)}</span></td><td class="right"><span class="chip ${f.cpi == null ? '' : f.cpi >= 1 ? 'g' : 'r'}">${f.cpi == null ? '—' : fmt(f.cpi, 2)}</span></td><td class="small">${f.spi >= 1 ? 'Ahead Schedule' : 'Behind Schedule'}${f.over_budget == null ? '' : f.over_budget ? ' · Over Budget' : ' · Under Budget'}</td></tr>
        <tr><td>EAC · ETTC</td><td class="right num">${f.eac == null ? '—' : bn(f.eac)}</td><td class="right">${f.ettc} ngày</td><td></td></tr></tbody></table></div>
        <h3 style="margin:14px 0 6px">Payment Tracking</h3>${kv([['Kế hoạch thu đến nay', bn(f.plan_cash), pct(f.plan_pct, 1) + ' HĐ'], ['Thực thu', bn(f.cash_in), pct(f.actual_pct, 1) + ' HĐ'], ['Ngày trình gần nhất', vnDate(f.last_submit)]])}</div>
      <div class="card"><h2>Cost Tracking — chi phí lũy kế (đồng)</h2><div class="tw"><table class="t"><thead><tr><th></th><th class="right">ACC.</th><th class="right">PREVIOUS</th><th class="right">THIS PERIOD</th></tr></thead><tbody>
        ${f.costs.map((c) => `<tr><td>${c.label}</td><td class="right">${edit ? `<input class="inp num" data-cost="${c.key}" value="${c.acc || ''}" style="width:150px;text-align:right">` : bn(c.acc)}</td><td class="right num">${bn(c.prev)}</td><td class="right num">${bn(c.period)}</td></tr>`).join('')}
        <tr><td><b>TOTAL</b></td><td class="right num"><b>${bn(f.ac)}</b></td><td class="right num">${bn(f.ac_prev)}</td><td class="right num">${bn(f.ac - f.ac_prev)}</td></tr></tbody></table></div>
        <p class="small muted">Nhập chi phí lũy kế đến ngày báo cáo (theo số liệu kế toán / ERP). Kỳ trước lấy từ báo cáo đã lưu gần nhất.</p></div></div>`,
    MAT: () => `<div class="card"><h2>Material Submission Follow up</h2><div class="tw"><table class="t"><thead><tr><th></th>${d.mat.by.map((r) => `<th class="right">${r.cat}</th>`).join('')}</tr></thead><tbody>
      ${[['No. of Samples', 'samples'], ['No. of Submission', 'submissions'], ['No. of Alter', 'alter'], ['Approval', 'approval']].map(([l, k]) => `<tr><td>${l}</td>${d.mat.by.map((r) => `<td class="right num">${r[k]}</td>`).join('')}</tr>`).join('')}
      <tr><td>% Submission</td>${d.mat.by.map((r) => `<td class="right">${pct(r.pct_sub)}</td>`).join('')}</tr><tr><td>% Approval</td>${d.mat.by.map((r) => `<td class="right"><b>${pct(r.pct_app)}</b></td>`).join('')}</tr></tbody></table></div>
      <p class="small muted">Số liệu từ trang Shop drawing · Mẫu (mẫu vật liệu + phòng mẫu), phân nhóm theo bộ môn.</p></div>
      <div class="grid g2" style="margin-top:14px"><div class="card"><h2>Urgent Material</h2>${ta('mat_urgent', d.mat.urgent, 5)}</div><div class="card"><h2>Problems</h2>${ta('mat_problems', d.mat.problems, 5)}</div></div>`,
    PRO: () => `<div class="grid g2"><div class="card"><h2>Procurement Overview</h2><table class="t"><thead><tr><th></th><th class="right">Số đơn</th><th class="right">Đã đặt</th><th class="right">%</th></tr></thead><tbody>${d.pro.overview.map((r) => `<tr><td>${r.type}</td><td class="right">${r.count}</td><td class="right">${r.procured}</td><td class="right">${pct(r.pct)}</td></tr>`).join('')}</tbody></table></div>
      <div class="card"><h2>Long-lead Material</h2><div class="tw"><table class="t small"><thead><tr><th>Vật tư</th><th class="right">Lead time</th><th>Ngày đặt</th><th>Cần</th><th>Status</th></tr></thead><tbody>${d.pro.long_lead.map((r) => `<tr><td>${esc(r.name)}</td><td class="right">${r.lead} ngày</td><td>${vnDate(r.order_date)}</td><td>${vnDate(r.need_date)}</td><td>${esc(r.status)}</td></tr>`).join('')}</tbody></table></div></div></div>
      <div class="grid g2" style="margin-top:14px"><div class="card"><h2>Quality Performance this period</h2>${ta('pro_quality', d.pro.quality, 3)}</div><div class="card"><h2>Schedule Performance this period</h2>${ta('pro_schedule', d.pro.schedule, 3)}</div>
      <div class="card"><h2>Claims & Disputes</h2>${ta('pro_claims', d.pro.claims, 3)}</div><div class="card"><h2>Issues</h2>${ta('pro_issues', d.pro.issues, 4)}</div></div>`,
    SHO: () => `<div class="card"><h2>Shop Drawing</h2><div class="tw"><table class="t"><thead><tr><th></th>${d.sho.by.map((r) => `<th class="right">${r.cat}</th>`).join('')}</tr></thead><tbody>
      <tr><td>No. of SD (kế hoạch)</td>${d.sho.by.map((r) => `<td class="right">${edit ? `<input class="inp num" data-sdp="${r.cat}" value="${(N.sd_planned || {})[r.cat] ?? ''}" placeholder="${r.planned}" style="width:70px;text-align:right">` : r.planned}</td>`).join('')}</tr>
      <tr><td>Submitted</td>${d.sho.by.map((r) => `<td class="right">${r.submitted}</td>`).join('')}</tr><tr><td>% Submission</td>${d.sho.by.map((r) => `<td class="right">${pct(r.pct_sub)}</td>`).join('')}</tr>
      <tr><td>% Approval</td>${d.sho.by.map((r) => `<td class="right"><b>${pct(r.pct_app)}</b></td>`).join('')}</tr><tr><td>Rejected (C)</td>${d.sho.by.map((r) => `<td class="right">${r.rejected}</td>`).join('')}</tr>
      <tr><td>Status</td>${d.sho.by.map((r) => `<td class="right small">${r.status}</td>`).join('')}</tr></tbody></table></div></div>
      <div class="grid g2" style="margin-top:14px"><div class="card"><h2>Draftman Requirement</h2>${['need', 'exceed', 'reduction'].map((k) => `<div class="li"><div class="grow">${{ need: 'Draftman in need', exceed: 'Exceed', reduction: 'Reduction' }[k]}</div>${edit ? `<input class="inp num" data-dm="${k}" value="${(N.draftman || {})[k] ?? ''}" style="width:80px;text-align:right">` : (N.draftman || {})[k] ?? '—'}</div>`).join('')}</div>
      <div class="card"><h2>Issues</h2>${ta('sho_issues', d.sho.issues, 5)}</div></div>`,
    PRD: () => `<div class="card"><h2>Factory</h2><div class="tw"><table class="t"><thead><tr><th></th>${d.prd.by.map((r) => `<th class="right">${r.cat}</th>`).join('')}</tr></thead><tbody>
      ${[['% Ordered', 'ordered'], ['% Produced', 'produced'], ['% Delivered', 'delivered']].map(([l, k]) => `<tr><td>${l}</td>${d.prd.by.map((r) => `<td class="right">${pc(r[k])}</td>`).join('')}</tr>`).join('')}
      <tr><td>Status</td>${d.prd.by.map((r) => `<td class="right small">${r.status}</td>`).join('')}</tr></tbody></table></div><p class="small muted">Từ đơn hàng xưởng (FO) và đơn giao theo đợt (BO) — cập nhật ở trang Đơn hàng xưởng.</p></div>
      <div class="card" style="margin-top:14px"><h2>Issues</h2><div class="tw"><table class="t small"><thead><tr><th>Description</th><th>Date of Issues</th><th>Resolution</th><th>Status</th></tr></thead><tbody>${(d.prd.issues || []).map((x) => `<tr><td>${esc(x.descr)}</td><td>${vnDate(x.date)}</td><td>${esc(x.resolution || '')}</td><td>${esc(x.status || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Không có</td></tr>'}</tbody></table></div></div>`,
    HAO: () => `<div class="card"><h2>Hand-over from Owner — mặt bằng nhận từ CĐT / thầu khác<span class="sp"></span>${edit ? '<button class="btn sm pri" id="addh">＋ Khu vực</button>' : ''}</h2><div class="tw"><table class="t"><thead><tr><th>Khu vực</th><th class="right">% Complete</th><th>Masonry work</th><th>MEP first fix</th><th>Façade</th><th>Ngày nhận</th><th></th></tr></thead><tbody>
      ${d.hao.rows.map((r) => `<tr data-h="${r.id}"><td><b>${esc(r.area)}</b></td><td class="right">${pct(r.pct)}</td>${['masonry', 'mep', 'facade'].map((k) => `<td><input type="checkbox" data-hk="${k}" ${r[k] ? 'checked' : ''} ${edit ? '' : 'disabled'}></td>`).join('')}
        <td>${edit ? `<input type="date" class="inp" data-hk="date" value="${r.date || ''}" style="width:140px">` : vnDate(r.date)}</td><td>${edit ? `<button class="btn sm dan" data-hdel="${r.id}">Xoá</button>` : ''}</td></tr>`).join('')}
      <tr><td><b>TOTAL</b></td><td class="right"><b>${d.hao.total == null ? '—' : pct(d.hao.total)}</b></td><td colspan="5"></td></tr></tbody></table></div></div>
      <div class="card" style="margin-top:14px"><h2>Issues</h2>${ta('hao_issues', d.hao.issues, 4, 'VD: Cao độ sàn bê tông bàn giao sai số lớn…')}</div>`,
    HOO: () => `<div class="card" style="padding:0"><div class="tw"><table class="t"><thead><tr><th>Tầng</th>${d.hoo.cats.map((c) => `<th class="right">${c}</th>`).join('')}<th class="right">Plan</th><th class="right">Actual</th><th>Remarks</th></tr></thead><tbody>
      ${d.hoo.rows.map((r) => `<tr><td><b>${esc(r.level)}</b></td>${r.cats.map((x) => `<td class="right">${x == null ? '<span class="muted">—</span>' : pct(x)}</td>`).join('')}<td class="right">${pct(r.plan)}</td><td class="right"><b style="${r.actual < r.plan - 0.02 ? 'color:var(--red)' : ''}">${pct(r.actual)}</b></td>
        <td>${edit ? `<input class="inp" data-hoo="${esc(r.level)}" value="${esc(r.remark)}">` : esc(r.remark)}</td></tr>`).join('')}
      <tr><td><b>TOTAL</b></td>${d.hoo.cats.map(() => '<td></td>').join('')}<td class="right"><b>${pct(d.hoo.total.plan)}</b></td><td class="right"><b>${pct(d.hoo.total.actual)}</b></td><td></td></tr></tbody></table></div></div>`,
  };
  page.innerHTML = `<div class="ph"><div><h1>Project Performance Report</h1><p>Theo form mẫu của Alliance — số liệu tự lấy từ app; ô nhập là phần PM/QS bổ sung cho kỳ báo cáo. ${d.saved ? '<span class="chip g">Đã lưu kỳ này</span>' : '<span class="chip a">Chưa lưu kỳ này</span>'}</p></div><div class="sp"></div>
    <div class="btns"><input type="date" class="inp" id="pdt" value="${date}" style="width:auto">${edit ? '<button class="btn pri" id="psave">💾 Lưu báo cáo</button>' : ''}<a class="btn" href="${App.P(`/perf.xlsx?date=${date}`)}">⤓ Xuất Excel (10 tab)</a></div></div>
  <div class="tabs">${PTABS.map(([k, l]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}" title="${l}">${k} · ${l}</button>`).join('')}</div>
  <div id="pbody">${body[tab]()}</div>`;
  $$('.tabs button').forEach((b) => (b.onclick = () => App.go(`perf?date=${date}&tab=${b.dataset.t}`)));
  $('#pdt').onchange = (e) => App.go(`perf?date=${e.target.value}&tab=${tab}`);
  if (!edit) return;
  // lưu ghi chú kỳ báo cáo
  $('#psave').onclick = () => App.guard(async () => {
    const data = {};
    $$('[data-k]').forEach((el) => (data[el.dataset.k] = el.value));
    if ($$('[data-cost]').length) { data.costs = { ...(N.costs || {}) }; $$('[data-cost]').forEach((el) => (data.costs[el.dataset.cost] = +String(el.value).replace(/[.,\s]/g, '') || 0)); }
    if ($$('[data-dm]').length) { data.draftman = {}; $$('[data-dm]').forEach((el) => (data.draftman[el.dataset.dm] = el.value)); }
    if ($$('[data-sdp]').length) { data.sd_planned = {}; $$('[data-sdp]').forEach((el) => { if (el.value !== '') data.sd_planned[el.dataset.sdp] = +el.value; }); }
    if ($$('[data-hoo]').length) { data.hoo_remarks = { ...(N.hoo_remarks || {}) }; $$('[data-hoo]').forEach((el) => (data.hoo_remarks[el.dataset.hoo] = el.value)); }
    for (const tr of $$('tr[data-crit]')) {
      const v = Object.fromEntries($$('[data-c]', tr).map((el) => [el.dataset.c, el.value]));
      await App.api(`/api/crit/${tr.dataset.crit}`, { method: 'PUT', body: { ...v, pct: (+v.pct || 0) / 100 } });
    }
    for (const tr of $$('tr[data-h]')) {
      const v = {}; $$('[data-hk]', tr).forEach((el) => (v[el.dataset.hk] = el.type === 'checkbox' ? el.checked : el.value));
      await App.api(`/api/handover-in/${tr.dataset.h}`, { method: 'PUT', body: v });
    }
    await App.api(App.P('/perf'), { method: 'PUT', body: { date, data } });
    App.toast('Đã lưu báo cáo kỳ ' + vnDate(date)); App.render();
  });
  if ($('#addh')) $('#addh').onclick = () => App.guard(async () => { const area = prompt('Tên khu vực / loại căn (VD: Tháp Bắc L9, Type SHAS-H)'); if (!area) return; await App.api(App.P('/handover-in'), { method: 'POST', body: { area } }); App.render(); });
  $$('[data-hdel]').forEach((b) => (b.onclick = () => App.guard(async () => { if (!confirm('Xoá khu vực?')) return; await App.api(`/api/handover-in/${b.dataset.hdel}`, { method: 'DELETE' }); App.render(); })));
};

/* ---------- Phát sinh (VO) theo 07 VO SUMMARY ---------- */
const VOST = { N: ['Chưa thông báo phát sinh', ''], P: ['Đã thông báo, chưa nộp VO', 'b'], S: ['Đã nộp VO, đang thương thảo', 'a'], D: ['Không thống nhất giá / KL', 'r'], A: ['Đã được duyệt', 'g'], C: ['Không duyệt / huỷ', ''] };
const VOTY = { V: 'Phát sinh chi phí', PS: 'Thay đổi Provisional Sum', EOT: 'Phát sinh tiến độ', M: 'Chi phí + tiến độ', O: 'Khác' };
App.views.vo = async (page) => {
  const rows = await App.api(App.P('/vos'));
  const can = App.me.party === 'contractor' && (['admin', 'manager'].includes(App.me.role) || ['QS', 'PM'].includes(App.me.position));
  const sum = (f) => rows.filter(f).reduce((a, r) => a + (r.client_approved || r.submitted || r.rough || 0), 0);
  page.innerHTML = `<div class="ph"><div><h1>Phát sinh (VO)</h1><p>Theo mẫu 07 VO SUMMARY — trạng thái N/P/S/D/A/C, loại V/PS/EOT/M/O, giá trị đệ trình (A) và CĐT duyệt (B).</p></div><div class="sp"></div>
    <div class="btns"><a class="btn" href="${App.P('/tracker/vo.xlsx')}">⤓ Xuất 07 VO SUMMARY</a>${can ? '<button class="btn pri" id="nv">＋ Phát sinh</button>' : ''}</div></div>
  <div class="grid g4 kpis" style="margin-bottom:14px">
    <div class="card kpi good"><div class="l">Đã duyệt (A)</div><div class="v">${vnd(rows.filter((r) => r.status === 'A').reduce((a, r) => a + (r.client_approved || 0), 0))}</div><div class="s">${rows.filter((r) => r.status === 'A').length} VO</div></div>
    <div class="card kpi"><div class="l">Đang thương thảo (S)</div><div class="v">${vnd(sum((r) => r.status === 'S'))}</div><div class="s">${rows.filter((r) => r.status === 'S').length} VO</div></div>
    <div class="card kpi ${rows.some((r) => ['N', 'P'].includes(r.status)) ? 'warn' : ''}"><div class="l">Chưa nộp VO (N / P)</div><div class="v">${vnd(sum((r) => ['N', 'P'].includes(r.status)))}</div><div class="s">${rows.filter((r) => ['N', 'P'].includes(r.status)).length} mục — giá trị sơ bộ</div></div>
    <div class="card kpi ${rows.some((r) => r.status === 'D') ? 'warn' : ''}"><div class="l">Không thống nhất (D)</div><div class="v">${rows.filter((r) => r.status === 'D').length}</div><div class="s">${vnd(sum((r) => r.status === 'D'))}</div></div>
  </div>
  <div class="card" style="padding:0"><div class="tw"><table class="t"><thead><tr><th>PMI/EI</th><th>Mô tả</th><th>SI</th><th>Tình trạng</th><th>Loại</th><th class="right">Sơ bộ</th><th>Ngày nộp</th><th class="right">Đệ trình (A)</th><th class="right">TV duyệt</th><th class="right">CĐT duyệt (B)</th><th class="right">C = B − A</th><th>Ghi chú</th></tr></thead><tbody>
  ${rows.map((r) => `<tr class="${can ? 'click' : ''}" data-id="${r.id}"><td class="nowrap">${esc(r.pmi)}</td><td><b>${esc(r.descr)}</b>${r.vo_ref ? `<div class="small muted">${esc(r.vo_ref)} · duyệt ${vnDate(r.approve_date)}</div>` : ''}</td><td class="small">${esc(r.si)}</td>
    <td><span class="chip ${VOST[r.status][1]}" title="${VOST[r.status][0]}">${r.status}</span></td><td class="small" title="${VOTY[r.type]}">${r.type}</td><td class="right num">${r.rough ? vnd(r.rough) : ''}</td><td class="small">${vnDate(r.submit_date)}</td>
    <td class="right num">${r.submitted ? vnd(r.submitted) : ''}</td><td class="right num">${r.qs_approved ? vnd(r.qs_approved) : ''}</td><td class="right num"><b>${r.client_approved ? vnd(r.client_approved) : ''}</b></td>
    <td class="right num" style="${r.client_approved && r.submitted && r.client_approved < r.submitted ? 'color:var(--red)' : ''}">${r.client_approved && r.submitted ? vnd(r.client_approved - r.submitted) : ''}</td><td class="small">${esc(r.note)}</td></tr>`).join('') || '<tr><td colspan="12" class="empty">Chưa có phát sinh</td></tr>'}</tbody></table></div></div>
  <div class="legend" style="margin-top:8px">${Object.entries(VOST).map(([k, v]) => `<span><b>${k}</b> ${v[0]}</span>`).join('')}</div>`;
  if (!can) return;
  const form = (x) => {
    const v = (k) => esc(x?.[k] ?? '');
    const m = App.modal(x ? 'Sửa phát sinh' : 'Thêm phát sinh', `<form id="vf"><div class="row"><div class="field"><label>Chỉ thị CĐT (PMI/EI) số</label><input name="pmi" value="${v('pmi')}"></div><div class="field"><label>Site Memo / SI số</label><input name="si" value="${v('si')}"></div></div>
      <div class="field"><label>Mô tả</label><input name="descr" value="${v('descr')}" required></div>
      <div class="row"><div class="field"><label>Tình trạng</label><select name="status">${Object.entries(VOST).map(([k, s]) => `<option value="${k}" ${(x?.status || 'N') === k ? 'selected' : ''}>${k} — ${s[0]}</option>`).join('')}</select></div>
        <div class="field"><label>Loại phát sinh</label><select name="type">${Object.entries(VOTY).map(([k, s]) => `<option value="${k}" ${(x?.type || 'V') === k ? 'selected' : ''}>${k} — ${s}</option>`).join('')}</select></div>
        <div class="field"><label>Hạng mục</label><select name="category">${['Fit-out', 'Built-in Fur', 'Loose Fur', 'MEP', 'Mixed'].map((c) => `<option ${x?.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div></div>
      <div class="row"><div class="field"><label>Giá trị sơ bộ (nếu chưa trình)</label><input type="number" name="rough" value="${v('rough')}"></div><div class="field"><label>Ngày nộp VO</label><input type="date" name="submit_date" value="${v('submit_date')}"></div><div class="field"><label>Giá trị đệ trình (A)</label><input type="number" name="submitted" value="${v('submitted')}"></div></div>
      <div class="row"><div class="field"><label>Tư vấn duyệt</label><input type="number" name="qs_approved" value="${v('qs_approved')}"></div><div class="field"><label>CĐT duyệt (B)</label><input type="number" name="client_approved" value="${v('client_approved')}"></div><div class="field"><label>Số VO của CĐT</label><input name="vo_ref" value="${v('vo_ref')}"></div><div class="field"><label>Ngày duyệt</label><input type="date" name="approve_date" value="${v('approve_date')}"></div></div>
      <div class="field"><label>Ghi chú</label><input name="note" value="${v('note')}"></div></form>`,
    { wide: true, foot: `${x ? '<button class="btn dan" id="vd">Xoá</button><span style="flex:1"></span>' : ''}<button class="btn" data-close>Huỷ</button><button class="btn pri" id="vs">Lưu</button>` });
    $('#vs', m.el).onclick = () => App.guard(async () => { const f = $('#vf', m.el); if (!f.reportValidity()) return; await App.api(x ? `/api/vos/${x.id}` : App.P('/vos'), { method: x ? 'PUT' : 'POST', body: App.formData(f) }); m.close(); App.render(); });
    if (x) $('#vd', m.el).onclick = () => App.guard(async () => { if (!confirm('Xoá phát sinh?')) return; await App.api(`/api/vos/${x.id}`, { method: 'DELETE' }); m.close(); App.render(); });
  };
  $('#nv').onclick = () => form();
  $$('tr[data-id]').forEach((tr) => (tr.onclick = () => form(rows.find((r) => r.id === +tr.dataset.id))));
};

/* ---------- Khối nhập / xuất tracker Alliance (gắn vào trang Nhập / xuất) ---------- */
function trackerBlock() {
  return `<div class="card" style="margin-bottom:14px"><h2>Đồng bộ bộ tracker Alliance</h2>
    <p class="small" style="margin-top:0">Tải lên nguyên file tracker đang dùng — app tự nhận dạng: <b>04 PROCUREMENT TRACKING</b> (sheet SUPP-SUBCON) · <b>05 PRODUCTION TRACKING</b> (sheet PRODUCTION) · <b>07 VO SUMMARY</b> (sheet Quotation) · <b>08 IPC REGISTER</b> (sheet CASH-IN) · <b>01 MA / 02 SD TRACKING</b> (danh sách trình mẫu / shop drawing). Có thể chọn nhiều file một lần; nhập lại cùng file sẽ cập nhật, không tạo trùng.</p>
    <form id="tkf" class="btns" style="align-items:center"><input type="file" name="files" accept=".xlsx,.xlsm,.xls" multiple required class="inp" style="width:auto;flex:1;min-width:240px"><button class="btn" type="button" id="tkc">Kiểm tra</button><button class="btn pri" type="button" id="tkg" disabled>Nhập vào dự án</button></form>
    <div id="tkr" style="margin-top:10px"></div>
    <h3 style="margin:14px 0 6px">Xuất lại đúng mẫu tracker</h3>
    <div class="btns"><a class="btn sm" href="${App.P('/tracker/procurement.xlsx')}">⤓ 04 Procurement Tracking</a><a class="btn sm" href="${App.P('/tracker/production.xlsx')}">⤓ 05 Production Tracking</a><a class="btn sm" href="${App.P('/tracker/vo.xlsx')}">⤓ 07 VO Summary</a><a class="btn sm" href="${App.P('/tracker/ipc.xlsx')}">⤓ 08 IPC Register</a><a class="btn sm pri" href="${App.P('/perf.xlsx')}">⤓ Project Performance Report</a></div></div>`;
}
const KNAME = { production: '05 Production', procurement: '04 Procurement', ipc: '08 IPC (dòng tiền vào)', vo: '07 VO Summary', ma: '01 MA — trình mẫu', sd: '02 SD — shop drawing' };
function wireTracker() {
  const f = $('#tkf'); if (!f) return;
  const send = (dry) => App.guard(async () => {
    if (!f.reportValidity()) return;
    const fd = new FormData(f); fd.append('dry', dry ? '1' : '0');
    $('#tkc').disabled = $('#tkg').disabled = true;
    try {
      const r = await App.api(App.P('/import-tracker'), { method: 'POST', body: fd });
      const ok = r.files.some((x) => x.sheets?.length);
      $('#tkg').disabled = !dry || !ok;
      $('#tkr').innerHTML = `<div class="tw"><table class="t small"><thead><tr><th>File</th><th>Nhận dạng</th><th class="right">Dòng</th><th class="right">Thêm</th><th class="right">Cập nhật</th><th>Ghi chú</th></tr></thead><tbody>${r.files.map((x) => x.error ? `<tr><td>${esc(x.file)}</td><td colspan="5" style="color:var(--red)">${esc(x.error)}</td></tr>` : x.sheets.map((s2) => `<tr><td>${esc(x.file)}</td><td><b>${KNAME[s2.kind]}</b> <span class="muted">(${esc(s2.sheet)})</span></td><td class="right">${s2.rows}</td><td class="right">${s2.insert}</td><td class="right">${s2.update}</td><td class="muted">${s2.warnings.length ? esc(s2.warnings.slice(0, 3).join('; ')) + ' — ô này bỏ trống' : ''}</td></tr>`).join('')).join('')}</tbody></table></div>
        <p class="small" style="margin:6px 0 0">${r.applied ? '<b style="color:var(--g7)">✅ Đã nhập vào dự án.</b>' : 'Đây là bản kiểm tra — chưa ghi gì. Bấm <b>Nhập vào dự án</b> để ghi.'}</p>`;
      if (r.applied) { App.cache = {}; App.toast('Đã đồng bộ tracker'); }
    } finally { $('#tkc').disabled = false; }
  });
  $('#tkc').onclick = () => send(true);
  $('#tkg').onclick = () => send(false);
  f.files.onchange = () => { $('#tkg').disabled = true; $('#tkr').innerHTML = ''; };
}
