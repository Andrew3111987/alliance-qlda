/* Cầu nối Kế hoạch CPM Pro (:3456) ↔ Thực tế Quản lý Dự án Alliance — Đối chiếu Kế hoạch vs Thực tế */
App.views.cpm = async (page, qs) => {
  const canLink = App.canManageProjects();
  const data = await App.api(App.P('/cpm/reconcile'));
  const tab = qs.get('tab') || 'schedule';

  const ST_CHIP = {
    done: ['Hoàn thành', 'g'],
    ahead: ['Vượt KH', 'g'],
    ok: ['Đúng KH', 'g'],
    watch: ['Hơi chậm', 'a'],
    late: ['Chậm / Trễ', 'r'],
    plan_only: ['Chưa có ở Thực tế', 'a'],
    actual_only: ['Phát sinh Thực tế', 'b'],
  };
  const chipOf = (s) => `<span class="chip ${ST_CHIP[s]?.[1] || ''}">${ST_CHIP[s]?.[0] || s}</span>`;
  const deltaFmt = (v) => {
    const p = v * 100;
    const cls = p < -5 ? 'color:var(--red);font-weight:700' : p < 0 ? 'color:#a35a07;font-weight:600' : 'color:var(--g7);font-weight:600';
    return `<span style="${cls}">${p >= 0 ? '+' : ''}${fmt(p, 1)}%</span>`;
  };
  const moneyDelta = (v) => {
    const cls = v < 0 ? 'color:var(--red);font-weight:700' : 'color:var(--g7);font-weight:700';
    return `<span style="${cls}">${v >= 0 ? '+' : '−'}${vnd(Math.abs(v))}</span>`;
  };

  async function openLinkModal(currentUrl, currentCpmId) {
    const defUrl = currentUrl || '/cpm';
    const m = App.modal('🔗 Liên kết Tiến độ CPM Pro', `
      <div class="card" style="margin-bottom:10px;background:#f8faf9">
        <h3 style="margin:0 0 8px">1 · Chọn dự án từ Tiến độ CPM (<code>/cpm</code>)</h3>
        <div style="display:flex;gap:8px;margin-bottom:8px">
          <input class="inp" id="cpm-url" value="${esc(defUrl)}" placeholder="/cpm" style="flex:1">
          <button class="btn" id="cpm-scan" type="button">↻ Quét</button>
        </div>
        <div id="cpm-remote-box"><div class="small muted">Đang tải…</div></div>
      </div>
      <div class="card" style="margin-bottom:10px">
        <h3 style="margin:0 0 8px">2 · Hoặc tải file JSON từ CPM Pro</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <input type="file" id="cpm-file" accept=".json,application/json" style="flex:1">
          <select class="inp" id="cpm-file-proj" style="width:auto;display:none"></select>
        </div>
      </div>
      <div class="card" style="background:#f0fdf4;border-color:#bbf7d0">
        <h3 style="margin:0 0 6px">Đồng bộ vào dự án Thực tế</h3>
        <div class="row" style="gap:6px">
          <label class="small" style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" id="sy-tasks" checked> Hạng mục WBS</label>
          <label class="small" style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" id="sy-proc" checked> Mua hàng &amp; Xưởng</label>
          <label class="small" style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" id="sy-sub" checked> Shop &amp; Mẫu</label>
          <label class="small" style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" id="sy-meta" checked> Ngày &amp; Giá trị HĐ</label>
        </div>
      </div>
    `, {
      wide: true,
      foot: `${App.can('admin') && !App.me.is_project_guest ? '<button class="btn" id="cpm-admin-open" type="button" title="Chỉ Quản trị tổng: mở toàn bộ danh sách dự án trên CPM Pro">👑 Mở CPM (Quản trị tổng)</button><span style="flex:1"></span>' : ''}<button class="btn" data-close type="button">Đóng</button><button class="btn pri" id="cpm-do-link" type="button">🔗 Liên kết &amp; Kéo kế hoạch</button>`,
    });

    if ($('#cpm-admin-open', m.el)) {
      $('#cpm-admin-open', m.el).onclick = () => App.guard(async () => {
        const url = $('#cpm-url', m.el).value.trim() || '/cpm';
        const r = await App.api('/api/cpm/admin-url?url=' + encodeURIComponent(url));
        window.open(r.url, '_blank', 'noopener');
      });
    }

    let selectedRemoteId = currentCpmId || '';
    const scanRemote = async () => {
      const box = $('#cpm-remote-box', m.el);
      const url = $('#cpm-url', m.el).value.trim() || '/cpm';
      box.innerHTML = '<div class="small muted">Đang quét danh sách dự án…</div>';
      try {
        const res = await App.api('/api/cpm/remote-projects?url=' + encodeURIComponent(url));
        if (!res.projects?.length) {
          box.innerHTML = `<div class="small" style="color:#a35a07">${esc(res.error || 'Chưa có dự án nào trong CPM Pro Cloud — bấm "👑 Mở CPM (Quản trị tổng)" để tạo mới hoặc chọn Cách 2 tải file JSON lên.')}</div>`;
          return;
        }
        if (!selectedRemoteId || !res.projects.some((x) => x.id === selectedRemoteId)) selectedRemoteId = res.projects[0].id;
        box.innerHTML = `<div class="small muted" style="margin-bottom:6px">${res.source === 'builtin' ? '🟢 <b>Tiến độ CPM Pro tích hợp trên cùng máy chủ (Cloud / Local)</b>' : (res.source === 'http' ? `🟢 Đã kết nối trực tiếp <b>${esc(res.url)}</b>` : `🟡 ${esc(res.note || 'Đọc trực tiếp từ cpm.db')}`)}</div>
          <select class="inp" id="cpm-sel-proj" style="width:100%">
            ${res.projects.map((p) => {
              const other = p.linked_alliance_id && p.linked_alliance_id !== App.pid;
              const tag = other ? ` [🔒 Đã gắn ${p.linked_alliance_code}]` : (p.linked_alliance_id === App.pid ? ' [✓ Đang gắn dự án này]' : '');
              return `<option value="${esc(p.id)}" ${p.id === selectedRemoteId ? 'selected' : ''}>${p.code ? `[${esc(p.code)}] ` : ''}${esc(p.name)} · ${p.taskCount} việc${p.contractValue ? ' · ' + vnd(p.contractValue) : ''}${esc(tag)}</option>`;
            }).join('')}
          </select>`;
        $('#cpm-sel-proj', m.el).onchange = (e) => { selectedRemoteId = e.target.value; };
      } catch (e) {
        box.innerHTML = `<div class="small" style="color:var(--red)">${esc(e.message)}</div>`;
      }
    };
    $('#cpm-scan', m.el).onclick = scanRemote;
    scanRemote();

    // Khi chọn file JSON backup
    $('#cpm-file', m.el).onchange = async (e) => {
      const f = e.target.files?.[0];
      const sel = $('#cpm-file-proj', m.el);
      if (!f) { sel.style.display = 'none'; return; }
      try {
        const fd = new FormData();
        fd.append('file', f);
        fd.append('listOnly', '1');
        const r = await App.api(App.P('/cpm/upload-backup'), { method: 'POST', body: fd });
        sel.innerHTML = (r.projects || []).map((p) => `<option value="${esc(p.id)}">${p.code ? `[${esc(p.code)}] ` : ''}${esc(p.name)} (${p.taskCount} việc)</option>`).join('');
        sel.style.display = '';
      } catch (err) {
        App.toast(err.message, true);
        sel.style.display = 'none';
      }
    };

    $('#cpm-do-link', m.el).onclick = () => App.guard(async () => {
      const f = $('#cpm-file', m.el).files?.[0];
      const syncTasks = $('#sy-tasks', m.el).checked;
      const syncProcurement = $('#sy-proc', m.el).checked;
      const syncSubmittals = $('#sy-sub', m.el).checked;
      const syncMeta = $('#sy-meta', m.el).checked;
      const cpmUrl = $('#cpm-url', m.el).value.trim() || '/cpm';

      if (f) {
        const fd = new FormData();
        fd.append('file', f);
        fd.append('cpmUrl', cpmUrl);
        fd.append('cpmProjectId', $('#cpm-file-proj', m.el).value || '');
        fd.append('syncTasks', syncTasks ? '1' : '0');
        fd.append('syncProcurement', syncProcurement ? '1' : '0');
        fd.append('syncSubmittals', syncSubmittals ? '1' : '0');
        fd.append('syncMeta', syncMeta ? '1' : '0');
        await App.api(App.P('/cpm/upload-backup'), { method: 'POST', body: fd });
      } else {
        const pidSel = $('#cpm-sel-proj', m.el)?.value || selectedRemoteId;
        if (!pidSel) throw new Error('Vui lòng chọn dự án từ CPM Pro hoặc chọn file sao lưu JSON');
        await App.api(App.P('/cpm/link-pull'), {
          method: 'POST',
          body: { cpmUrl, cpmProjectId: pidSel, syncTasks, syncProcurement, syncSubmittals, syncMeta },
        });
      }
      App.cache = {};
      await App.loadProjects();
      m.close();
      App.toast('Đã liên kết Kế hoạch CPM Pro & đối chiếu số liệu thành công!');
      App.render();
    });
  }

  function openPushModal() {
    const m = App.modal('📤 Đẩy Thực tế → CPM Pro', `
      <div class="small muted" style="margin-bottom:10px">Cập nhật <b>% hoàn thành</b>, <b>giao hàng/FAT</b> và <b>kết quả duyệt A/B/C</b> của dự án <b>${esc(App.project?.code)}</b> sang CPM Pro.</div>
      <label style="display:flex;gap:8px;align-items:flex-start;padding:10px 12px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;cursor:pointer">
        <input type="checkbox" id="push-auto" checked style="margin-top:3px">
        <span><b>Tự động điều chỉnh kế hoạch theo thực tế</b><br><span class="small muted">Tính lại đường găng &amp; dời tương ứng hạn Mua hàng, Shop/Mẫu, Thu tiền cho việc bị trượt.</span></span>
      </label>
    `, {
      foot: '<button class="btn" data-close type="button">Huỷ</button><button class="btn pri" id="do-push" type="button">📤 Đẩy thực tế &amp; Điều chỉnh kế hoạch</button>',
    });
    $('#do-push', m.el).onclick = () => App.guard(async () => {
      const autoAdjust = $('#push-auto', m.el).checked;
      const r = await App.api(App.P('/cpm/push-actuals'), { method: 'POST', body: { autoAdjust } });
      m.close();
      App.toast(`Đã đẩy thực tế sang CPM Pro: cập nhật ${r.updatedTasks} công tác, điều chỉnh ${r.shiftedTasks} việc trượt, ${r.adjustedProcurement} đơn mua hàng, ${r.adjustedSubmittals} shop/mẫu, ${r.adjustedBilling} mốc thu tiền!`);
      App.render();
    });
  }

  // ===== CHƯA LIÊN KẾT =====
  if (!data.linked) {
    page.innerHTML = `<div class="ph">
      <div><h1>⚖️ Kế hoạch CPM ↔ Thực tế</h1></div>
      <div class="sp"></div>
      <div class="btns">
        ${canLink ? '<button class="btn pri" id="cpm-connect-btn" type="button">🔗 Liên kết CPM Pro</button>' : ''}
      </div>
    </div>
    <div class="card" style="max-width:620px">
      <h2 style="margin-top:0">Dự án ${esc(App.project?.code || '')} chưa gắn kế hoạch CPM</h2>
      <p class="small muted" style="margin:0 0 14px">Gắn kế hoạch từ CPM Pro để đối chiếu 4 mảng: Tiến độ · Mua hàng · Shop/Mẫu · Ngân sách.</p>
      ${canLink ? '<button class="btn pri" id="cpm-connect-btn2" type="button">🔗 Chọn kế hoạch CPM Pro</button>' : '<p class="small muted">Liên hệ Quản trị tổng để gắn kế hoạch.</p>'}
    </div>`;
    if ($('#cpm-connect-btn')) $('#cpm-connect-btn').onclick = () => openLinkModal();
    if ($('#cpm-connect-btn2')) $('#cpm-connect-btn2').onclick = () => openLinkModal();
    return;
  }

  // ===== ĐÃ LIÊN KẾT — HIỂN THỊ BẢNG ĐỐI CHIẾU KẾ HOẠCH vs THỰC TẾ =====
  const S = data.summary;
  const sc = S.schedule, pr = S.procurement, sb = S.submittals, fn = S.finance;
  const cpmUrl = data.link.cpm_url || '/cpm';

  page.innerHTML = `<div class="ph">
    <div>
      <h1>⚖️ Kế hoạch CPM ↔ Thực tế</h1>
      <p>Nguồn: <b>${data.link.cpm_project_code ? esc(data.link.cpm_project_code) + ' — ' : ''}${esc(data.link.cpm_project_name || data.link.cpm_project_id)}</b>${data.link.last_pull ? ` · ${vnDT(data.link.last_pull)}` : ''}</p>
    </div>
    <div class="sp"></div>
    <div class="btns">
      ${canLink ? '<button class="btn pri" id="btn-push" type="button">📤 Đẩy TT → CPM</button>' : ''}
      ${canLink ? '<button class="btn" id="btn-pull" type="button">🔄 Kéo KH</button>' : ''}
      ${canLink ? '<button class="btn" id="btn-link" type="button">⚙ Đổi liên kết</button>' : ''}
      <button class="btn" id="btn-open-cpm" type="button">🔒 Mở CPM</button>
    </div>
  </div>

  <div class="grid g4 kpis" style="margin-bottom:12px">
    <div class="card kpi ${sc.variance_pct < -0.05 ? 'warn' : 'good'}">
      <div class="l">Tiến độ (TT / KH)</div>
      <div class="v">${pct(sc.actual_pct, 1)} <span class="small muted">/ ${pct(sc.plan_pct, 1)}</span></div>
      <div class="s">Lệch ${deltaFmt(sc.variance_pct)} · SPI <b>${fmt(sc.spi, 2)}</b> · ${sc.behind} chậm</div>
    </div>
    <div class="card kpi ${pr.late > 0 ? 'warn' : 'good'}">
      <div class="l">Mua hàng &amp; Xưởng</div>
      <div class="v">${pr.actual_count} <span class="small muted">/ ${pr.plan_count} đơn</span></div>
      <div class="s">${pr.late ? `<b style="color:var(--red)">${pr.late} trễ hạn</b>` : 'Đúng hạn'} · GT ${vnd(pr.plan_value)}</div>
    </div>
    <div class="card kpi ${sb.overdue + sb.rejected_c > 0 ? 'warn' : 'good'}">
      <div class="l">Shop &amp; Mẫu</div>
      <div class="v">${sb.approved_ab} <span class="small muted">/ ${Math.max(sb.plan_count, sb.actual_count)} A/B</span></div>
      <div class="s">${sb.rejected_c ? `${sb.rejected_c} trình lại C · ` : ''}${sb.overdue ? `<b style="color:var(--red)">${sb.overdue} quá hạn</b>` : 'Đúng hạn'}</div>
    </div>
    <div class="card kpi ${fn.ev_variance < 0 || fn.billing_variance < 0 ? 'warn' : 'good'}">
      <div class="l">Sản lượng &amp; Thu tiền</div>
      <div class="v">${vnd(fn.actual_ev_done)} <span class="small muted">/ ${vnd(fn.plan_pv_today)}</span></div>
      <div class="s">Lệch ${moneyDelta(fn.ev_variance)} · Thu ${vnd(fn.actual_paid)}</div>
    </div>
  </div>

  <div class="tabs">
    <button data-t="schedule" class="${tab === 'schedule' ? 'on' : ''}">📊 Tiến độ (${data.schedule.length})</button>
    <button data-t="procurement" class="${tab === 'procurement' ? 'on' : ''}">📦 Mua hàng (${data.procurement.length})</button>
    <button data-t="submittals" class="${tab === 'submittals' ? 'on' : ''}">✎ Shop &amp; Mẫu (${data.submittals.length})</button>
    <button data-t="finance" class="${tab === 'finance' ? 'on' : ''}">₫ Ngân sách</button>
    <button data-t="embed" class="${tab === 'embed' ? 'on' : ''}">📐 Giao diện CPM</button>
  </div>
  <div id="cpm-tab-body"></div>`;

  $$('.tabs button', page).forEach((b) => (b.onclick = () => App.go('cpm?tab=' + b.dataset.t)));
  if ($('#btn-open-cpm', page)) {
    $('#btn-open-cpm', page).onclick = () => App.guard(async () => {
      const r = await App.api(App.P('/cpm/open-url'));
      window.open(r.url, '_blank', 'noopener');
    });
  }
  if ($('#btn-link', page)) $('#btn-link', page).onclick = () => openLinkModal(cpmUrl, data.link.cpm_project_id);
  if ($('#btn-push', page)) $('#btn-push', page).onclick = () => openPushModal();
  if ($('#btn-pull', page)) {
    $('#btn-pull', page).onclick = () => App.guard(async () => {
      const r = await App.api(App.P('/cpm/link-pull'), { method: 'POST', body: { cpmUrl, cpmProjectId: data.link.cpm_project_id } });
      App.toast(`Đã kéo kế hoạch mới nhất từ CPM Pro (${r.source === 'http' ? 'trực tuyến :3456' : 'cpm.db'})!`);
      App.render();
    });
  }

  const body = $('#cpm-tab-body', page);

  // ===== TAB 1: TIẾN ĐỘ =====
  if (tab === 'schedule') {
    let flt = 'all', qStr = '';
    const renderSched = () => {
      const rows = data.schedule.filter((r) => {
        if (flt === 'late' && !['late', 'watch'].includes(r.state)) return false;
        if (flt === 'crit' && !r.crit) return false;
        if (flt === 'plan_only' && r.state !== 'plan_only') return false;
        if (flt === 'actual_only' && r.state !== 'actual_only') return false;
        if (qStr && !`${r.wbs} ${r.name} ${r.group}`.toLowerCase().includes(qStr)) return false;
        return true;
      });
      const shown = rows.slice(0, 250);
      $('#sc-wrap', body).innerHTML = `<div class="tw" style="max-height:65vh"><table class="t small">
        <thead><tr><th>WBS</th><th>Hạng mục công việc</th><th>Kế hoạch CPM</th><th class="right">% KH hôm nay</th><th class="right">% Thực tế</th><th class="right">Chênh lệch</th><th>Dự báo xong</th><th>Trạng thái</th></tr></thead>
        <tbody>${shown.map((r) => `<tr>
          <td class="nowrap"><code>${esc(r.wbs)}</code>${r.crit ? ' <span class="chip r" style="font-size:10px">Găng</span>' : ''}</td>
          <td><b>${esc(r.name)}</b><div class="small muted">${esc(r.group || '')}${r.bac ? ' · ' + vnd(r.bac) : ''}</div></td>
          <td class="nowrap">${vnDate(r.plan_start)} → ${vnDate(r.plan_finish)}<div class="small muted">${r.dur} ngày</div></td>
          <td class="right num">${pct(r.plan_pct, 0)}</td>
          <td class="right num" style="min-width:110px"><b>${pct(r.actual_pct, 0)}</b>${progBar(r.actual_pct, r.plan_pct, r.state === 'late')}</td>
          <td class="right num">${deltaFmt(r.variance)}</td>
          <td class="nowrap">${vnDate(r.forecast_finish)}${r.slip_days > 0 ? `<div style="color:var(--red);font-weight:600">trễ ${r.slip_days} ngày</div>` : ''}</td>
          <td class="nowrap">${chipOf(r.state)}</td>
        </tr>`).join('') || '<tr><td colspan="8" class="empty">Không có hạng mục khớp bộ lọc</td></tr>'}</tbody>
      </table></div>${rows.length > 250 ? `<div class="small muted" style="padding:8px 12px">Đang hiển thị 250 / ${rows.length} hạng mục — nhập từ khoá để lọc nhanh.</div>` : ''}`;
    };
    body.innerHTML = `<div class="card" style="padding:12px">
      <div class="btns" style="margin-bottom:10px;flex-wrap:wrap">
        <button class="btn sm pri" data-f="all">Tất cả (${data.schedule.length})</button>
        <button class="btn sm" data-f="late">⚠ Chậm (${sc.behind})</button>
        <button class="btn sm" data-f="crit">🔴 Đường găng CPM</button>
        <button class="btn sm" data-f="plan_only">Chưa có ở Thực tế (${sc.plan_only})</button>
        <button class="btn sm" data-f="actual_only">Chỉ có ở Thực tế (${sc.actual_only})</button>
        <div class="sp"></div>
        <input class="inp" id="sc-q" placeholder="Tìm WBS, tên công việc…" style="max-width:240px;padding:6px 10px">
      </div>
      <div id="sc-wrap"></div>
    </div>`;
    $$('[data-f]', body).forEach((b) => (b.onclick = () => {
      flt = b.dataset.f;
      $$('[data-f]', body).forEach((x) => x.classList.toggle('pri', x === b));
      renderSched();
    }));
    $('#sc-q', body).oninput = (e) => { qStr = e.target.value.trim().toLowerCase(); renderSched(); };
    renderSched();
  }

  // ===== TAB 2: MUA HÀNG & SẢN XUẤT =====
  else if (tab === 'procurement') {
    const KIND_P = { pr: 'PR · Yêu cầu', po: 'PO · Mua hàng', wo: 'WO · Xưởng SX' };
    body.innerHTML = `<div class="card" style="padding:0"><div class="tw"><table class="t small">
      <thead><tr><th>Mã / Loại</th><th>Vật tư / Hạng mục</th><th>Ngày cần (CPM)</th><th class="right">Kế hoạch CPM</th><th class="right">Thực tế Alliance (Đặt / SX / Giao)</th><th class="right">Đáp ứng</th><th>Trạng thái</th></tr></thead>
      <tbody>${data.procurement.map((r) => `<tr>
        <td class="nowrap"><b>${esc(r.code || '—')}</b><div class="small muted">${KIND_P[r.kind] || r.kind}</div></td>
        <td><b>${esc(r.name)}</b><div class="small muted">${esc([r.area, r.vendor].filter(Boolean).join(' · '))}</div></td>
        <td class="nowrap">${vnDate(r.plan_need_date)}${r.plan_eta_date ? `<div class="small muted">ETA ${vnDate(r.plan_eta_date)}</div>` : ''}</td>
        <td class="right num">${fmt(r.plan_qty, 1)} ${esc(r.unit)}<div class="small muted">${r.plan_value ? vnd(r.plan_value) : ''}</div></td>
        <td class="right num">${fmt(r.actual_ordered, 1)} / ${fmt(r.actual_produced, 1)} / <b>${fmt(r.actual_delivered, 1)}</b> ${esc(r.unit)}${r.actual_fat ? `<div class="small muted">FAT: ${r.actual_fat === 'pass' ? 'Đạt' : 'Chưa đạt'}</div>` : ''}</td>
        <td class="right num" style="min-width:100px">${pct(r.deliv_pct)}${progBar(r.deliv_pct, null, r.state === 'late')}</td>
        <td class="nowrap">${chipOf(r.state)}</td>
      </tr>`).join('') || '<tr><td colspan="7" class="empty">Chưa có dữ liệu mua hàng / sản xuất</td></tr>'}</tbody>
    </table></div></div>`;
  }

  // ===== TAB 3: SHOP DRAWING & MẪU =====
  else if (tab === 'submittals') {
    body.innerHTML = `<div class="card" style="padding:0"><div class="tw"><table class="t small">
      <thead><tr><th>Mã</th><th>Tên bản vẽ / Mẫu vật liệu</th><th>Kế hoạch CPM (Nộp → Duyệt → Cần)</th><th>Thực tế Alliance</th><th class="right">Độ lệch</th><th>Trạng thái</th></tr></thead>
      <tbody>${data.submittals.map((r) => `<tr>
        <td class="nowrap"><b>${esc(r.code || '—')}</b><div class="small muted">${r.kind === 'sample' ? 'Mẫu VL' : 'Shop drawing'}</div></td>
        <td><b>${esc(r.title)}</b><div class="small muted">${esc([r.discipline, r.area].filter(Boolean).join(' · '))}</div></td>
        <td class="nowrap">${vnDate(r.plan_submit)} → <b>${vnDate(r.plan_approve)}</b>${r.plan_need ? `<div class="small muted">Cần trước ${vnDate(r.plan_need)}</div>` : ''}</td>
        <td class="nowrap">${r.actual_result ? `<span class="chip ${r.actual_result === 'A' || r.actual_result === 'B' ? 'g' : 'r'}">Duyệt ${esc(r.actual_result)}</span>` : `<span class="chip a">${esc(r.actual_status)}</span>`}${r.actual_approve ? `<div class="small muted">${vnDate(r.actual_approve)}</div>` : ''}</td>
        <td class="right num">${r.delay_days > 0 ? `<span style="color:var(--red);font-weight:700">trễ ${r.delay_days} ngày</span>` : r.delay_days < 0 ? `<span style="color:var(--g7)">sớm ${-r.delay_days} ngày</span>` : '—'}</td>
        <td class="nowrap">${chipOf(r.state)}</td>
      </tr>`).join('') || '<tr><td colspan="6" class="empty">Chưa có hồ sơ Shop drawing / Mẫu</td></tr>'}</tbody>
    </table></div></div>`;
  }

  // ===== TAB 4: NGÂN SÁCH, CHI PHÍ & DÒNG TIỀN =====
  else if (tab === 'finance') {
    body.innerHTML = `<div class="card" style="margin-bottom:14px">
      <h2 style="margin-top:0">Bảng tổng hợp đối chiếu Ngân sách · Sản lượng · Dòng tiền</h2>
      <div class="tw"><table class="t">
        <thead><tr><th>Chỉ tiêu tài chính</th><th class="right">Kế hoạch (CPM Pro)</th><th class="right">Thực tế (Alliance)</th><th class="right">Chênh lệch (TT − KH)</th></tr></thead>
        <tbody>
          <tr><td><b>Giá trị Hợp đồng</b></td><td class="right num">${vnd(fn.plan_contract)}</td><td class="right num">${vnd(fn.actual_contract)}</td><td class="right num">${moneyDelta(fn.actual_contract - fn.plan_contract)}</td></tr>
          <tr><td><b>Sản lượng lũy kế đến hôm nay (PV vs EV)</b></td><td class="right num">${vnd(fn.plan_pv_today)}</td><td class="right num"><b>${vnd(fn.actual_ev_done)}</b></td><td class="right num">${moneyDelta(fn.ev_variance)}</td></tr>
          <tr><td><b>Kế hoạch Thu tiền đến hôm nay vs Thực tế Đã thu</b></td><td class="right num">${vnd(fn.plan_billing_due_today)} <span class="small muted">(tổng ${vnd(fn.plan_billing_total)})</span></td><td class="right num"><b>${vnd(fn.actual_paid)}</b> <span class="small muted">(đề nghị ${vnd(fn.actual_claimed)})</span></td><td class="right num">${moneyDelta(fn.billing_variance)}</td></tr>
          <tr><td><b>Ngân sách chi phí &amp; Cam kết mua hàng (PO)</b></td><td class="right num">NS ${vnd(fn.plan_budget_cost)} · PO ${vnd(fn.plan_po_committed)}</td><td class="right num">Chi sổ ${vnd(fn.plan_cost_entries)} (đã chi ${vnd(fn.plan_cost_paid)})</td><td class="right num muted">—</td></tr>
          <tr><td><b>Phát sinh (VO) đã duyệt</b></td><td class="right num">${vnd(fn.plan_vo_approved)} <span class="small muted">(trình ${vnd(fn.plan_vo_submitted)})</span></td><td class="right num"><b>${vnd(fn.actual_vo_approved)}</b> <span class="small muted">(trình ${vnd(fn.actual_vo_submitted)})</span></td><td class="right num">${moneyDelta(fn.actual_vo_approved - fn.plan_vo_approved)}</td></tr>
        </tbody>
      </table></div>
    </div>
    <div class="grid g2">
      <div class="card" style="padding:0">
        <h2 style="padding:14px 16px 6px;margin:0">Kế hoạch thu tiền theo đợt (CPM Pro · ${data.billingPlan.length})</h2>
        <div class="tw" style="max-height:420px"><table class="t small">
          <thead><tr><th>Đợt / Mốc</th><th>Ngày KH</th><th class="right">Giá trị KH</th><th>Trạng thái</th></tr></thead>
          <tbody>${data.billingPlan.map((b) => `<tr><td><b>${esc(b.code || b.title)}</b><div class="small muted">${esc(b.title)}</div></td><td class="nowrap">${vnDate(b.plan_date)}</td><td class="right num">${vnd(b.amount_gross || b.amount_net)}</td><td><span class="chip ${b.status === 'paid' ? 'g' : b.plan_date && b.plan_date < todayVN() ? 'r' : ''}">${esc(b.status)}</span></td></tr>`).join('') || '<tr><td colspan="4" class="empty">Chưa có kế hoạch thu tiền trên CPM</td></tr>'}</tbody>
        </table></div>
      </div>
      <div class="card" style="padding:0">
        <h2 style="padding:14px 16px 6px;margin:0">Thực tế Thanh toán IPC (Alliance · ${data.paymentsActual.length})</h2>
        <div class="tw" style="max-height:420px"><table class="t small">
          <thead><tr><th>Đợt IPC</th><th>Kỳ đến</th><th class="right">Đề nghị / Duyệt</th><th class="right">Đã thu</th></tr></thead>
          <tbody>${data.paymentsActual.map((p) => `<tr><td><b>IPC ${p.no}</b></td><td class="nowrap">${vnDate(p.period_to)}</td><td class="right num">${vnd(p.claimed)}<div class="small muted">Duyệt: ${p.approved != null ? vnd(p.approved) : '—'}</div></td><td class="right num"><b>${vnd(p.paid || 0)}</b></td></tr>`).join('') || '<tr><td colspan="4" class="empty">Chưa có hồ sơ thanh toán thực tế</td></tr>'}</tbody>
        </table></div>
      </div>
    </div>`;
  }

  // ===== TAB 5: NHÚNG TRỰC TIẾP GIAO DIỆN CPM PRO (KHOÁ RIÊNG 1 DỰ ÁN) =====
  else if (tab === 'embed') {
    body.innerHTML = `<div class="card" style="padding:14px"><div class="small muted">🔒 Đang cấp phiên CPM riêng cho dự án <b>${esc(App.project?.code || '')}</b>…</div></div>`;
    try {
      const r = await App.api(App.P('/cpm/open-url'));
      body.innerHTML = `<div class="card" style="padding:8px">
        <div class="btns" style="margin-bottom:8px;align-items:center">
          <span class="chip g">🔒 ${esc(r.cpm_project_code || App.project?.code || '')}${r.readonly ? ' · Chỉ xem' : ''}</span>
          <div class="sp"></div>
          <a class="btn sm" href="${esc(r.url)}" target="_blank" rel="noopener">↗ Toàn màn hình</a>
        </div>
        <iframe src="${esc(r.url)}" style="width:100%;height:80vh;border:1px solid var(--line);border-radius:10px;background:#fff" title="Tiến độ CPM Pro"></iframe>
      </div>`;
    } catch (e) {
      body.innerHTML = `<div class="card empty" style="color:var(--red)">${esc(e.message)}</div>`;
    }
  }
};
