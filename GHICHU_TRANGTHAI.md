# BẢN LƯU TẠM THỜI — ALLIANCE QUẢN LÝ DỰ ÁN (v1 — 07/12/2026)

**Tên gọi dễ nhớ để gọi lại lần sau:** `Alliance-QLDA-BanLuu-2026-12-07` (Git tag: `v1-alliance-qlda-2026-12-07`)

## 1. Vị trí lưu trữ
- **Thư mục làm việc chính trên máy:** `/Users/maithao/Downloads/Quản lý dự án`
- **File đóng gói dự phòng (đủ mã nguồn + CSDL SQLite + file tải lên):** `/Users/maithao/Downloads/Alliance-QLDA-BanLuu-2026-12-07.zip`
- **GitHub (đã đồng bộ + gắn tag `v1-alliance-qlda-2026-12-07`):** `https://github.com/Andrew3111987/alliance-qlda` (branch `main`)
- **Cloud Deploy:** Vercel Free + Neon PostgreSQL (tự động đồng bộ mỗi khi `git push origin main`)
- **Chạy thử trên máy:** `http://localhost:3002` (Node v22.14.0 tại `/Users/maithao/.local/node/bin/node`)

## 2. Các tính năng đã hoàn thiện đến mốc này
1. **Phân quyền & Chia sẻ kiểu Google Drive:**
   - Chỉ giữ tài khoản **Quản trị tổng** (`andrew`) truy cập toàn bộ dự án khi đăng nhập vào **link tổng** (`/`).
   - Mỗi dự án có **1 đường link riêng** (`/?p=<token>`) và **mật khẩu riêng bắt buộc**; dữ liệu từng dự án cô lập hoàn toàn (`403` khi truy cập chéo).
   - Modal **🔗 Chia sẻ & MK**: copy link, copy tin gửi Zalo, đổi quyền (`Kiểm tra & Cập nhật` / `Chỉ xem`), đổi mật khẩu, tạm khoá link, đổi link mới.
2. **Quản lý dự án đầy đủ:** Tạo mới, chỉnh sửa toàn bộ thông tin hợp đồng/tiến độ/khu vực, xoá an toàn theo chuỗi, dọn dự án DEMO trùng.
3. **Tiến độ CPM & Gantt theo mẫu Alliance:** 4 mẫu tiến độ nội thất, lập tiến độ tự động từ BOQ Excel, tự co dãn khớp ngày hoàn thành, chỉnh sửa trực tiếp trên bảng & tính lại đường găng CPM.
4. **Sổ tay Tiêu chuẩn Chất lượng ITP:** Tích hợp đủ **66 mẫu ITP (1.010 tiêu chí nghiệm thu)** từ thư mục Sổ tay Tiêu chuẩn Chất lượng.
5. **Hồ sơ Shop drawing / Mẫu vật liệu / Phòng mẫu:** Hiển thị đầy đủ các hạng mục đã duyệt **A / B**, trình lại **C**, chờ/quá hạn; hỗ trợ lọc nhanh & chuyển đổi chế độ Kanban / Bảng.
6. **Nhập số liệu & Tính toán tự động bằng AI:** Hỗ trợ **Gemini 3.5 Flash** (tự dự phòng `gemini-2.5-flash`), **Claude Sonnet 4**, và chế độ nội bộ.
7. **Liên kết & Đồng bộ trực tiếp Google Sheets:** Tự nhận diện Tracker Alliance, file mẫu App, hoặc qua AI.
8. **Đồng bộ Cloud miễn phí (Vercel + Neon PostgreSQL):** Lưu bền vững CSDL SQLite và toàn bộ file tải lên qua bảng `qlda_blobs`.

## 3. Lệnh mở lại nhanh lần sau
- **Khởi động server trên máy:**
  ```bash
  cd "/Users/maithao/Downloads/Quản lý dự án" && PORT=3002 /Users/maithao/.local/node/bin/node server/server.js
  ```
- **Gọi lại trợ lý để làm tiếp:** Chỉ cần nhắn *"Mở lại bản lưu `Alliance-QLDA-BanLuu-2026-12-07` để hoàn thiện tiếp..."*.
