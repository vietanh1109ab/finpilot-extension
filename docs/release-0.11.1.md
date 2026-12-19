# FinPilot 0.11.1 - Candle Battle First

## Mục tiêu

Đóng băng bản 0.11 quanh một giá trị nổi bật: giải thích cây nến như cuộc đấu giữa bên mua và bên bán. Bản này không đưa thêm tính năng 0.12.

## Thay đổi chính

- Màn hình đầu tiên dẫn thẳng vào Candle Battle và hướng dẫn thao tác `Alt + Click`.
- Widget tách rõ `Thế trận`, `Bằng chứng`, điều kiện `Xác nhận` và `Bác bỏ`.
- Kết quả phân tích nến được lưu trong lịch sử với nhãn `Candle Battle`.
- Quét bảng rút gọn luôn có kết quả dự phòng từ snapshot thật khi chưa có mã đạt nhãn ép/đỡ/giằng co.
- Version và build marker được nâng lên `0.11.1` để loại bỏ DOM extension cũ sau khi reload.

## Kiểm thử đã qua

- Static regression.
- Candle Battle engine regression.
- Signal, Radar và Alert Policy regression.
- Intent regression: 15/15 câu.
- News classifier regression: 4/4 trường hợp.
- Live UI smoke: không tràn ngang, đóng panel sạch, quét 6 mã rút gọn và đủ 30 mã khi mở rộng.
- Live Alt-click trên chart thật: trả đủ thế trận, bằng chứng, xác nhận, bác bỏ; widget không tràn viewport.

## Trạng thái

`0.11.1` là bản đóng băng để demo và đánh giá độ ổn định trước khi bắt đầu `0.12`.
