# Lưu ý phiên bản hiện tại (30/12/2026)

Workflow `Update SPX GEX` cũ nay chỉ chạy thủ công (`workflow_dispatch`), không còn cron/push tự gọi Tradytics. Trang chính PAM3 lấy dữ liệu bằng khóa trên thiết bị; 16 lượt GEX tuần (8 mốc mỗi mã) + 3 lượt PAM/phiên tối đa. Xem [DVP PAM](docs/dvp-pam.md). Phần dưới là hướng dẫn lịch cũ để tham khảo; cron đó không còn hoạt động.

# Cập nhật GEX SPX

Trang hiển thị GEX SPX 5DTE bên trái và GEX SPX 0DTE bên phải. Khi mở trang,
trình duyệt tải bản công khai mới nhất và kiểm tra lại mỗi phút. Nút
**Tải bản GEX mới nhất** kiểm tra ngay bản đã xuất bản. Có thể nhập JSON
thủ công như trước. Δ Flow vẫn dùng tệp nhập thủ công.

## Bật thu thập

1. Đưa nội dung thư mục này lên nhánh `main` của kho GitHub và dùng GitHub Pages
   từ thư mục gốc của nhánh đó.
2. Trong GitHub Actions, cung cấp secret `TRADYTICS_API_KEY` có quyền lấy
   dữ liệu SPX từ Tradytics.
3. Mở Actions → **Update SPX GEX** → **Run workflow** để lấy bản đầu tiên.
   Sau khi tác vụ hoàn tất, tải lại trang hoặc bấm nút tải GEX.

Lịch tự động theo giờ New York dùng 12 mốc cách 5 phút, 6 mốc cách 10 phút,
rồi 3 mốc cách 20 phút, bắt đầu 09:31. Lịch dừng sau mốc cuối 12:26 ET.
GitHub có thể chạy trễ. Mỗi lần thu thập dùng hai yêu cầu Tradytics.
Khi nguồn lỗi, bản phổ trước được giữ lại và trạng thái được ghi trong
`netflow-stumpy/data/gex-spx-update-status.json`.

Trang GitHub Pages đọc dữ liệu từ nhánh `main` công khai. Khi chạy trên máy
cục bộ, trang đọc tệp trong thư mục `netflow-stumpy/data`.
Chức năng cần kho công khai và gói Tradytics phù hợp. Các phổ chỉ xuất hiện
sau khi thu thập thành công. Giá SPX được quy đổi theo tỷ lệ 10:1 trên biểu đồ.

## Kiểm tra cục bộ

Chạy `node --test scripts/collect-spx-gex.test.mjs` từ thư mục gốc.
Các kiểm tra dùng dữ liệu giả lập và không gọi Tradytics.
