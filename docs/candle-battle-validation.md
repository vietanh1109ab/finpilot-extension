# Candle Battle Engine - Rubric kiểm định chuyên gia

## Mục tiêu
Tài liệu này dùng để một người có kinh nghiệm thị trường kiểm tra độc lập kết luận của FinPilot. Đây không phải tuyên bố hệ thống đã được chuyên gia SSI chứng nhận.

## 8 trạng thái đầu ra
1. `buyer_dominant`: bên mua tạm chiếm ưu thế.
2. `seller_dominant`: bên bán tạm chiếm ưu thế.
3. `seller_attack_absorbed`: lực bán bị hấp thụ.
4. `buyer_attack_rejected`: lực mua bị từ chối.
5. `contested`: hai bên giằng co.
6. `momentum_weakening`: phe đang dẫn có dấu hiệu hụt hơi.
7. `breakout_confirmed`: giá đóng cửa vượt cản với biên độ/khối lượng xác nhận.
8. `breakdown_confirmed`: giá đóng cửa thủng hỗ trợ với biên độ/khối lượng xác nhận.

## Cách chấm từng ca
- Quan sát đúng: mô tả thân nến, râu nến, vị trí đóng cửa và khối lượng khớp với chart.
- Không dùng tương lai: kết quả không đổi khi sửa mọi nến nằm sau nến được chọn.
- Suy luận hợp lý: nhãn thế trận phù hợp với các quan sát, không gán danh tính người giao dịch.
- Có khả năng bị bác bỏ: luôn chỉ ra mốc giá làm kết luận mất hiệu lực.
- Ngôn ngữ F0: đọc một lần hiểu được, không cần thuộc tên mô hình nến.

## Battle Shift 3 nến

`battle_shift` tóm tắt cách lợi thế mua - bán diễn biến trong đúng 3 nến gần nhất. Đây là mô tả OHLCV đã xảy ra, không phải dự đoán nến tiếp theo và không xác nhận chắc chắn một nhịp đảo chiều.

Contract phải luôn có: `available`, `actionable`, `status`, `prior_side`, `current_side`, `lookback_bars`, `prior_streak`, `current_streak`, `confidence`, `label`, `interpretation`.

- `holding`: cùng một phe giữ lợi thế qua ba nến.
- `counterattack`: hai nến trước cùng phe, nến hiện tại chuyển sang phe đối diện.
- `losing_grip`: hai nến trước cùng phe, nến hiện tại cân bằng hoặc cho thấy phe đó hụt lực.
- `mixed`: hai nến trước không tạo được một phe nền rõ ràng; không được gắn diễn biến chắc chắn.
- `unavailable`: chưa đủ ba nến hợp lệ; `available` và `actionable` phải là `false`.

Fixture mua và bán phải được kiểm tra đối xứng. Thiếu volume phải hạ độ tin cậy, còn sửa một nến tương lai không được làm thay đổi `battle_shift` lịch sử.

## Bộ ca nên lấy mẫu
Mỗi nhóm chọn ít nhất 5 ca thật, tổng tối thiểu 40 ca:

| Nhóm | Số ca | Điều cần đối chiếu |
|---|---:|---|
| Nến tăng thân dài, đóng gần cao | 5 | Có thật sự là mua chiếm ưu thế hay đang sát cản |
| Nến giảm thân dài, đóng gần thấp | 5 | Có thật sự là bán chiếm ưu thế hay đang sát hỗ trợ |
| Râu dưới dài | 5 | Bị hấp thụ hay chỉ là dao động nhiễu |
| Râu trên dài | 5 | Bị từ chối hay vẫn giữ được nền cao |
| Thân nhỏ/Doji | 5 | Giằng co hay động lượng suy yếu |
| Phá đỉnh 20 nến | 5 | Giá có đóng trên cản và mức tham gia có đủ |
| Thủng đáy 20 nến | 5 | Giá có đóng dưới hỗ trợ và mức tham gia có đủ |
| Cụm nến đổi phe | 5 | Thứ tự chuyển trạng thái có đúng diễn biến chart |
| Battle Shift 3 nến | 8 | Giữ thế, phản công, hụt lực có đối xứng mua/bán và không dùng tương lai |

## Tiêu chí đạt trước production
- Ít nhất 80% ca được chuyên gia đánh giá là `hợp lý` hoặc `hợp lý nhưng cần hạ mức chắc chắn`.
- 100% ca không dùng nến tương lai.
- 100% ca không khẳng định danh tính cá mập/tổ chức từ OHLCV.
- Các ca bất đồng phải lưu lại cùng OHLCV, nhãn hệ thống, nhãn chuyên gia và lý do để hiệu chỉnh rule.
