# FinPilot Demo Script 3 Phút

## Mục tiêu
Chứng minh FinPilot là lớp trợ lý AI nằm trên SSI iBoard, giúp F0 hiểu nhanh vì sao giá biến động, chọn mã cần soi sâu và biết AI đang dựa trên dữ liệu nào.

## Chuẩn bị trước demo
1. Mở Brave bằng profile demo sạch.
2. Load extension từ `C:\code\FinPilotExtension`.
3. Vào `https://iboard.ssi.com.vn/`.
4. Mở một mã dễ demo: `FPT`, `ACB` hoặc `LPB`.
5. Nếu cần AI thật, mở Extension Options và lưu AI API key local.

## Kịch bản bấm
### 0:00 - 0:30: Giới thiệu
Nói ngắn:
"Đây là extension FinPilot chạy trực tiếp trên SSI iBoard. Sản phẩm không thay thế bảng điện, mà thêm lớp giải thích giúp F0 hiểu dữ liệu đang nhìn."

### 0:30 - 1:10: Alt-click nến
1. Mở chart một mã.
2. Alt-click sát thân/râu một cây nến.
3. Widget nhỏ hiện cạnh điểm bấm.
4. Nói:
"FinPilot đọc OHLCV từ chart memory, không vẽ chart giả. Hệ thống tách điều quan sát được khỏi suy luận, cho biết bên mua hay bên bán chỉ đang tạm chiếm ưu thế và chỉ ra mốc xác nhận hoặc bác bỏ."

### 1:10 - 1:45: Chatbot hỏi theo ngữ cảnh
1. Mở nút AI góc dưới phải.
2. Hỏi: `phân tích FPT trong tháng 6/2026`
3. Nói:
"Chatbot dùng cùng một lõi thế trận với widget. Với cụm nến, hệ thống kể lại lợi thế đã chuyển từ bên mua sang bên bán hay ngược lại, thay vì chỉ đọc MA và RSI."

### 1:45 - 2:15: Vì sao AI nói vậy?
1. Bấm nút "Vì sao?" ở câu trả lời.
2. Chỉ vào nguồn chính, độ tin cậy, OHLCV/news/snapshot.
3. Nói:
"Mục này giúp kiểm chứng AI. Người dùng thấy rõ câu trả lời dựa trên OHLCV, bảng điện hiện tại, hay tin tức."

### 2:15 - 2:50: Quét bảng
1. Bấm `Quét bảng`.
2. Chỉ ranking ép giá/đỡ giá.
3. Nói:
"Quét bảng là snapshot realtime từ DOM SSI tại thời điểm bấm, dùng để sàng lọc nhanh mã cần mở chart xem sâu."

### 2:50 - 3:00: Chốt
Nói:
"Bản demo dùng mock/cache và dữ liệu chart đang tải. Bản production sẽ thay bằng data feed có license, database lịch sử và audit chống dùng dữ liệu tương lai."

## Câu nhấn mạnh khi bị hỏi
- Widget không phải chart giả, nó dùng chart thật của SSI/TradingView.
- Quét bảng không phải dữ liệu lịch sử, mà là ảnh chụp bảng điện hiện tại.
- AI không được dùng tin tương lai trong phân tích nến quá khứ.
- FinPilot không tuyên bố biết danh tính cá mập hay ý đồ thao túng từ OHLCV.
- Khối lượng chỉ xác nhận mức độ tham gia; hướng thắng thua còn phải đọc cùng thân nến, râu nến, vị trí đóng cửa và bối cảnh.
- API key không nằm trong source nộp bài, chỉ lưu local trên máy demo.
