# FinPilot Demo Test Checklist

## 1. Load extension
- [ ] Brave mở bằng profile demo sạch.
- [ ] Extension `FinPilot Closed Beta for SSI iBoard` version `0.13.2` đang bật.
- [ ] Truy cập được `https://iboard.ssi.com.vn/`.
- [ ] Chỉ có một launcher `FinPilot` hiển thị.

## 2. Alt-click nến
- [ ] Mở modal/chart một mã như `FPT`, `ACB`, `LPB`.
- [ ] Alt-click sát thân/râu nến.
- [ ] Widget hiện trong dưới 1 giây nếu chart memory sẵn sàng.
- [ ] Widget ghi đúng mã, khung đang hiển thị, OHLCV.
- [ ] Widget nêu rõ thế trận mua - bán, cường độ, bằng chứng, điều kiện xác nhận và điều kiện bác bỏ.
- [ ] Với ba nến cùng nghiêng mua hoặc bán, `Battle Shift` ghi đúng phe đang giữ thế; fixture đối xứng phải cho kết quả đối xứng.
- [ ] Sau hai nến một phe giữ lợi thế, nến thứ ba đổi phe hoặc cân bằng phải lần lượt hiện `phản công` hoặc `hụt lực` trong tiêu đề/lý do khi shift đủ điều kiện.
- [ ] `Battle Shift` được mô tả là diễn biến 3 nến đã xảy ra, không phải dự đoán hoặc tín hiệu đảo chiều chắc chắn.
- [ ] `Xem dữ liệu` mới hiện OHLCV, MA/RSI, hỗ trợ/kháng cự và giới hạn suy luận.
- [ ] Alt-click một nến lịch sử, mở `Lịch sử` rồi mở lại mục vừa tạo; nút `Vì sao?` vẫn hiện đúng mã, khung, OHLCV và thế trận đã lưu.
- [ ] Evidence lịch sử chỉ có nến không sau nến được chọn, có audit no-future và không chứa order book/tape hiện tại.
- [ ] Tạo hơn 5 phân tích; lịch sử chỉ giữ 5 mục mới nhất và mỗi mục vẫn mở lại được.
- [ ] Alt-click vào vùng trống hiện toast hướng dẫn, không im lặng.
- [ ] Bấm `x` đóng widget được.

## 3. Chatbot
- [ ] Bấm launcher `FinPilot`; panel responsive, không vượt viewport và không có cuộn ngang.
- [ ] Nút `×`, phím `Esc` và bấm lại launcher đều đóng panel; modal SSI vẫn mở.
- [ ] Hỏi `RSI là gì?`, chatbot trả lời thuật ngữ, không lẫn sang phân tích mã.
- [ ] Hỏi `điều tra cho tôi mã ACB ngày hôm nay`, chatbot phân tích snapshot hiện tại, không trả lời MA.
- [ ] Mở modal `FPT`, hỏi `ACB`; nếu `ACB` có trên bảng thì dùng đúng snapshot `ACB`, nếu không thì báo chưa đọc được; không dùng số `FPT`.
- [ ] Hỏi `phân tích FPT trong tháng 6/2026`, chatbot dùng OHLCV/mock nếu có.
- [ ] Streaming hiển thị từng phần, không chờ full response mới hiện.
- [ ] AI không khẳng định cá mập/tổ chức đang gom, xả hoặc thao túng chỉ từ OHLCV.
- [ ] AI nói khối lượng là mức độ tham gia, không tự coi khối lượng cao là bên mua hoặc bên bán thắng.

## 4. Quét bảng
- [ ] Mở menu `•••`, chọn `Quét bảng`.
- [ ] Kết quả trả nhanh, không gọi AI.
- [ ] Có ranking ép giá/đỡ giá/giằng co.
- [ ] Có lý do từng mã.
- [ ] Trong `Vì sao?`, nguồn ghi là ảnh chụp bảng điện hiện tại.

## 4A. Cụm nến và vùng tín hiệu
- [ ] Khi mở chart, công tắc `Tín hiệu OFF` hiển thị trực tiếp trên toolbar mà không cần mở menu chatbot.
- [ ] Khi `OFF`, không hiển thị legend hoặc vạch tín hiệu; khi bấm `ON`, legend `Mua/Bán/Giằng co · 1 xem trước` mới xuất hiện.
- [ ] Kéo Alt qua nhiều nến; câu trả lời mô tả lợi thế đổi bên theo thứ tự thời gian.
- [ ] Bật vùng tín hiệu lịch sử; legend gồm mua chiếm ưu thế, bán chiếm ưu thế và giằng co.
- [ ] Bấm marker mở đúng nến lịch sử, không dùng nến sau thời điểm marker.
- [ ] Kéo chart sang trái để tạo khoảng trống bên phải; marker cuối không bị đẩy vào vùng future whitespace và mép phải không vượt quá nửa spacing sau nến cuối.
- [ ] Zoom in/zoom out chart; marker bám lại đúng tâm nến theo coordinate snapshot mới.
- [ ] Pan chart theo cả hai hướng; heatmap làm mới mapping, không giữ tọa độ của viewport cũ.
- [ ] Battle Beacon chỉ hiển thị tối đa 3 điểm; số `1` là tín hiệu ưu tiên và mỗi beacon đều bám đúng một nến có thật.
- [ ] Đổi `1D/5D/1M` hoặc timeframe trong iframe TradingView; beacon cũ biến mất ngay, hiện `Đang đổi khung biểu đồ...` rồi dựng lại từ snapshot mới.
- [ ] Widget mở từ beacon không che chính beacon vừa bấm.
- [ ] Khi không đủ dữ liệu hoặc không có tín hiệu đủ rõ, chỉ hiện trạng thái tương ứng, không vẽ cột màu giả.

## 5. Vì sao AI nói vậy?
- [ ] Bấm nút `Vì sao?` trên câu trả lời.
- [ ] Panel hiển thị nguồn chính.
- [ ] Panel hiển thị độ tin cậy và lý do.
- [ ] Nếu có tin tức, hiện link nguồn tin có thể bấm.
- [ ] Nếu là snapshot bảng điện, UI ghi rõ đây là dữ liệu hiện tại, không phải lịch sử.

## 6. API key
- [ ] Source không chứa chuỗi `sk-`.
- [ ] Nếu cần AI thật, key được lưu trong trang Extension Options; DOM iBoard không chứa key hoặc webhook secret.
- [ ] Xóa key trong Cài đặt trước khi nộp profile demo.

## 7. Radar và email
- [ ] Mở menu `•••`, chọn `Cảnh báo`.
- [ ] Bật Radar; launcher đổi trạng thái nhưng bảng điện không tự cuộn.
- [ ] Khi tab bị ẩn, Radar không lấy snapshot mới.
- [ ] Một luật tạo mức `Chú ý`; từ hai luật tạo mức `Mạnh`.
- [ ] Cùng mã và luật không cảnh báo lại trong 15 phút.
- [ ] Mở Extension Options, nhập email, Google Apps Script URL `/exec` và shared secret rồi bấm `Gửi mail thử`.
- [ ] Nếu chưa cấu hình, UI báo lỗi dễ hiểu, không hiện lỗi message port.
- [ ] Email cảnh báo ghi rõ nguồn `SSI DOM snapshot` và không có khuyến nghị mua/bán.

## 8. Chế độ F0 và Pro
- [ ] Lần đầu vào F0 hiện onboarding ba bước; Next/Back/Skip, focus trap và `Esc` hoạt động, reload không tự mở lại khi đã hoàn thành.
- [ ] F0 vẫn dùng được thuật ngữ, một nến, quét bảng, Radar và theo dõi setup.
- [ ] F0 chặn phân tích cụm/khoảng, ba kịch bản, evidence đầu vào và Setup Analytics trước khi gọi AI/export.
- [ ] Pro hiển thị Quality Lab, MFE/MAE, breakdown, evidence và mở chi tiết widget mặc định.
- [ ] Chuyển F0/Pro không xóa setup, review, history hoặc cấu hình Radar.
- [ ] Reload giữ đúng mode; mode không hợp lệ fail closed về F0.
- [ ] Menu dùng được bằng `ArrowUp`, `ArrowDown`, `Home`, `End`; đóng panel trả focus về launcher.

## 8A. Đấu trường nến
- [ ] Menu `•••` có mục `Đấu trường nến`; mở ra ô nhập mã.
- [ ] Nhập `FPT` rồi `Bắt đầu`; hiện chuỗi nến ngày lịch sử, không lộ nến tương lai.
- [ ] Mã không hợp lệ hoặc chuỗi quá ngắn báo lỗi rõ ràng, không im lặng.
- [ ] Chọn `next_open` hoặc `decision_close`, điền stop/target/phí/slippage rồi `Mua`/`Bán`; `Bỏ qua` ra điểm ngay.
- [ ] `Mở nến tiếp theo` cập nhật MFE/MAE và tự chốt khi chạm stop/target hoặc đủ số nến giữ tối đa; thoát thủ công hoạt động.
- [ ] Điểm nằm trong 0-100, có breakdown và ghi rõ đây là luyện tập, không phải khuyến nghị.
- [ ] `Phiên mới`/`Chơi phiên khác` bốc lại phiên; không cần đang trong giờ giao dịch.

## 9. Dataset Quality Lab
- [ ] Quality Lab hiển thị tiến độ thu dữ liệu và không gọi `data_quality_ready` là tỷ lệ thắng.
- [ ] Export JSON replay được bằng `tools/replay-setup-quality.js`.
- [ ] Export nhỏ hợp lệ trả exit code `2` và trạng thái `insufficient_data`.
- [ ] Export bị sửa/malformed trả exit code `1` và trạng thái `integrity_failed`.
- [ ] Dữ liệu mới có `provenance_origin: explicit`; review mới có `metric_provenance`.
- [ ] Breakdown Pro tách theo mã, timeframe, source và strategy version.

## 10. Hardening 0.13.2
- [ ] Alert hỗ trợ đã đọc/chưa đọc, lọc `all/unread/strong/snoozed`, snooze một giờ và giữ trạng thái sau reload.
- [ ] Active setup đạt quota thì chặn tạo mới và yêu cầu cancel/archive; không tự xóa lịch sử cũ.
- [ ] Fixture demo sai schema bị tắt với badge rõ ràng, nhưng đường dữ liệu SSI live vẫn hoạt động.
- [ ] Background SSI history replay setup/review theo thứ tự thời gian khi tab đóng, bỏ nến trước activation/update, dừng ở transition đầu tiên và chỉ timeout sau replay no-hit.
- [ ] Backup không chứa API key, email, webhook URL hoặc shared secret; restore sai schema fail closed.
- [ ] Optional permission CafeF/Google Apps Script chỉ được xin từ thao tác người dùng và thiếu API quyền phải fail closed.
- [ ] AI budget tính reservation theo output token; hủy một subscriber không abort caller dùng chung, hủy subscriber cuối abort đúng một provider và không ghi success sau abort.
- [ ] Bridge từ chối token/sequence replay, không còn direct Alt-click duplicate; debug RPC mặc định tắt và chỉ mở tạm bằng capability token trong profile E2E.
- [ ] Package build hai lần từ cùng source cho SHA-256 giống nhau; report builder từ chối evidence sai version/commit/checksum/gate.
- [ ] Setup snapshot thiếu/sai timeframe bị từ chối; lịch sử `1M` dùng đúng tháng lịch và không gắn nhãn lại timeframe request.
- [ ] Hai mutation setup đồng thời không làm mất plan/evidence; pending lifecycle email được phục hồi sau service-worker suspension.
- [ ] SSI outage hiện banner degraded, giữ nguyên trạng thái setup/review và tự retry ở background.

## Lệnh kiểm tra nhanh
```powershell
Set-Location C:\code\FinPilotExtension
npm test
powershell -NoProfile -ExecutionPolicy Bypass -File tools\check-release.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tools\run-live-e2e.ps1
git diff --check
```
