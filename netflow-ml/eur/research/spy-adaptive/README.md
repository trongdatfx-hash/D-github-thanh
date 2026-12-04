# SPY V thích nghi — thử nghiệm neural v1

Ngày tạo: 29/11/2026. Chỉ SPYUSDT M15. Thêm đường nét đứt xanh ngọc/hồng
trong pane SPY V và nút **SPY V thích nghi: BẬT/TẮT**. Nút Lưu setup lưu lựa
chọn này cùng các lựa chọn hiện có. SPY V gốc, màu nến, H1, ΣΔOI, ΣTaker NF
và TK V2 tiếp tục dùng nguồn EWMA cố định.

## Bổ sung nêm giá ngày 29/11/2026

Thêm lựa chọn **Nêm hỗ trợ NN** trong phần điều khiển chỉ báo, mặc định bật
cho bản thử. Có thể tắt riêng để quay lại đúng NN v1; Lưu setup ghi nhớ cả
hai lựa chọn NN và nêm. Nút vẽ Nêm trên chart không ảnh hưởng phép tính này.
Đây là lớp hiệu chỉnh có giới hạn quanh đầu ra tham số của mạng đã học;
không huấn luyện lại hoặc đổi 21 đặc trưng của mạng.

- Dùng đúng bộ phát hiện nêm hiện tại: tối thiểu 16 nến đã đóng, hai đỉnh
  và hai đáy xác nhận, luân phiên chạm biên, co hẹp và giá chủ yếu ở trong.
- Biên nêm được cố định khi nhận diện. Một snapshot bất biến được ghi tại
  mỗi lần nến đóng; chỉ dùng từ nến tiếp theo, không gán ngược trạng thái
  cuối cùng của nêm vào đoạn tích lũy trước khi nhận diện.
- Khi giá vẫn trong nêm: alpha giảm theo độ co hẹp (tối đa 15%), ngưỡng
  trung tính tăng tối đa 0,04. Vị trí giá được chuẩn hóa theo hai biên nêm.
- Khi giá xuyên biên ở nến live: chỉ là dò biên, chưa tăng tốc theo phá vỡ.
- Sau khi giá đóng vượt biên trên/dưới hơn 0,25 ATR: trong tối đa 4 nến sau,
  chỉ tăng alpha nếu thân nến và Taker NF hiện tại cùng hướng phá và NF/quote
  volume ít nhất 5%. Tăng tối đa 65% khoảng cách tới alpha 0,55; hiệu lực
  giảm dần theo tuổi phá vỡ. Ngưỡng giảm tương ứng.
- Không ép dấu SPY V, không thêm lệnh giao dịch, không suy ra gom mua hay
  phân phối từ hình nêm. Alpha luôn trong 0,15–0,55; ngưỡng trong 0–0,12.
- Sau gap: bỏ trạng thái phá cũ. Không có nêm thì dùng tham số NN ban đầu;
  ảnh hưởng của EWMA sau khi nêm kết thúc vẫn có thể kéo dài một số nến.
- Cache hình học chỉ cập nhật khi có nến mới đóng hoặc OHLC quá khứ sửa;
  cập nhật nến live vẫn tính lại vị trí và sự đồng thuận dòng tiền.

Chọn tham số từ 12 cấu hình trên tháng 9 với mục tiêu MSE cộng phạt đổi
dấu rồi quay lại trong 4 nến. Các tháng 10–12/11 là cùng cửa sổ đã được xem
ở v1, nên đây là đối chiếu lịch sử, không phải một tập kiểm tra mới chưa
từng quan sát. Không điều chỉnh cấu hình sau khi xem kết quả này.

| Chỉ tiêu trên 1.332 nến đủ điều kiện | NN v1 | NN + nêm |
| --- | ---: | ---: |
| Số lần đổi hướng khác 0 | 106 | 106 |
| Đổi lại trong tối đa 4 nến | 23 | 22 |
| Đúng hướng khi nhãn và đầu ra khác 0 | 46,73% | 47,09% |
| Tỷ lệ mẫu được chấm hướng | 62,01% | 61,86% |
| MSE | 0,9150 | 0,9165 |

Nêm tác động trực tiếp tại 56 nến đủ điều kiện trong cửa sổ này (41 trong
nêm và 15 sau phá có lực đồng thuận). Kết quả trái chiều, thay đổi nhỏ:
đảo nhanh giảm một lần nhưng MSE tăng nhẹ. Chưa thể kết luận tốt hơn NN v1
hoặc có lợi thế giao dịch. Giữ tùy chọn bật/tắt để quan sát thêm dữ liệu mới.
Chi tiết theo tháng, cấu hình và mục tiêu chọn tham số: `wedge-evaluation.json`.

Tái lập sau khi tạo `dataset.json` như hướng dẫn bên dưới:

```sh
node netflow-stumpy/research/spy-adaptive/wedge-evaluate.mjs
node --test netflow-stumpy/tests/spy-adaptive-wedge.test.mjs netflow-stumpy/tests/spy-adaptive.test.mjs netflow-stumpy/tests/price-wedge.test.mjs
```

22 kiểm thử nêm/NN qua: nêm nhận diện cũ không đổi, không nhìn trước hoặc
gán ngược trạng thái, nến live chưa xác nhận, cache, hết hạn, gap, tham số
có giới hạn và lưu setup. Trọng số mạng v1 được giữ nguyên.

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
