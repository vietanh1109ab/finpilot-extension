# Bàn phân tích FinPilot

Mở FinPilot trên iBoard, chọn **Bàn phân tích ↗**. Các mã của lần Quét bảng gần nhất được chuyển sang danh sách đối chiếu. Không có dữ liệu giao dịch tài khoản nào được tự đọc.

## Biểu đồ và kế hoạch

Nhập mã, chọn khung rồi mở biểu đồ. Chọn vùng bằng hai lần bấm lên nến hoặc nhập số nến từ/đến. “Đánh dấu bằng chứng” tính các biên giá và nến nổi bật từ dữ liệu vùng đã chọn. Đây là quan sát, không phải mức giá dự đoán.

Kéo các đường giá hoặc sửa bằng bàn phím. Kế hoạch mua giả định cần bác bỏ < xác nhận < mục tiêu. “Theo dõi kế hoạch này” dùng cơ chế kế hoạch hiện có, bắt đầu theo dõi từ hiện tại; không đặt lệnh và không giả định đã khớp lệnh. “Lưu phiên” giữ lịch sử giá, vùng chọn và các mức giá để mở lại.

AI chỉ được gọi bằng nút “AI giải thích bằng chứng”, dùng kết nối và lựa chọn dịch vụ đã có trong Cài đặt. Không gửi dữ liệu sang nhà cung cấp mới.

## Mẫu tương tự và huấn luyện

Vùng truy vấn cần ít nhất 8 nến. Chỉ những cửa sổ nằm trước truy vấn và có đủ nến kết quả trước truy vấn mới được xét. Các kết quả chọn không chồng lấp. Hình dạng giống nhau không phải xác suất thắng.

Luyện ca lịch sử sẽ giấu nến tương lai đến khi bạn chốt phương án hoặc đứng ngoài. Phí và trượt giá nhập bằng bps mỗi chiều (100 bps = 1%). Chạm bác bỏ và mục tiêu trong cùng nến: tính bác bỏ trước. Kết quả là mô phỏng; chưa mô hình hóa thanh toán, hạn chế bán, thuế hay thanh khoản thực tế của từng thị trường.

Huấn luyện chỉ phân tích kế hoạch và hậu kiểm đã lưu, không kết luận hành vi giao dịch thật nếu thiếu nhật ký hành động. So sánh thoát dùng giá mở cửa nến sau điểm quyết định, không giả định mua được ở mức xác nhận đã ghi. Các kế hoạch thiếu dữ liệu hoặc mức giá hợp lệ sẽ báo lý do.

## Bộ lọc và bản đồ

Nhập danh sách tối đa 60 mã rồi “Tải giá ngày và VNINDEX”. Giá ngày của bộ lọc tách khỏi khung biểu đồ. Ví dụ: “mạnh hơn VNINDEX, gần đỉnh 20 phiên, khối lượng tăng”. Điều kiện không hiểu đầy đủ sẽ không được thực thi. Chỉ số thiếu dữ liệu không bị thay bằng 0.

Bản đồ chỉ đại diện danh sách đã tải. Phân ngành dùng CSV UTF-8 có cột `symbol,sector`; metadata do bạn cung cấp. Mã chưa có metadata nằm ở “Chưa phân ngành”. Mức ngành là trung bình đều của các mã có dữ liệu, không phải chỉ số ngành chính thức.

## Nguồn và lưu trữ

Giá từ luồng lịch sử SSI đang có trong extension, tối đa 220 nến mỗi lần truy vấn; nguồn có thể từ chối hoặc thiếu dữ liệu. Hiển thị ngày nến cuối, không mặc định là dữ liệu trực tiếp; nến cuối có thể chưa đóng. Chưa có feed được bảo đảm cho toàn thị trường khi iBoard đóng.

Các phiên, phân ngành và bài luyện lưu trong `finpilotWorkbenchV1`, được bao gồm trong backup an toàn. Giữ tối đa 20 phiên và 100 bài luyện trong Bàn phân tích. Không thay đổi schema kế hoạch cũ.

Chart dùng bản đóng gói Lightweight Charts 5.2.1 từ npm, đã kiểm tra SHA-512; LICENSE, NOTICE và nguồn được giữ trong `vendor/lightweight-charts/`. Không tải mã từ CDN lúc chạy.
