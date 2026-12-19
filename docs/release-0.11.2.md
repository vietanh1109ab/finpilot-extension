# FinPilot 0.11.2 - Khôi phục giao diện chat

## Thay đổi

- Khôi phục màn hình chat gọn với tiêu đề `Trợ lý F0`.
- Gỡ màn hướng dẫn Candle Battle lớn khỏi panel; engine và widget Alt-click vẫn được giữ nguyên.
- Hiện nhãn `Sẵn sàng phân tích nến` cạnh bong bóng AI trong 5 giây rồi tự ẩn.
- Khôi phục dòng phụ `Hỏi nhanh, giải thích gọn` trong header.
- Câu chào ngắn như `ê`, `alo`, `chào` được trả lời ngay cả khi AI chưa kết nối.
- Chat AI tự thử lại bằng request không stream nếu kết nối streaming thất bại.
- Khóa nguồn dữ liệu live theo đúng mã được hỏi: chỉ dùng modal trùng mã, nếu không thì dùng đúng dòng bảng điện; tuyệt đối không gắn số liệu mã đang mở cho một mã khác.
- Lịch sử Candle Battle lưu kèm evidence để khi mở lại vẫn xem được `Vì sao?`, OHLCV và thế trận tại thời điểm phân tích.
- Evidence lịch sử được cắt tại nến đã chọn, có audit no-future, không lưu order book/tape hiện tại và giữ payload dưới 30KB.
- Bổ sung `Battle Shift` để mô tả diễn biến lợi thế mua - bán trong 3 nến gần nhất: giữ thế, phản công hoặc hụt lực.
- `Battle Shift` chỉ tóm tắt OHLCV đã xảy ra, không phải dự đoán hay khẳng định giá chắc chắn đảo chiều.
- Heatmap tín hiệu dùng tọa độ nến do TradingView serialize theo từng snapshot, nên marker không còn bị kéo vào khoảng trắng tương lai khi chart có right offset, zoom hoặc pan.
- Battle Beacon chỉ hiển thị tối đa 3 tín hiệu có chất lượng cao, xếp hạng theo độ rõ, độ mới và sự đa dạng thay vì cố gắng lấp đầy biểu đồ.
- Marker được thu gọn sát trục thời gian; tín hiệu ưu tiên được phân cấp rõ nhưng không chắn nến hoặc khối lượng.
- Mỗi beacon có thêm một vạch dọc mảnh, trong suốt bám đúng tâm nến để dễ nhận biết khi zoom xa; legend được đưa lên khoảng trống của toolbar TradingView trên chart rộng.
- Công tắc `Tín hiệu ON/OFF` luôn nằm trực tiếp trên toolbar chart; legend chỉ mở khi bật và có nhãn `1 xem trước`, không còn giấu luồng chính trong menu chatbot.
- Khi đổi timeframe/range, zoom hoặc pan, marker cũ bị xóa ngay và chỉ dựng lại sau snapshot tọa độ mới; thao tác trong iframe TradingView được chuyển qua frame bridge.
- Nếu chart chưa đủ dữ liệu, chưa có mapping tin cậy hoặc không có tín hiệu đủ rõ, UI hiển thị trạng thái fail-closed thay vì vẽ marker ước lượng.

## Nguyên tắc

Candle Battle là năng lực nổi bật của sản phẩm, nhưng không chiếm màn hình chat. Người dùng vẫn có thể trò chuyện tự nhiên; phân tích nến được kích hoạt bằng `Alt + Click` trên biểu đồ.
