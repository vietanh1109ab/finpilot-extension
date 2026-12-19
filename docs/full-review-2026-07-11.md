# Báo cáo review toàn bộ FinPilot Extension

Ngày kiểm thử: 11/07/2026  
Phiên bản: `0.6.2`  
Môi trường: Windows 10, Brave/Chromium `150.0.7871.114`, SSI iBoard thật  
Thư mục kiểm thử: `C:\FinPilotExtension`

## 1. Kết luận điều hành

FinPilot đã đủ tốt để trình diễn các luồng chatbot, quét bảng, từ điển, nguồn dữ liệu và dự đoán theo kịch bản. Tuy nhiên, bản hiện tại chưa nên gọi là bản demo đã khóa hoàn toàn vì luồng cốt lõi Alt-click chưa chạy được trong vòng kiểm thử này: iframe TradingView tải khung nhưng canvas không vẽ nến. Ngoài ra còn hai lỗi minh bạch dữ liệu có thể làm giám khảo mất niềm tin: fallback local vẫn bị gắn nhãn AI và nguồn fallback bị hardcode thành LPB dù đang phân tích FPT.

Khuyến nghị: sửa 3 lỗi chặn demo ở mục P0/P1, chạy lại một vòng smoke test, rồi tạo bản freeze mới.

## 2. Các lỗi phát hiện

| Mức | Vấn đề | Bằng chứng | Tác động | Đề xuất |
|---|---|---|---|---|
| P0 | Sai nguồn theo mã: FPT có thể hiện `Nguồn: mock LPB news demo` | Live follow-up FPT trả đúng số liệu FPT nhưng footer ghi LPB; chuỗi bị hardcode tại `content.js:5636` | Sai provenance, giám khảo có thể cho rằng hệ thống trộn dữ liệu giữa các mã | Tạo meta theo `symbol`, loại bỏ mọi tên mã hardcode khỏi builder dùng chung |
| P0 | Alt-click không tạo được widget trong profile test hiện tại | Modal FPT mở được, overlay Alt hiện đúng vùng; iframe TradingView có 11 canvas nhưng toàn bộ canvas trong suốt, click chỉ đi vào nhánh miss | Luồng demo quan trọng nhất bị chặn | Thêm health check `chartReady`, không cho Alt-click khi canvas/data layer chưa sẵn sàng; thêm retry/reload riêng iframe và fallback lấy bars trực tiếp từ API SSI cho demo |
| P1 | Fallback local vẫn gắn chip `AI` và tiêu đề `Yếu tố AI đã dùng` | Không có AI key nhưng phân tích mock vẫn hiện chip AI; logic tại `content.js:3703` và `content.js:4037` | Gây hiểu nhầm AI đã can thiệp | Thêm trường `analysis_engine: local | ai | ai_cache`; render nhãn theo trường này |
| P1 | Truy vấn lịch sử sâu quá chậm rồi thất bại | FPT ngày 25/02/2025 mất 36,5 giây rồi báo không có OHLCV | Trải nghiệm giống extension bị treo | Tổng timeout toàn luồng 8–10 giây; hiện tiến trình; ưu tiên gọi API lịch sử chính thức/demo cache thay vì nhiều vòng dò memory |
| P1 | Launcher không idempotent | Profile Brave có 4 tab iBoard sau nhiều lần chạy script | Dễ test nhầm tab, tốn tài nguyên, gây kết quả chập chờn | Script kiểm tra CDP 9223; nếu profile đã chạy thì focus/reuse tab iBoard thay vì mở tab mới |
| P1 | Điểm ranking quét bảng bị bão hòa | 5 mã đầu đều có `rank_score = 100`; công thức tại `content.js:6828` | Score không còn giúp so sánh các mã cùng nhóm | Chuẩn hóa score theo phân vị trong snapshot hoặc tách `pressure_score` và `data_quality_score` |
| P1 | Mock news vẫn chứa URL `example.com` | `mock_data.json:454` và các dòng tiếp theo | Nếu link mock lộ ra khi demo sẽ trông như dữ liệu giả thiếu kiểm soát | Không render link mock; thay bằng `demo_reference` hoặc chỉ dùng CafeF URL thật |
| P1 | Kênh `postMessage` chưa có nonce | MAIN/ISOLATED chỉ kiểm tra chuỗi `message.source`, không xác thực `event.source`/nonce | Script trang có thể giả payload bars trong môi trường cùng trang | Sinh nonce ở isolated world, bắt buộc echo nonce và kiểm tra `event.source === window` |
| P2 | Evidence của snapshot dùng câu dành cho nến | Live ACB hiện `Không có tin đủ điều kiện trước thời điểm nến` dù payload là snapshot bảng điện | Câu chữ không đúng ngữ cảnh | Render copy riêng cho live snapshot, candle, range và prediction |
| P2 | Khung dự đoán có thể gây hiểu nhầm | Query “tuần tới” hiển thị `Khung 1W` trong khi OHLCV mock nguồn là nến ngày | Lẫn horizon dự đoán với timeframe dữ liệu | Tách `data_timeframe: 1D` và `forecast_horizon: 1W` |
| P2 | `content.js` quá lớn | 7.652 dòng, 321 hàm, 287 KB | Khó regression, dễ phát sinh lỗi chéo UI/data/AI | Tách module: interaction, TradingView bridge, scanner, chat intent, evidence, renderers |

## 3. Ma trận kiểm thử

| Khâu | Kết quả | Số đo / bằng chứng |
|---|---|---|
| Cú pháp JavaScript | PASS | 6/6 file qua `node --check` |
| Manifest và mock JSON | PASS | JSON hợp lệ, không thiếu JS/CSS/options/background |
| Secret scan | PASS | Không tìm thấy key dạng `sk-...`; key chỉ đọc từ `chrome.storage.local` |
| Bản freeze | PASS | Toàn bộ source/runtime trước review giống `C:\FinPilotExtension_FREEZE_20260708_025427`; file báo cáo này là tài liệu mới duy nhất |
| Intent regression | PASS | 12/12 câu, gồm ACB live, RSI/MA, prediction, ngày và tháng lịch sử |
| Inject extension | PASS | Mỗi trang có đúng 1 root, toolbar/FAB/panel/widget tồn tại |
| Chat mở trong modal SSI | PASS | Modal FPT vẫn còn sau khi mở chatbot |
| Responsive desktop | PASS | 1920x951, 1366x768 và 1280x720 không tràn viewport |
| Từ điển | PASS | Bôi `RSI` hiện `Tra nghĩa`; popover 292x194, không tràn |
| Copy | PASS | Không hiện lúc loading; xuất hiện sau khi câu trả lời hoàn tất |
| Quét bảng | PASS có lưu ý | Đọc đủ 30 mã; adapter `ssi_ag_grid_scroll`; quality `good`; khoảng 1,6 giây; không NaN |
| Câu hỏi live ACB | PASS | Trả 1,87 giây; dùng snapshot ACB, có nguồn và độ tin cậy 25/100 |
| Drawer “Vì sao?” | PASS có lưu ý | Hiện nguồn, confidence, OHLCV/news; wording AI/local còn sai |
| Link CafeF | PASS | Nút nguồn mở đúng bài CafeF thật trong tab mới |
| Tin tương lai | PASS theo mẫu đã test | Cụm kết thúc 17/06 chỉ dùng tin ngày 11–14/06; code có guard `published_at <= candleTime` |
| Phân tích tháng mock | PASS | FPT tháng 6 trả khoảng 1 giây, 13 nến, RSI/hỗ trợ/kháng cự, không NaN |
| Dự đoán | PASS có lưu ý | 3 card cơ sở/tích cực/rủi ro, không cắt text; cần tách timeframe và horizon |
| Bộ nhớ hội thoại | PASS chức năng, FAIL provenance | Nhớ FPT qua câu hỏi tiếp; footer lại ghi nguồn LPB |
| Ngày cuối tuần | PASS | 15/02/2025 trả rõ không có OHLCV, không dùng tape hiện tại |
| Lịch sử sâu ngày giao dịch | FAIL | FPT 25/02/2025 mất 36,5 giây rồi không lấy được dữ liệu |
| Alt-click nến | FAIL trong môi trường test | Overlay hoạt động, nhánh miss hoạt động; không có pixel nến để tạo widget |
| API AI thật | CHƯA TEST | Profile sạch không có API key; không dùng lại key cũ để bảo vệ bản nộp |

## 4. Đánh giá dữ liệu và AI

- Cấu hình API hiện tại dùng endpoint chính thức `https://api.deepseek.com/chat/completions`, model `deepseek-v4-flash`. Model và tham số `thinking.type = disabled` hợp lệ theo tài liệu chính thức DeepSeek tháng 7/2026.
- API key không còn nằm trong source. Đây là đúng cho bản nộp; production vẫn nên chuyển lời gọi AI qua backend proxy vì `chrome.storage.local` không phải kho bí mật cấp production.
- Mock data hợp lệ về OHLCV và enum sentiment: FPT 15 nến, NVL 23 nến, LPB 9 nến; không có OHLCV sai biên, không có sentiment ngoài `panic | fomo | neutral`.
- Nguồn dữ liệu phải được phân tách rõ: `TradingView memory`, `SSI DOM snapshot`, `CafeF`, `mock OHLCV`, `local engine`, `AI`, `AI cache`. Hiện UI vẫn gộp local engine thành AI.

Tài liệu đối chiếu:

- DeepSeek Models & Pricing: https://api-docs.deepseek.com/quick_start/pricing
- DeepSeek Thinking Mode: https://api-docs.deepseek.com/guides/thinking_mode

## 5. Thứ tự sửa đề xuất

1. Sửa provenance: bỏ hardcode LPB và phân biệt local/AI/cache.
2. Thêm `chartReady` và fallback dữ liệu cho Alt-click; test thành công ít nhất 5 click trên 1D và 30m.
3. Giới hạn truy vấn lịch sử sâu còn tối đa 10 giây; không để chart bị đổi trạng thái/đen.
4. Làm launcher reuse đúng một tab/profile.
5. Sửa score scanner và wording evidence theo từng loại payload.
6. Sau khi pass, bump version lên `0.6.3`, tạo freeze mới và chạy lại checklist 4 luồng demo.

## 6. Kết luận nộp bài

Nếu phải demo ngay, chỉ dùng kịch bản ổn định: quét bảng 30 mã, hỏi live ACB/LPB, phân tích FPT tháng 6 bằng mock, mở “Vì sao?”, từ điển và card dự đoán. Chưa nên đặt Alt-click hoặc lịch sử sâu 2025 vào luồng trình diễn chính cho tới khi hai khâu này pass lại trên profile sạch.
