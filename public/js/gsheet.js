/* Liên kết & Tự động đồng bộ số liệu từ Google Sheets */
App.views.gsheet = async (page) => {
  const p = App.project;
  const links = await App.api(App.P('/gsheets'));
  const canEdit = App.can('admin', 'manager');

  const modeLabel = {
    auto: 'Tự động (Tracker Alliance → Mẫu App → AI)',
    tracker: 'Bộ Tracker Alliance (04/05/07/08, SD/MA)',
    template: 'Mẫu Excel nhiều sheet của App',
    ai: 'AI tự phân tích & tính toán (form tự do)',
  };

  page.innerHTML = `<div class="ph">
    <div>
      <h1>⇵ Liên kết & Đồng bộ Google Sheet</h1>
      <p>Gắn link Google Sheet của dự án <b>${esc(p.code)}</b> — mỗi khi anh em cập nhật trên Google Sheet, chỉ cần bấm <b>Đồng bộ ngay</b> là toàn bộ số liệu tự chảy vào hệ thống.</p>
    </div>
    <div class="sp"></div>
    <div class="btns">
      ${canEdit && links.length ? '<button class="btn pri" id="gs-all" type="button">↻ Đồng bộ tất cả (' + links.length + ')</button>' : ''}
    </div>
  </div>

  <div class="grid g2" style="margin-bottom:14px">
    <div class="card">
      <h2><span class="chip g">1</span> Cách chia sẻ file Google Sheet (chỉ làm 1 lần)</h2>
      <ol class="small" style="margin:0;padding-left:18px;line-height:1.85">
        <li>Mở file <b>Google Sheet</b> bạn muốn liên kết (Tiến độ, Shop/Mẫu, Đơn hàng Xưởng/NCC, Nhân lực, VO, IPC…).</li>
        <li>Bấm nút <b>Chia sẻ (Share)</b> ở góc trên bên phải.</li>
        <li>Ở mục <b>Quyền truy cập chung</b>, đổi sang <b>"Bất kỳ ai có đường liên kết"</b> — quyền <b>Người xem (Viewer)</b>.</li>
        <li>Bấm <b>Sao chép đường liên kết</b> rồi dán vào ô bên cạnh.</li>
      </ol>
      <p class="small muted" style="margin:8px 0 0">Hệ thống tự động nhận diện 3 tầng: <b>Bộ Tracker Alliance</b> → <b>Mẫu nhiều sheet</b> → <b>AI tự tính toán</b> (nếu form tự do).</p>
    </div>

    ${canEdit ? `<div class="card">
      <h2><span class="chip g">2</span> Thêm liên kết Google Sheet mới</h2>
      <form id="gs-form">
        <div class="field"><label>Tên gợi nhớ *</label><input name="name" required placeholder="VD: Tracker Đơn hàng Nhà máy Sonasea"></div>
        <div class="field"><label>Link Google Sheet *</label><input name="url" required placeholder="https://docs.google.com/spreadsheets/d/..."></div>
        <div class="row">
          <div class="field"><label>Cách đọc số liệu</label>
            <select name="mode">
              <option value="auto">Tự động nhận diện (khuyên dùng)</option>
              <option value="tracker">Bộ Tracker Alliance</option>
              <option value="template">Mẫu nhiều sheet của App</option>
              <option value="ai">AI phân tích & tính toán</option>
            </select>
          </div>
          <div class="field"><label>Ghi chú / hướng dẫn AI (tùy chọn)</label><input name="note" placeholder="VD: Cập nhật tiến độ giao hàng & tính %"></div>
        </div>
        <div class="btns"><button class="btn pri" type="submit">＋ Lưu liên kết Google Sheet</button></div>
      </form>
    </div>` : ''}
  </div>

  <div class="card" style="padding:0">
    <div style="padding:12px 14px;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between">
      <h2 style="margin:0">Danh sách Google Sheet đang liên kết (${links.length})</h2>
    </div>
    <div class="tw"><table class="t">
      <thead><tr><th>Tên Google Sheet</th><th>Chế độ đọc</th><th>Lần đồng bộ gần nhất</th><th>Kết quả gần nhất</th><th class="right">Thao tác</th></tr></thead>
      <tbody id="gs-tb">
        ${links.map((l) => `<tr>
          <td>
            <b>${esc(l.name)}</b>
            <div class="small muted"><a href="${esc(l.url)}" target="_blank" style="color:var(--pri)">Mở Google Sheet ↗</a>${l.note ? ' · ' + esc(l.note) : ''}</div>
          </td>
          <td class="small">${esc(modeLabel[l.mode] || l.mode)}</td>
          <td class="small nowrap">${l.last_sync ? vnDT(l.last_sync) : '<span class="muted">Chưa đồng bộ</span>'}</td>
          <td class="small" style="max-width:300px">${l.last_status ? esc(l.last_status) : '<span class="muted">—</span>'}</td>
          <td class="right nowrap">
            <button class="btn sm" data-dry="${l.id}" type="button">Kiểm tra</button>
            <button class="btn sm pri" data-sync="${l.id}" type="button">↻ Đồng bộ</button>
            ${canEdit ? `<button class="btn sm dan" data-del="${l.id}" type="button">Xoá</button>` : ''}
          </td>
        </tr>`).join('') || '<tr><td colspan="5" class="empty">Chưa có file Google Sheet nào được liên kết cho dự án này. Hãy dán link ở khung phía trên!</td></tr>'}
      </tbody>
    </table></div>
  </div>
  <div id="gs-out" style="margin-top:14px"></div>`;

  if ($('#gs-form')) {
    $('#gs-form').onsubmit = (e) => {
      e.preventDefault();
      App.guard(async () => {
        await App.api(App.P('/gsheets'), { method: 'POST', body: App.formData(e.target) });
        App.toast('Đã thêm liên kết Google Sheet!');
        App.render();
      });
    };
  }

  const runSync = async (id, dry, btn) => {
    const oldTxt = btn.textContent;
    btn.disabled = true;
    btn.textContent = dry ? 'Đang kiểm tra…' : 'Đang đồng bộ…';
    $('#gs-out').innerHTML = `<div class="card"><p class="small">⏳ Đang kết nối Google Sheets, tải bảng số liệu mới nhất và phân tích…</p></div>`;
    try {
      const r = await App.api(App.P(`/gsheets/${id}/sync`), { method: 'POST', body: { dry } });
      App.cache = {};
      $('#gs-out').innerHTML = `<div class="card">
        <h2>${dry ? '🔍 Kết quả kiểm tra trước khi nhập' : '✅ Đã đồng bộ Google Sheet vào dự án thành công!'} — ${esc(r.name)}</h2>
        <p class="small"><b>Bộ phân tích sử dụng:</b> <span class="chip g">${esc(r.engine)}</span></p>
        <p class="small">${esc(r.summary)}</p>
        ${dry ? `<div class="btns"><button class="btn pri" id="gs-go-now" type="button">✔ Xác nhận đồng bộ ghi vào dự án ngay</button></div>` : `<div class="btns"><a class="btn pri" href="#/dash">Xem Tổng quan dự án</a><a class="btn" href="#/gantt">Xem Tiến độ</a><a class="btn" href="#/orders">Xem Đơn hàng</a></div>`}
      </div>`;
      if (dry && $('#gs-go-now')) {
        $('#gs-go-now').onclick = () => runSync(id, false, $('#gs-go-now'));
      } else if (!dry) {
        App.toast('Đã đồng bộ số liệu từ Google Sheet!');
        setTimeout(() => App.render(), 1200);
      }
    } catch (e) {
      $('#gs-out').innerHTML = `<div class="card"><p class="small" style="color:var(--red)">⚠ ${esc(e.message)}</p></div>`;
      App.toast(e.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = oldTxt;
    }
  };

  $$('[data-dry]', page).forEach((b) => (b.onclick = () => runSync(+b.dataset.dry, true, b)));
  $$('[data-sync]', page).forEach((b) => (b.onclick = () => runSync(+b.dataset.sync, false, b)));
  $$('[data-del]', page).forEach((b) => (b.onclick = () => App.guard(async () => {
    if (!confirm('Xóa liên kết Google Sheet này? (Dữ liệu đã nhập vào dự án vẫn giữ nguyên)')) return;
    await App.api(App.P(`/gsheets/${b.dataset.del}`), { method: 'DELETE' });
    App.render();
  })));

  if ($('#gs-all')) {
    $('#gs-all').onclick = async () => {
      const btn = $('#gs-all');
      btn.disabled = true;
      btn.textContent = 'Đang đồng bộ tất cả…';
      $('#gs-out').innerHTML = `<div class="card"><p class="small">⏳ Đang đồng bộ lần lượt ${links.length} file Google Sheet…</p></div>`;
      try {
        const r = await App.api(App.P('/gsheets/sync-all'), { method: 'POST' });
        App.cache = {};
        $('#gs-out').innerHTML = `<div class="card">
          <h2>✅ Hoàn tất đồng bộ ${r.results.length} file Google Sheet</h2>
          <div class="tw"><table class="t"><thead><tr><th>Google Sheet</th><th>Kết quả</th></tr></thead><tbody>
          ${r.results.map((x) => `<tr><td><b>${esc(x.name)}</b></td><td class="small" style="${x.error ? 'color:var(--red)' : ''}">${esc(x.error || x.summary)}</td></tr>`).join('')}
          </tbody></table></div></div>`;
        App.toast('Đã đồng bộ tất cả Google Sheets!');
      } catch (e) {
        App.toast(e.message, true);
      } finally {
        btn.disabled = false;
        btn.textContent = `↻ Đồng bộ tất cả (${links.length})`;
      }
    };
  }
};
