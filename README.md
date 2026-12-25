# clv - chấm công bằng command

Cần: Windows, Node.js 22 trở lên, OpenVPN Connect. Không cần Claude.

Mở PowerShell:

```powershell
cd D:\Projects\cltl-utilities
.\clv all              # 1 phát hết: bật VPN, login, chấm (chưa vào thì chấm vào, vào rồi thì chấm ra)
.\clv all --dry-run    # chạy thử, không chấm thật
.\clv open             # bật VPN, login, mở trang chấm công Blueprint trên trình duyệt (không chấm)
.\clv status           # xem giờ vào/ra hôm nay
.\clv in               # chấm vào
.\clv out              # chấm ra (chấm lại thì giờ ra được cập nhật)
.\clv login --force    # đăng nhập lại từ đầu
.\clv vpn              # xem trạng thái VPN
.\clv vpn connect      # bật VPN
.\clv vpn disconnect   # tắt VPN
```

Lệnh nào chạy xong cũng tự:

- xuất `report/status.html` rồi mở bằng trình duyệt: dòng trạng thái trên đầu (VPN, Blueprint, lịch tự chấm hôm nay, tài khoản), giờ hôm nay (bấm mở rộng để xem cả tháng), kết quả từng skill, log hôm nay.
  Mỗi lần chạy ghi đè file cũ. Thêm `--no-open` nếu không muốn mở.
- ghi thêm vào `logs/<ngày>.log`, mỗi ngày một file, ví dụ `logs/2026-12-23.log`.

`all`, `status`, `in`, `out` chạy đủ 3 skill và tự đăng nhập kèm OTP khi hết session. Chỉ `all` mới tự bật VPN.
Bước nào lỗi thì các bước sau không chạy.

Giờ vào sau 08:30 hoặc giờ ra trước 17:30 được in đỏ. Đổi mốc giờ: sửa `LATEST_IN`, `EARLIEST_OUT` trong
`lib/attendance-report.mjs`.

## Cài đặt, gỡ

Bấm đúp `install.cmd` để cài: tự chấm (chạy cùng Windows), nút trên trang report và shortcut `clt-daily` ngoài Desktop.
Bấm đúp `uninstall.cmd` để gỡ cả ba; `.env`, log và thư mục này vẫn còn. Dời thư mục hoặc cài lại Node thì cài lại.

## Nhập tài khoản và file VPN

Bấm biểu tượng ⓘ ở đầu trang report. Chưa có `.env` hoặc còn thiếu thông tin thì dòng trạng thái báo đỏ và popup tự hiện, bấm nút nào cũng hiện.

- **Test:** thử kết nối VPN và đăng nhập Blueprint bằng thông tin đang nhập, không lưu, không chấm công.
- **Lưu:** ghi vào `.env` (chưa có thì tạo) và chép file VPN vào `vpn/`. Ô để trống thì giữ giá trị cũ. Bản trước đó nằm ở `.env.backup`.

Popup chỉ lưu và test được khi trang mở bằng `clt-daily`.

## Tự chấm mỗi ngày

Bật, tắt bằng nút trong mục "Tự chấm" của trang report, hoặc:

```powershell
.\clv auto on       # bật
.\clv auto off      # tắt
.\clv auto status   # xem đang bật hay tắt
```

Thứ 2 đến thứ 6, cứ 5 phút Windows kiểm tra một lần và chỉ chấm khi bạn đang dùng máy (không khóa màn hình, có gõ phím
hoặc di chuột trong 5 phút gần nhất): chấm vào từ 06:00 (ngay khi bạn bắt đầu dùng máy, ưu tiên tới 08:29), chấm ra từ 17:31 đến 22:00, mỗi chiều một lần.
Đến trễ sau 08:30 thì vẫn tự chấm vào, theo giờ thật.
Thứ 7, Chủ nhật, ngày lễ và ngày có đơn nghỉ thì không chấm. Nghỉ nửa buổi thì hiện thông báo nhắc chấm tay. Ngày lễ tự cập nhật mỗi ngày từ
Blueprint (HR nhập) và lịch nghỉ lễ Việt Nam của Google. Công ty nghỉ khác thì sửa `holidays.json`:
`{ "2027-02-11": "Công ty nghỉ thêm", "2027-02-04": false }`, trong đó `false` nghĩa là ngày đó vẫn đi làm.
Tab "Lịch tự chấm" trên report hiện kế hoạch tháng này và 3 tháng tới. Lỗi mạng thì thử lại sau 5, 10 rồi 15 phút một lần cho
tới khi chấm được. Sai mật khẩu hoặc OTP thì dừng hẳn để khỏi khóa tài khoản, sửa `.env` hoặc đăng nhập lại được thì tự chạy tiếp.

Thông báo Windows hiện khi: chấm xong, lỗi 3 lần liền, 08:20 chưa chấm vào, 17:45 chưa chấm ra, hoặc ngày làm việc
trước thiếu giờ. Report báo đỏ nếu việc kiểm tra tự động bị dừng. Đổi giờ: sửa các hằng số đầu file `lib/auto.mjs`, rồi chạy lại `.\clv auto on`.

## Nút trên trang HTML

- **Chạy lại tất cả và chấm công:** giống `.\clv all`, chấm thật.
- **Thử lại / Làm mới** (dòng trạng thái): giống `.\clv retry`, bật VPN, đăng nhập, đọc lại giờ. Không chấm.
- **Mở Blueprint:** giống `.\clv open`, không chấm. Mở tab mới, cùng cửa sổ với report.

- **Xóa log:** giống `.\clv clear-log`, xóa log hôm nay. Log ngày khác và giờ chấm công giữ nguyên.

Nút chạy ngầm, không hiện cửa sổ lệnh. Chạy xong (hoặc bị lỗi) thì trang kết quả tự mở.
Trình duyệt hỏi có mở ứng dụng không thì chọn đồng ý. 
## Gọi `clv` từ thư mục bất kỳ

Chạy một lần, rồi mở lại terminal:

```powershell
[Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path','User') + ';D:\Projects\cltl-utilities', 'User')
```

## Khi bị lỗi

| Thông báo | Cách xử lý |
| --- | --- |
| `Password rejected` | Đổi mật khẩu rồi thì sửa `BLUEPRINT_PASSWORD` trong `.env`. Đừng thử nhiều lần, có thể bị khóa tài khoản. |
| `OTP rejected` | Đồng bộ lại giờ máy tính. Nếu đã cài lại 2FA thì sửa `BLUEPRINT_TOTP_SECRET`. |
| `VPN server rejected the login` | Thử đổi `VPN_PASSWORD_MODE` trong `.env`: `password+otp`, `otp` hoặc `password`. |
| `Login failed: fetch failed`, `UND_ERR_CONNECT_TIMEOUT` | Mất mạng hoặc VPN chập chờn. Kiểm tra mạng, chạy lại. |
| `Punch result unknown` | Chạy `.\clv status` xem đã ghi nhận chưa rồi mới chấm lại. |
| `Already punched in today` | Hôm nay đã chấm vào rồi, không có gì được gửi đi. |

`.env`, `.env.backup`, `vpn/`, `.state/`, `report/` và `logs/` chứa mật khẩu, khóa 2FA, session và giờ làm của bạn: không gửi cho ai, không commit.

## App Android

Nằm trong `mobile/`, viết bằng React Native (Expo), dùng chung luật chấm công, ngày lễ và lịch với bản Windows (`lib/*.mjs`). Vuốt trái/phải để chuyển tab.

- **Chấm công:** giờ hôm nay, bấm khung Giờ vào hoặc Giờ ra để chấm (có hỏi lại), thao tác gần nhất, log, icon góc trên trái mở Blueprint đã đăng nhập sẵn. Kéo màn hình xuống để làm mới.
- **Lịch:** lịch 4 tháng và ngày lễ.
- **Tự chấm** (Cấu hình > Automation): bật/tắt, và chọn giờ chấm vào, chấm ra (mặc định 08:12 và 17:33). Bật rồi thì tới giờ đó app tự bật VPN, đăng nhập và chấm, không cần mở app; xong có thông báo và VPN trở lại như cũ.
  App chấm **dù bạn đang ở đâu**, khác bản Windows chỉ chấm khi bạn đang dùng máy. Ngày lễ và ngày có đơn nghỉ thì không chấm; nghỉ đột xuất thì bấm **Bỏ qua hôm nay** (Cấu hình > Automation hoặc thanh thông báo). App nhắc khi giờ bạn chọn dễ trùng lúc bản Windows cũng chấm.
  Không kết nối được thì thử lại 3 lần, cách nhau 3 phút, rồi báo. Máy tắt nguồn hoặc mất mạng lúc đó thì không chấm được.
- **Tài khoản:** có các tab con Tổng, Blueprint, VPN, Test, File; thiếu thông tin nào thì app tự mở tab đó. Nhập tay hoặc chọn file `.env`; file `.ovpn` bắt buộc. Có thể mở file từ Zalo, Drive, app Tệp bằng clt-daily. Chưa có `.env` thì bấm Tải file mẫu: app lưu `clt-daily-mau.txt` vào Download để điền. Đang dùng app 2FA khác thì quét mã QR bằng camera, hoặc chọn ảnh mã QR, file xuất (Google Authenticator, Aegis, 2FAS, link `otpauth://`), rồi chọn mã nào của Blueprint, mã nào của VPN; ảnh được đọc ngay trên máy. Xóa hết dữ liệu thì app ngắt VPN trước. Thiếu gì thì popup hiện đúng mục đó; bấm Chấm công hoặc Lịch khi chưa đủ cũng mở popup này.
  App ghi thêm một bản xem được ở `Documents/App/clt-daily/<user>/` (`clt-daily.env` và file `.ovpn`, **có mật khẩu**); tắt được trong tab này.
  Lưu trong thư mục riêng của app (`files/clt-daily/`: `.env`, `vpn/*.ovpn`, `data.json`), app khác không đọc được.
- **Kết nối:** 3 bước hiện rõ trên màn hình: VPN, đăng nhập Blueprint, đọc giờ. Đang chạy thì bấm Dừng được. Muốn tự bấm thì tắt "Tự kết nối khi mở app" trong Cấu hình.
- **Thanh thông báo:** có dòng "clt-daily đang chạy" kèm giờ vào/ra hôm nay, đổi khi tới giờ chấm; bấm vào là mở app. Có nút Chấm vào/ra, Làm mới, Bỏ qua hôm nay: bấm là làm ngay, không mở app và **không hỏi lại**. Tắt trong tab Cấu hình. Nút Kết thúc trong tab Chấm công tắt VPN, bỏ thông báo và đóng app; lịch tự chấm vẫn chạy. Vuốt bỏ thông báo (Android 13 trở lên) thì tắt VPN và tắt hẳn app; tới giờ tự chấm Android vẫn gọi app dậy để chấm.
- **Cấu hình:** có 4 tab con: Quyền, Automation, Tùy chọn, Giao diện. Quyền liệt kê các quyền cần bật trong máy (OpenVPN, thông báo, tự khởi chạy, pin), mục nào thiếu thì có nút mở đúng trang. Giao diện để chọn nền và màu.
  Máy Xiaomi: bật **Tự khởi chạy** (Autostart) cho clt-daily, không thì vuốt app là bị tắt hẳn.
- **VPN:** cài [OpenVPN for Android](https://play.google.com/store/apps/details?id=de.blinkt.openvpn) thì app tự bật VPN, lần đầu Android hỏi quyền.
  OpenVPN Connect không nhận mật khẩu từ app khác, nên với app đó chỉ có cách chép sẵn mật khẩu kèm mã 2FA để dán.
  Mỗi tài khoản VPN chỉ được 2 máy cùng lúc; máy thứ 3 bị báo sai đăng nhập.

```powershell
cd D:\Projects\cltl-utilities\mobile
pnpm install
pnpm test          # thêm $env:CLV_LIVE_ENV='..\.env' để thử đăng nhập thật (không chấm)
pnpm preview       # xem giao diện trên trình duyệt, dữ liệu giả
pnpm dev           # sửa code là thấy ngay trên điện thoại (cắm USB), chạy trong app riêng "clt dev"; chấm trong đó vẫn là chấm thật
pnpm dev --build   # sau khi sửa Kotlin, app.json, plugin hoặc thư viện
pnpm apk           # ra android\app\build\outputs\apk\release\app-release.apk
```

Build APK cần JDK 17 và Android SDK có CMake 3.31.6 (`ANDROID_HOME`), chỉ cho điện thoại 64-bit. Xong thì xóa `node_modules` và `android` được, cần lại thì `pnpm install`.
