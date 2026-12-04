# Quản lý dự án — Alliance

Phần mềm quản lý dự án thi công nội thất theo quy trình triển khai của Alliance:

**1. Hồ sơ kỹ thuật** (shop drawing · mẫu vật liệu · phòng mẫu) → **2. Đặt hàng & sản xuất** (Factory / Blanket / Site Order, FAT) → **3. Thi công & nghiệm thu** (báo cáo ngày, nhân lực, punch list, biên bản ITP, bàn giao) → **4. Tiến độ** (CPM, kế hoạch 3 tuần, PPC) → **5. Sản lượng & thanh toán** (QS, IPC), cùng **dashboard BGĐ** và **báo cáo tuần** tự tổng hợp.

Một giao diện web cho máy tính và điện thoại, cài được như ứng dụng (PWA), báo cáo ngày chạy được khi mất sóng.

## Chạy thử

Yêu cầu: **Node.js 22.13 trở lên**.

```bash
npm install
npm start
# mở http://localhost:3000
```

Lần chạy đầu tự nạp **dữ liệu giả lập**: khách sạn 2 tháp × 4 tầng, gói WP04 hoàn thiện nội thất — phòng mẫu, 72 hạng mục có đơn giá BOQ, hồ sơ SD/mẫu, đơn hàng xưởng + FAT, nhân lực tổ đội, 3 đợt thanh toán. Ở trang đăng nhập bấm thẻ vai trò để đăng nhập nhanh (mật khẩu `123456`).

| Tài khoản | Chức danh | Làm được gì |
|---|---|---|
| bgd | Ban giám đốc | Tổng quan các dự án, mọi báo cáo |
| andrew | PM (quản trị) | Toàn quyền, tạo dự án, tài khoản |
| cht | Chỉ huy trưởng | Tiến độ, cam kết tuần, biên bản, đơn hàng |
| ks.tran / ks.son / ks.da / ks.go | Kỹ sư | Báo cáo ngày, ghim lỗi, lập biên bản |
| qaqc | QA/QC | Nghiệm thu, punch list, kết quả FAT |
| qs | QS | Sản lượng, lập & trình hồ sơ thanh toán |
| xuong | Xưởng | Báo sản xuất, FAT |
| muahang | Mua hàng | Tạo / sửa đơn hàng |
| phongmau | Phòng mẫu | Trình mẫu vật liệu, phòng mẫu |
| thauphu | Thầu phụ | Sửa lỗi được giao, khai nhân lực (không thấy giá trị / QS) |
| tvgs | TVGS | Duyệt SD/mẫu, trả lời RFI, ký biên bản, duyệt IPC |
| cdt, vanhanh | Chủ đầu tư / Vận hành | Ký bàn giao, duyệt IPC, xem báo cáo |

## Dùng cho dự án thật

1. Dừng máy chủ, xoá thư mục `data/`, chạy lại. Đăng nhập `andrew / 123456`, đổi mật khẩu ngay.
2. **Tài khoản & dự án → Dự án**: sửa mã, tên, gói thầu, giá trị HĐ, mốc thời gian (hoặc *Tạo dự án mới*).
3. **Thành viên**: thêm người theo chức danh — bên (Alliance/thầu phụ/TVGS/CĐT) tự chọn theo chức danh.
4. **Tiến độ CPM → Nạp tiến độ**: CSV từ Excel (cột WBS, Tên, Bộ môn, Khối, Tầng, Đơn vị, Khối lượng, **Đơn giá**, Bắt đầu, Kết thúc, Việc trước) hoặc MS Project XML. Có đơn giá thì sản lượng và trọng số tiến độ tính theo giá trị.
5. **Mặt bằng**: tải PDF/ảnh mặt bằng từng tầng. **Biên bản → Mẫu ITP**: thêm checklist từng bộ môn.
6. **Đơn hàng xưởng · Vật tư**: nhập FO/BO/SO/PO, gắn mã hồ sơ duyệt (VD `SD-002`) để cảnh báo đặt hàng khi hồ sơ chưa duyệt.

Tắt thẻ đăng nhập nhanh khi dùng thật: chạy với biến môi trường `DEMO_LOGIN=0` (thẻ cũng tự ẩn khi không còn dự án mã `DEMO…`).

## Nhập số liệu bằng file Excel

Menu **Hệ thống → Nhập / xuất dữ liệu Excel** (PM / quản lý):

1. **Tải file mẫu trống** (hoặc **Xuất dữ liệu hiện có** để sửa hàng loạt). File có các sheet: *Tiến độ-BOQ, Hồ sơ trình duyệt, Đơn hàng, Nhân lực, Báo cáo ngày, Thanh toán, Thành viên* và sheet *Hướng dẫn*.
2. Điền trong Excel — giữ nguyên tên sheet và dòng tiêu đề, cột có `*` bắt buộc, ngày dạng dd/mm/yyyy, lưu .xlsx. Chỉ cần điền sheet cần nhập.
3. Tải lên → **Kiểm tra** (báo lỗi từng dòng, không ghi gì) → **Nhập vào dự án**. Có lỗi thì không nhập dòng nào.

Nhập lại cùng mã sẽ **cập nhật** chứ không tạo trùng: WBS (hạng mục), số hồ sơ (hoặc loại + tiêu đề), Loại + Mã BOQ + Tên (đơn hàng), Ngày + Tổ đội (nhân lực), Ngày + WBS (báo cáo), số đợt (thanh toán), tài khoản (thành viên).

## Đồng bộ với bộ form / tracker Alliance

Menu **Hệ thống → Nhập / xuất dữ liệu Excel → Đồng bộ bộ tracker Alliance**: tải lên nguyên file đang dùng, app tự nhận dạng.

| File Alliance | Sheet đọc | Vào đâu trong app |
|---|---|---|
| 04 PROCUREMENT TRACKING | SUPP-SUBCON | Đơn hàng PO/SO/BO: mã phiếu, mã HĐ NCC/TP, VT/NC/Trọn gói, 8 bước (gửi phiếu → quyết toán), việc đang diễn ra |
| 05 PRODUCTION TRACKING | PRODUCTION | Đơn hàng xưởng FO theo khu: SL đã đặt, ngày đơn hàng / bản vẽ SX / lệnh SX, khâu Có vật tư · Tạo phôi · Hoàn thiện · Đóng gói, đã về, các đợt giao, vướng mắc |
| 07 VO SUMMARY | Quotation | Trang Phát sinh (VO): PMI/EI, SI, trạng thái N/P/S/D/A/C, loại V/PS/EOT/M/O, giá trị A/B |
| 08 IPC REGISTER | CASH-IN | Sản lượng & thanh toán: điều kiện HĐ (GTHĐ, tạm ứng %, giữ lại %), từng kỳ IPC — KH trình/đánh giá/hoá đơn/TT, sản lượng không VAT / gồm VAT, hoàn ứng, giữ lại, thực thu KH/TT |
| 01 MA / 02 SD TRACKING | danh sách trình mẫu / SD | Hồ sơ trình duyệt: số hồ sơ, tiêu đề, NCC, ngày trình, ngày duyệt, kết quả A/B/C |

Nhập lại cùng file = cập nhật (không tạo trùng). Các nút **Xuất** cho ra lại 04 / 05 / 07 / 08 đúng bố cục cột để gửi đi hoặc lưu Drive.

**Project Performance Report** (menu Điều hành): 10 tab GEN · CRT · SCH · FIN · MAT · PRO · SHO · PRD · HAO · HOO theo form mẫu. Số liệu tự lấy từ app (tiến độ, EV/PV, IPC, VO, hồ sơ, đơn hàng, bàn giao theo tầng); PM/QS nhập thêm chi phí thực tế (AC), nguyên nhân chậm, vấn đề, Critical tasks, bàn giao mặt bằng từ CĐT → **Lưu báo cáo** theo kỳ → **Xuất Excel (10 tab)**.

## Triển khai lên máy chủ

- **Docker:** `docker build -t quanlyduan . && docker run -d -p 3000:3000 -v qlda-data:/data quanlyduan`
- **VPS:** Node 22 + `pm2 start server/server.js --name quanlyduan`, đặt sau Nginx có HTTPS (cần cho camera, PWA, offline).
- Biến môi trường: `PORT` (3000), `DATA_DIR` (CSDL + ảnh, mặc định `./data`), `DEMO_LOGIN=0`.
- **Sao lưu:** thư mục `DATA_DIR` (`congtruong.db` + `uploads/`).

## Chức năng theo quy trình

| Giai đoạn | Module | Có gì |
|---|---|---|
| Điều hành | Tổng quan các dự án | BGĐ/PM: tiến độ, SPI(t), sản lượng, đã thu, lỗi A, hồ sơ quá hạn, đơn hàng trễ, nhân lực — mọi dự án |
| | Tổng quan dự án | 5 thẻ giai đoạn, S-curve, Tầng × Khối, dự báo theo bộ môn, việc chậm, khó khăn |
| | Báo cáo tuần · ngày | Tóm tắt → tiến độ → sản lượng & thanh toán → nhân lực → hồ sơ → đặt hàng & SX → chất lượng → khó khăn → kiến nghị tự động; in PDF, sao chép email |
| 1 · Hồ sơ | Shop drawing · Mẫu · Phòng mẫu | Bảng Kanban chờ duyệt / quá hạn / trình lại / đã duyệt; kết quả A/B/C, trình lại R1, R2…; gắn BOQ, khu vực |
| | RFI · Chuyển tài liệu | Câu hỏi kỹ thuật, phiếu chuyển tài liệu, hạn trả lời |
| 2 · Đặt hàng | Đơn hàng xưởng · Vật tư | FO/BO/SO/PO; chuỗi Duyệt HS → Đặt → Sản xuất → FAT → Về dự án → Lắp đặt; cảnh báo về trễ, FAT không đạt, đặt khi HS chưa duyệt |
| 3 · Thi công | Báo cáo ngày | KL, nhân lực ca ngày/tối, khó khăn, ảnh; offline; sửa trước giờ chốt |
| | Nhân lực · Chấm công | ManPower theo tổ đội (Alliance / thầu phụ), ca tối, tăng ca + giờ; biểu đồ 30 ngày |
| | Mặt bằng · Punch list | Ghim lỗi A/B/C trên bản vẽ, Rev + so sánh, quy trình Mở → Đã sửa → Đóng |
| | Biên bản ITP · Bàn giao | Nghiệm thu phòng mẫu, nghiệm thu công việc, bàn giao khu vực (tự chặn khi còn lỗi A); ký điện tử, in PDF |
| 4 · Tiến độ | Tiến độ CPM · Gantt | Tiến độ gốc, đường găng FS/SS/FF/SF, nhập CSV/MS Project, xuất MS Project |
| | Kế hoạch 3 tuần · PPC | Cam kết tuần, PPC 8 tuần, lý do không đạt, khó khăn có người & hạn xử lý |
| | Phân tích & dự báo | Earned Schedule SPI(t), dự báo ngày xong + dự phòng, nhân lực cần theo bộ môn |
| 5 · QS | Sản lượng · Thanh toán | Sản lượng = KL hiện trường × đơn giá; theo tuần, theo bộ môn; IPC: lập → trình → TVGS/CĐT duyệt → ghi nhận thu |

## Chưa có (làm tiếp)

- Đồng bộ ERP alliancevn.company (Tender Order, Factory/Site Order, ManPower Daily List) và file Tiến độ CPM hiện có
- Tự gửi email báo cáo tuần (cần SMTP), thông báo đẩy, xác thực hai lớp
- Phân quyền theo từng dự án (hiện tài khoản thấy mọi dự án)
- AI đọc phiếu giao hàng, dịch Việt–Anh
