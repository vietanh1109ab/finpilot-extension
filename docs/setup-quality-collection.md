# Quy trình thu dữ liệu Setup Coach không cần chuyên gia

## Mục tiêu

Quy trình này kiểm tra dữ liệu có đủ sạch để audit vòng đời setup hay chưa. Nó không chấm tín hiệu là đúng/sai theo chuyên gia và không chứng minh lợi nhuận đầu tư.

FinPilot chỉ gắn `data_quality_ready` khi một `strategy_version` tự nó đạt toàn bộ gate. Dữ liệu từ nhiều phiên bản strategy không được cộng chung để vượt ngưỡng.

## Cách thu 100-200 setup

1. Chỉ bấm `Theo dõi setup` trên widget hiện tại hoặc Battle Beacon của nến vừa đóng.
2. Giữ Radar bật khi theo dõi để có dữ liệu realtime. Nếu tab iBoard đóng hoặc service worker ngủ, background sẽ đối chiếu lại chuỗi nến đóng từ SSI history sau `activation_at` đến `expires_at` và dừng ở điều kiện xác nhận/bác bỏ đầu tiên; adapter này vẫn chỉ dành cho closed beta, chưa có SLA/license production.
3. Không xóa các ca xấu hoặc hết hạn trong lúc thu mẫu. Xóa có chọn lọc sẽ tạo survivorship bias.
4. Thu trên ít nhất 3 mã và 2 timeframe. Tránh để một cặp mã/khung chiếm hơn 80% dataset.
5. Để hậu kiểm kết thúc đủ lâu nhằm có `follow_through`, `failed` hoặc `timed_out` cùng MFE/MAE checkpoint.
6. Mở `Kế hoạch đang theo dõi` và bấm `Xuất JSON`. Retention hiện giữ tối đa 200 plan/review/quality record, đồng thời luôn ưu tiên giữ các ca đang hoạt động.

## Kiểm tra file export

```powershell
node C:\code\FinPilotExtension\tools\replay-setup-quality.js C:\duong-dan\finpilot-setup-quality-2026-07-24.json
```

Exit code:

- `0`: `data_quality_ready` - đủ dữ liệu sạch để audit các phân bố quan sát được.
- `2`: `insufficient_data` - file hợp lệ nhưng chưa đủ mẫu hoặc coverage.
- `1`: `integrity_failed` - export malformed, bị sửa hoặc replay không khớp.

Output luôn có `profitability_supported: false`. Không dùng gate này để tuyên bố tỷ lệ thắng, PnL, expectancy, Sharpe hoặc đưa khuyến nghị mua/bán.

Nếu thu nhiều đợt export, audit chéo và tạo ledger SHA-256 để phát hiện file bị đổi:

```powershell
node C:\code\FinPilotExtension\tools\audit-setup-quality-batches.js --write-ledger C:\duong-dan\setup-quality-ledger.json C:\dot-1.json C:\dot-2.json
node C:\code\FinPilotExtension\tools\audit-setup-quality-batches.js --verify-ledger C:\duong-dan\setup-quality-ledger.json
```

Batch audit dedupe theo `plan_id`, chỉ nhận bản mới hơn khi evidence/state/metric tiến triển hợp lệ và fail closed nếu hai export cùng setup bị phân kỳ. Công cụ này kiểm tra integrity liên đợt; gate readiness chính vẫn nằm trong từng export chuẩn.

## Gate mặc định cho từng strategy version

- Ít nhất 100 quality record.
- Ít nhất 60 setup đã xác nhận, bác bỏ hoặc hết hạn.
- Ít nhất 20 hậu kiểm đã kết thúc.
- Tối thiểu 80% input digest là duy nhất.
- Tối thiểu 95% record có đủ evidence vòng đời.
- 100% record có provenance được ghi trực tiếp bởi phiên bản mới.
- Tối thiểu 90% hậu kiểm đã kết thúc có MFE/MAE checkpoint kiểm tra được.
- Tối thiểu 80% setup được xác nhận đã có outcome hậu kiểm.
- Ít nhất 3 mã, 2 timeframe và bucket lớn nhất không quá 80% dataset.

## Ý nghĩa MFE/MAE

MFE/MAE được tính từ các snapshot Radar thực sự quan sát. `metric_provenance` lưu snapshot đầu, tốt nhất, xấu nhất và checkpoint mới nhất làm thay đổi extrema. Đây không phải đường giá đầy đủ và có thể bỏ lỡ đỉnh/đáy giữa hai lần lấy mẫu.

Dữ liệu cũ không có `provenance_origin` hoặc `metric_provenance` vẫn được đọc để tương thích, nhưng không được tính là coverage mới và chưa thể đạt gate mặc định.

## Phần vẫn cần người có chuyên môn

Khi có chuyên gia, dùng riêng rubric `docs/candle-battle-validation.md` để chấm quan sát/ngữ cảnh. Dataset readiness không thay thế expert labeling, walk-forward trên data feed có license hoặc kiểm định production.
