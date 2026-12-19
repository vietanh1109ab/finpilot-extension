# FinPilot 0.11.0 - Báo cáo hoàn thiện lõi phân tích nến

## Kết luận
FinPilot đã chuyển từ cách gắn nhãn dựa nhiều vào MA/RSI sang một lõi thống nhất đọc cây nến như cuộc tranh chấp mua - bán. Cùng một nến hiện cho cùng một kết luận ở widget, vùng tín hiệu lịch sử và payload AI.

## Phần đã hoàn thành
- Candle Battle Engine có 8 trạng thái: mua/bán chiếm ưu thế, lực bán bị hấp thụ, lực mua bị từ chối, giằng co, động lượng suy yếu, phá cản và thủng hỗ trợ được xác nhận.
- Mỗi kết quả gồm: quan sát, suy luận, cường độ, bằng chứng, điều kiện xác nhận, điều kiện bác bỏ, kịch bản thay thế và giới hạn dữ liệu.
- Engine chỉ nhận các nến trước hoặc bằng thời điểm được chọn; test thay đổi nến tương lai không làm đổi kết quả lịch sử.
- Cụm nến được đọc theo chuỗi chuyển trạng thái, không chỉ cộng phần trăm tăng/giảm.
- Heat strip dùng cùng engine và có ba nhóm: mua chiếm ưu thế, bán chiếm ưu thế, giằng co.
- Widget ưu tiên thế trận và bằng chứng. OHLCV, MA/RSI, hỗ trợ/kháng cự nằm trong `Xem dữ liệu`.
- Payload chatbot, phân tích AI và drawer `Vì sao?` đều chứa `battle_context`.
- Prompt cấm suy diễn danh tính cá mập/tổ chức hoặc ý đồ thao túng chỉ từ OHLCV; khối lượng chỉ được dùng như mức độ tham gia.

## Kiểm thử đã chạy
- Syntax: `content.js`, `background.js`, `signal-engine.js`, `candle-battle-engine.js`.
- Unit/regression: Candle Battle, signal heat strip, Radar, email policy, news classifier và static contract đều pass.
- Intent live: 15/15 câu hỏi được phân loại đúng.
- UI smoke live: quét đủ 30 mã khi mở rộng, không có cuộn ngang, panel đóng sạch.
- Alt-click live trên FPT 30m: bắt đúng nến, widget rộng 300px, không tràn viewport, có `Xác nhận`, `Bác bỏ`, `Xem dữ liệu` và phần nâng cao thu gọn mặc định.
- Ảnh kiểm tra: `C:\Temp\finpilot-battle-widget-0.11.0.png`.

## Giới hạn còn lại
- Nhãn thế trận là suy luận định lượng từ OHLCV, chưa phải dữ liệu order-flow lịch sử và chưa được chuyên gia SSI gắn nhãn đủ 40 ca thật.
- Không thể xác định danh tính bên giao dịch, lệnh ẩn hay ý đồ thao túng từ OHLCV.
- Tin tức vẫn là bối cảnh phụ và phụ thuộc chất lượng bộ lọc CafeF; không ép một bài báo yếu thành nguyên nhân giá.
- Lượt kiểm tra này không gọi API AI thật để tránh tiêu quota; cấu trúc payload, cache version và prompt đã được kiểm bằng regression/static contract.

## Bước kiểm định trước production
Thực hiện rubric trong `docs/candle-battle-validation.md` với tối thiểu 40 ca thật do người có chuyên môn chấm độc lập. Mọi ca bất đồng phải lưu OHLCV, nhãn hệ thống, nhãn chuyên gia và lý do để hiệu chỉnh rule.
