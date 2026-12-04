# Hướng dẫn đưa "Quản lý dự án — Alliance" lên Render.com (MIỄN PHÍ 24/7, Link cố định vĩnh viễn)

Server được cấu hình sẵn ở khu vực **Singapore** (rất nhanh tại Việt Nam), sử dụng trực tiếp **Docker + Node 22 + SQLite**, không cần cấu hình thêm Database ngoài.

## Bước 1: Đẩy mã nguồn lên GitHub (2 phút)
1. Vào https://github.com/new → đặt tên repo là `alliance-qlda` (chọn **Private** hoặc **Public**) → bấm **Create repository**.
2. Mở **Terminal** trên máy Mac và chạy 3 lệnh sau (thay `TEN_GITHUB_CUA_BAN` bằng tên tài khoản GitHub của bạn):

```bash
cd "/Users/maithao/Downloads/Quản lý dự án"
git remote add origin https://github.com/TEN_GITHUB_CUA_BAN/alliance-qlda.git
git branch -M main
git push -u origin main
```

## Bước 2: Deploy miễn phí trên Render.com (2 phút)
1. Vào https://render.com → đăng nhập miễn phí bằng **GitHub**.
2. Bấm **New + → Blueprint** (hoặc **Web Service**) → chọn repo `alliance-qlda`.
3. Render sẽ tự đọc file `render.yaml` (gói **Free**, máy chủ **Singapore**) → bấm **Apply / Create Web Service**.
4. Chờ khoảng 2–3 phút là bạn có **1 đường link cố định vĩnh viễn**:
   `https://alliance-quan-ly-du-an.onrender.com`

## Bước 3: Gửi link cho mọi người
- Mở link trên cả máy tính và điện thoại 4G/5G bất cứ lúc nào (**kể cả khi bạn đã tắt máy Mac**).
- Đăng nhập nhanh bằng thẻ vai trò trên màn hình (hoặc `andrew` / `123456`).
- *(Lưu ý gói Free của Render: nếu 15 phút không có ai truy cập thì server tạm ngủ, lần mở lại đầu tiên sẽ mất ~25 giây để đánh thức, sau đó chạy rất nhanh và mượt.)*
