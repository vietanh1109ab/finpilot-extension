# FinPilot 0.13.2 - Closed Beta Reliability Patch

## Phạm vi

0.13.2 là bản hardening tiếp theo cho vòng closed beta local-first. Bản này giữ nguyên định vị nhật ký quyết định, không tự động đặt lệnh, không cam kết hiệu quả đầu tư và không thêm backend/public service.

## Thay đổi chính

- Setup Coach replay tuần tự nến đóng sau downtime đến `min(now, expires_at)`, dừng tại transition xác nhận/bác bỏ đầu tiên và chỉ expire khi toàn bộ replay không có hit.
- Hậu kiểm setup replay các snapshot hợp lệ theo thời gian để không mất MFE/MAE hoặc kết luận `follow_through | failed` đã xảy ra trước timeout.
- AI request coalescing có subscriber độc lập: hủy một caller không abort request dùng chung; provider chỉ bị abort khi subscriber cuối cùng hủy.
- ZIP closed beta được tạo theo thứ tự file và timestamp commit ổn định, nên cùng một source state tạo byte-identical package.
- MAIN world không còn tự quét chart thêm một lần khi Alt-click; chỉ bridge có token/sequence từ isolated world được phép yêu cầu extraction.
- Debug RPC mặc định tắt. Live intent harness chỉ mở tạm bằng capability token có hạn trong profile E2E và xóa capability sau test.
- Report builder chỉ sinh báo cáo “sẵn sàng” khi verification JSON khớp version, source commit, package SHA-256 và toàn bộ gate bắt buộc.
- Setup mutation được serialize trong background; pending lifecycle alert có recovery và SSI outage được ghi health degraded thay vì tự expire setup/review.
- Timeframe được xác minh xuyên suốt bridge/history/engine; monthly `1M` dùng calendar month và WS retention có index theo symbol.

## Kiểm chứng bắt buộc

- `npm test`: 77 file JavaScript qua syntax, 43/43 regression pass.
- `powershell -NoProfile -ExecutionPolicy Bypass -File tools\check-release.ps1`: manifest, secret scan và diff hygiene pass.
- Brave live E2E: 11/11 flow pass bằng profile tạm; Signal Heatmap kiểm tra coordinate thật và renderer production bằng debug capability tạm, không dùng dữ liệu giả.
- Đóng gói từ worktree sạch, chạy lại package hai lần để đối chiếu SHA-256.
- Tạo release evidence bằng `tools\write-release-evidence.ps1` trước khi build DOCX.

## Ranh giới còn lại

- AI canary chỉ chạy khi có secret tạm được truyền an toàn và người kiểm thử chủ động chấp nhận gọi dịch vụ ngoài; đây không phải gate của lõi local-first.
- Realtime WS tick phụ thuộc giờ giao dịch và trạng thái feed iBoard. Evidence phải ghi machine verdict; ngoài giờ có thể là `partial_market_closed` nếu tap/schema/protocol evidence đầy đủ.
- SSI history/CafeF vẫn là adapter closed beta, chưa phải data feed có license, SLA và audit production.
- `postMessage` cùng trang không phải trust boundary tuyệt đối; bridge hiện giảm replay/duplicate và fail closed theo token/sequence, nhưng production cần kiến trúc dữ liệu độc lập hơn.
