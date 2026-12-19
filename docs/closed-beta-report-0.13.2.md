# Báo cáo FinPilot Closed Beta 0.13.2

## 1. Kết luận

FinPilot 0.13.2 hoàn thiện bản hardening cho vòng closed beta local-first: dữ liệu nến, setup, lifecycle, cảnh báo, hậu kiểm, Quality Lab và Arena tiếp tục chạy thành một vòng khép kín. Bản này phù hợp phát hành cho nhóm thử nghiệm nhỏ có kiểm soát sau khi release evidence khớp source commit và package checksum; chưa phù hợp bán đại trà, quảng bá hiệu quả đầu tư hoặc vận hành như dịch vụ tài chính production.

## 2. Vòng sản phẩm đã khép kín

- Candle Battle tách quan sát, suy luận, điều kiện xác nhận và điều kiện bác bỏ từ OHLCV có provenance.
- Widget và Battle Beacon tạo `setup_plan`, lưu local, theo dõi lifecycle và đưa trạng thái vào trung tâm Kế hoạch.
- Radar/feed/SSI history cung cấp snapshot; transition tạo alert, review và evidence Quality Lab có thể replay.
- Arena dùng chuỗi nến lịch sử thật, giấu tương lai, hỗ trợ entry mode, stop/target, phí, slippage và manual exit.
- F0 và Pro dùng chung dữ liệu/lifecycle nhưng capability được khóa trước khi gọi AI hoặc export nâng cao.

## 3. Hardening trong 0.13.2

- Background replay setup theo thứ tự thời gian sau downtime, bỏ nến trước activation và dừng tại confirm/invalidate đầu tiên trước expiry.
- Review replay snapshot sau lần cập nhật gần nhất để giữ MFE/MAE và transition đầu tiên trước timeout.
- AI coalescing tách cancellation của từng subscriber và chỉ abort provider khi không còn caller nào chờ.
- MAIN world bỏ đường Alt-click trực tiếp không credential; bridge hợp lệ vẫn dùng token, sequence và replay guard.
- Debug RPC mặc định không được cài. Intent live test chỉ mở capability token tạm trong profile E2E và tự xóa sau kiểm thử.
- Packaging dùng file order và commit timestamp ổn định; hai lần build cùng source tạo ZIP byte-identical.
- DOCX builder yêu cầu verification JSON khớp version, commit, package SHA-256, các gate bắt buộc và WS/AI machine evidence.
- Setup mutation/review/quality được serialize trong background; pending email lifecycle có recovery sau service-worker suspension và sanitizer giữ nguyên provenance setup.
- Snapshot lifecycle fail-closed khi thiếu/sai timeframe; `1M`/`M` dùng tháng lịch, WS giữ retention theo symbol và health UI báo degraded khi SSI history tạm unavailable.
- Signal Heatmap live kiểm tra coordinate snapshot thật, bridge leak, toolbar toggle và renderer production qua debug capability tạm có token/hạn dùng; hook mặc định bị tắt.

## 4. Kiểm chứng release

- Syntax pass cho 77 file JavaScript runtime, tool và test trong repository.
- 43/43 offline regression pass, bao phủ setup/review lifecycle, SSI history, alert concurrency, AI budget/cache/cancellation, bridge, WS, privacy, backup, Arena, Quality Lab và package reproducibility.
- Release check pass Manifest V3/version 0.13.2, secret scan và `git diff --check`.
- 11/11 Brave live E2E flow pass bằng profile tạm, cửa sổ ẩn và CDP; không chiếm chuột hoặc profile làm việc của người dùng. Signal flow dùng nến chart thật và coordinate mapping thật; khi snapshot tự nhiên không đủ điểm, renderer probe có token/hạn dùng kiểm tra production DOM với ngưỡng thử nghiệm rõ ràng.
- AI canary được ghi `skipped_no_secret` khi không có kênh secret injection an toàn hoặc không được phép gọi dịch vụ ngoài; lõi local-first không phụ thuộc gate này.
- WS live bắt được 11 frame/PONG từ SharedWorker nhưng không có tick giá ngoài giờ giao dịch, nên được ghi `partial_market_closed` sau khi tap/schema/fallback pass.

## 5. Artifact và khả năng tái tạo

- Package chỉ chứa runtime whitelist, README closed beta và `PACKAGE-INFO.txt`; không chứa test, tool, integration mẫu, key, email, webhook secret hoặc dữ liệu setup người dùng.
- `PACKAGE-INFO.txt` ghi source commit, trạng thái worktree và commit timestamp; checksum SHA-256 đi kèm ZIP.
- Report chỉ được build sau khi `tools/write-release-evidence.ps1` chạy lại full release check cùng live E2E trên worktree sạch, có WS/AI machine verdict và gắn checksum package thực tế.

## 6. Rủi ro còn lại

- SSI history và feed nội bộ iBoard không có hợp đồng license/SLA cho production; downtime dài vẫn phụ thuộc độ đầy đủ dữ liệu nhà cung cấp.
- API key lưu local phù hợp closed beta cá nhân, không thay thế backend proxy, quota theo user và secret vault.
- `postMessage` cùng trang không tạo trust boundary tuyệt đối; token/sequence hiện giảm request giả, replay và duplicate nhưng không thay thế kiến trúc backend độc lập.
- Dataset readiness chỉ chứng minh dữ liệu đủ sạch để audit lifecycle/outcome quan sát được, không chứng minh tỷ lệ thắng, lợi nhuận hoặc khả năng dự báo.
- Trước thương mại cần expert labeling, walk-forward/no-future-data audit, rà soát pháp lý, chính sách riêng tư và quy trình xử lý sự cố.

## 7. Bước tiếp theo trong closed beta

- Phân phối cho nhóm nhỏ, thu 100-200 setup cùng `strategy_version`, tối thiểu ba mã và hai timeframe.
- Ghi nhận lỗi adapter, false alert, ca lifecycle bất đồng và feedback F0/Pro; không xóa có chọn lọc ca xấu.
- Chỉ cân nhắc backend/public release sau khi dữ liệu, pháp lý, quota, auth và vận hành production có owner rõ ràng.
