# Cấu Hình AI API Key Cho Demo

## Nguyên tắc
- Source nộp bài không chứa API key.
- Key chỉ lưu trong `chrome.storage.local` trên máy demo.
- Xóa key trước khi gửi source cho người khác.

## Cách lưu key
1. Vào `brave://extensions/`.
2. Chọn extension `FinPilot Closed Beta for SSI iBoard`.
3. Bấm `Extension options`.
4. Dán key vào ô `AI API key`.
5. Bấm `Lưu key`.

## Cách xóa key
1. Mở `Extension options`.
2. Bấm `Xóa key`.

## Khi chưa có key
Các tính năng local vẫn chạy:
- Alt-click widget local từ OHLCV.
- Quét bảng snapshot.
- Từ điển thuật ngữ.
- Xem dữ liệu nguồn.

Các phần cần AI thật sẽ báo chưa cấu hình key hoặc dùng fallback local nếu có.

## Kiểm tra source không có key
```powershell
rg -n "sk-" C:\code\FinPilotExtension
```
Lệnh này không được trả ra kết quả nào trước khi nộp.
