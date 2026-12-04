# Hướng dẫn đưa "Quản lý dự án — Alliance" lên Vercel Free + Neon PostgreSQL (LƯU DỮ LIỆU VĨNH VIỄN, 24/7)

Ứng dụng **Quản lý dự án** đã được nâng cấp lớp đồng bộ đám mây (`server/cloudSync.js`):
- Chạy **miễn phí 100% trên Vercel** (tốc độ nhanh, không bị ngủ 30 giây như Render Free).
- **Toàn bộ dữ liệu CSDL & ảnh/bản vẽ tải lên đều lưu vĩnh viễn trên Neon PostgreSQL Free** — không bao giờ mất dữ liệu khi deploy bản mới hay tắt máy tính.
- Giữ nguyên **100% tính năng** của app (và đã bỏ 2 mục *Project Performance Report* & *Báo cáo tuần · ngày* theo yêu cầu).

---

## Bước 1: Đẩy mã nguồn lên GitHub (2 phút)
1. Vào https://github.com/new → đặt tên repo là `alliance-qlda` (chọn **Private** hoặc **Public**) → bấm **Create repository**.
2. Mở **Terminal** trên máy Mac và chạy 3 lệnh sau (thay `TEN_GITHUB_CUA_BAN` bằng tên tài khoản GitHub của bạn):

```bash
cd "/Users/maithao/Downloads/Quản lý dự án"
git remote add origin https://github.com/TEN_GITHUB_CUA_BAN/alliance-qlda.git
git branch -M main
git push -u origin main
```

---

## Bước 2: Tạo Database PostgreSQL miễn phí trên Neon (1 phút)
1. Vào https://neon.tech → đăng nhập miễn phí bằng **GitHub** → bấm **Create Project** (gói Free, chọn Region **Singapore** cho nhanh nhất ở Việt Nam).
2. Copy chuỗi **Connection String** (dạng `postgresql://neondb_owner:...@ep-xxx.aws.neon.tech/neondb?sslmode=require`).

---

## Bước 3: Deploy trên Vercel Free (2 phút)
1. Vào https://vercel.com → đăng nhập miễn phí bằng **GitHub** (gói **Hobby — Free**).
2. Bấm **Add New… → Project** → chọn repo `alliance-qlda` → bấm **Import**.
3. Mở mục **Environment Variables**, thêm:
   - `DATABASE_URL` = *(dán chuỗi Connection String từ Neon ở Bước 2 — bắt buộc)*
   - `GEMINI_API_KEY` = *(tùy chọn — lấy miễn phí tại https://aistudio.google.com/apikey để dùng tính năng **Nhập số liệu bằng AI**; bạn cũng có thể nhập trực tiếp trên giao diện sau khi deploy)*
4. Kiểm tra trong **Build and Output Settings** (nếu cần): để mặc định (Vercel tự đọc `vercel.json`).
5. Bấm **Deploy** → đợi khoảng 30–60 giây là xong!

---

## Bước 4: Dùng ngay & Chia sẻ link cố định vĩnh viễn
- Vercel sẽ cấp cho bạn link cố định dạng: `https://alliance-qlda.vercel.app`
- Lần truy cập đầu tiên, ứng dụng tự động khởi tạo dữ liệu mẫu vào Neon PostgreSQL.
- Đăng nhập nhanh bằng thẻ vai trò trên màn hình (hoặc `andrew` / `123456`).
- Mọi thay đổi bạn và mọi người nhập trên link này (dự án mới, tiến độ, hồ sơ, đơn hàng, lỗi bản vẽ, biên bản ký...) đều được **lưu vĩnh viễn trên Neon PostgreSQL** và đồng bộ tức thời cho tất cả mọi người!
