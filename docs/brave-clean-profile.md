# Brave Profile Sạch Cho Demo

## Mục tiêu
Tạo môi trường demo ít nhiễu nhất: không adblock phụ, không extension lạ, không cache cũ làm lệch behavior.

## Cách làm thủ công
1. Mở Brave.
2. Vào `brave://settings/manageProfile`.
3. Tạo profile mới tên `FinPilot Demo`.
4. Tắt hoặc không cài thêm extension nào khác.
5. Vào `brave://extensions/`.
6. Bật `Developer mode`.
7. Chọn `Load unpacked`.
8. Chọn thư mục `C:\code\FinPilotExtension`.
9. Mở `https://iboard.ssi.com.vn/`.

## Cách mở bằng command line
Đổi đường dẫn Brave nếu máy bố khác.

```powershell
$brave = "${env:ProgramFiles}\BraveSoftware\Brave-Browser\Application\brave.exe"
if (!(Test-Path $brave)) {
  $brave = "${env:LOCALAPPDATA}\BraveSoftware\Brave-Browser\Application\brave.exe"
}
$profile = "C:\Temp\FinPilotBraveProfile"
New-Item -ItemType Directory -Force -Path $profile | Out-Null
Start-Process $brave -ArgumentList @(
  "--user-data-dir=$profile",
  "--disable-extensions-except=C:\code\FinPilotExtension",
  "--load-extension=C:\code\FinPilotExtension",
  "https://iboard.ssi.com.vn/"
)
```

## Lưu ý
- Không dùng profile chính khi trình diễn nếu profile đó có adblock hoặc extension khác.
- Nếu cần debug CDP, thêm tham số `--remote-debugging-port=9223`.
- Khi demo xong có thể xóa `C:\Temp\FinPilotBraveProfile` để sạch cache.
