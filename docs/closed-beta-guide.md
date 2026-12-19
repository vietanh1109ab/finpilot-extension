# FinPilot Closed Beta 0.13.2

FinPilot là nhật ký quyết định chạy trực tiếp trên SSI iBoard. Bản closed beta giúp người dùng lưu một setup, chờ điều kiện xác nhận hoặc bác bỏ, nhận cảnh báo và hậu kiểm diễn biến sau đó. Đây không phải công cụ tự động giao dịch hoặc cam kết lợi nhuận.

## Cài đặt

1. Giải nén file `FinPilot-Closed-Beta-0.13.2.zip`.
2. Mở `brave://extensions/` hoặc `chrome://extensions/`.
3. Bật `Developer mode`.
4. Chọn `Load unpacked` và trỏ tới thư mục `FinPilot-Closed-Beta-0.13.2` vừa giải nén.
5. Mở `https://iboard.ssi.com.vn/` và kiểm tra launcher FinPilot xuất hiện.

Không chọn trực tiếp file ZIP trong màn hình extension. Trình duyệt cần thư mục đã giải nén.

## Thiết lập lần đầu

1. Mở trang chi tiết của extension và chọn `Extension options`.
2. API key, email và webhook đều là tùy chọn. Chỉ nhập trong Extension Options; không gửi chúng qua chat, ảnh chụp màn hình hoặc file phản hồi.
3. Trên SSI iBoard, mở FinPilot, vào `Cài đặt` và chọn `F0` hoặc `Pro`.
4. `F0` giữ giao diện ngắn gọn; `Pro` mở phân tích cụm/khoảng nến, ba kịch bản, evidence và Setup Analytics/Quality Lab.
5. Nếu không cấu hình API key, các tính năng theo dõi setup vẫn hoạt động; phần trả lời AI sẽ không gọi dịch vụ bên ngoài.

## Vòng sử dụng cốt lõi

1. Mở chart đúng mã cổ phiếu và timeframe cần theo dõi.
2. Giữ `Alt` và bấm vào một nến để mở Battle Widget.
3. Đọc riêng bốn phần: quan sát, suy luận, điều kiện xác nhận và điều kiện bác bỏ.
4. Chọn `Theo dõi setup`.
5. Khi tab iBoard mở, FinPilot ưu tiên feed/DOM hiện tại. Nếu tab đóng, background sẽ thử đối chiếu nến đã đóng bằng SSI history API; không nên xem đây là bảo đảm realtime production.
6. Mở `Kế hoạch đang theo dõi` để xem trạng thái và hậu kiểm; chuyển sang `Pro` khi cần Setup Analytics/Quality Lab.
7. Khi có kết quả, đánh dấu phản hồi `Hữu ích`, `Không chắc` hoặc `Không hữu ích`.

## Đấu trường nến

1. Mở FinPilot, vào menu `•••` và chọn `Đấu trường nến`.
2. Nhập một mã 3 ký tự (ví dụ `FPT`) rồi bấm `Bắt đầu`.
3. Hệ thống bốc một ngày lịch sử ngẫu nhiên và hiển thị chuỗi nến ngày tới thời điểm đó, giấu phần tương lai.
4. Chọn cách khớp lệnh, chính sách khi stop/target cùng chạm, giá stop, giá mục tiêu, phí và trượt giá; sau đó chọn `Mua`, `Bán` hoặc `Bỏ qua`.
5. Bấm `Mở nến tiếp theo` để hé lộ diễn biến; lệnh tự chốt khi chạm stop/target hoặc đủ số nến giữ tối đa, và có thể thoát thủ công.
6. Xem điểm kỷ luật, MFE/MAE và breakdown; đây là luyện tập, không phải khuyến nghị mua/bán.

Đấu trường dùng nến ngày từ SSI chart history API nên không cần đang trong giờ giao dịch.

## Thu dữ liệu closed beta

- Mục tiêu đầu tiên là 100-200 setup của cùng một `strategy_version`.
- Không tạo nhiều setup trùng nhau chỉ để đạt số lượng.
- Nên có ít nhất 3 mã và 2 timeframe; tránh để một nhóm chiếm phần lớn dataset.
- Trong chế độ `Pro`, mỗi tuần dùng nút export trong Quality Lab để tạo bản sao JSON và lưu ở nơi riêng tư.
- `data_quality_ready` chỉ có nghĩa dữ liệu đủ sạch để audit. Trạng thái này không chứng minh tỷ lệ thắng hoặc lợi nhuận.

## Dữ liệu và quyền riêng tư

- Setup, review, phản hồi và cấu hình được lưu trong `chrome.storage.local` của profile trình duyệt.
- Xóa profile hoặc xóa dữ liệu extension có thể làm mất dữ liệu nếu chưa export.
- Dùng chức năng backup trong Extension Options để lưu bản sao không chứa API key, email, webhook URL hoặc shared secret; restore chỉ nhận schema hợp lệ.
- FinPilot chỉ gọi dịch vụ AI khi người dùng tự cấu hình API key và dùng tính năng AI.
- Email cảnh báo chỉ được gửi khi người dùng tự cấu hình webhook và bật cảnh báo.
- Gói closed beta không chứa API key, email, webhook secret hoặc dữ liệu setup của người thử nghiệm.

## Giới hạn cần biết

- Khi tab iBoard đóng hoặc service worker thức lại sau downtime, background replay tuần tự các nến đóng hợp lệ từ SSI history đến `expires_at` và dùng điều kiện chạm đầu tiên. Độ đúng giờ vẫn phụ thuộc adapter SSI và không có SLA.
- Radar ưu tiên đọc tick realtime từ feed nội bộ của iBoard (tap SharedWorker/WebSocket); khi feed im lặng sẽ tự quay về quét bảng giá như trước. Cả hai đường đều cần tab iBoard đang mở.
- Dữ liệu SSI/CafeF hiện dùng cho closed beta, chưa phải data feed production có license và SLA.
- Quan sát OHLCV không xác định danh tính người mua/bán và không chứng minh hành vi thao túng.
- Không dùng FinPilot làm căn cứ duy nhất cho quyết định tài chính.

## Khi gặp lỗi

1. Reload trang iBoard và kiểm tra extension vẫn đang bật.
2. Xác nhận đang dùng đúng version `0.13.2`.
3. Chụp màn hình lỗi nhưng che mọi API key, email và webhook.
4. Export Quality Lab nếu lỗi liên quan đến vòng đời setup; chỉ gửi file cho người phụ trách beta qua kênh riêng tư.

## Kiểm tra tính toàn vẹn gói

File `.sha256.txt` đi kèm chứa SHA-256 của ZIP. Có thể kiểm tra bằng PowerShell:

```powershell
Get-FileHash .\FinPilot-Closed-Beta-0.13.2.zip -Algorithm SHA256
```

Giá trị nhận được phải trùng với checksum đi kèm.
