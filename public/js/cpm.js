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
    const m = App.modal('🔗 Liên kết Kế hoạch từ Tiến độ CPM Pro', `
      <div class="hint" style="margin-bottom:12px">
        <b>2 phần mềm đã chạy chung trên cùng 1 máy chủ Cloud (và trên máy):</b><br>
        • <b>Tiến độ CPM Pro</b> (<code>/cpm</code>): Lập kế hoạch Tiến độ CPM, Mua hàng (PR/PO/WO), Shop drawing &amp; Mẫu, Ngân sách &amp; Dòng tiền.<br>
        • <b>Quản lý dự án Alliance</b>: Cập nhật thực tế hiện trường hằng ngày, đối chiếu <b>Kế hoạch ↔ Thực tế</b> và đẩy % thực tế ngược sang CPM để tự điều chỉnh kế hoạch.
      </div>
      <div class="card" style="margin-bottom:12px;background:#f8faf9">
        <h3 style="margin-top:0">Cách 1 · Chọn dự án từ Tiến độ CPM Pro tích hợp (<code>/cpm</code>)</h3>
        <div style="display:flex;gap:8px;margin-bottom:10px">
          <input class="inp" id="cpm-url" value="${esc(defUrl)}" placeholder="/cpm (tích hợp sẵn) hoặc http://localhost:3456" style="flex:1">
          <button class="btn" id="cpm-scan" type="button">↻ Quét dự án</button>
        </div>
        <div id="cpm-remote-box"><div class="small muted">Đang tải danh sách dự án CPM…</div></div>
      </div>
      <div class="card" style="margin-bottom:12px">
        <h3 style="margin-top:0">Cách 2 · Tải file sao lưu JSON từ CPM Pro trên máy lên Cloud</h3>
        <div class="small muted" style="margin-bottom:8px">Trong CPM Pro, bấm <b>SQLite LAN → Tải bản sao lưu toàn bộ DB (.json)</b> rồi chọn file tại đây — hệ thống tự nạp lên <code>/cpm</code> Cloud và liên kết ngay:</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <input type="file" id="cpm-file" accept=".json,application/json" style="flex:1">
          <select class="inp" id="cpm-file-proj" style="width:auto;display:none"></select>
        </div>
      </div>
      <div class="card" style="background:#f0fdf4;border-color:#bbf7d0">
        <h3 style="margin-top:0">Tuỳ chọn đồng bộ khung Kế hoạch vào dự án Thực tế</h3>
        <label style="display:flex;gap:8px;align-items:center;margin-bottom:6px;cursor:pointer"><input type="checkbox" id="sy-tasks" checked> <span>Đồng bộ danh mục hạng mục Tiến độ (WBS, ngày BĐ–KT, giá trị BOQ — không xoá báo cáo ngày đã nhập)</span></label>
        <label style="display:flex;gap:8px;align-items:center;margin-bottom:6px;cursor:pointer"><input type="checkbox" id="sy-proc" checked> <span>Đồng bộ Kế hoạch Mua hàng &amp; Xưởng (PR/PO/WO → Đơn hàng xưởng &amp; Vật tư)</span></label>
        <label style="display:flex;gap:8px;align-items:center;margin-bottom:6px;cursor:pointer"><input type="checkbox" id="sy-sub" checked> <span>Đồng bộ Kế hoạch Shop drawing &amp; Mẫu (→ Hồ sơ kỹ thuật)</span></label>
        <label style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="sy-meta" checked> <span>Cập nhật ngày khởi công, hoàn thành, giá trị Hợp đồng &amp; Ngân sách từ CPM</span></label>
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
    const m = App.modal('📤 Đẩy Thực tế sang Tiến độ CPM Pro & Điều chỉnh kế hoạch', `
      <div class="hint" style="margin-bottom:12px">
        Hệ thống sẽ đẩy toàn bộ số liệu <b>Thực tế hiện trường</b> của dự án <b>${esc(App.project?.code)}</b> sang máy chủ <b>Tiến độ CPM Pro</b> (<code>${esc(data.link.cpm_url)}</code>):
        <ul style="margin:6px 0 0;padding-left:18px;line-height:1.7">
          <li>Cập nhật <b>% hoàn thành thực tế</b> cho từng công việc WBS trên Gantt CPM &amp; đặt ngày báo cáo = hôm nay (<b>${vnDate(todayVN())}</b>).</li>
          <li>Cập nhật <b>khối lượng đã đặt / đã giao / kết quả FAT</b> sang mục Đặt hàng – Mua hàng – Sản xuất (PR/PO/WO).</li>
          <li>Cập nhật <b>kết quả duyệt A / B / C &amp; ngày duyệt</b> sang Sổ Shopdrawing &amp; Mẫu vật liệu.</li>
        </ul>
      </div>
      <label style="display:flex;gap:8px;align-items:flex-start;padding:10px 12px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;cursor:pointer">
        <input type="checkbox" id="push-auto" checked style="margin-top:3px">
        <span><b>Tự động điều chỉnh kế hoạch theo tiến độ thực tế</b><br><span class="small muted">Khi công tác ngoài công trường bị trễ so với kế hoạch gốc, tự động tính lại ngày dự báo các công tác kế tiếp (đường găng CPM) và dời tương ứng <b>Ngày cần hàng (Mua hàng)</b>, <b>Hạn cần duyệt (Shop/Mẫu)</b> và <b>Ngày dự kiến thu tiền (Mốc thanh toán)</b> trong CPM Pro (giữ nguyên Baseline gốc để đối chiếu).</span></span>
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
      <div>
        <h1>⚖️ Kế hoạch CPM Pro ↔ Thực tế Dự án</h1>
        <p>Liên kết phần mềm <b>Tiến độ CPM Pro (http://localhost:3456)</b> làm nguồn <b>Kế hoạch</b> (Tiến độ, Mua hàng, Shop/Mẫu, Ngân sách) để đối chiếu trực tiếp với <b>Thực tế thi công</b> trong Alliance.</p>
      </div>
      <div class="sp"></div>
      <div class="btns">
        ${canLink ? '<button class="btn pri" id="cpm-connect-btn" type="button">🔗 Liên kết dự án CPM Pro</button>' : ''}
      </div>
    </div>
    <div class="card" style="max-width:780px">
      <h2 style="margin-top:0">Dự án ${esc(App.project?.code || '')} chưa liên kết kế hoạch từ Tiến độ CPM Pro</h2>
      <p class="muted" style="line-height:1.7">Khi liên kết 2 hệ thống:</p>
      <div class="grid g2" style="margin:12px 0 18px">
        <div class="hint" style="margin:0"><b>1. Phần mềm Tiến độ CPM (:3456) = KẾ HOẠCH</b><br>Lập tiến độ CPM đường găng, Kế hoạch mua hàng (PR/PO/WO), Kế hoạch trình duyệt Shop/Mẫu, Ngân sách &amp; Dòng tiền dự kiến.</div>
        <div class="hint" style="margin:0;background:#eff6ff"><b>2. Quản lý Dự án Alliance = THỰC TẾ</b><br>Cập nhật báo cáo ngày, giao hàng, duyệt A/B/C, sản lượng thanh toán → tự động <b>đối chiếu Kế hoạch vs Thực tế</b> &amp; đẩy ngược sang CPM để tự điều chỉnh kế hoạch.</div>
      </div>
      ${canLink ? '<button class="btn pri" id="cpm-connect-btn2" type="button">🔗 Chọn dự án từ CPM Pro (:3456) hoặc tải JSON ngay</button>' : '<p class="small muted">Liên hệ Quản trị tổng để gắn kế hoạch CPM Pro cho dự án này.</p>'}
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
      <h1>⚖️ Đối chiếu Kế hoạch (CPM) ↔ Thực tế (Alliance)</h1>
      <p>Kế hoạch nguồn: <b>${data.link.cpm_project_code ? esc(data.link.cpm_project_code) + ' — ' : ''}${esc(data.link.cpm_project_name || data.link.cpm_project_id)}</b>
        · Kéo KH: ${vnDT(data.link.last_pull)}${data.link.last_push ? ` · Đẩy TT sang CPM: ${vnDT(data.link.last_push)}` : ''}</p>
    </div>
    <div class="sp"></div>
    <div class="btns">
      ${canLink ? '<button class="btn pri" id="btn-push" type="button">📤 Đẩy Thực tế → CPM</button>' : ''}
      ${canLink ? '<button class="btn" id="btn-pull" type="button">🔄 Kéo lại Kế hoạch</button>' : ''}
      ${canLink ? '<button class="btn" id="btn-link" type="button">⚙ Đổi liên kết</button>' : ''}
      <button class="btn" id="btn-open-cpm" type="button" title="Chỉ mở đúng CPM của dự án này — các dự án khác bị khoá">🔒 Mở CPM dự án này</button>
    </div>
  </div>

  <div class="grid g4 kpis" style="margin-bottom:14px">
    <div class="card kpi ${sc.variance_pct < -0.05 ? 'warn' : 'good'}">
      <div class="l">1 · Tiến độ: Thực tế / Kế hoạch</div>
      <div class="v">${pct(sc.actual_pct, 1)} <span class="small muted" style="font-weight:500">/ ${pct(sc.plan_pct, 1)}</span></div>
      <div class="s">Lệch ${deltaFmt(sc.variance_pct)} · SPI <b>${fmt(sc.spi, 2)}</b> · ${sc.behind} việc chậm (${sc.crit_behind} găng)</div>
    </div>
    <div class="card kpi ${pr.late > 0 ? 'warn' : 'good'}">
      <div class="l">2 · Mua hàng &amp; Xưởng (KH vs TT)</div>
      <div class="v">${pr.actual_count} <span class="small muted" style="font-weight:500">/ ${pr.plan_count} đơn</span></div>
      <div class="s">GT KH ${vnd(pr.plan_value)} · ${pr.late ? `<b style="color:var(--red)">${pr.late} đơn trễ hạn</b>` : 'Đúng tiến độ'} · ${pr.plan_only} chưa tạo ở TT</div>
    </div>
    <div class="card kpi ${sb.overdue + sb.rejected_c > 0 ? 'warn' : 'good'}">
      <div class="l">3 · Shop &amp; Mẫu (KH vs TT)</div>
      <div class="v">${sb.approved_ab} <span class="small muted" style="font-weight:500">/ ${Math.max(sb.plan_count, sb.actual_count)} duyệt A/B</span></div>
      <div class="s">${sb.rejected_c ? `<b style="color:var(--red)">${sb.rejected_c} trình lại C</b> · ` : ''}${sb.overdue ? `<b style="color:var(--red)">${sb.overdue} quá hạn KH</b>` : 'Không quá hạn KH'}</div>
    </div>
    <div class="card kpi ${fn.ev_variance < 0 || fn.billing_variance < 0 ? 'warn' : 'good'}">
      <div class="l">4 · Sản lượng &amp; Thu tiền (KH vs TT)</div>
      <div class="v">${vnd(fn.actual_ev_done)} <span class="small muted" style="font-weight:500">/ ${vnd(fn.plan_pv_today)}</span></div>
      <div class="s">Lệch SL ${moneyDelta(fn.ev_variance)} · Thu ${vnd(fn.actual_paid)} / KH thu ${vnd(fn.plan_billing_due_today)}</div>
    </div>
  </div>

  <div class="tabs">
    <button data-t="schedule" class="${tab === 'schedule' ? 'on' : ''}">📊 Tiến độ (${data.schedule.length})</button>
    <button data-t="procurement" class="${tab === 'procurement' ? 'on' : ''}">📦 Mua hàng &amp; SX (${data.procurement.length})</button>
    <button data-t="submittals" class="${tab === 'submittals' ? 'on' : ''}">✎ Shop &amp; Mẫu (${data.submittals.length})</button>
    <button data-t="finance" class="${tab === 'finance' ? 'on' : ''}">₫ Ngân sách &amp; Dòng tiền</button>
    <button data-t="embed" class="${tab === 'embed' ? 'on' : ''}">📐 Mở giao diện CPM Pro</button>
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
      body.innerHTML = `<div class="card" style="padding:10px">
        <div class="btns" style="margin-bottom:10px;align-items:center">
          <span class="chip g">🔒 Khoá riêng dự án ${esc(r.cpm_project_code || App.project?.code || '')}</span>
          <span class="small muted">Chỉ hiển thị kế hoạch CPM của riêng dự án này — các dự án khác đã bị chặn tuyệt đối.${r.readonly ? ' (Chế độ Chỉ xem)' : ''}</span>
          <div class="sp"></div>
          <a class="btn sm" href="${esc(r.url)}" target="_blank" rel="noopener">↗ Mở toàn màn hình</a>
        </div>
        <iframe src="${esc(r.url)}" style="width:100%;height:78vh;border:1px solid var(--line);border-radius:10px;background:#fff" title="Tiến độ CPM Pro"></iframe>
      </div>`;
    } catch (e) {
      body.innerHTML = `<div class="card empty" style="color:var(--red)">${esc(e.message)}</div>`;
    }
  }
};
