# FinPilot 0.13.0 - Closed Beta Hardening

## Mục tiêu bản phát hành

0.13.0 hoàn thiện vòng khép kín của closed beta: đọc dữ liệu nến có provenance, tạo kế hoạch, chờ điều kiện trên nến đã đóng, gửi cảnh báo, ghi hậu kiểm và giữ lại bằng chứng để audit. Bản này vẫn là nhật ký quyết định local-first; không tự động đặt lệnh, không cam kết hiệu quả đầu tư và chưa mở dịch vụ public.

## Thay đổi chính

### Dữ liệu và lifecycle

- Candle Data Engine chuẩn hóa OHLCV, freshness, provenance, hợp nhất WS/DOM và bucket phiên Việt Nam; dữ liệu không đủ hoặc lệch schema bị loại bỏ.
- Background dùng SSI history để đánh giá setup `bar_close` khi tab iBoard không hoạt động, tạo review, evidence và lifecycle alert theo event ID ổn định.
- Setup Plan v2 có migration registry từ v1, journal quyết định, `cancelled`/`archived_at`, quota active và không xóa lịch sử vật lý.
- Arena v2 dùng `next_open`, stop/target, phí, slippage, manual exit và fail-safe gap; replay record deterministic được lưu để kiểm tra lại.

### F0/Pro và trải nghiệm

- F0/Pro là capability switch local dùng chung dữ liệu; F0 có onboarding ba bước: đọc nến, theo dõi setup, xem Radar.
- Battle Beacon giữ tối đa ba tín hiệu có thứ hạng và cho theo dõi setup chỉ với nến vừa đóng.
- Panel có dialog semantics, focus trap, trả focus về launcher, menu keyboard và style `focus-visible`.
- Trung tâm cảnh báo có trạng thái đã đọc, lọc `all/unread/strong/snoozed` và tạm hoãn một giờ; trạng thái được lưu trong `chrome.storage.local`.
- Fixture demo lỗi sẽ fail-closed và hiện badge `Demo`; đường SSI live vẫn có thể hoạt động độc lập.

### Bảo mật và chi phí

- AI có budget theo ngày, usage ledger không lưu payload, reservation chống request đồng thời và hủy request bằng `AbortController`.
- Log runtime được redaction email, bearer/API key, token bridge và nội dung nhạy cảm trước khi ghi console.
- TradingView bridge dùng token 256-bit từ Web Crypto, sequence và replay guard; WS batch có schema, channel, sequence và frame-count validation.
- CafeF và Google Apps Script chuyển sang `optional_host_permissions`; quyền chỉ được xin từ thao tác người dùng trong Options.
- Backup an toàn loại secret, bao gồm dữ liệu setup/Arena/alert UI/AI budget phù hợp; nút xóa toàn bộ cũng dọn cache và onboarding transient.

## Tương thích và migration

- Dữ liệu `finpilot-setup-plan-v1` được migrate fail-closed sang v2 khi đọc.
- Record sai schema, digest hoặc timestamp không được tự sửa để lọt vào dataset.
- Active setup bị giới hạn theo quota; khi đầy, UI yêu cầu archive/cancel setup cũ thay vì tự xóa.

## Kiểm chứng bắt buộc

- `npm test`
- `powershell -NoProfile -ExecutionPolicy Bypass -File tools/check-release.ps1`
- `git diff --check`
- Live E2E bằng profile Brave tạm; AI canary chỉ chạy khi truyền key qua biến môi trường tạm thời.

## Giới hạn còn lại

- SSI history/WS và CafeF vẫn là adapter closed beta, chưa phải data feed có license/SLA production.
- `chrome.storage.local` chưa thay thế backend auth, billing, quota đa tenant hoặc secret vault.
- Quality Lab chỉ nói về integrity/coverage của dataset; chưa chứng minh profitability hay prediction accuracy.
- Không deploy public, không đăng Chrome Web Store và không cấu hình dịch vụ trả phí trong phase này.
