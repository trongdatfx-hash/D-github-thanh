# SPY V thích nghi — thử nghiệm neural v1

Ngày tạo: 29/11/2026. Chỉ SPYUSDT M15. Thêm đường nét đứt xanh ngọc/hồng
trong pane SPY V và nút **SPY V thích nghi: BẬT/TẮT**. Nút Lưu setup lưu lựa
chọn này cùng các lựa chọn hiện có. SPY V gốc, màu nến, H1, ΣΔOI, ΣTaker NF
và TK V2 tiếp tục dùng nguồn EWMA cố định.

## Cách tính

Đầu vào thân nến vẫn là `abs(close-open)` thay volume. Mạng MLP tanh 21–16–9
dùng OHLCV SPY, taker quote flow, cửa sổ giá quá khứ, phiên New York và taker
flow QQQ. Mạng trộn 9 bộ tham số cố định: alpha trong
`[0.15, 0.2928932188, 0.55]`, ngưỡng trung tính trong `[0, 0.06, 0.12]`.
Các trọng số trộn được học, không phải trọng số tự đặt mang tên AI.

Alpha điều chỉnh EWMA trước bước chuyển Strength và ánh xạ phiên của engine
hiện tại. Ngưỡng áp dụng sau ánh xạ: `sign(S) * max(0, abs(S)-h)`.
Ngưỡng tạo vùng trung tính, không phải dự báo xác suất và không tăng biên độ.
Chưa sử dụng OI vì không có lịch sử OI đồng bộ trong bộ huấn luyện này.
Không sử dụng các cụm tích lũy phụ thuộc màu của chính SPY V, hoặc điểm H1
được gán ngược vào các nến đầu giờ.

Trọng số cố định trong `../../spy-adaptive-model.mjs`. Suy luận chạy cục bộ
trong trình duyệt, không gọi API AI. Mỗi lần nến live thay đổi, tính lại từ
dữ liệu nến thay vì tích lũy lại trạng thái của lần cập nhật trước. Nến live
ghi “tạm”. Khi đứt chuỗi, khởi động lại cửa sổ cần thiết; không nối qua điểm
thiếu. Đường thử không vẽ trên giai đoạn học và chọn mô hình (trước 01/10).
Nạp thêm lịch sử cũ hoặc sửa dữ liệu nguồn vẫn có thể làm thay đổi các phép
chuẩn hóa phụ thuộc cửa sổ; kiểm thử không-sửa-quá-khứ chỉ áp dụng khi giữ
nguyên dữ liệu đầu vào quá khứ và thêm/thay nến tương lai.

## Huấn luyện và kiểm tra

- Học: tháng 4–8/2026, 5.548 mẫu đủ lịch sử thuộc PRE/RTH/POST.
- Chọn epoch: tháng 9/2026, 1.147 mẫu; seed 1729; epoch được chọn: 100.
- Kiểm tra giữ riêng: tháng 10 tới hết 12/11/2026, 1.332 mẫu.
- Nhãn: biến động close sau 4 M15 so với ATR hiện tại; trung tính nếu dưới
  0,5 ATR. Mẫu có nhãn tương lai vượt ranh giới tập bị loại.
- Mạng học phân phối ưu tiên các bộ lọc từ sai số nhãn và phạt đảo dấu.
  Bộ chuẩn hóa chỉ fit trên tập học. Không dùng tập kiểm tra để chọn epoch.

Kết quả trên 1.332 mẫu kiểm tra:

| Chỉ tiêu | EWMA gốc | Thích nghi công thức | Neural thử |
| --- | ---: | ---: | ---: |
| Số lần đổi hướng khác 0 | 123 | 84 | 106 |
| Đổi lại trong tối đa 4 nến | 38 | 9 | 23 |
| Đúng hướng trên mẫu cả nhãn và đầu ra khác 0 | 46,53% | 47,21% | 46,73% |
| Tỷ lệ mẫu được chấm hướng trên tổng mẫu | 67,12% | 59,16% | 62,01% |
| MSE đầu ra clip ±1 so với nhãn −1/0/+1 | 0,9806 | 0,9239 | 0,9150 |

Đây không phải tỷ lệ thắng lệnh. Các bộ lọc có tập dự báo khác nhau do vùng
trung tính; không thể suy ra lợi thế từ riêng tỷ lệ đúng. MSE cũng được lợi
khi co biên độ, nên phải xem cùng số lần đổi dấu và độ phủ. NN giảm số lần
đảo nhưng chưa vượt rõ bộ lọc công thức. Chưa đánh giá độ trễ trên tập sự
kiện đảo chiều, replay trong nến, chi phí giao dịch hay lợi nhuận. Không tự
động thay nguồn TK V2. Xem số liệu theo tháng trong `evaluation.json`.

## Tái lập

Từ thư mục gốc repository:

```sh
node netflow-stumpy/research/spy-adaptive/dataset.mjs
python netflow-stumpy/research/spy-adaptive/train.py
node netflow-stumpy/research/spy-adaptive/evaluate.mjs
node --test netflow-stumpy/tests/spy-adaptive.test.mjs
```

Python cần numpy. `dataset.json` là đầu ra trung gian, không đưa vào repository.
Các snapshot nguồn trong `data/binance/m15` đã tồn tại trong repository.
`training-summary.json` ghi hash dataset và lịch sử loss. Việc cập nhật kho
snapshot hoặc engine có thể thay đổi kết quả tái lập và cần huấn luyện lại.

## Kiểm chứng phần mềm

Kiểm thử xác nhận tính hữu hạn và giới hạn tham số, không đổi đầu ra nến cũ
khi sửa/thêm nến tương lai, cập nhật nến live không cộng lặp, warmup sau gap,
khớp phép nhân ma trận MLP, bật/tắt và ẩn trên khung/mã không hỗ trợ.
20 kiểm thử liên quan đã qua. Workflow ma trận hiện có 81/85 kiểm thử qua;
đã chạy đối chiếu bản trước thay đổi và bản sau: cùng bốn lỗi cache/ma trận
cũ, không phát sinh lỗi mới trong nhóm này. Chi tiết đối chiếu nằm trong
`ci-baseline-comparison.json`.
Chưa xác minh trực tiếp hiển thị trên trình duyệt: công cụ kiểm tra UI bị
dừng vì không xác định chắc URL Windows; truy cập localhost từ trình duyệt
kiểm tra cũng không kết nối được. Không coi kiểm thử mô phỏng UI là ảnh chụp
hoặc kiểm chứng trình duyệt thật.
