# Báo cáo review end-to-end FinPilot Extension

Ngày kiểm thử cuối: 13/07/2026  
Phiên bản ban đầu: `0.6.3`; bản lọc tin/mức dữ liệu: `0.6.4`; bản cài key: `0.6.5`; bản giao diện hợp nhất: `0.7.0`; bản compact/Radar: `0.8.0`; bản Radar theo khối lượng và chống spam: `0.9.0`  
Môi trường: Windows, Brave/Chromium, SSI iBoard thật  
Thư mục bản nộp: `C:\FinPilotExtension`

## 1. Kết luận

FinPilot đã đạt trạng thái **đủ ổn định để demo**. Bốn luồng chính đều chạy end-to-end trên iBoard thật: Alt-click nến, phân tích AI, chatbot lịch sử và quét 30 mã. Các lỗi chặn demo của báo cáo 11/07 đã được sửa: lấy sai timeframe từ TradingView cache, Alt-click hụt nến, lịch sử sâu treo, nguồn LPB hardcode, local bị gắn nhãn AI, ranking bão hòa và launcher mở nhiều tab.

Bản này vẫn là prototype/demo. Fallback lịch sử SSI và CafeF chưa có SLA hay hợp đồng dữ liệu; API key lưu trong `chrome.storage.local` chỉ phù hợp máy demo, không phù hợp production.

## 2. Kết quả kiểm thử cuối

| Khâu | Kết quả | Bằng chứng |
|---|---|---|
| Cú pháp JavaScript | PASS | `content.js`, `content-main.js`, `content-isolated.js`, `background.js` qua `node --check` |
| Static regression | PASS | Manifest, permission SSI API, secret scan, mock OHLCV, provenance và timezone hợp lệ |
| Intent regression | PASS | 15/15 câu: live market, thuật ngữ, dự đoán, ngày/tháng lịch sử |
| Giao diện hợp nhất | PASS | Một launcher; không còn toolbar/FAB cũ; chat chính, menu trang con và widget thu gọn không tràn ngang |
| Compact chat và Radar | PASS | Panel 320×460, menu trang con, Radar local không cuộn bảng và webhook email cấu hình local |
| Alt-click nến thật | PASS | Click đúng pixel thân nến FPT; widget local hiện dưới 0,7 giây |
| Đồng bộ timeframe | PASS | Cache 1 phút được gom thành đúng nến 30 phút; 179 nến bối cảnh, không NaN |
| AI thật trong widget | PASS | Trang 2 hoàn tất khoảng 3,65 giây; dùng đúng 14:00 UTC+7, không còn gọi là 7h |
| Đóng widget | PASS | Nút `×` ẩn widget; modal SSI vẫn mở |
| Chatbot lịch sử sâu | PASS | FPT 15/02/2025 tự nhận cuối tuần, dùng phiên 14/02/2025, trả OHLCV và nguồn trong 6,66 giây |
| Quét bảng | PASS | Đủ 30 mã; nguồn `ssi_ag_grid_scroll`; chất lượng `good`; score phân hóa |
| Dữ liệu an toàn | PASS | Không có `NaN`; news bị chặn nếu sau thời điểm nến; tape hiện tại không dùng giải thích nến cũ |
| Tin tức cho cụm nến | PASS | Cụm TradingView được ghép snapshot CafeF đủ điều kiện và gọi bổ sung CafeF trước khi gửi AI; link nguồn thật được giữ lại |
| Secret trong source | PASS | Không có chuỗi API key dạng `sk-`; key chỉ ở local storage của profile demo |

## 3. Sửa lỗi đã hoàn tất

| Vấn đề cũ | Cách sửa | Trạng thái |
|---|---|---|
| TradingView có 4 nến hiển thị nhưng cache 4.519 nến làm mất logical index | Tách `coordinateBars` khỏi bars phân tích, ghép bằng timestamp | Đã sửa |
| Cache 1 phút bị dùng dưới nhãn 30 phút | Thêm `alignBarsToTimeframe()` để gom OHLCV về timeframe chart | Đã sửa |
| Canvas không render khi Brave chạy nền | Tắt background throttling trong launcher demo | Đã sửa |
| Lịch sử 2025 mất hơn 30 giây rồi lỗi | Thêm fallback SSI chart history API, timeout có giới hạn và cache local | Đã sửa |
| FPT có thể hiện nguồn mock LPB | Nguồn mock dựng theo symbol hiện tại | Đã sửa |
| Phân tích local bị gắn chip AI | Tách nhãn `Phân tích local`, `AI`, `AI cache` | Đã sửa |
| AI đọc 07:00 UTC thành giờ giao dịch | Gửi `clicked_time_local`, timezone Asia/Ho_Chi_Minh và đổi cache AI sang v4 | Đã sửa |
| Scanner có nhiều score 100 | Chuẩn hóa điểm theo biến động, mất cân bằng và hướng giao dịch | Đã sửa |
| Launcher mở thêm tab mỗi lần chạy | Reuse tab/profile CDP 9223 hiện có | Đã sửa |
| Mock news mở `example.com` | Xóa URL giả; chỉ link nguồn thật khi có | Đã sửa |
| Cụm nến luôn báo `0 tin` dù LPB có tin CafeF | Gắn `news` theo khoảng cụm, bổ sung CafeF trước AI và vô hiệu cache câu trả lời cũ | Đã sửa |
| Bài quảng bá thẻ ACB bị coi là `market_context` | Nhận diện promotion/PR trước macro, bỏ regex `tín dụng` chung, thêm impact score và bộ lọc phòng thủ phía payload; vô hiệu cache cũ | Đã sửa |
| Bài trường học FPT bị dùng như tin tác động giá | Loại nội dung giáo dục/PR nếu không có số liệu tài chính trọng yếu; không coi chữ `chủ tịch` đơn lẻ là giao dịch cổ đông | Đã sửa |
| `90/100` dễ bị hiểu là xác suất dự đoán đúng | Đổi thành `Mức dữ liệu: Tốt/Khá/Hạn chế`, bỏ phần trăm và ghi rõ đây không phải xác suất đúng | Đã sửa |
| Phải mở Extension Options để nhập API key | Tích hợp cài đặt vào panel, lưu/xóa key và tự kiểm tra kết nối ngay trên iBoard | Đã sửa |
| Nhiều nút nổi và lịch sử chồng lên vùng chat | Gom vào một launcher và một panel ba tab; cài đặt tích hợp; scan/history cuộn dọc | Đã sửa |

## 4. Đánh giá câu trả lời AI cuối

AI dùng đúng mã FPT, nến 30 phút lúc 14:00 ngày 10/07, OHLC `71.2/71.3/70.7/70.9`, khối lượng `2,47M`, RSI và vùng hỗ trợ. Nội dung ngắn, tiếng Việt có dấu, không đưa cam kết mua/bán chắc chắn. Câu trả lời lịch sử công khai rõ ngày hỏi không giao dịch và phiên thay thế, kèm dòng OHLCV xác định trước phần diễn giải AI.

Lưu ý: số lịch sử do SSI trả có thể thay đổi khi nhà cung cấp điều chỉnh giá/cổ tức. Test phải kiểm tra ngày, cấu trúc OHLCV và nguồn; không khóa cứng một bộ giá cũ.

## 5. Rủi ro còn lại

| Mức | Rủi ro | Hướng production |
|---|---|---|
| P1 | SSI chart history endpoint chưa phải data feed có license/SLA | Ký data provider; ingest vào PostgreSQL/TimescaleDB |
| P1 | API key trong extension có thể bị người dùng máy đọc được | Chuyển gọi AI qua backend proxy, quota theo user/session |
| P1 | Scanner vẫn phụ thuộc DOM/AG Grid của SSI | Duy trì adapter + fallback selector + telemetry chất lượng |
| P2 | MAIN/ISOLATED `postMessage` chưa có nonce | Sinh nonce theo tab, kiểm tra `event.source` và schema payload |
| P2 | CafeF crawling có thể đổi HTML hoặc bị giới hạn | Dùng news API/licensed feed; CafeF chỉ là nguồn demo |
| P2 | `content.js` còn lớn và nhiều trách nhiệm | Tách interaction, scanner, chat, evidence và renderer thành module |

## 6. Kịch bản demo khuyến nghị

1. Mở FPT trên iBoard, giữ Alt và click đúng thân nến.
2. Chỉ nhanh OHLCV, RSI, hỗ trợ/kháng cự và 179 nến bối cảnh.
3. Bấm mũi tên để mở phân tích AI; mở `Vì sao?` khi cần chứng minh nguồn.
4. Hỏi chatbot: `Phân tích FPT ngày 15/02/2025` để demo xử lý ngày cuối tuần.
5. Bấm `Quét bảng` để hiển thị ranking 30 mã từ snapshot hiện tại.

## 7. Quyết định nộp bài

**Có thể nộp và trình diễn phiên bản 0.9.0.** Không gọi đây là hệ thống giao dịch production; mô tả đúng là trợ lý giải thích dữ liệu cho F0, có dữ liệu thật ở chart/snapshot, AI theo yêu cầu, Radar khi iBoard đang mở và fallback demo được ghi nguồn rõ ràng.
