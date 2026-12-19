# FinPilot 0.12.0 - Nền tảng Setup Coach ổn định

## Thay đổi chính

- Setup plan lưu `activation_at`, `evaluation_mode`, `strategy_version` và `input_digest` để truy vết đúng rule/input đã tạo tín hiệu.
- Setup mới chỉ xác nhận hoặc bác bỏ bằng nến đã đóng sau thời điểm kích hoạt; Battle Beacon lịch sử chỉ còn dùng để xem lại.
- Retention plan/review/Quality Lab đồng bộ ở mức 200 và luôn giữ setup đang hoạt động, đủ cho một đợt thu 100-200 ca mà không làm export mất tham chiếu.
- Review mới lưu `metric_provenance` cho MFE/MAE checkpoint; dữ liệu legacy vẫn đọc được nhưng không được coi là coverage mới.
- Quality Lab có gate `integrity_failed | insufficient_data | data_quality_ready`, đánh giá riêng từng `strategy_version` và luôn ghi `profitability_supported: false`.
- Scorecard và Quality Lab dùng chung mẫu số `follow_through + failed + timed_out`.
- Background alarm xử lý plan hết hạn và review timeout ngay cả khi tab iBoard đóng, không dựng snapshot giá giả.
- Email dùng outbox có lease/recovery, stable delivery ID và ACK bắt buộc khớp `event_id`/`grouped_event_ids`.
- Google Apps Script lưu ledger 200 event gần nhất để retry không gửi trùng trong điều kiện vận hành thông thường.
- AI cache có payload fingerprint, TTL theo loại dữ liệu, request coalescing và giới hạn kích thước input.
- API key, email, webhook và shared secret được chuyển hoàn toàn sang Extension Options, không còn input secret trong DOM iBoard.
- Content script nặng và CSS chỉ chạy ở top frame; iframe chỉ nạp bridge nhỏ `content-frame.js`.
- Thêm release runner, secret scan và live E2E runner dùng profile Brave tạm; live mặc định bỏ qua AI để không tiêu quota ngoài ý muốn.

## Ranh giới còn lại

- Background chỉ có thể xử lý expiry/timeout. Xác nhận hoặc bác bỏ khi iBoard đóng vẫn cần data feed nền có license/SLA.
- Trong bản beta hiện tại, xác nhận/bác bỏ theo nến đóng yêu cầu tab iBoard đang hiển thị và chart của đúng mã đang mở.
- `chrome.storage.local` và Apps Script phù hợp closed beta cá nhân, chưa thay thế backend auth, billing, quota và secret vault production.
- Chất lượng tín hiệu vẫn cần bộ ca chuyên gia và walk-forward trên dữ liệu thật trước khi quảng bá hiệu quả thương mại.
- `data_quality_ready` chỉ có nghĩa dataset đủ sạch để audit vòng đời/outcome quan sát được, không phải tỷ lệ thắng hoặc bằng chứng lợi nhuận.
