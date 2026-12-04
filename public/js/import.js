/* Nhập / xuất dữ liệu dự án bằng file Excel */
App.views.import = async (page) => {
  const p = App.project;
  page.innerHTML = `<div class="ph"><div><h1>Nhập / xuất dữ liệu bằng Excel</h1><p>Điền số liệu vào file mẫu (nhiều sheet), tải lên, kiểm tra lỗi từng dòng rồi nhập vào dự án <b>${esc(p.code)}</b>.</p></div></div>
  ${trackerBlock()}
  <h2 style="margin:4px 0 10px">Hoặc dùng file mẫu nhiều sheet của app</h2>
  <div class="grid g3" style="margin-bottom:14px">
    <div class="card"><h2><span class="chip g">1</span> Lấy file</h2>
      <p class="small" style="margin-top:0">File mẫu có sheet: Tiến độ-BOQ · Hồ sơ trình duyệt · Đơn hàng · Nhân lực · Báo cáo ngày · Thanh toán${App.can('admin') ? ' · Thành viên' : ''}, kèm sheet Hướng dẫn và dòng ví dụ.</p>
      <div class="btns"><a class="btn pri" href="${App.P('/import/template')}">⤓ Tải file mẫu trống</a><a class="btn" href="${App.P('/export.xlsx')}">⤓ Xuất dữ liệu hiện có</a></div>
      <p class="small muted">Muốn sửa hàng loạt: xuất dữ liệu hiện có → sửa trong Excel → nhập lại. Dòng trùng mã sẽ được cập nhật, không tạo trùng.</p></div>
    <div class="card"><h2><span class="chip g">2</span> Điền trong Excel</h2>
      <ul class="small" style="margin:0;padding-left:18px;line-height:1.8">
        <li>Giữ nguyên tên sheet và dòng tiêu đề; cột có <b>*</b> là bắt buộc.</li>
        <li>Chỉ điền sheet cần nhập — sheet khác để trống hoặc xoá.</li>
        <li>Ngày dạng <b>dd/mm/yyyy</b>; số tiền ghi số (420000 hoặc 420.000).</li>
        <li>Xoá các dòng bắt đầu bằng <b>VD:</b> (hoặc để nguyên, app tự bỏ qua).</li>
        <li>Lưu dạng <b>.xlsx</b> (Excel Workbook).</li></ul></div>
    <div class="card"><h2><span class="chip g">3</span> Tải lên & nhập</h2>
      <form id="imf"><div class="field"><label>File Excel đã điền</label><input type="file" name="file" accept=".xlsx,.xlsm,.xls" required></div>
      <div class="btns"><button class="btn" id="chk" type="button">Kiểm tra</button><button class="btn pri" id="go" type="button" disabled>Nhập vào dự án</button></div></form>
      <p class="small muted" style="margin-bottom:0">Có lỗi ở bất kỳ dòng nào thì không nhập gì — sửa file rồi tải lại.</p></div>
  </div>
  <div id="res"></div>`;
  wireTracker();
  const f = $('#imf');
  const send = async (dry) => {
    if (!f.reportValidity()) return;
    const fd = new FormData(f); fd.append('dry', dry ? '1' : '0');
    $('#chk').disabled = $('#go').disabled = true;
    try {
      const r = await App.api(App.P('/import'), { method: 'POST', body: fd });
      show(r, dry);
    } catch (e) { App.toast(e.message, true); $('#res').innerHTML = ''; }
    finally { $('#chk').disabled = false; }
  };
  const show = (r, dry) => {
    const errs = r.sheets.reduce((a, s) => a + s.errors.filter((e) => e.row > 0).length, 0);
    $('#go').disabled = !dry || errs > 0;
    $('#res').innerHTML = `<div class="card"><h2>${r.applied ? '✅ Đã nhập vào dự án' : dry ? (errs ? `⚠ Có ${errs} dòng lỗi — chưa nhập` : '✔ Kiểm tra xong, không có lỗi — bấm "Nhập vào dự án"') : `⚠ Có ${errs} dòng lỗi — chưa nhập gì`}</h2>
      <div class="tw"><table class="t"><thead><tr><th>Sheet</th><th class="right">Số dòng</th><th class="right">Thêm mới</th><th class="right">Cập nhật</th><th>Lỗi</th></tr></thead><tbody>
      ${r.sheets.filter((s) => s.rows || s.errors.length).map((s) => `<tr><td><b>${esc(s.name)}</b></td><td class="right num">${s.rows}</td><td class="right num">${s.insert}</td><td class="right num">${s.update}</td>
        <td>${s.errors.length ? `<div class="small" style="color:var(--red);max-height:160px;overflow:auto">${s.errors.map((e) => `${e.row ? `Dòng ${e.row}: ` : ''}${esc(e.msg)}`).join('<br>')}</div>` : '<span class="chip g">Không lỗi</span>'}</td></tr>`).join('')}
      </tbody></table></div></div>`;
    if (r.applied) { App.cache = {}; App.toast('Đã nhập dữ liệu'); f.reset(); }
  };
  $('#chk').onclick = () => send(true);
  $('#go').onclick = () => send(false);
  f.file.onchange = () => { $('#go').disabled = true; $('#res').innerHTML = ''; };
};
