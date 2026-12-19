# Báo cáo đóng gói FinPilot Closed Beta 0.12.0

**Ngày báo cáo:** 24/07/2026

**Phạm vi:** Chrome/Brave Manifest V3 trên SSI iBoard

**Trạng thái đề xuất:** Sẵn sàng phát hành closed beta có kiểm soát; chưa sẵn sàng quảng bá hiệu quả đầu tư hoặc bán đại trà.

## 1. Kết luận điều hành

FinPilot 0.12.0 đã hoàn thiện một vòng sản phẩm khép kín: người dùng phân tích nến, lưu setup, chờ điều kiện xác nhận hoặc bác bỏ, nhận cảnh báo, theo dõi hậu kiểm và tạo dataset có provenance. Đây là lõi sản phẩm đủ rõ để thử nghiệm với nhóm nhỏ.

Bản closed beta nên được dùng như **nhật ký quyết định có theo dõi và hậu kiểm**, không phải công cụ dự đoán chắc chắn hoặc tự động khuyến nghị mua bán. Mục tiêu của giai đoạn này là chứng minh người dùng có sử dụng vòng khép kín đều đặn và dữ liệu thu được đủ sạch để đánh giá, chưa phải chứng minh lợi nhuận.

## 2. Phạm vi chức năng đã đóng gói

### Trải nghiệm người dùng

- Chuyển đổi giao diện `F0` và `Pro` bằng một lựa chọn rõ ràng, có persistence sau reload.
- Alt-click trên chart để mở Battle Widget gắn với nến được chọn.
- Tách quan sát, suy luận, xác nhận và bác bỏ để tránh diễn giải quá mức từ một tín hiệu.
- Battle Beacon giới hạn số tín hiệu lịch sử và ưu tiên giao diện ít nhiễu.

### Setup Coach và Quality Lab

- Setup lưu `activation_at`, `evaluation_mode`, `strategy_version` và `input_digest`.
- Setup theo `bar_close` chỉ đánh giá bằng nến đóng sau thời điểm activation.
- Lifecycle hỗ trợ `watching`, `confirmed`, `invalidated`, `expired` và hậu kiểm sau kết quả.
- Review lưu MFE/MAE cùng checkpoint provenance.
- Quality Lab replay transition, thu phản hồi người dùng và đánh giá dataset theo từng strategy version.
- Readiness chỉ có ba trạng thái: `integrity_failed`, `insufficient_data`, `data_quality_ready`; mọi kết quả luôn ghi `profitability_supported: false`.

### Độ tin cậy nền và bảo mật

- Background xử lý expiry/timeout khi tab đóng, nhưng không dựng giá giả để xác nhận setup.
- Email dùng durable outbox, lease/recovery, stable event ID và kiểm tra webhook ACK.
- AI có cache theo fingerprint, TTL, request coalescing và giới hạn input.
- API key, email và webhook secret chỉ nhập tại Extension Options.
- Content UI nặng chỉ chạy ở top frame; iframe dùng bridge nhỏ.

## 3. Bằng chứng kiểm thử

Release gate đã chạy thành công trên profile Brave sạch ngày 24/07/2026:

- Kiểm tra cú pháp toàn bộ JavaScript runtime, test và CLI.
- Toàn bộ regression đã đăng ký đạt.
- Manifest xác nhận version `0.12.0`.
- Secret scan đạt và `git diff --check` không phát hiện lỗi whitespace.
- Live E2E đạt cho UI smoke, F0/Pro persistence, Extension Options, Battle Widget và Setup Coach.
- Setup Coach live đi qua `watching -> confirmed`, tạo đúng một alert trong kiểm tra đa cửa sổ, tạo review `tracking`, lưu feedback và export/replay Quality Lab thành công.
- Dataset live một record trả về `insufficient_data`, `explicit_provenance_rate = 1` và `profitability_supported = false` đúng thiết kế.
- AI thật được chủ động bỏ qua trong release E2E để không tiêu quota hoặc ghi secret vào automation.

## 4. Cấu trúc gói bàn giao

Gói ZIP dùng whitelist và chỉ chứa runtime extension, `README-CLOSED-BETA.md` và `PACKAGE-INFO.txt`. Gói không chứa:

- thư mục `tests`, `tools`, `integrations` hoặc tài liệu audit nội bộ;
- ảnh chụp E2E, profile trình duyệt, file export Quality Lab;
- `.env`, private key, API key, email hoặc webhook secret;
- lịch sử setup/review của người phát triển.

Mỗi lần đóng gói tạo đồng thời thư mục load-unpacked, ZIP và SHA-256 checksum. `PACKAGE-INFO.txt` ghi version, source commit, trạng thái worktree, thời gian UTC và danh sách file.

## 5. Kế hoạch vận hành closed beta

### Đối tượng và thời gian

- Nhóm nhỏ 3-10 người, ưu tiên người thực sự dùng SSI iBoard.
- Thời gian tối thiểu 2-4 tuần hoặc đến khi thu được 100-200 setup cùng strategy version.
- Không chạy quảng cáo đại trà và không đưa thông điệp cam kết lợi nhuận.

### Dữ liệu cần thu

- Tỷ lệ setup đi hết lifecycle thay vì bị bỏ dở.
- Tỷ lệ feedback `useful`, `uncertain`, `not_useful` theo source/timeframe/strategy.
- Coverage lifecycle, explicit provenance, metric replay và outcome.
- Lỗi integrity, setup trùng input, phân bố mã/timeframe và tỷ lệ nhóm lớn nhất.
- Phản hồi định tính: người dùng có hiểu điều kiện xác nhận/bác bỏ và có quay lại hậu kiểm hay không.

### Quy trình bảo toàn dữ liệu

- Export Quality Lab tối thiểu mỗi tuần và trước khi cập nhật extension/profile.
- Lưu export theo ngày, không sửa file cũ.
- Dùng batch audit và SHA-256 ledger khi gộp nhiều đợt export.
- Không gửi file export qua kênh công khai nếu có dữ liệu cá nhân hoặc cấu hình nhạy cảm.

## 6. Tiêu chí quyết định sau beta

**Có thể tiếp tục sang pilot trả phí khi:** dataset đạt `data_quality_ready`; không có integrity failure; người dùng hoàn thành vòng theo dõi/hậu kiểm đều đặn; và chuyên gia độc lập xác nhận cách gắn nhãn, rule cùng no-future-data audit.

**Cần tiếp tục beta khi:** dữ liệu sạch nhưng chưa đủ số lượng/coverage; một timeframe hoặc mã chiếm quá nhiều; hoặc người dùng chưa hiểu rõ xác nhận/bác bỏ.

**Dừng hoặc thiết kế lại khi:** lifecycle thường xuyên sai; export/replay phân kỳ; người dùng xem FinPilot như lệnh mua bán; hoặc chi phí AI/data vượt giá trị sử dụng thực tế.

## 7. Rủi ro và phần chưa hoàn tất

- Chưa test release gate bằng API AI thật; key từng chia sẻ qua chat nên được thu hồi và thay mới trước beta.
- Xác nhận/bác bỏ khi iBoard đóng cần data feed nền có license và SLA.
- `chrome.storage.local` và Apps Script chưa thay thế backend auth, billing, quota, backup và secret vault production.
- Chất lượng tín hiệu chưa có expert labeling và walk-forward đủ để kết luận hiệu quả đầu tư.
- Trước thương mại cần rà soát điều khoản dữ liệu, thông báo rủi ro và yêu cầu pháp lý liên quan đến nội dung tài chính.

## 8. Khuyến nghị

Phát hành đúng bản 0.12.0 cho nhóm closed beta nhỏ, khóa thông điệp sản phẩm ở vai trò nhật ký quyết định, thu dữ liệu có kỷ luật và chưa thêm nhiều tính năng mới. Ưu tiên tiếp theo là bằng chứng sử dụng thực tế, chất lượng dataset và đánh giá chuyên gia; chỉ đầu tư backend/data feed production sau khi vòng cốt lõi chứng minh có người dùng quay lại.
