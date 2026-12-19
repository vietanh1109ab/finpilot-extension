# Google Apps Script Alert Webhook

1. Tạo một Apps Script project mới và dán nội dung `google-apps-script-alert.gs`.
2. Trong Project Settings > Script Properties, tạo:
   - `FINPILOT_SHARED_SECRET`: chuỗi bí mật ít nhất 8 ký tự.
   - `FINPILOT_ALERT_EMAIL`: email duy nhất được phép nhận cảnh báo.
3. Chọn Deploy > New deployment > Web app.
4. Chọn Execute as: Me và cấp quyền gửi email khi Google yêu cầu.
5. Dán URL kết thúc bằng `/exec`, email và shared secret vào trang Cảnh báo của FinPilot.
6. Bấm `Gửi mail thử` trước khi bật gửi cảnh báo.

Bản 0.12 dùng chế độ thông minh: chỉ xếp email khi mã nằm trong danh sách theo dõi, khối lượng và giá cùng vượt ngưỡng. Các sự kiện gần nhau được gom 5 phút, mỗi mã nghỉ 45 phút sau một email và toàn hệ thống có giới hạn theo giờ/ngày.

Webhook lưu tối đa 200 `event_id` gần nhất trong Script Properties để retry cùng một sự kiện không gửi lại email. Phản hồi luôn echo `event_id` và `grouped_event_ids`; extension chỉ coi là thành công khi ACK khớp hoàn toàn. Đây là idempotency thực dụng cho beta, không thay thế hàng đợi giao dịch ở backend production.

Không đưa secret hoặc email thật vào source extension.
