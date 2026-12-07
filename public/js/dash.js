/* Tổng quan & Phân tích dự báo */
function sCurveSVG(c, { h = 260 } = {}) {
  const W = 760, H = h, L = 44, R = 12, T = 14, B = 30;
  const n = c.pv.length;
  const x = (i) => L + (i / Math.max(1, n - 1)) * (W - L - R);
  const y = (v) => T + (1 - v) * (H - T - B);
  const path = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const ti = c.ev.length - 1;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#eef2ef"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#7d8b83">${v * 100}%</text>`).join('');
  const months = [];
  for (let i = 0; i < n; i++) { const d = addDays(c.start, i); if (d.endsWith('-01') || i === 0) months.push(`<text x="${x(i)}" y="${H - 10}" font-size="11" fill="#7d8b83" text-anchor="${i === 0 ? 'start' : 'middle'}">${d.slice(5, 7)}/${d.slice(2, 4)}</text>`); }
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Đường cong S">${ticks}${months.join('')}
    <path d="${path(c.pv)}" fill="none" stroke="#9db7a6" stroke-width="2.5" stroke-dasharray="6 4"/>
    <path d="${path(c.ev)}" fill="none" stroke="#15803d" stroke-width="3"/>
    ${ti >= 0 ? `<line x1="${x(ti)}" x2="${x(ti)}" y1="${T}" y2="${H - B}" stroke="#1d4ed8" stroke-dasharray="3 3"/><circle cx="${x(ti)}" cy="${y(c.ev[ti])}" r="5" fill="#15803d"/>
    <text x="${x(ti) + 6}" y="${y(c.ev[ti]) + 16}" font-size="12" font-weight="700" fill="#15803d">${pct(c.ev[ti], 1)}</text>
    <text x="${x(ti) + 6}" y="${y(c.pv[ti]) - 6}" font-size="12" fill="#4a5a51">KH ${pct(c.pv[ti], 1)}</text>` : ''}
  </svg><div class="legend"><span><i style="background:#15803d"></i>Thực tế (EV)</span><span><i style="background:#9db7a6"></i>Kế hoạch gốc (PV)</span><span><i style="background:#1d4ed8"></i>Hôm nay</span></div>`;
}
function heatColor(p, plan) {
  if (p == null) return '#f4f6f4';
  const v = p - plan;
  if (p >= 0.999) return '#15803d';
  if (v < -0.1) return '#f3b9a1';
  if (v < -0.02) return '#f8dca2';
  return `rgba(34,163,85,${0.18 + p * 0.6})`;
}
function matrixHTML(an) {
  return `<div class="tw"><table class="t"><thead><tr><th>Tầng</th>${an.blocks.map((b) => `<th class="right">${esc(b)}</th>`).join('')}</tr></thead><tbody>
    ${an.matrix.slice().reverse().map((r) => `<tr><td><b>${esc(r.level)}</b></td>${r.cells.map((c) => `<td class="right" style="background:${c ? heatColor(c.pct, c.plan) : '#f4f6f4'};${c && c.pct >= 0.999 ? 'color:#fff' : ''}"><b>${c ? pct(c.pct) : '—'}</b><div class="small" style="opacity:.75">KH ${c ? pct(c.plan) : ''}</div></td>`).join('')}</tr>`).join('')}
  </tbody></table></div><div class="legend" style="margin-top:8px"><span><i style="background:#15803d;height:10px"></i>Xong</span><span><i style="background:rgba(34,163,85,.5);height:10px"></i>Đúng KH</span><span><i style="background:#f8dca2;height:10px"></i>Hơi chậm</span><span><i style="background:#f3b9a1;height:10px"></i>Chậm &gt;10%</span></div>`;
}
function tradeTable(rows) {
  return `<div class="tw"><table class="t"><thead><tr><th>Bộ môn</th><th>Thực tế / KH</th><th class="right">SPI(t)</th><th class="right">Dự báo xong</th><th class="right">Nhân lực TB → cần</th></tr></thead><tbody>
  ${rows.map((t) => `<tr><td><b>${esc(t.trade)}</b><div class="small muted">${t.tasks} hạng mục · ${t.late ? `<span style="color:var(--red)">${t.late} chậm</span>` : 'không chậm'}</div></td>
   <td style="min-width:130px">${progBar(t.ev, t.pv, t.spi < 0.9)}<div class="small muted">${pct(t.ev)} / ${pct(t.pv)}</div></td>
   <td class="right num"><span class="chip ${t.spi >= 0.98 ? 'g' : t.spi >= 0.9 ? 'a' : 'r'}">${t.spi.toFixed(2)}</span></td>
   <td class="right num">${vnDate(t.forecast)}<div class="small ${t.slip > 0 ? '' : 'muted'}" style="${t.slip > 0 ? 'color:var(--red)' : ''}">${t.slip > 0 ? `trễ ${t.slip} ngày` : t.slip < 0 ? `sớm ${-t.slip} ngày` : 'đúng hạn'}</div></td>
   <td class="right num">${t.man_avg} → <b style="${t.man_need > t.man_avg ? 'color:var(--red)' : ''}">${t.man_need}</b></td></tr>`).join('')}
  </tbody></table></div>`;
}

App.views.dash = async (page) => {
  const d = await App.api(App.P('/dashboard'));
  const p = App.project, es = d.es;
  const sub = (k) => d.subs.find((x) => x.kind === k) || { n: 0, over: 0 };
  const subOpen = d.subs.filter((x) => ['shopdrawing', 'sample', 'mockup'].includes(x.kind)).reduce((a, x) => a + x.n, 0);
  const subOver = d.subs.filter((x) => ['shopdrawing', 'sample', 'mockup'].includes(x.kind)).reduce((a, x) => a + (x.over || 0), 0);
  const stage = (n, title, href, main, sub2, warn) => `<a class="card kpi ${warn ? 'warn' : ''}" href="#/${href}" style="position:relative"><div class="l"><span class="chip g" style="margin-right:6px">${n}</span>${title}</div><div class="v">${main}</div><div class="s">${sub2}</div></a>`;
  page.innerHTML = `<div class="ph"><div><h1>${esc(p.name)}</h1><p>${esc(p.package || p.client || '')} · ${esc(p.location || '')} · Hôm nay ${vnDate(todayVN())}</p></div><div class="sp"></div>
    <div class="btns">${App.canManageProjects() ? '<button class="btn" id="dash-share-p" type="button">🔗 Chia sẻ & MK</button><button class="btn" id="dash-edit-p" type="button">✎ Sửa dự án</button>' : ''}${App.me.role !== 'viewer' ? '<a class="btn pri" href="#/report">✍ Báo cáo hôm nay</a><a class="btn" href="#/ai">✦ Nhập số liệu AI</a>' : ''}</div></div>
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr));margin-bottom:14px">
    ${stage(1, 'Hồ sơ kỹ thuật', 'submittals', `${subOpen} <span class="small muted" style="font-weight:500">chờ duyệt</span>`, `${subOver ? `<b style="color:var(--red)">${subOver} quá hạn</b> · ` : ''}${d.subRes?.ok || 0} đã duyệt A/B · RFI mở ${sub('rfi').n}`, subOver)}
    ${stage(2, 'Đặt hàng & sản xuất', 'orders', `${d.fac?.n || 0} <span class="small muted" style="font-weight:500">đơn xưởng</span>`, `${d.fac?.fatfail ? `<b style="color:var(--red)">${d.fac.fatfail} FAT không đạt</b> · ` : ''}${d.mat_late} đơn về trễ`, d.fac?.fatfail || d.mat_late)}
    ${stage(3, 'Thi công hôm nay', 'manpower', `${(d.man?.day || 0) + (d.man?.night || 0)} <span class="small muted" style="font-weight:500">người</span>`, `${d.man?.teams || 0} tổ đội · tăng ca ${d.man?.ot || 0} · ${d.today.n} báo cáo`, false)}
    ${stage(4, 'Chất lượng & nghiệm thu', 'defects', `${d.defects.open || 0} <span class="small muted" style="font-weight:500">lỗi mở</span>`, `${d.defects.catA ? `<b style="color:var(--red)">${d.defects.catA} lỗi loại A</b> · ` : ''}${d.signing} biên bản chờ ký`, d.defects.catA)}
    ${d.qs ? stage(5, 'Sản lượng & thanh toán', 'qs', vnd(d.qs.done), `${pct(d.qs.done / (d.qs.contract || 1), 1)} HĐ · KH ${vnd(d.qs.planned)} · đã thu ${vnd(d.qs.paid)}`, d.qs.done < d.qs.planned * 0.95) : ''}
  </div>
  <div class="grid g4 kpis" style="margin-bottom:14px">
    <div class="card kpi ${es.EV < es.PV - 0.02 ? 'warn' : 'good'}"><div class="l">Tiến độ thực tế</div><div class="v">${pct(es.EV, 1)}</div><div class="s">Kế hoạch gốc ${pct(es.PV, 1)}</div></div>
    <div class="card kpi ${es.spi < 0.95 ? 'warn' : 'good'}"><div class="l">SPI(t) · Earned Schedule</div><div class="v">${es.spi.toFixed(2)}</div><div class="s">ES ${es.ES} / AT ${es.AT} ngày</div></div>
    <div class="card kpi ${es.slip_days > 0 ? 'warn' : 'good'}"><div class="l">Dự báo hoàn thành</div><div class="v" style="font-size:22px">${vnDate(es.forecast)}</div><div class="s">Mốc ${vnDate(d.curve.finish)} · ${es.slip_days > 0 ? `trễ ${es.slip_days} ngày` : 'đúng/sớm hạn'}${es.forecast_risk !== es.forecast ? ` · có dự phòng ${vnDate(es.forecast_risk)}` : ''}</div></div>
    <div class="card kpi"><div class="l">Đường găng CPM</div><div class="v" style="font-size:22px">${vnDate(d.cpm?.finish)}</div><div class="s">${d.cpm ? Object.values(d.cpm.tasks).filter((x) => x.critical).length + ' hạng mục găng' : 'chưa có quan hệ việc'}</div></div>
  </div>
  <div class="grid g64" style="margin-bottom:14px">
    <div class="card"><h2>Đường cong S — kế hoạch so với thực tế</h2>${sCurveSVG(d.curve)}</div>
    <div class="card"><h2>Tiến độ Tầng × Khối</h2>${matrixHTML(d)}</div>
  </div>
  <div class="card" style="margin-bottom:14px"><h2>Dự báo theo bộ môn<span class="sp"></span><a class="btn sm" href="#/analysis">Chi tiết →</a></h2>${tradeTable(d.byTrade)}</div>
  <div class="grid g2">
    <div class="card"><h2>Việc đang chậm nhất</h2>${d.late.length ? `<div class="list">${d.late.map((t) => `<a class="li" href="#/gantt?task=${t.id}"><div class="grow"><div class="t1">${esc(t.name)}</div><div class="small muted">${esc(t.wbs)} · hạn ${vnDate(t.finish)}</div></div><div style="width:120px">${progBar(t.pct, t.plan, true)}<div class="small muted right">${pct(t.pct)} / ${pct(t.plan)}</div></div></a>`).join('')}</div>` : '<div class="empty">Không có việc chậm</div>'}</div>
    <div class="card"><h2>Khó khăn đang chờ xử lý<span class="sp"></span><a class="btn sm" href="#/weekly">Tất cả →</a></h2>${d.constraints.length ? `<div class="list">${d.constraints.map((c) => `<div class="li"><span class="chip ${c.due < todayVN() ? 'r' : 'a'}">${vnDate(c.due)}</span><div class="grow"><div class="t1">${esc(c.title)}</div><div class="small muted">${esc(c.owner || 'Chưa có người xử lý')}${c.task_name ? ' · ' + esc(c.task_name) : ''}</div></div></div>`).join('')}</div>` : '<div class="empty">Không có khó khăn tồn đọng</div>'}</div>
  </div>`;
  if ($('#dash-share-p')) $('#dash-share-p').onclick = () => shareProjectModal(p);
  if ($('#dash-edit-p')) $('#dash-edit-p').onclick = () => projectModal(p);
};

App.views.analysis = async (page) => {
  const [d, ppc] = await Promise.all([App.api(App.P('/analysis')), App.api(App.P('/ppc'))]);
  const es = d.es;
  const crit = d.tasks.filter((t) => d.cpm?.tasks[t.id]?.critical && t.pct < 1);
  page.innerHTML = `<div class="ph"><div><h1>Phân tích & dự báo</h1><p>Earned Schedule (SPI(t)), dự báo theo bộ môn, đường găng, độ tin cậy kế hoạch.</p></div></div>
  <div class="grid g64" style="margin-bottom:14px">
    <div class="card"><h2>Đường cong S toàn dự án</h2>${sCurveSVG(d.curve, { h: 300 })}</div>
    <div class="card"><h2>Earned Schedule</h2>
      <table class="t"><tbody>
        <tr><td>Giá trị đạt được EV</td><td class="right num"><b>${pct(es.EV, 1)}</b></td></tr>
        <tr><td>Kế hoạch đến hôm nay PV</td><td class="right num">${pct(es.PV, 1)}</td></tr>
        <tr><td>Tiến độ đạt được ES</td><td class="right num">${es.ES} ngày</td></tr>
        <tr><td>Thời gian thực tế AT</td><td class="right num">${es.AT} ngày</td></tr>
        <tr><td>SPI(t) = ES / AT</td><td class="right num"><span class="chip ${es.spi >= 0.98 ? 'g' : es.spi >= 0.9 ? 'a' : 'r'}">${es.spi.toFixed(2)}</span></td></tr>
        <tr><td>Thời gian kế hoạch PD</td><td class="right num">${es.PD} ngày</td></tr>
        <tr><td>Dự báo = PD / SPI(t)</td><td class="right num"><b>${vnDate(es.forecast)}</b></td></tr>
        <tr><td>Có dự phòng rủi ro (+10% phần còn lại khi SPI&lt;0.95)</td><td class="right num">${vnDate(es.forecast_risk)}</td></tr>
        <tr><td>Đường găng CPM (theo quan hệ việc)</td><td class="right num">${vnDate(d.cpm?.finish)}</td></tr>
      </tbody></table></div>
  </div>
  <div class="card" style="margin-bottom:14px"><h2>Dự báo theo bộ môn</h2><p class="small muted" style="margin-top:-6px">Nhân lực cần = nhân lực TB 7 ngày × (tốc độ cần để kịp hạn ÷ tốc độ 14 ngày gần nhất).</p>${tradeTable(d.byTrade)}</div>
  <div class="grid g2" style="margin-bottom:14px">
    <div class="card"><h2>Tiến độ Tầng × Khối</h2>${matrixHTML(d)}</div>
    <div class="card"><h2>PPC — độ tin cậy kế hoạch 8 tuần</h2>${ppcChart(ppc)}</div>
  </div>
  <div class="card"><h2>Việc trên đường găng chưa xong (${crit.length})</h2>${crit.length ? `<div class="tw"><table class="t"><thead><tr><th>WBS</th><th>Hạng mục</th><th>Bắt đầu sớm</th><th>Kết thúc sớm</th><th>Tiến độ</th></tr></thead><tbody>${crit.map((t) => `<tr><td class="nowrap">${esc(t.wbs)}</td><td>${esc(t.name)}</td><td>${vnDate(d.cpm.tasks[t.id].es)}</td><td>${vnDate(d.cpm.tasks[t.id].ef)}</td><td style="min-width:110px">${progBar(t.pct, t.plan_pct, t.state === 'late')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Chưa khai báo quan hệ việc trước hoặc đường găng đã xong.</div>'}</div>`;
};

function ppcChart(ppc) {
  const w = ppc.weeks;
  const bars = w.map((x, i) => {
    const v = x.ppc ?? 0, hh = v * 150;
    return `<g><rect x="${20 + i * 56}" y="${170 - hh}" width="40" height="${hh}" rx="4" fill="${v >= 0.8 ? '#15803d' : v >= 0.6 ? '#d39b2a' : '#c2410c'}"/><text x="${40 + i * 56}" y="${165 - hh}" text-anchor="middle" font-size="12" font-weight="700">${x.ppc == null ? '—' : Math.round(v * 100) + '%'}</text><text x="${40 + i * 56}" y="188" text-anchor="middle" font-size="10" fill="#7d8b83">${x.week.slice(8, 10)}/${x.week.slice(5, 7)}</text></g>`;
  }).join('');
  const reasons = Object.entries(ppc.reasons).sort((a, b) => b[1] - a[1]);
  return `<svg viewBox="0 0 470 196" width="100%"><line x1="14" x2="466" y1="${170 - 0.8 * 150}" y2="${170 - 0.8 * 150}" stroke="#15803d" stroke-dasharray="4 4"/><text x="466" y="${166 - 0.8 * 150}" font-size="10" text-anchor="end" fill="#15803d">mục tiêu 80%</text>${bars}</svg>
  <h3 style="margin:10px 0 6px">Lý do không đạt cam kết</h3>${reasons.length ? reasons.map(([r, n]) => `<div class="li" style="padding:5px 0"><div class="grow">${esc(r)}</div><b>${n}</b></div>`).join('') : '<div class="muted small">Chưa có</div>'}`;
}
