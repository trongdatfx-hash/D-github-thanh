# DVP PAM — vận hành cá nhân (2026-12-30)

## Dữ liệu và lịch

Trang gốc vẫn hiển thị GEX tuần SPX/SPY đúng ngày đáo hạn thứ Sáu. PAM dùng riêng ba yêu cầu REST Tradytics cho SPY, cùng **phiên NYSE đã hoàn thành gần nhất**:

- `darkpool/levels?window=5&date=...` (tối đa 200 vùng, ngoài sàn).
- `options/exposure?greek=gamma&by=strike&dte=5&date=...` (tối đa 1.000 strike, toàn bộ phổ).
- `options/flow/timeline?interval=15m&dte=5&date=...` (giữ các nến RTH đã đóng).

Không dùng phổ SPY đáo hạn thứ Sáu thay cho 5DTE. Nếu còn trang dữ liệu, sai ngày, sai đơn vị, tổng GEX không khớp hoặc thiếu M15 trong RTH, phần đó không được ghép; dữ liệu tốt trước đó được giữ. Không tự tạo nến thiếu.

Mỗi phiên, PAM nhận quyền gọi tự động nhiều nhất **một lần cho mỗi nguồn** (3 lượt), không tự thử lại khi lỗi. Lịch ưu tiên từ 08:00 đến trước 09:30 New York (mùa đông 20:00–21:30 VN; mùa hè 19:00–20:30 VN); nếu mở trang muộn thì tự nạp bù sau 11:15 ET và trước đóng cửa. Không chen vào 8 mốc GEX tuần. Nút **Nạp PAM / thử lại nguồn thiếu** chỉ bổ sung những phần thiếu. Nếu đã đủ dữ liệu, nút trả 0 lượt. Toàn hệ thống giới hạn tự động 19 lượt/ngày UTC (16 GEX + 3 PAM), thủ công tối đa 50 và dừng theo hạn mức phản hồi Tradytics. Lỗi mạng/HTTP vẫn được đếm thận trọng ở thiết bị. Ngày hạn mức đặt lại 00:00 UTC (07:00 VN). Hai tab dùng chung khóa chống trùng và quyền gọi IndexedDB. Không có yêu cầu riêng chỉ để hỏi hạn mức.

Nên chỉ bật tự động trên **một thiết bị** dùng cùng tài khoản. PC và điện thoại không chia sẻ IndexedDB; bộ đếm tài khoản từ phản hồi API có thể trễ, Tradytics là giới hạn cuối cùng. Workflow GitHub `Update SPX GEX` cũ nay chỉ chạy thủ công, không chạy cron hoặc tự gọi khi push. Không khởi chạy workflow cũ nếu muốn giữ ngân sách 19/50.

## Biểu đồ

- Bật/tắt **DVP PAM** trên hàng nút hoặc trong bảng GEX. Phổ PAM nằm ngay bên trái của cặp GEX tuần SPX/SPY ở phía phải chart; cả cụm tự co theo chiều rộng. Điểm PAM có dấu và hướng sức hút hiển thị ngay trên đầu phổ và cạnh menu GEX, màu xác nhận theo Net Delta Flow phiên trước. Chờ dữ liệu/giá live thì không hiển thị điểm giả. Bốn pane khi PAM được bật trên SPYUSDT, ba pane khi tắt. Pane cuối gồm PAM (−100…+100, thang phải), histogram NDF M15 và line tích lũy (tỷ USD, thang trái).
- Phổ tím = giá trị Dark Pool 5 phiên; bên cạnh là GEX 5DTE đã gom theo đúng biên giá của mỗi vùng. GEX âm đỏ không đóng góp điểm hút, vẫn được hiển thị.
- Điểm vùng là trung bình nhân của DP chuẩn hóa và GEX dương chuẩn hóa, nhân Gaussian theo khoảng cách từ giá đến biên vùng, bán kính 0,5% giá. Vùng đang chứa giá không tham gia hướng. PAM = 100×(tổng trên−tổng dưới)/(tổng trên+tổng dưới). Không có hướng khi quá xa phổ hoặc tổng ảnh hưởng rất thấp. Ngưỡng thử ±20.
- Vùng hút trên/dưới là hai ứng viên điểm cao nhất của từng phía. NDF RTH phiên trước chỉ là xác nhận lịch sử; nhãn xung đột/đồng thuận không phải xác suất hay tín hiệu mua bán. Không tô vùng mục tiêu trên đoạn giá trước khi snapshot sẵn có. Các cây PAM lịch sử được tính từ snapshot đã thực sự lưu tại thời điểm đó, không dùng dữ liệu cuối phiên tương lai.
- Quy đổi strike SPY sang SPYUSDT bằng chênh giá tham chiếu tại mốc gamma. Nếu gói Free thiếu SPY spot, suy ra giá tham chiếu từ khoảng cách Dark Pool; nếu giá Binance lịch sử không lấy được, dùng 1:1 và ghi **quy đổi xấp xỉ**.
- Key vẫn dùng cơ chế lưu mã hóa cục bộ hiện có. PAM giữ tối đa 35 snapshot phiên trong IndexedDB riêng thiết bị, không xuất bản dữ liệu/khóa lên GitHub. Bật tự động cần lưu key như GEX. Các yêu cầu dùng cho cá nhân theo điều khoản gói Tradytics; dữ liệu snapshot không đồng bộ PC/điện thoại.

## Kiểm tra

`node --test netflow-stumpy/pam-core.test.mjs netflow-stumpy/pam-ui.test.mjs netflow-stumpy/tests/exposure-pair.test.mjs netflow-stumpy/tests/dex-0dte.test.mjs tests/chart-setup-state.test.mjs`

Các fixture dùng dữ liệu mô hình đã ghi nhận, không gọi API. Mô hình chưa được backtest 250 phiên; trọng số, bán kính và ngưỡng chỉ là giả thuyết nghiên cứu.

## Lưu và khôi phục nguồn thủ công

- **Lưu data nguồn PAM** tạo bản lưu độc lập với archive tự động trên IndexedDB của thiết bị. Mỗi phiên mục tiêu có một bản lưu, tối đa 100; không tự xóa các phiên khác khi đầy. Dữ liệu sau khi kiểm tra gồm Dark Pool (bins), GEX 5DTE (strike) và Net Delta (M15), snapshot quy đổi SPYUSDT. Bản cũ thiếu strike gốc chỉ lưu phổ đã ghép và ghi rõ.
- Chọn ngày trong **Bản PAM đã lưu**, bấm **Nạp data PAM đã lưu** (0 API PAM); tự nạp PAM tạm dừng khi đang xem bản lưu. Nếu bản nguồn đúng phiên hiện tại, điểm vẫn tính theo giá live. Nếu khác phiên, nhãn PAM CŨ kèm ngày nguồn, vẽ phổ để đối chiếu nhưng không tính điểm hay mục tiêu live; pane chỉ hiển thị lịch sử thực của snapshot đã chọn. Bấm **Quay về PAM hiện tại** để trở lại lịch sử tự động. Khi reload, mặc định trở lại chế độ hiện tại; bản lưu vẫn còn trên thiết bị.

GEX tuần SPX/SPY tự động: 09:31, 09:46, 10:01, 10:16, 10:31, 10:46, 11:01, 11:14 ET. Tối đa 8 lần/mã, 16 lần cho hai mã, cộng tối đa 3 PAM = 19/50 lượt/ngày UTC. Các lượt thủ công vẫn theo trần tài khoản 50; claims đã dùng trong ngày trước khi nâng cấp không được reset. Không đổi tự động workflow GitHub cũ (chỉ thủ công).
