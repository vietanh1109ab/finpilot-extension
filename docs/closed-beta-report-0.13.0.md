# Báo cáo FinPilot Closed Beta 0.13.0

## 1. Kết luận phát hành

FinPilot 0.13.0 đã hoàn thiện vòng closed beta cốt lõi từ quan sát nến, lưu setup, đánh giá điều kiện, cảnh báo, hậu kiểm đến thu thập bằng chứng Quality Lab. Bản này **sẵn sàng phát hành cho nhóm thử nghiệm nhỏ có kiểm soát**, nhưng chưa sẵn sàng bán đại trà, quảng bá hiệu quả đầu tư hoặc vận hành như dịch vụ tài chính production.

- Phạm vi phát hành: load-unpacked trên Chrome/Brave, chạy cục bộ trên SSI iBoard.
- Không tự động đặt lệnh, không kết nối tài khoản giao dịch và không thực hiện giao dịch thật.
- Không deploy backend public, không đăng Chrome Web Store và không cấu hình dịch vụ trả phí trong giai đoạn này.
- F0/Pro là capability switch local dùng chung dữ liệu, chưa phải paywall hay entitlement thương mại.

## 2. Giá trị cốt lõi đã có

- **Setup lifecycle khép kín:** lưu kế hoạch theo schema v2, chờ nến đóng, xác nhận/bác bỏ, tạo alert, review và evidence có event ID ổn định.
- **Candle Battle và Battle Beacon:** tách quan sát khỏi suy luận, ghi rõ xác nhận/bác bỏ và chỉ giữ tối đa ba tín hiệu lịch sử có thứ hạng.
- **Arena v2:** replay nến lịch sử thật với `next_open`, stop/target, phí, slippage, thoát thủ công, gap fail-safe và scorecard kỷ luật.
- **Quality Lab:** giữ provenance, replay transition, phản hồi người dùng, MFE/MAE và gate `integrity_failed | insufficient_data | data_quality_ready`.
- **F0/Pro:** F0 có onboarding ba bước và giao diện gọn; Pro mở phân tích nâng cao, evidence và Quality Lab mà không tách dữ liệu người dùng.
- **Backup/restore:** xuất bản sao dữ liệu vận hành nhưng loại secret; restore kiểm tra schema trước khi ghi storage.

## 3. Dữ liệu và vận hành nền

- Candle Data Engine chuẩn hóa OHLCV, freshness và provenance; hợp nhất nguồn WS/DOM theo tuổi dữ liệu và fail-closed khi schema không hợp lệ.
- Radar ưu tiên tap SharedWorker/WebSocket; khi không có tick hợp lệ sẽ quay về DOM bảng giá. Radar chỉ hoạt động khi tab iBoard mở.
- Khi tab đóng, background thử đánh giá setup `bar_close` bằng SSI history API và vẫn xử lý expiry/timeout.
- SSI history, WS và CafeF hiện là adapter phục vụ closed beta; chưa có license, SLA hoặc cam kết availability production.
- Dữ liệu người dùng được lưu trong `chrome.storage.local`; chưa có đồng bộ tài khoản hoặc backend đa thiết bị.

## 4. Bảo mật, riêng tư và kiểm soát chi phí

- API key, email, webhook URL và shared secret chỉ nhập trong Extension Options; package và backup không chứa secret.
- AI runtime có budget theo ngày, usage ledger không lưu prompt, reservation cho request đồng thời, cancellation và redaction log.
- CafeF và Google Apps Script dùng optional host permissions và fail-closed khi quyền chưa được cấp.
- Bridge dùng token Web Crypto 256-bit, sequence, consume-once/replay guard; WS batch kiểm tra schema, channel, sequence và số frame.
- Package được tạo theo whitelist, quét secret trước và sau khi copy, sau đó sinh SHA-256 cho ZIP.

## 5. Kết quả kiểm chứng ngày 29/07/2026

- `npm test`: syntax **73 file** và regression **40/40 pass**.
- `tools/check-release.ps1`: manifest 0.13.0, secret scan và `git diff --check` đều pass.
- Full live E2E trên Brave profile tạm riêng: **10/10 script hoàn tất**; không thao tác chuột hoặc profile làm việc của người dùng.
- F0/Pro: chuyển mode, capability gate và persistence sau reload đều pass.
- Setup lifecycle: `watching -> confirmed`, alert, review, Quality Lab, feedback, export và multi-window đều pass.
- Arena FPT: tải 18 nến lịch sử, nhập stop/target hợp lệ, vào trade và kết thúc với scorecard 92/100 trong lần full suite.
- Intent routing: **15/15 pass**; kiểm tra hỏi mã hiện tại, thuật ngữ, prediction và lịch sử.
- Signal heatmap đọc được 53 vị trí nến; không có signal đủ điểm nên không vẽ marker, đúng hành vi fail-closed.
- WS live bắt được 11 frame PONG nhưng không có tick giá ngoài giờ giao dịch; kết quả được ghi là `PARTIAL`, không được diễn giải thành xác nhận đầy đủ data feed realtime.
- AI canary chưa chạy vì `FINPILOT_TEST_API_KEY` không có trong môi trường chạy an toàn. Đây không chặn vòng setup local; trước đợt beta có AI cần chạy canary bằng secret injection tạm thời, không ghi key vào command history hoặc source.

## 6. Rủi ro còn lại

- Request AI được coalesce chưa hỗ trợ hủy độc lập cho từng subscriber; hủy request gốc có thể ảnh hưởng các caller dùng chung promise.
- Bridge `postMessage` chạy trên cùng trang chỉ là lớp chống lỗi/replay, không phải trust boundary tuyệt đối trước mọi script cùng origin.
- WS live chưa được xác minh với tick giá thật trong giờ giao dịch và chưa có hợp đồng schema/feed với SSI.
- Quality Lab mới chứng minh integrity và coverage dữ liệu quan sát; chưa chứng minh profitability, prediction accuracy hoặc lợi thế đầu tư.
- Chưa có backend auth, billing, quota đa tenant, secret vault, đồng bộ đa thiết bị hoặc quy trình hỗ trợ production.
- Chưa có expert labeling đủ lớn, walk-forward validation độc lập, kiểm định no-future-data quy mô lớn và rà soát pháp lý thương mại.

## 7. Phạm vi closed beta đề xuất

- Nhóm nhỏ người dùng hiểu đây là công cụ nhật ký quyết định, không phải tín hiệu giao dịch tự động.
- Mục tiêu thu 100-200 setup cùng `strategy_version`, tối thiểu ba mã và hai timeframe, tránh tạo setup trùng để làm đẹp số liệu.
- Export Quality Lab định kỳ, lưu checksum và chỉ chia sẻ qua kênh riêng tư sau khi kiểm tra không có dữ liệu nhạy cảm.
- Theo dõi tỷ lệ setup có outcome/review hoàn tất, provenance explicit, transition replay match và phân bố mã/timeframe.
- Tạm dừng beta nếu phát hiện future-data leak, lifecycle sai trạng thái, package chứa secret hoặc restore làm hỏng dữ liệu hiện có.

## 8. Điều kiện trước thương mại hóa

- Thay adapter dữ liệu demo/closed beta bằng data provider có license, SLA, versioned schema và giám sát chất lượng.
- Xây backend đa tenant có auth, mã hóa secret, quota, audit log, backup và khả năng xóa dữ liệu theo chính sách.
- Hoàn thành expert labeling, walk-forward validation, kiểm thử realtime trong giờ giao dịch và đánh giá sai lệch theo nhóm người dùng.
- Rà soát pháp lý, nội dung cảnh báo rủi ro, chính sách riêng tư, điều khoản sử dụng và quy trình xử lý sự cố.
- Chỉ thiết kế billing/paywall và đăng Web Store sau khi các điều kiện dữ liệu, pháp lý và vận hành đạt yêu cầu.
