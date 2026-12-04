/* Nhập số liệu & tính toán tự động bằng AI (Excel, PDF, Ảnh chụp, Tin nhắn Zalo) */
App.views.ai = async (page) => {
  const p = App.project;
  const st = await App.api('/api/ai/status').catch(() => ({ hasKey: false, provider: 'none', model: '', source: 'none' }));
  let lastResult = null;

  const canKey = App.can('admin', 'manager');
  const badgeText = (s) =>
    s.hasKey
      ? (s.provider === 'claude' ? `✦ Claude AI (${s.model || 'Sonnet 4'})` : `✦ Gemini AI (${s.model || 'gemini-3.5-flash'})`)
      : '⚙ Chế độ nội bộ (chưa gắn AI Key)';

  page.innerHTML = `<div class="ph">
    <div>
      <h1>✦ Nhập số liệu & tính toán tự động bằng AI</h1>
      <p>Đưa file số liệu bất kỳ (<b>Excel, PDF, Ảnh chụp bảng biểu</b>) hoặc dán tin nhắn báo cáo Zalo — AI tự bóc tách, <b>tự tính toán thành tiền / sản lượng / tiến độ</b> và bổ sung vào dự án <b>${esc(p.code)}</b>.</p>
    </div>
    <div class="sp"></div>
    <div class="btns">
      <span id="ai-badge" class="chip ${st.hasKey ? 'g' : 'a'}">${badgeText(st)}</span>
      ${canKey ? '<button class="btn sm" id="ai-key-btn" type="button">🔑 Cấu hình AI API Key (Claude / Gemini)</button>' : ''}
    </div>
  </div>

  <div class="grid g2" style="margin-bottom:14px">
    <div class="card">
      <h2><span class="chip g">1</span> Đưa file số liệu hoặc dán báo cáo</h2>
      <form id="ai-form">
        <div class="field">
          <label>Chọn file (tối đa 5 file: .xlsx, .xls, .csv, .pdf, .png, .jpg)</label>
          <input type="file" name="files" id="ai-files" multiple accept=".xlsx,.xlsm,.xls,.csv,.pdf,.png,.jpg,.jpeg,.webp,.txt">
          <div id="ai-file-list" class="small muted" style="margin-top:6px"></div>
        </div>
        <div class="field">
          <label>Hoặc dán nhanh tin nhắn Zalo / văn bản số liệu</label>
          <textarea name="rawText" id="ai-text" rows="5" placeholder="VD: Hôm nay 04/12 tổ mộc Alliance 12 người lắp xong 6 bộ tủ áo phòng mẫu; tổ thạch cao 10 người đóng 85m2 trần tầng 5; phát hiện lỗi lệch ron đá quầy lễ tân..."></textarea>
        </div>
      </form>
    </div>

    <div class="card">
      <h2><span class="chip g">2</span> Yêu cầu tính toán cho AI</h2>
      <div class="field">
        <label>Hướng dẫn AI cách tính toán & bổ sung (tùy chọn)</label>
        <textarea id="ai-inst" rows="4" placeholder="VD: Tự tính đơn giá = thành tiền / khối lượng, khớp với WBS đang có trong dự án, đánh dấu cảnh báo các đơn hàng trễ tiến độ..."></textarea>
      </div>
      <div class="small muted" style="margin-bottom:8px">Chọn nhanh mẫu lệnh:</div>
      <div class="btns" style="margin-bottom:14px;flex-wrap:wrap">
        <button class="btn sm ai-preset" type="button" data-p="Trích xuất danh mục BOQ/tiến độ, tự tính đơn giá và thành tiền, bổ sung vào bảng tiến độ dự án.">Tiến độ & BOQ</button>
        <button class="btn sm ai-preset" type="button" data-p="Cập nhật tình trạng đặt hàng, sản xuất xưởng và giao hàng vật tư NTP/NCC, tự tính tỷ lệ giao hàng và cảnh báo mục trễ hạn.">Đơn hàng NTP/NCC</button>
        <button class="btn sm ai-preset" type="button" data-p="Bóc tách báo cáo ngày, nhân lực từng tổ đội và danh sách lỗi hiện trường cần khắc phục.">Báo cáo ngày & Nhân lực</button>
        <button class="btn sm ai-preset" type="button" data-p="Tổng hợp phát sinh (VO) và hồ sơ trình duyệt Shopdrawing / Mẫu vật liệu, tự tính tổng giá trị đề xuất.">Shop/Mẫu & Phát sinh VO</button>
      </div>
      <div class="btns">
        <button class="btn pri" id="ai-analyze" type="button">✦ AI phân tích & tính toán</button>
        <button class="btn" id="ai-clear" type="button">Làm mới</button>
      </div>
      <p class="small muted" style="margin-bottom:0;margin-top:10px">AI luôn hiển thị <b>bảng kết quả tính toán để bạn duyệt trước</b> — chỉ ghi vào dự án khi bạn bấm xác nhận.</p>
    </div>
  </div>

  <div id="ai-out"></div>`;

  // File list display
  $('#ai-files').onchange = (e) => {
    const fs = [...(e.target.files || [])];
    $('#ai-file-list').innerHTML = fs.length
      ? fs.map((f) => `📄 <b>${esc(f.name)}</b> (${(f.size / 1024).toFixed(0)} KB)`).join('<br>')
      : '';
  };

  // Preset buttons
  $$('.ai-preset', page).forEach((b) => {
    b.onclick = () => { $('#ai-inst').value = b.dataset.p; };
  });

  // Clear button
  $('#ai-clear').onclick = () => {
    $('#ai-form').reset();
    $('#ai-inst').value = '';
    $('#ai-file-list').innerHTML = '';
    $('#ai-out').innerHTML = '';
    lastResult = null;
  };

  // AI API Key modal (Claude or Gemini)
  if (canKey && $('#ai-key-btn')) {
    $('#ai-key-btn').onclick = () => {
      const m = App.modal('Cấu hình AI API Key (Claude AI / Gemini AI)', `
        <p class="small" style="margin-top:0">Hỗ trợ cả <b>Claude AI (Anthropic)</b> và <b>Gemini AI (Google)</b> — hệ thống tự động nhận diện theo mã khóa bạn dán vào:</p>
        <ul class="small" style="margin:0 0 10px;padding-left:18px;line-height:1.7">
          <li><b>Claude AI:</b> lấy key (<code>sk-ant-...</code>) tại <a href="https://console.anthropic.com/settings/keys" target="_blank" style="color:var(--pri);font-weight:600">console.anthropic.com</a></li>
          <li><b>Gemini AI (Miễn phí):</b> lấy key (<code>AIzaSy...</code>) tại <a href="https://aistudio.google.com/apikey" target="_blank" style="color:var(--pri);font-weight:600">aistudio.google.com/apikey</a></li>
        </ul>
        <form id="kf">
          <div class="field">
            <label>Nhà cung cấp AI</label>
            <select name="provider">
              <option value="">Tự động nhận diện theo API Key (khuyên dùng)</option>
              <option value="gemini" ${st.provider === 'gemini' ? 'selected' : ''}>Gemini AI (Google)</option>
              <option value="claude" ${st.provider === 'claude' ? 'selected' : ''}>Claude AI (Anthropic)</option>
            </select>
          </div>
          <div class="field">
            <label>Chọn Model AI</label>
            <select name="model">
              <option value="gemini-3.5-flash" ${(!st.model || st.model === 'gemini-3.5-flash') ? 'selected' : ''}>Gemini 3.5 Flash (gemini-3.5-flash) — Khuyên dùng</option>
              <option value="gemini-3.5-flash-lite" ${st.model === 'gemini-3.5-flash-lite' ? 'selected' : ''}>Gemini 3.5 Flash Lite (siêu nhanh, tiết kiệm)</option>
              <option value="gemini-2.5-flash" ${st.model === 'gemini-2.5-flash' ? 'selected' : ''}>Gemini 2.5 Flash (ổn định)</option>
              <option value="gemini-2.5-pro" ${st.model === 'gemini-2.5-pro' ? 'selected' : ''}>Gemini 2.5 Pro (phân tích sâu)</option>
              <option value="claude-sonnet-4-20250514" ${st.model === 'claude-sonnet-4-20250514' ? 'selected' : ''}>Claude Sonnet 4 (Anthropic)</option>
              <option value="claude-3-7-sonnet-20250219" ${st.model === 'claude-3-7-sonnet-20250219' ? 'selected' : ''}>Claude 3.7 Sonnet (Anthropic)</option>
            </select>
          </div>
          <div class="field"><label>API Key ${st.hasKey ? '(để trống nếu chỉ đổi Model)' : ''}</label><input name="key" type="password" placeholder="AIzaSy... hoặc sk-ant-..." autocomplete="off"></div>
          <div class="btns">
            <button class="btn pri" type="submit">Lưu cấu hình AI</button>
            ${st.hasKey ? '<button class="btn" type="button" id="ai-del-key">Xóa API Key</button>' : ''}
          </div>
        </form>
      `);
      $('#kf', m.el).onsubmit = async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        const key = String(fd.get('key') || '').trim();
        const provider = String(fd.get('provider') || '');
        const model = String(fd.get('model') || '');
        const body = key ? { key, provider, model } : (st.hasKey ? { keepKey: true, provider, model } : { key: '', provider, model });
        const r = await App.guard(() => App.api('/api/ai/key', { method: 'POST', body }));
        if (r) {
          st.hasKey = r.hasKey;
          st.provider = r.provider;
          st.model = r.model;
          App.toast(r.hasKey ? `Đã kết nối ${r.model || r.provider}!` : 'Đã xóa API Key');
          $('#ai-badge').className = 'chip ' + (r.hasKey ? 'g' : 'a');
          $('#ai-badge').textContent = badgeText(r);
          m.close();
        }
      };
      if ($('#ai-del-key', m.el)) {
        $('#ai-del-key', m.el).onclick = async () => {
          const r = await App.guard(() => App.api('/api/ai/key', { method: 'POST', body: { key: '' } }));
          if (r) {
            st.hasKey = false; st.provider = 'none'; st.model = '';
            $('#ai-badge').className = 'chip a';
            $('#ai-badge').textContent = badgeText(r);
            App.toast('Đã xóa API Key');
            m.close();
          }
        };
      }
    };
  }

  const GROUPS = [
    { key: 'tasks', title: 'Tiến độ & BOQ (Hạng mục)', cols: ['WBS', 'Tên hạng mục', 'Bộ môn', 'KL', 'Đơn giá', 'Thành tiền'], row: (x) => [x.wbs, x.name, x.trade, `${x.qty || 0} ${x.unit || ''}`, vnd(x.unit_price || 0), vnd((x.qty || 0) * (x.unit_price || 0))] },
    { key: 'materials', title: 'Đơn hàng Xưởng · Vật tư (NTP/NCC)', cols: ['Loại', 'Tên vật tư / Đồ gỗ', 'NCC / Xưởng', 'SL đặt', 'Đã SX', 'Đã giao', 'Ngày cần'], row: (x) => [x.type === 'factory' ? 'Xưởng' : 'Mua hàng', x.name, x.supplier, `${x.qty || 0} ${x.unit || ''}`, x.produced || 0, x.delivered || 0, x.need_date || ''] },
    { key: 'submittals', title: 'Hồ sơ Shopdrawing · Trình mẫu · RFI', cols: ['Loại', 'Mã', 'Tiêu đề', 'Bộ môn', 'Hạn duyệt', 'Trạng thái'], row: (x) => [x.kind, x.code, x.title, x.trade, x.due || '', x.result || x.status] },
    { key: 'reports', title: 'Báo cáo sản lượng ngày', cols: ['Ngày', 'WBS / Công tác', 'KL thực hiện', '% HT', 'Ca ngày', 'Vướng mắc'], row: (x) => [x.date, `${x.wbs || ''} ${x.task_name || ''}`.trim(), x.qty || 0, x.pct != null ? `${x.pct}%` : '—', x.man_day || 0, x.issue || ''] },
    { key: 'manpower', title: 'Nhân lực tổ đội', cols: ['Ngày', 'Tổ đội', 'Bộ môn', 'Ca ngày', 'Ca đêm', 'Ghi chú'], row: (x) => [x.date, x.team, x.trade, x.workers || 0, x.night || 0, x.note || ''] },
    { key: 'defects', title: 'Lỗi hiện trường / Punch list', cols: ['Mã', 'Mức độ', 'Nội dung lỗi', 'Khu vực', 'Hạn sửa'], row: (x) => [x.code, `Loại ${x.cat || 'B'}`, x.title, x.location || '', x.due || ''] },
    { key: 'vos', title: 'Phát sinh (VO)', cols: ['PMI', 'Nội dung phát sinh', 'Nhóm', 'Đề xuất', 'Ghi chú'], row: (x) => [x.pmi || '', x.descr, x.category || '', vnd(x.submitted || x.rough || 0), x.note || ''] },
    { key: 'payments', title: 'Thanh toán (IPC)', cols: ['Đợt', 'Kỳ đến ngày', 'Đề xuất', 'Đã duyệt', 'Đã thanh toán'], row: (x) => [x.label || `Đợt ${x.no}`, x.period_to || '', vnd(x.claimed || 0), vnd(x.approved || 0), vnd(x.paid || 0)] },
  ];

  function renderPreview(r) {
    lastResult = r;
    const totalRecords = GROUPS.reduce((a, g) => a + (r[g.key]?.length || 0), 0);

    const calcHtml = (r.calculations || []).length
      ? `<div style="margin-top:10px;padding:10px 12px;border-radius:8px;background:#f0fdf4;border:1px solid #bbf7d0">
          <div class="small" style="font-weight:700;color:#166534;margin-bottom:4px">🧮 Kết quả AI đã tự động tính toán:</div>
          <ul class="small" style="margin:0;padding-left:18px;color:#14532d;line-height:1.7">${r.calculations.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
        </div>`
      : '';

    const warnHtml = (r.warnings || []).length
      ? `<div style="margin-top:10px;padding:10px 12px;border-radius:8px;background:#fffbeb;border:1px solid #fde68a">
          <div class="small" style="font-weight:700;color:#92400e;margin-bottom:4px">⚠ Lưu ý & cảnh báo phát hiện:</div>
          <ul class="small" style="margin:0;padding-left:18px;color:#78350f;line-height:1.7">${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
        </div>`
      : '';

    const tablesHtml = GROUPS.filter((g) => (r[g.key] || []).length > 0)
      .map((g) => {
        const list = r[g.key];
        return `<div class="card" style="margin-top:12px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px">
            <label style="display:flex;align-items:center;gap:8px;font-weight:700;cursor:pointer">
              <input type="checkbox" class="ai-grp" data-key="${g.key}" checked>
              <span>${g.title}</span>
              <span class="chip g">${list.length} dòng</span>
            </label>
          </div>
          <div class="tw"><table class="t">
            <thead><tr>${g.cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
            <tbody>${list.slice(0, 50).map((item) => `<tr>${g.row(item).map((v) => `<td>${esc(String(v ?? ''))}</td>`).join('')}</tr>`).join('')}</tbody>
          </table></div>
          ${list.length > 50 ? `<p class="small muted">Đang hiển thị 50/${list.length} dòng đầu (tất cả ${list.length} dòng sẽ được nhập).</p>` : ''}
        </div>`;
      })
      .join('');

    $('#ai-out').innerHTML = `<div class="card">
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px">
        <div>
          <h2 style="margin:0">Kết quả phân tích (${r.mode === 'claude' ? `✦ Claude (${esc(r.model || 'Sonnet 4')})` : r.mode === 'gemini' ? `✦ Gemini (${esc(r.model || 'gemini-3.5-flash')})` : '⚙ Phân tích nội bộ'})</h2>
          <p class="small" style="margin:4px 0 0">${esc(r.summary || '')}</p>
        </div>
        ${totalRecords > 0 ? `<button class="btn pri" id="ai-apply" type="button">✔ Xác nhận bổ sung ${totalRecords} bản ghi vào dự án</button>` : ''}
      </div>
      ${calcHtml}
      ${warnHtml}
    </div>
    ${tablesHtml}`;

    if ($('#ai-apply')) {
      $('#ai-apply').onclick = async () => {
        const chosen = {};
        $$('.ai-grp', $('#ai-out')).forEach((cb) => {
          if (cb.checked) chosen[cb.dataset.key] = lastResult[cb.dataset.key] || [];
        });
        const totalChosen = Object.values(chosen).reduce((a, arr) => a + arr.length, 0);
        if (!totalChosen) { App.toast('Chưa tích chọn nhóm dữ liệu nào!', true); return; }

        $('#ai-apply').disabled = true;
        $('#ai-apply').textContent = 'Đang bổ sung vào dự án…';
        try {
          const res = await App.api(App.P('/ai-import/apply'), { method: 'POST', body: chosen });
          App.cache = {};
          const summaryRows = Object.entries(res.stats || {})
            .filter(([, s]) => s.insert || s.update)
            .map(([k, s]) => {
              const g = GROUPS.find((x) => x.key === k);
              return `<tr><td><b>${esc(g ? g.title : k)}</b></td><td class="right num">${s.insert}</td><td class="right num">${s.update}</td></tr>`;
            })
            .join('');
          $('#ai-out').innerHTML = `<div class="card">
            <h2>✅ Đã bổ sung dữ liệu AI vào dự án ${esc(p.code)} thành công!</h2>
            <p class="small">Các bảng Tổng quan, Tiến độ, Hồ sơ, Đơn hàng, Nhân lực và Phát sinh đã tự động cập nhật.</p>
            <div class="tw"><table class="t"><thead><tr><th>Phân hệ</th><th class="right">Thêm mới</th><th class="right">Cập nhật bổ sung</th></tr></thead><tbody>${summaryRows || '<tr><td colspan="3">Không có bản ghi thay đổi</td></tr>'}</tbody></table></div>
            <div class="btns" style="margin-top:12px"><a class="btn pri" href="#/dash">Xem Tổng quan dự án</a><a class="btn" href="#/gantt">Xem Tiến độ</a><a class="btn" href="#/orders">Xem Đơn hàng</a></div>
          </div>`;
          App.toast('Đã bổ sung dữ liệu AI thành công!');
          $('#ai-form').reset();
          $('#ai-file-list').innerHTML = '';
        } catch (e) {
          App.toast(e.message, true);
          $('#ai-apply').disabled = false;
          $('#ai-apply').textContent = `✔ Xác nhận bổ sung ${totalRecords} bản ghi vào dự án`;
        }
      };
    }
  }

  // Analyze button
  $('#ai-analyze').onclick = async () => {
    const fd = new FormData();
    const files = $('#ai-files').files || [];
    for (const f of files) fd.append('files', f);
    fd.append('rawText', $('#ai-text').value || '');
    fd.append('instruction', $('#ai-inst').value || '');

    if (!files.length && !($('#ai-text').value || '').trim()) {
      App.toast('Vui lòng chọn ít nhất 1 file số liệu hoặc dán nội dung báo cáo!', true);
      return;
    }

    $('#ai-analyze').disabled = true;
    $('#ai-analyze').textContent = '✦ AI đang đọc & tính toán…';
    $('#ai-out').innerHTML = `<div class="card"><p class="small">⏳ Đang đọc dữ liệu, đối chiếu với danh mục công tác hiện tại và tự động tính toán…</p></div>`;
    try {
      const r = await App.api(App.P('/ai-import/analyze'), { method: 'POST', body: fd });
      renderPreview(r);
    } catch (e) {
      $('#ai-out').innerHTML = `<div class="card"><p class="small" style="color:var(--red)">⚠ ${esc(e.message)}</p></div>`;
      App.toast(e.message, true);
    } finally {
      $('#ai-analyze').disabled = false;
      $('#ai-analyze').textContent = '✦ AI phân tích & tính toán';
    }
  };
};
