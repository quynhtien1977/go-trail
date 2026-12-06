# PRD – Trail Bus Booking Platform

> **Đối tượng đọc:** AI coding agent (Google Antigravity, ChatGPT/GPT hoặc công cụ tương tự) và các thành viên trong nhóm.
> Đây là **nguồn sự thật duy nhất** của dự án. Mục 1–14 là PRD; mục 15 là hướng dẫn khởi tạo dự án. Nếu yêu cầu mới mâu thuẫn với PRD, **dừng lại và hỏi người dùng** trước khi làm.

> **Cập nhật phạm vi 17/10/2026:** mỗi hóa đơn phải có nhân viên đứng tên chịu trách nhiệm; chọn RouteMgr theo phân công chuyến (5.5, 6.2, 7.8). MVP không cung cấp hủy/dời chuyến, hủy/hoàn vé đã mua hoặc module hoàn tiền (4, 5.3, 8). Tách cổng Customer và nội bộ (3.4). Đây là yêu cầu/thiết kế cần triển khai, **chưa phải code hoặc migration đã chạy**. Quyết định này thay thế các quy tắc hủy/hoàn cũ trong PRD và các hướng dẫn agent cũ nếu còn lệch.
>
> **Chốt A03 sau review 21/10/2026:** mục tiêu gồm Customer, Leader, RouteMgr, HRMgr, Admin; Admin phụ trách tài chính. Accountant cũ chuyển thành Customer + Locked, tăng auth_version và audit nguyên tử; không tự nâng thành Admin. Ma trận mục 3 là contract đích; **A02 đã chuyển schema/shared contract và DB development của người dùng sang 5 role**, còn A04 kiểm quyền chi tiết theo module. 

## 0. Hướng dẫn cho AI agent khi làm việc với dự án này

### Quy tắc bắt buộc
- Trả lời bằng tiếng Việt, giữ nguyên tên bảng, cột và thuật ngữ kỹ thuật bằng tiếng Anh.
- Mọi thay đổi schema phải cập nhật mục 6 (ERD) và mục 7 (quy tắc dữ liệu) trong cùng lượt trả lời.
- Không tự thêm tính năng nằm trong mục 2.2 (Out of scope).
- Thao tác tiền và ghế luôn nằm trong DB transaction và phải idempotent.
- Mọi kiểm tra quyền thực hiện ở **server** (middleware + từng route handler), UI chỉ ẩn/hiện cho đẹp.

### Cách làm việc
- Đọc toàn bộ file này trước khi viết bất kỳ dòng code nào.
- Làm từng bước theo mục 14, mỗi lượt một bước, không nhảy cóc.
- Khi PRD không nói rõ hoặc có điểm mâu thuẫn: **không tự đoán**, ghi vào mục 15.7 hoặc hỏi người dùng.
- Cuối mỗi bước, báo cáo: file đã tạo/sửa, lệnh để chạy và kiểm tra, các điểm còn mở.
- Không commit secret. Chỉ commit `.env.example`, không commit `.env`.

## 1. Tổng quan

Hệ thống đặt vé xe kết hợp Leader dẫn đoàn trekking (tham khảo gotrail.vn), phục vụ các tuyến trekking/dã ngoại khứ hồi. Công ty tự sở hữu xe, tài xế, phụ xe và Leader.

Đây là đồ án nhóm, ưu tiên: đúng nghiệp vụ, không bán trùng ghế, không mất dấu tiền, dễ trình bày kiến trúc.

## 2. Phạm vi

### 2.1. In scope
- Tài khoản bắt buộc để mua vé. **Một tài khoản đặt nhiều ghế** trên một chuyến, người mua có thể khác người ngồi (mỗi ghế có thông tin hành khách riêng).
- Một loại vé duy nhất: vé xe khứ hồi kèm Leader dẫn đoàn.
- Chọn ghế cụ thể trên sơ đồ xe; sơ đồ sinh từ xe được điều động cho chuyến.
- Thanh toán bằng **chuyển khoản VietQR, xác nhận tự động qua webhook SePay**.
- Mỗi hóa đơn có một RouteMgr được phân công đứng tên chịu trách nhiệm; khách tự đặt và SePay xác nhận thanh toán, không chờ nhân viên duyệt từng đơn.
- Vé đã mua không cho hủy/hoàn trong MVP. Đơn Pending vẫn hết TTL, nhả đúng ghế đang giữ; mọi giao dịch tiền vào vẫn được ghi nhận/đối soát.
- Quy tắc Leader: số Leader tối thiểu = `CEIL(số vé Valid / N)`, `N` lấy từ `SYSTEM_SETTINGS`.
- Check-in ngày đi bằng quét QR (web mobile), đánh dấu vắng mặt, kết thúc chuyến.
- Nhật ký kiểm toán và báo cáo doanh thu. Đánh giá sau chuyến, chi phí/lãi-lỗ được hoãn theo scope v2; các bảng baseline có thể còn để giữ lịch sử.
- Khách xem giá gốc, giá ưu đãi theo chuyến, các bậc giảm khi mua từ 2 ghế và tối đa một mã giảm giá trên đơn. Tổng tiền hiển thị trước khi xác nhận giữ ghế. Quản trị viên cấu hình giá và ưu đãi theo chuyến và quản lý voucher.

### 2.2. Out of scope (P2)
- Khách vãng lai, cộng tác viên, vé phụ (không Leader, Nhập hội), tracklog.
- Thuê xe ngoài, push notification native, đa ngôn ngữ.
- VNPay/MoMo (giả định MVP chỉ dùng chuyển khoản qua SePay).
- Hủy vé đã mua, hoàn vé/hoàn tiền thủ công hoặc tự động, hủy/dời chuyến và chuyển vé sang chuyến khác. Có thể đưa lại ở giai đoạn sau với PRD/kiểm thử riêng.
- Đánh giá sau chuyến và báo cáo chi phí/lãi-lỗ (hoãn theo scope v2).

## 3. Tác nhân (Actors) và phân quyền

### 3.1. Danh sách actor

| Nhóm | Actor | `USERS.role` | Tài khoản | Vai trò chính |
|---|---|---|---|---|
| Người dùng | Khách vãng lai (Guest) | không có | Chưa đăng nhập | Xem tuyến, chuyến, sơ đồ ghế; đăng ký, đăng nhập cổng Customer. Không được giữ ghế hay mua vé |
| Người dùng | Khách hàng | `Customer` | Tự đăng ký | Mua vé, thanh toán, quản lý vé QR; không hủy/hoàn vé đã mua |
| Nhân viên | Leader | `Leader` | HRMgr tạo | Dẫn đoàn ngày đi, quét QR check-in, báo sự cố, kết thúc chuyến |
| Nhân viên | Quản lý Tuyến & Web | `RouteMgr` | Admin tạo | Nội dung tuyến, vận hành chuyến, manifest; đứng tên hóa đơn theo phân công |
| Nhân viên | Quản lý Nhân sự & Đội xe | `HRMgr` | Admin tạo | Xe, bảo dưỡng, hồ sơ nhân sự, phân công; chi phí chuyến deferred |
| Nhân viên | Quản trị viên | `Admin` | Admin tạo | Tài khoản, cấu hình, audit log; superuser |
| Không đăng nhập | Tài xế, Phụ xe | không có (chỉ có `STAFF`) | Không có | Nhận lịch trình in PDF, không dùng hệ thống |
| Hệ thống ngoài | SePay | không có | API Key | Gửi webhook khi có tiền vào |
| Hệ thống ngoài | Scheduler (cron) | không có | `CRON_SECRET` | Chạy tác vụ nền ở mục 9 |

Ghi chú:
- `USERS` là tài khoản đăng nhập, `STAFF` là hồ sơ nhân sự đi tour. Leader có cả hai.
- `Accountant` chỉ còn trong code/schema baseline trước A02, không phải actor đích. A02 chuyển các tài khoản này sang Customer + Locked, tăng auth_version và ghi RoleChanged/AccountStatusChanged trong cùng transaction; giữ user_id và các FK lịch sử. Admin cấp lại quyền phù hợp bằng thao tác riêng sau migration. Tài chính do Admin đối soát; RouteMgr đứng tên hóa đơn không được tự sửa tiền hoặc xác nhận Paid.
- `Admin` là superuser, kế thừa mọi quyền. Mọi thao tác về tiền, đổi trạng thái chuyến và đổi quyền đều ghi `AUDIT_LOGS`.
- Ngân hàng không phải tài khoản đăng nhập; SePay là actor ghi nhận tiền vào. MVP không có tác vụ chi hoàn tiền.

### 3.2. Ma trận quyền theo tài nguyên

Chú thích: **R** xem, **C** tạo, **U** sửa (gồm đổi trạng thái), **D** xóa hoặc khóa, `own` chỉ dữ liệu của chính mình, `asg` chỉ chuyến được phân công, `—` không có quyền. Dữ liệu liên quan chuyến, hóa đơn, tiền không xóa cứng, chỉ đổi trạng thái.

Ma trận đích theo [A03, comment quyết định của Cường ngày 18/10](https://zair0u.atlassian.net/browse/SCRUM-63?focusedCommentId=10005), được review/chấp thuận hướng thiết kế ngày 21/10. Các module chưa có API vẫn là yêu cầu cần triển khai; không suy ra quyền đã được thực thi. Các quyền Customer public được áp dụng cho Guest ở mức chỉ đọc dữ liệu công khai.

| Tài nguyên | Guest | Customer | Leader | RouteMgr | HRMgr | Admin |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| Tuyến, điểm đón (`TRIPS`, `PICKUP_POINTS`) | R public | R public | R public | CRUD | R | CRUD |
| Chính sách giá chuyến và voucher | R giá công khai | R giá công khai | R giá công khai | R giá chuyến | — | Tạo/sửa ưu đãi, tạo/sửa/tạm dừng voucher |
| Chuyến (`DEPARTURES`, `DEPARTURE_PICKUPS`) | R public (Open) | R public (Open) | R asg | C/U Draft, mở/đóng/chốt theo state machine | R | CRU theo state machine |
| Ghế của chuyến (`DEPARTURE_SEATS`) | R public (chỉ trạng thái) | R public, giữ ghế qua đặt vé | R asg phục vụ vận hành | R phục vụ vận hành | R phục vụ phân công | R |
| Xe, sơ đồ ghế xe, bảo dưỡng | — | — | — | — | CRUD | CRUD |
| Hồ sơ nhân sự (`STAFF`) | — | — | R own | Chỉ thông tin phân công, không danh mục nhân sự | CRUD | CRUD |
| Phân công xe, nhân sự (`DEPARTURE_VEHICLES`, `DEPARTURE_STAFF`) | — | — | R asg | R phân công chuyến | CRUD | CRUD |
| Chi phí chuyến (`DEPARTURE_COSTS`) | — | — | — | — | — | C/R khoản chi theo chuyến |
| Hóa đơn, vé (`INVOICES`, `INVOICE_DETAILS`) | — | C, R own | Manifest asg, không hóa đơn/tài chính | R hóa đơn có responsible_user_id của mình | — | R toàn bộ; đổi người phụ trách cho đơn mới |
| Manifest và check-in (`check_in_status`) | — | — | R/U asg | R chuyến mình phụ trách; không sửa check-in theo A03 | — | R/U |
| Thanh toán (`PAYMENTS`) | — | R own qua DTO cần thiết | — | R trạng thái đơn mình phụ trách, không raw payment | — | R/U theo contract NeedsReview; không tùy ý đổi Paid |
| Vật tư: danh mục, tồn, cấp và hoàn theo chuyến | — | — | R vật tư của chuyến được phân công | R vật tư của chuyến mình phụ trách | Quản lý danh mục/tồn kho, cấp và hoàn vật tư | Quản lý danh mục/tồn kho, cấp và hoàn vật tư |
| Phiếu nhập và hóa đơn nhà cung cấp | — | — | — | — | Lập, sửa và gửi duyệt phiếu của mình; xem/in phiếu của mình đã nhập | Xem toàn bộ; duyệt nhập hoặc trả về bổ sung; in phiếu đã nhập |
| Khách hàng và lịch sử đặt vé | — | R/U own | PII cần thiết trong manifest asg | Hành khách thuộc hóa đơn mình phụ trách | — | R toàn bộ |
| Hoàn tiền/chính sách hoàn/đánh giá — deferred | — | — | — | — | — | — |
| Tài khoản (`USERS`) | C (đăng ký Customer) | U own | U own | U own | C (chỉ tài khoản Leader), U own | CRU, D = khóa |
| Cấu hình (`SYSTEM_SETTINGS`) | — | — | — | — | — | R/U |
| Nhật ký (`AUDIT_LOGS`) | — | — | — | — | — | R |
| Báo cáo vận hành (không doanh thu, PII hoặc ngân hàng ngoài phạm vi role) | — | — | — | R trong phạm vi vận hành | R trong phạm vi nguồn lực | R |
| Báo cáo doanh thu; lãi/lỗ deferred | — | — | — | — | — | R |

Quyền tự quản lý hồ sơ và HRMgr cấp tài khoản Leader kèm STAFF tiếp tục theo mục 3.3/O02; ô tài khoản Admin trong A03 không xóa các quyền chuyên biệt này. So với ma trận trước A03: RouteMgr không đọc danh mục xe/bảo dưỡng hoặc sửa check-in; HRMgr không đọc hóa đơn hoặc cấu hình hệ thống. Quyền xem thông tin vận hành tối thiểu không mở toàn bộ tài nguyên hay dữ liệu cá nhân. Admin kế thừa quyền role nhưng vẫn chịu validation, state machine, tính bất biến và giới hạn MVP.

Hành động đặc biệt:
- Chốt chạy: `RouteMgr`, `Admin`. Hủy/dời chuyến nằm ngoài MVP; mọi role, kể cả Admin, không được đi qua cạnh Cancelled/Rescheduled trong workflow mới (8.4).
- Kết thúc chuyến: `Leader` (chuyến mình được phân công), `Admin`.
- Webhook thanh toán: chỉ actor SePay, chỉ gọi được `POST /api/webhooks/sepay`.
- Tác vụ nền: chỉ actor Scheduler, chỉ gọi được `/api/cron/*`.

### 3.3. Quy tắc phân quyền ở tầng dữ liệu

- Customer chỉ truy cập hóa đơn/vé của chính mình (`INVOICES.customer_id = user đang đăng nhập`). RouteMgr đọc hóa đơn có `responsible_user_id` của mình; API manifest vận hành là phạm vi khác, không tự mở quyền tiền. Admin xem toàn bộ.
- Leader chỉ truy cập chuyến có mình trong `DEPARTURE_STAFF` (qua `STAFF.user_id`) và chỉ khi chuyến ở trạng thái `Confirmed`, `Running` hoặc `Ended`. Leader thấy số điện thoại tài xế, phụ xe cùng chuyến, không thấy `PAYMENTS`, `REFUNDS` hay thông tin ngân hàng.
- Thông tin cá nhân hành khách chỉ trả đúng DTO cần thiết: Leader trong manifest asg; RouteMgr với hóa đơn mình phụ trách hoặc manifest chuyến mình phụ trách; Admin và chủ hóa đơn. Không cấp quyền CRM toàn bộ cho RouteMgr hoặc Leader.
- Thông tin ngân hàng nhận hoàn tiền (`REFUNDS.bank_*`) nếu có trong dữ liệu legacy phải tiếp tục được bảo vệ; không mở API/UI thu thập hoặc đọc mới vì module refund deferred. Không đưa vào log.
- Tách nhiệm vụ: Customer là người mua; RouteMgr là người đứng tên chịu trách nhiệm hóa đơn; SePay là nguồn xác nhận tiền; Admin xử lý NeedsReview theo contract được duyệt. Không đồng nhất bốn vai trò này. Không phát sinh REFUNDS trong MVP.
- Tạo tài khoản: Customer tự đăng ký (`role = Customer`); HRMgr tạo tài khoản Leader kèm hồ sơ `STAFF`; Admin quản trị tài khoản trong năm role đích, không tạo Accountant mới sau cutover A02/A04. Không có luồng tự nâng quyền.
- Cách thực thi: middleware kiểm role theo nhóm route (`/admin`, `/staff`, `/leader`, `/account`), service kiểm quyền theo hàng dữ liệu trước khi truy vấn. Không tin quyền do client gửi lên.

### 3.4. Hai cổng đăng nhập, một nền tảng Auth

| Cổng | Tài khoản được đăng nhập mới | Đích mặc định sau đăng nhập |
| --- | --- | --- |
| Public: `/login`, `/register` từ trang chủ | Chỉ Customer; đăng ký luôn Customer | `/account`, hoặc callback Customer hợp lệ như checkout |
| Nội bộ: `/staff/login` | RouteMgr, HRMgr, Leader, Admin sau cutover A02/A04; Accountant legacy phải bị khóa/thu hồi phiên | RouteMgr/HRMgr → `/staff`; Leader → `/leader`; Admin → `/admin` |

- Cổng nội bộ dùng shell vận hành, không có đăng ký công khai hay chọn role để nâng quyền. Không cần tạo bốn trang login riêng hoặc bốn backend Auth. UI portal sau login vẫn đặc thù theo role; Anti triển khai sau contract backend.
- Dùng chung USERS, Auth.js, kiểm password, CSRF, JWT, auth_version và limiter. Server kiểm role/status thực tế theo cổng trước khi cấp session; không chỉ ẩn liên kết hoặc redirect sau khi đã cấp phiên sai cổng. Không tin role, portal hoặc callback do client gửi để cấp quyền.
- Customer dùng credentials ở cổng nội bộ hoặc nhân viên dùng cổng Customer: từ chối bằng thông báo chung, không tiết lộ email thuộc role nào. Callback chỉ cùng origin và thuộc nhóm route được role truy cập; cấm URL ngoài site, protocol-relative và đích sai quyền.
- Người chưa đăng nhập mở /staff, /leader, /admin phải tới /staff/login; mở /account hoặc checkout tới /login. /staff/login phải được loại khỏi guard đòi session để không redirect vòng lặp. API vẫn trả 401/403 có cấu trúc, không redirect HTML.
- Người đã có session hợp lệ mở một trang login thì về portal của role hiện tại; không tự đổi tài khoản/role. Hai cổng trên cùng origin dùng chung một phiên: muốn đổi tài khoản phải logout. Session Customer không vào portal nội bộ; mọi protected handler/service vẫn kiểm DB/RBAC.
- Limiter theo tài khoản/IP phải chia sẻ ngân sách giữa hai cổng, tránh tăng gấp đôi số lần đoán mật khẩu. Khóa tài khoản, auth_version, absolute expiry, CSRF và logout phải giữ đúng ở cả hai cổng.
- Checkpoint 21/10: backend/UI hai cổng có từ PR #12; A02 đã merge PR #14 và chuyển schema/shared contract sang 5 role. A04 nghiệm thu quyền trên 23 protected API methods của baseline; HTTP matrix/CI và bản sửa teardown đã merge trong [PR #15](https://github.com/quynhtien1977/go-trail/pull/15), develop `bfc4131`. Quality GitHub xanh ở head `31ad67a` và merge commit; local 100 tests + 535 HTTP checks PASS. C01 tiếp tục nghiệm thu/sửa UI qua [handoff Anti](handoffs/c01-ui-fixes-after-a04.md). Quyền module chưa merged tiếp tục theo dependency A03; không suy ra toàn bộ module đã hoàn thành. Xem [biên bản A04](reviews/a04-rbac-acceptance-2026-10-21.md).

## 4. Máy trạng thái (MVP cập nhật 17/10/2026)

**DEPARTURES.status**
```text
Draft → Open → Closed → Confirmed → Running → Ended
```
- Draft → Open: đã gán ít nhất 1 xe/sinh ghế và có RouteMgr Active chịu trách nhiệm hóa đơn (5.5). Đây là điều kiện bổ sung mới.
- Open → Closed: tới booking_deadline hoặc mọi ghế đã Sold; Pending/Locked không tính là hết ghế và không kéo dài deadline. Closed → Confirmed: đủ min_passengers, mỗi xe ≥ 1 Driver + ≥ 1 Assistant, đủ Leader theo tỷ lệ 1:N.
- Confirmed → Running: RouteMgr/Admin chủ động chuyển khi đã tới thời điểm sớm nhất giữa `departure_date` và `pickup_time` của điểm đón đầu tiên (nếu có); không có điểm đón thì dùng `departure_date`. So sánh timestamp UTC, lịch hiển thị giờ Việt Nam. Không tự chuyển từ 00:00; kiểm lại đầy đủ điều kiện vận hành/crew và ghi audit trong cùng transaction.
- Không cung cấp Cancelled/Rescheduled, đổi chuyến/đổi lịch của vé đã bán trong MVP, kể cả với Admin. Enum cũ có thể còn trong DB để giữ lịch sử; enum tồn tại không có nghĩa API được phép chuyển tới. Không sửa lịch khởi hành đã mở bán để lách luồng dời chuyến.

**INVOICES.status:** Pending → Paid hoặc Expired. Paid không chuyển Cancelled/Expired. Expired chỉ có thể được xác nhận Paid theo contract tiền đến trễ 5.2.1; không do người dùng tự phục hồi.

**INVOICE_DETAILS.status:** Pending → Valid khi nhận tiền hợp lệ; Pending → Cancelled khi hold hết hạn (dọn kỹ thuật). Valid không chuyển Cancelled trong MVP. Check-in Pending/CheckedIn/Absent không đổi quyền sở hữu vé/ghế. **Cancelled → Valid** chỉ được phép đúng một trường hợp: hóa đơn `Expired` được xác nhận theo contract tiền đến trễ 5.2.1 — vé bị hủy do dọn kỹ thuật lúc hết hạn được khôi phục cùng hóa đơn (P02, 16/11/2026). Vé `Cancelled` của hóa đơn khác không bao giờ được khôi phục.

**DEPARTURE_SEATS.status:** Available ⇄ Locked → Sold. Chỉ hold chưa trả tiền hết hạn được nhả; Sold không trở lại Available trong MVP.

**REFUNDS.status:** mô hình legacy/deferred, không có workflow tạo/duyệt/chi hoàn trong MVP. Giữ bảng/dữ liệu và migrations cũ.

**PAYMENTS.status:** Success | NeedsReview. Bỏ hoàn vé không đồng nghĩa bỏ ghi nhận tiền bất thường.

## 5. Luồng nghiệp vụ chính

### 5.1. Đặt vé và giữ ghế
1. Customer chọn chuyến (status `Open`, chưa quá `booking_deadline`), chọn tối đa `MAX_SEATS_PER_INVOICE` ghế, nhập thông tin từng hành khách (tên, SĐT, liên hệ khẩn cấp, cam kết sức khỏe) và điểm đón.
2. Server kiểm RouteMgr phụ trách chuyến đang Active và lấy snapshot trong transaction theo 7.8; không nhận nhân viên do Customer chọn. Server mở **một transaction**: tạo `INVOICES` trước (`Pending`, `expires_at = now + SEAT_TTL_MINUTES`, `payment_code` duy nhất), rồi khóa từng ghế theo thứ tự `dep_seat_id` tăng dần bằng câu UPDATE nguyên tử (mục 7.1). Ghế nào `Rows Affected = 0` thì rollback toàn bộ, kể cả hóa đơn, và báo ghế đã có người chọn.
3. Tạo các `INVOICE_DETAILS` (`Pending`) trong cùng transaction sau khi khóa đủ ghế.
4. Trả về trang thanh toán: mã VietQR với **số tiền = `total_amount`** và **nội dung chuyển khoản = `payment_code`**, kèm đồng hồ đếm ngược.

### 5.2. Xác nhận thanh toán (webhook SePay)
`POST /api/webhooks/sepay`, xử lý theo thứ tự:
1. Xác thực header `Authorization: Apikey <secret>` (hoặc chữ ký HMAC nếu cấu hình). Sai thì trả 401.
2. Chỉ xử lý `transferType = "in"`. Tìm hóa đơn theo trường `code` (= `payment_code`), **không phân biệt hoa thường**: SePay giữ nguyên kiểu chữ khách gõ (đã kiểm ở Test mode 16/11/2026), còn `payment_code` luôn sinh dạng chữ hoa nên chuẩn hóa về chữ hoa không thể khớp sang hóa đơn khác. Không tự bóc mã từ `content`; `code` rỗng hoặc không khớp thì ghi nhận với `invoice_id = NULL` để đối soát.
3. Chống trùng: chèn `PAYMENTS` với `transaction_id` = `id` của SePay (UNIQUE). Nếu trùng, trả `{"success": true}` ngay, không làm gì thêm. SePay tự retry tối đa 7 lần trong khoảng 33 phút nếu endpoint lỗi, nên bước này bắt buộc.
4. Trong một transaction, nếu hóa đơn còn hợp lệ (xem 5.2.1) và `transferAmount >= total_amount`: hóa đơn `Paid`, ghế `Sold` (`locked_until = NULL`), vé `Valid` kèm `ticket_code` (QR), payment `Success`.
5. Mọi trường hợp còn lại: payment `NeedsReview`, **không đổi trạng thái ghế/hóa đơn**, Admin đối soát theo contract P03 và quy tắc B04 đã chốt ở 15.7; không tự phát hành vé, đổi Sold hoặc tạo refund khi chưa có điều kiện xác nhận hợp lệ. Giao dịch chưa giải quyết vẫn NeedsReview và được hiển thị để xử lý.
6. Luôn trả HTTP 200 với body `{"success": true}` sau khi đã ghi nhận, kể cả `NeedsReview`.

**5.2.1. Hóa đơn còn hợp lệ** nghĩa là: status `Pending`, hoặc `Expired` nhưng mọi ghế của nó vẫn `Available` hoặc `Locked` bởi chính hóa đơn này (chưa ai lấy). Trường hợp sau được **khóa lại và xác nhận** (thanh toán đến trễ nhưng ghế chưa mất). Nếu có ghế đã bị người khác lấy thì `NeedsReview`.

Cách P02 áp điều này (16/11/2026):

- Ghế của hóa đơn lấy theo vé (`INVOICE_DETAILS.dep_seat_id`), vì hết hạn sẽ gỡ `DEPARTURE_SEATS.invoice_id` nhưng giữ vé.
- Ghế `Locked` bởi hóa đơn **khác** là "đã bị lấy", kể cả khi giữ chỗ đó cũng đã quá hạn mà chưa được dọn. Xác nhận là **tất cả hoặc không**: một ghế không hợp lệ thì không ghế nào được bán.
- Chuyến phải còn trong giai đoạn bán (`Open` hoặc `Closed`) và `departure_date` chưa tới. Từ `Confirmed` trở đi đội ngũ đã được tính theo số vé đã bán (tỷ lệ Leader), nên vé đến muộn đi vào `NeedsReview` thay vì lặng lẽ phá điều kiện đó.
- Hóa đơn đã `Paid` (lần chuyển thứ hai) hoặc `Cancelled` legacy luôn `NeedsReview`; không phát hành lại vé.
- Một ràng buộc DB từ chối bán (ví dụ chỉ mục vé hoạt động duy nhất mỗi ghế) thì toàn bộ xác nhận hoàn tác nhưng khoản tiền **vẫn được ghi** `NeedsReview` — không bao giờ mất bản ghi tiền.

Các tình huống `NeedsReview`: chuyển **thiếu** (`transferAmount < total_amount`), sai nội dung (không tìm thấy hóa đơn theo `payment_code`), ghế đã bị người khác lấy hoặc chuyến/hóa đơn không còn hợp lệ (kể cả dữ liệu Cancelled legacy).

**B04 đã chốt 10/11/2026 — chuyển thừa là thanh toán hợp lệ:** `transferAmount > total_amount` đi theo bước 4 (`Paid`/`Sold`/`Valid`/`Success`), không phải `NeedsReview`. `PAYMENTS.amount` lưu đúng số tiền thực nhận và `raw_payload` giữ JSON webhook, nên phần chênh lệch luôn tra được bằng `PAYMENTS.amount - INVOICES.total_amount`; không cần cột mới và không phát sinh migration. MVP không hoàn phần thừa, không tạo `REFUNDS` và không bù trừ sang hóa đơn khác; Admin chỉ đối soát để thấy chênh lệch. Thừa tiền không nới lỏng điều kiện ghế: ghế đã bị người khác lấy thì vẫn `NeedsReview`. Chi tiết và kiểm thử bắt buộc: [docs/decisions/003-b04-overpayment-rule.md](decisions/003-b04-overpayment-rule.md).

### 5.3. Không hủy/hoàn vé trong MVP

- Vé Valid/hóa đơn Paid không được Customer, RouteMgr hay Admin hủy/hoàn/chuyển chuyến. Không có nút/API hủy, không thu thập tài khoản nhận hoàn tiền.
- Hiển thị chính sách rõ trước khi tạo đơn và trước thanh toán: đã mua không hủy/hoàn trong phạm vi MVP.
- Pending hết expires_at vẫn Expired; chỉ dọn vé Pending và ghế còn do invoice đó giữ. Đóng trình duyệt/thoát checkout không phải hủy vé đã mua. Cron không được ghi đè Sold/hold của hóa đơn mới.
- Chặn các thao tác hủy/hoàn nếu được gửi trực tiếp tới server; không chỉ giấu UI. Route không triển khai trả 404; command trạng thái không hỗ trợ trả lỗi nghiệp vụ ổn định, dữ liệu không đổi.
- Chuyển tiền sai mã, thiếu, hoặc đến trễ khi ghế đã bị người khác lấy vẫn được ghi nhận NeedsReview theo 5.2/8.2; không đánh Success hoặc coi như hoàn tiền chỉ để đóng việc. Riêng chuyển **thừa** trên hóa đơn còn hợp lệ là thanh toán hợp lệ theo B04 (xem 5.2 và 15.7): xác nhận Success/Paid/Sold/Valid và không tạo refund cho phần chênh lệch.

### 5.4. Check-in ngày đi
Leader mở web mobile, quét QR (`ticket_code`). Hệ thống kiểm tra vé `Valid`, đúng chuyến và Leader được phân công cho chuyến đó, rồi đặt `check_in_status = CheckedIn`, ghi `check_in_time`. Vé hủy hoặc sai chuyến báo lỗi rõ ràng. Leader có thể đánh dấu `Absent`. Khi Leader kết thúc chuyến, chuyến thành `Ended`; đánh giá sau chuyến được hoãn, không thay đổi Paid/Valid/Sold.

Hợp đồng L01 (`SCRUM-37`, 16/11/2026):
- Manifest và check-in chỉ dành cho Leader có hồ sơ STAFF Active được gán vai trò Leader của chuyến, khi chuyến `Confirmed`, `Running` hoặc `Ended`; Admin kế thừa cho mọi chuyến trong nhóm trạng thái này. Chuyến ngoài phạm vi hoặc không tồn tại cùng trả 404. RouteMgr đọc manifest chuyến mình phụ trách (3.2) chưa thuộc L01.
- Manifest chỉ gồm vé `Valid` của hóa đơn `Paid`, xếp theo giờ đón rồi ghế; trả tên, SĐT, liên hệ khẩn cấp, ghế kèm xe (biển số, vì chuyến nhiều xe có thể trùng tên ghế), điểm đón và trạng thái check-in. Manifest kèm `crew` gồm tài xế/phụ xe cùng chuyến với SĐT và xe (3.3); API phân công dùng chung với HRMgr/RouteMgr vẫn chỉ trả tên. Không trả `ticket_code`, tiền, thanh toán, email hay cam kết sức khỏe.
- Check-in và `Absent` mở khi chuyến `Confirmed` hoặc `Running`; `Ended` vẫn đọc được nhưng trả `CHECKIN_CLOSED`. `CheckedIn` chỉ đạt được bằng quét `ticket_code`; quét lại trả `AlreadyCheckedIn`, giữ giờ quét đầu tiên. `Absent` đánh dấu theo dòng manifest, lặp lại trả `AlreadyAbsent`; khách vắng đến muộn quét QR vẫn thành `CheckedIn`; `Absent` không ghi đè vé đã quét (`ALREADY_CHECKED_IN`).
- Lỗi phân biệt: `TICKET_NOT_FOUND` (mã không tồn tại), `TICKET_WRONG_DEPARTURE` (vé của chuyến khác), `TICKET_NOT_VALID` (vé chưa thanh toán/đã hủy). Thứ tự khóa: departure `FOR SHARE` → vé `FOR UPDATE`, nên đổi trạng thái chuyến hoặc gỡ phân công đang chờ được đọc lại sau khi chờ khóa. Check-in không thuộc audit allowlist (không phải tiền, trạng thái chuyến hay quyền).

### 5.5. Nhân viên đứng tên chịu trách nhiệm hóa đơn

- **Chọn RouteMgr**, vì người này vận hành chuyến và xử lý thông tin khách/vé. Leader chỉ dẫn đoàn/check-in; HRMgr lo xe/nhân sự; Admin giám sát và đối soát tiền. Không cần thêm role Nhân viên bán vé trong MVP.
- Mỗi Departure chọn một RouteMgr Active làm người phụ trách hóa đơn. Khi RouteMgr tạo Draft, mặc định chính họ; Admin tạo Draft thì phải chọn RouteMgr trước khi mở bán. Không dùng tài khoản chung/nhân viên giả hoặc chọn ngẫu nhiên khi thiếu phân công.
- Khi tạo Invoice Pending, server tự sao chép user_id, full_name và role của người phụ trách vào invoice trong cùng transaction giữ ghế. Customer chỉ là người mua, không được gửi/đổi các trường trách nhiệm. Hiển thị nhãn **Nhân viên phụ trách hóa đơn**; không ghi người đó đã kiểm/duyệt tiền nếu không thực sự có hành động đó.
- Hóa đơn có mã, người mua, chuyến, ghế/hành khách, số tiền/trạng thái, ngày lập và tên nhân viên phụ trách. UI/print dùng snapshot; không chỉ render tên từ tài khoản đang đăng nhập hoặc tên hiện tại qua JOIN.
- Admin được đổi phân công của Departure, có audit; chỉ áp dụng cho invoice mới. Invoice đã tạo, kể cả Pending/Paid, giữ user_id và snapshot ban đầu. Admin xử lý tiếp khi nhân viên nghỉ/khóa tài khoản; không sửa tên lịch sử trên hóa đơn. Người khác xử lý giao dịch được lưu qua audit actor riêng.
- Việc nhân viên bị khóa/đổi tên/role sau khi lập invoice không xóa trách nhiệm hoặc làm hỏng thanh toán của đơn hợp lệ. Chặn đơn mới nếu người phụ trách hiện tại không còn Active RouteMgr; Admin phân công lại.
- Đây là hóa đơn/phiếu mua vé của đồ án; yêu cầu này không tự bổ sung module hóa đơn điện tử thuế, chữ ký số hoặc ký duyệt thủ công từng đơn.

### 5.6. Báo giá và áp dụng ưu đãi

1. Checkout gửi số ghế và mã voucher tùy chọn đến `POST /api/departures/:id/quote`. Hệ thống kiểm tra phiên Customer/Admin, giới hạn giữ ghế và khả năng mở bán của chuyến. Báo giá không giữ ghế hoặc lượt voucher.
2. Giá gốc một ghế là `Departure.price_override ?? Trip.base_price`. Áp giá bán theo thời hạn khuyến mãi, sau đó giảm phần trăm theo bậc số ghế cao nhất đủ điều kiện trên toàn đơn. Cả hai chương trình áp dụng từ đúng mốc bắt đầu và hết hiệu lực tại mốc kết thúc. Admin nhập giờ Việt Nam. Có thể để trống mốc của chương trình giảm theo số ghế. Các bậc giảm có sẵn áp dụng liên tục nếu chưa đặt thời hạn. Cuối cùng áp tối đa một voucher cố định hoặc phần trăm trên số còn lại. Đơn tối thiểu của voucher cũng so sánh ở bước này. Tất cả khoản phần trăm làm tròn xuống theo VNĐ.
3. Tổng cần trả nằm trong 1 đến 9.999.999.999.999 VNĐ. Checkout hiển thị giá gốc, từng khoản giảm và tổng tiền. Server tính lại tại lần giữ ghế. Nếu báo giá thay đổi, khách xác nhận lại giá mới trước khi nhận hóa đơn. Đơn giá thường vẫn hỗ trợ payload giữ ghế cũ.
4. Hóa đơn giữ nguyên bảng tính đã chốt khi đổi cấu hình giá hoặc voucher. Giá ghi trên từng vé là giá bán của một ghế trước giảm theo nhóm và voucher.

## 6. Mô hình dữ liệu (ERD)

`departure_staff.agreed_fee` lưu thù lao VND theo lần phân công. Giá trị trống nghĩa là chưa chốt.

ERD giữ các bảng/trạng thái baseline, kể cả refund/review deferred. `DEPARTURES.invoice_owner_user_id` đã merge qua O03/O04. Snapshot trách nhiệm và idempotency trên INVOICES đã có trong nhánh tích hợp K02 ngày 28/10, được kiểm định local; chưa áp dụng Supabase trong đợt này. Xem 6.2 và 7.8; có migration trong repo không đồng nghĩa đã áp dụng vào DB của từng thành viên.

`USERS.role` bên dưới có năm giá trị theo A02 đã merge. Migration chuyển dữ liệu Accountant cũ trước khi thay kiểu enum; không xóa tài khoản hoặc FK. Đã kiểm thử local và áp dụng/xác minh trên Supabase development của người dùng ngày 21/10; không suy ra đã áp dụng trên DB riêng của thành viên khác.

```mermaid
erDiagram
    USERS {
        int user_id PK
        varchar email UK
        varchar password_hash
        nvarchar full_name
        varchar phone
        varchar role "Customer, Leader, RouteMgr, HRMgr, Admin"
        varchar status "Active, Locked"
        int auth_version "Default 0; revoke previous JWTs after access changes"
        datetime created_at
        datetime deleted_at "Nullable; soft-deleted internal accounts are Locked"
    }

    SYSTEM_SETTINGS {
        varchar setting_key PK "LEADER_RATIO, SEAT_TTL_MINUTES, MAX_SEATS_PER_INVOICE"
        nvarchar setting_value
        nvarchar description
    }

    AUDIT_LOGS {
        int log_id PK
        int user_id FK "Nullable only for allowed system audit events"
        varchar action
        varchar table_name
        varchar record_id
        nvarchar description
        datetime created_at
    }

    STAFF {
        int staff_id PK
        int user_id FK "Nullable, only Leader has an account"
        nvarchar full_name
        varchar phone
        varchar staff_type "Driver, Assistant, Leader"
        varchar license_number
        varchar license_class
        date license_expiry
        varchar status "Active, Inactive"
    }

    VEHICLES {
        int vehicle_id PK
        varchar plate_number UK
        nvarchar vehicle_type
        varchar image_url "Nullable, public fleet media"
        int seat_count
        varchar status "Ready, Maintenance, Inactive"
    }

    VEHICLE_SEATS {
        int seat_id PK
        int vehicle_id FK
        varchar seat_name
        int floor_level
        int x_position
        int y_position
        bit is_active
    }

    VEHICLE_MAINTENANCE {
        int maintenance_id PK
        int vehicle_id FK
        date start_date
        date end_date
        nvarchar description
        decimal cost
    }

    TRIPS {
        int trip_id PK
        nvarchar name
        nvarchar city "Province or city"
        nvarchar district "District or area, nullable"
        nvarchar location_name "Specific place, e.g. Nui Ba Den"
        nvarchar difficulty_level "1-5; nullable when unknown"
        text_array tags "Ordered public route labels; default empty"
        decimal length_km
        int peak_height_m "Nullable = unknown or not applicable"
        decimal base_price
        jsonb fare_policy "Route sale, group tiers, optional tier_window"
        nvarchar description
        nvarchar schedule_content
        nvarchar source_url "Nullable, unique source identity"
        datetime source_fetched_at "Nullable, UTC snapshot timestamp"
        boolean is_active "Default true; retired trips retain history"
    }

    TRIP_MEDIA {
        int media_id PK
        int trip_id FK
        enum placement "Cover, Hero, Highlight, Schedule"
        int sort_order "0..99; Cover = 0"
        nvarchar source_url "Original image URL, internal provenance"
        nvarchar storage_url "Public immutable Storage object URL"
        char content_sha256 "64 lowercase hex"
        nvarchar alt_text
        nvarchar caption "Nullable; no invented capture time/place"
        nvarchar title "Highlight title; null for other placements"
        nvarchar body "Nullable highlight description"
        boolean is_active
        datetime created_at "UTC"
    }

    PICKUP_POINTS {
        int pickup_id PK
        int trip_id FK
        nvarchar name
        nvarchar address
        boolean is_active "Default true; retired points retain history"
    }

    DEPARTURES {
        int departure_id PK
        int trip_id FK
        datetime departure_date
        int min_passengers
        datetime booking_deadline
        decimal price_override "Null = use base_price"
        jsonb fare_policy "Legacy departure configuration"
        varchar status "Draft, Open, Closed, Confirmed, Running, Ended, Cancelled, Rescheduled"
        boolean is_demo "Default false; development fixture only"
        int invoice_owner_user_id FK "Nullable legacy; Active RouteMgr before Open"
    }

    DEPARTURE_PICKUPS {
        int dep_pickup_id PK
        int departure_id FK
        int pickup_id FK
        datetime pickup_time
    }

    DEPARTURE_VEHICLES {
        int dep_vehicle_id PK
        int departure_id FK
        int vehicle_id FK
    }

    DEPARTURE_SEATS {
        int dep_seat_id PK
        int dep_vehicle_id FK
        int seat_id FK
        varchar status "Available, Locked, Sold"
        datetime locked_until "Null unless Locked"
        int invoice_id FK "Null if Available"
    }

    DEPARTURE_STAFF {
        int dep_staff_id PK
        int departure_id FK
        int staff_id FK
        varchar role_in_trip "Driver, Assistant, Leader"
        int dep_vehicle_id FK
    }

    DEPARTURE_COSTS {
        int cost_id PK
        int departure_id FK
        varchar cost_type "Fuel, Toll, Staff, Other"
        decimal amount
        nvarchar description
    }

    INVOICES {
        int invoice_id PK
        int customer_id FK "Buyer"
        int responsible_user_id FK "Nullable legacy; copied from departure owner"
        nvarchar responsible_name_snapshot "Nullable legacy; name at invoice creation"
        varchar responsible_role_snapshot "Historical text; RouteMgr at creation"
        varchar idempotency_key "Nullable legacy; unique with customer_id"
        int departure_id FK
        varchar payment_code UK "Transfer content, e.g. TB000123"
        decimal total_amount
        int voucher_id FK "Nullable"
        jsonb fare_breakdown "Nullable legacy; immutable sale snapshot"
        varchar quote_key "Nullable; SHA-256 of confirmed fare"
        varchar status "Pending, Paid, Expired, Cancelled"
        datetime expires_at
        datetime created_at
    }

    INVOICE_DETAILS {
        int detail_id PK
        int invoice_id FK
        int dep_seat_id FK "Unique only when status != Cancelled"
        int dep_pickup_id FK
        int refund_id FK "Null unless cancelled with refund"
        nvarchar passenger_name
        varchar passenger_phone
        nvarchar emergency_contact
        bit health_declaration
        decimal unit_price
        varchar ticket_code UK "QR payload, set when Valid"
        varchar status "Pending, Valid, Cancelled"
        varchar check_in_status "Pending, CheckedIn, Absent"
        datetime check_in_time
    }

    VOUCHERS {
        int voucher_id PK
        varchar code UK
        varchar kind "fixed or percent"
        decimal value
        decimal minimum
        datetime starts_at
        datetime ends_at
        int usage_limit
        boolean paused
    }

    VOUCHER_TRIPS {
        int voucher_id PK,FK
        int trip_id PK,FK
    }

    PAYMENTS {
        int payment_id PK
        int invoice_id FK "Nullable, null if code not matched"
        decimal amount
        varchar payment_method "BankTransfer"
        varchar transaction_id UK "SePay transaction id"
        varchar reference_code
        varchar status "Success, NeedsReview"
        nvarchar raw_payload "Webhook JSON for audit"
        datetime created_at
    }

    REFUND_POLICY_RULES {
        int rule_id PK
        int hours_before_departure
        int refund_percentage
    }

    REFUNDS {
        int refund_id PK
        int invoice_id FK
        int payment_id FK "Payment being refunded"
        decimal amount
        varchar refund_type "CustomerCancel, TripCancelled, PaymentIssue"
        varchar method "Manual, SePayApi"
        varchar status "Pending, Approved, Rejected, Completed, Failed"
        nvarchar reason
        nvarchar bank_name
        varchar bank_account_number
        nvarchar bank_account_holder
        varchar idempotency_key UK "refund-invoice_code-seq"
        varchar provider_refund_id "SePay RF-..., null if Manual"
        varchar payout_reference "Bank ref entered by Accountant or Admin"
        int requested_by FK
        int approved_by FK
        datetime created_at
        datetime completed_at
    }

    REVIEWS {
        int review_id PK
        int detail_id FK, UK
        int customer_id FK
        int rating "1 - 5"
        nvarchar comment
        datetime created_at
    }

    SUPPLY_ITEMS {
        int item_id PK
        nvarchar name UK
        varchar category "Food, Drink, Gear, Medical"
        nvarchar unit "One counted unit, e.g. chai 500ml"
        varchar image_url "Nullable, public supplies media"
        bit is_active "Retire instead of delete"
        int low_stock_threshold "Nullable, non-negative"
        datetime created_at
    }

    SUPPLY_TRANSACTIONS {
        int txn_id PK
        int item_id FK
        varchar txn_type "Receive, Issue, Return, Dispose"
        int quantity "> 0; direction comes from txn_type"
        int departure_id FK "Required for Issue/Return, NULL otherwise"
        int created_by_user_id FK "Operator"
        int recipient_staff_id FK "Staff receiving/returning; nullable for legacy"
        varchar idempotency_key UK "16-64 chars [A-Za-z0-9_-]"
        nvarchar note "Nullable"
        datetime created_at
    }

    USERS ||--o{ INVOICES : "buys"
    USERS |o--o{ INVOICES : "responsible employee, optional legacy"
    USERS |o--o{ DEPARTURES : "invoice owner"
    USERS |o--o| STAFF : "Leader account"
    USERS ||--o{ AUDIT_LOGS : "triggers"
    USERS ||--o{ REVIEWS : "writes"
    USERS ||--o{ REFUNDS : "requests or approves"

    TRIPS ||--o{ DEPARTURES : "has"
    TRIPS ||--o{ PICKUP_POINTS : "has"
    TRIPS ||--o{ TRIP_MEDIA : "has"
    TRIPS ||--o{ VOUCHER_TRIPS : "allows"
    VOUCHERS ||--o{ VOUCHER_TRIPS : "scopes"
    VOUCHERS |o--o{ INVOICES : "discounts"

    DEPARTURES ||--o{ DEPARTURE_PICKUPS : "schedules"
    DEPARTURES ||--o{ DEPARTURE_VEHICLES : "uses"
    DEPARTURES ||--o{ DEPARTURE_STAFF : "assigns"
    DEPARTURES ||--o{ DEPARTURE_COSTS : "incurs"
    DEPARTURES ||--o{ INVOICES : "sold via"

    PICKUP_POINTS ||--o{ DEPARTURE_PICKUPS : "used at"

    VEHICLES ||--o{ VEHICLE_SEATS : "layout"
    VEHICLES ||--o{ VEHICLE_MAINTENANCE : "undergoes"
    VEHICLES ||--o{ DEPARTURE_VEHICLES : "deployed"

    DEPARTURE_VEHICLES ||--o{ DEPARTURE_SEATS : "generates"
    DEPARTURE_VEHICLES ||--o{ DEPARTURE_STAFF : "crew"
    VEHICLE_SEATS ||--o{ DEPARTURE_SEATS : "maps"
    STAFF ||--o{ DEPARTURE_STAFF : "works"

    INVOICES ||--|{ INVOICE_DETAILS : "contains"
    INVOICES |o--o{ PAYMENTS : "paid by"
    INVOICES ||--o{ REFUNDS : "refunded by"
    INVOICES |o--o{ DEPARTURE_SEATS : "locks"
    PAYMENTS ||--o{ REFUNDS : "refunds"
    REFUNDS |o--o{ INVOICE_DETAILS : "covers"
    DEPARTURE_SEATS ||--o{ INVOICE_DETAILS : "ticket history, at most one active"
    DEPARTURE_PICKUPS ||--o{ INVOICE_DETAILS : "boards at"
    INVOICE_DETAILS ||--o| REVIEWS : "reviewed"
    SUPPLY_ITEMS ||--o{ SUPPLY_TRANSACTIONS : "ledger"
    DEPARTURES |o--o{ SUPPLY_TRANSACTIONS : "issued to / returned from"
    USERS ||--o{ SUPPLY_TRANSACTIONS : "records"
    STAFF |o--o{ SUPPLY_TRANSACTIONS : "receives / returns"
```

### 6.1. Ánh xạ PostgreSQL của schema khởi tạo

- Baseline hiện có 22 bảng nghiệp vụ sau khi thêm TripMedia (21 bảng ở mốc Auth trước đó), tên bảng lowercase snake_case và giữ tên cột trong ERD. PK số dùng autoincrement; trạng thái dùng enum. Tiền `numeric(14,0)`, quãng đường `numeric(8,2)`; datetime dùng `timestamptz(6)`, giấy phép/bảo dưỡng dùng `date`.
- `STAFF.user_id` nullable và unique (Leader 1:1); các cột giấy phép nullable vì Assistant/Leader không cần giấy phép tài xế. Chỉ Leader được gắn tài khoản.
- `INVOICE_DETAILS.ticket_code`, `check_in_time` nullable trước khi phát vé/check-in. `REFUNDS.approved_by`, `completed_at`, `provider_refund_id`, `payout_reference` nullable trước khi xử lý.
- `REFUNDS.requested_by` và các trường `bank_*` nullable theo thiết kế legacy; giữ nguyên schema, không có luồng hủy/dời tự tạo refund trong MVP mới.
- Các nullable khác theo ERD: `district`, `price_override`, `locked_until`, khóa hóa đơn của ghế, khóa payment không khớp mã và khóa refund của vé. Các FK dùng `ON DELETE RESTRICT` để giữ lịch sử; không cascade xóa tài chính.
- Prisma migrations là lịch sử schema duy nhất. Bật RLS và thu hồi quyền table/sequence của `PUBLIC`, `anon`, `authenticated`, `service_role` trên bảng nghiệp vụ. Truy cập qua Prisma backend; quyền ứng dụng theo Auth.js/service, chưa mở Data API policies.
- Catalog tham khảo từ GoTrail: `TRIPS.difficulty_level` và `peak_height_m` nullable khi chưa xác minh/không áp dụng; không dùng 0 hoặc độ cao tích lũy thay độ cao đỉnh. `source_url` nullable + unique nhận diện tuyến import, `source_fetched_at` lưu thời điểm snapshot UTC. `PICKUP_POINTS.is_active=false` giữ điểm cũ để bảo toàn FK; `DEPARTURES.is_demo=true` phân biệt chuyến kiểm thử với lịch vận hành.
- C02 (`SCRUM-75`) lưu `TRIPS.tags` dưới dạng `TEXT[]`, mặc định `[]`. Migration bổ sung nhãn cho tám tuyến theo `source_url` và điền độ khó tham chiếu vào ô còn `NULL`. Mức độ đã nhập và các tuyến không khớp nguồn được giữ lại. Bản import mới lấy nhãn và độ khó trong `data/reference/gotrail/import-review.json`.
- Quyết định catalog ngày 14/10/2026 đã được người dùng duyệt: `TRIPS.is_active` Boolean default true, khóa tuyến bằng false thay xóa cứng. Migration giữ tất cả tuyến cũ active; không xóa hoặc thay đổi chuyến/vé đã có.
- Media theo lựa chọn A ngày 15/10/2026: `TripMedia` thuộc một tuyến, unique `(trip_id, placement, sort_order)`; Cover chỉ có order 0. File nằm Supabase Storage, bảng chỉ lưu metadata; cùng file có thể dùng nhiều placement. FK RESTRICT, RLS và thu hồi quyền Data API như các business tables hiện có. Không thêm binary tuyến vào src/public/data.
- Bước Auth chỉ thêm `USERS.auth_version` số nguyên không âm, default 0, dùng thu hồi JWT cũ sau đổi role hoặc khóa/mở khóa. Rate counters lưu trong Upstash Redis với TTL, không có bảng `AUTH_RATE_LIMITS`. Không thêm bảng Auth.js account/session vì dùng credentials + JWT.
- A02 thêm migration `20261021000000_five_roles`: Accountant → Customer + Locked, tăng auth_version và audit trong cùng transaction; thay enum UserRole bằng năm giá trị. Giữ default Customer, RLS/grants, user_id và mọi FK/lịch sử; không gộp migration trách nhiệm hóa đơn của O03/K02. Seed mới tạo năm role, không tái tạo/mở khóa Accountant cũ.

### 6.2. Migration người chịu trách nhiệm: O03 đã merge, snapshot K02 đã kiểm định local

- DEPARTURES.invoice_owner_user_id → USERS.user_id, nullable cho Draft/legacy; service bắt buộc Active RouteMgr khi mở bán và tạo đơn. Chỉ Admin đổi người đã phân công; RouteMgr tự nhận lúc tạo Draft.
- INVOICES.responsible_user_id → USERS.user_id, responsible_name_snapshot và responsible_role_snapshot; bắt buộc với invoice mới sau cutover. Tham chiếu USERS vì STAFF chỉ mô hình Driver/Assistant/Leader, không ép RouteMgr thành nhân sự đi tour.
- FK RESTRICT, index cho FK và danh sách invoice theo nhân viên/ngày. Tạo hai relation User→Invoice rõ tên: buyer và responsible employee. Snapshot không thay FK, FK không thay snapshot.
- Migration theo expand/backfill/enforce: đọc số liệu DB đích trước; nếu có invoice cũ chưa biết nhân viên thì lập danh sách ngoại lệ cho Admin xác minh, không gán bừa người tạo seed/đang đăng nhập. Chỉ siết NOT NULL toàn bảng khi dữ liệu đủ; record legacy chưa xác minh hiển thị rõ thay vì tạo tên giả.
- Không xóa tài khoản Accountant cũ, Refund/Cancelled hoặc sửa migration đã áp dụng trong thay đổi trách nhiệm hóa đơn. Loại giá trị Accountant khỏi UserRole và chuyển tài khoản thuộc migration A02 riêng; bỏ tính năng không đồng nghĩa xóa dữ liệu.
- Checkpoint O03: migration `20261018000000_departure_invoice_owner` từ PR #7 đã merge vào develop qua PR #18: FK nullable RESTRICT và index; giữ nguyên NULL của legacy, không gán nhân viên giả. Rollout DB riêng của từng thành viên vẫn cần xác minh/ủy quyền.
- Checkpoint K02 ngày 28/10: migration `20261019000000_invoice_hold_snapshot` bổ sung ba cột trách nhiệm, `idempotency_key`, FK/index và UNIQUE `(customer_id, idempotency_key)`. Ba cột snapshot phải cùng NULL hoặc cùng có giá trị; role snapshot là TEXT với CHECK `RouteMgr`, tách khỏi enum UserRole hiện tại để không chặn migration thay enum A02 và giữ ý nghĩa lịch sử. Invoice có idempotency key bắt buộc có snapshot đầy đủ/tên không trống; key đúng format 16–64 ký tự. Legacy không backfill suy đoán; không đổi RLS/grants hoặc xóa lịch sử. Đã kiểm thử cả thứ tự migration trên DB trống và nâng cấp sau A02; chưa chạy remote trong checkpoint này.

### 6.3. Migration vật tư I01 (SCRUM-67)

- Migration `20261114000000_inventory_ledger` tạo `supply_items`, `supply_transactions`, enum `SupplyCategory`/`SupplyTransactionType`, index FK, RLS và thu hồi quyền table/sequence/function của `PUBLIC`, `anon`, `authenticated`, `service_role`. Chỉ thêm bảng mới, không sửa dữ liệu hay migration cũ; `prisma migrate diff` từ DB đã chạy migration sang `schema.prisma` rỗng.
- I03 bổ sung migration `20261124000100_supply_recipient`: thêm `recipient_staff_id` nullable, FK RESTRICT tới `STAFF`; không sửa hay xóa phiếu cũ. Mỗi DB development cần áp dụng migration này trước khi chạy code I03, kể cả luồng nhập kho I02 dùng Prisma Client mới.
- Q02 bổ sung migration `20261124000200_supply_threshold`: thêm `low_stock_threshold` nullable, CHECK không âm; vật tư cũ giữ `NULL`, không tự gán ngưỡng hoặc sửa sổ vật tư. Supabase development của Tiến An đã áp dụng ngày 27/11/2026 theo ủy quyền; các thành viên khác áp dụng trên DB riêng sau khi PR #55 được merge và trước khi dùng Prisma Client mới.
- Migration `20261130000200_record_operating_expenses` thêm `SUPPLY_TRANSACTIONS.unit_cost` tùy chọn chỉ cho phiếu nhập, cùng `DEPARTURE_COSTS.staff_id`, `idempotency_key` duy nhất và `created_at`. Cột mới trên bản ghi cũ giữ `NULL`. Chi phí nhân sự mới liên kết hồ sơ đã phân công. Đã áp dụng migration trên Supabase dev của Tiến An theo ủy quyền ngày 30/11/2026.
- Migration `20261130000300_stock_receipts` thêm `STOCK_RECEIPTS` và `STOCK_RECEIPT_LINES`, RLS và FK RESTRICT. `SUPPLY_TRANSACTIONS.receipt_line_id` nullable và duy nhất, liên kết mỗi dòng phiếu đã duyệt với một bản ghi nhập kho. Phiếu lịch sử giữ nguyên và hiển thị trong sổ **Nhập kho trước đây**. Đã áp dụng và đối chiếu dữ liệu cũ trên Supabase dev của Tiến An ngày 30/11/2026.
- Migration `20261201010000_supply_item_unit_price` thêm một `SUPPLY_ITEMS.unit_price` tùy chọn, số nguyên VND không âm; các vật tư cũ giữ giá chưa xác định cho đến khi được cập nhật. Danh sách `SUPPLIERS` liên kết tùy chọn vào phiếu và được bảo vệ RLS/grants; thông tin hóa đơn tham chiếu cũ được giữ nguyên. `STOCK_RECEIPTS.simulated_paid_at` chỉ được ghi khi Admin xác nhận thanh toán mô phỏng. Chứng từ và sổ kho cũ không bị thay đổi. Đã áp dụng và kiểm tra trên Supabase dev của Tiến An theo yêu cầu.
- Seed development thêm 4 vật tư mẫu, mỗi vật tư một phiếu nhập và 3 phiếu cấp cho chuyến demo Closed, do HRMgr demo ghi; khóa idempotency cố định nên chạy lại không thêm dòng. Chưa áp dụng lên Supabase/DB riêng của thành viên.

### 6.4. Audit hệ thống Q03

- Migration `20261127000000_system_audit_actor` cho phép `AUDIT_LOGS.user_id = NULL` đối với sự kiện tự động đổi trạng thái chuyến. CHECK chỉ cho `NULL` với `DepartureStatusChanged` của `departures`; audit của con người tiếp tục có FK người thực hiện. Không sửa dữ liệu cũ, quyền Data API hoặc RLS. Migration chỉ được áp dụng lên mỗi DB development khi có ủy quyền phù hợp.

### 6.5. Ảnh xe và vật tư

- Migration `20261130000000_operation_asset_images` thêm `VEHICLES.image_url` và `SUPPLY_ITEMS.image_url` tùy chọn. Các URL trỏ tới ảnh public trong `gotrail-media/fleet/` hoặc `gotrail-media/supplies/` tương ứng. Màn đội xe và vật tư trả trường này cho vai trò có quyền đọc danh mục.

### 6.6. Xóa mềm tài khoản nội bộ

- Migration `20261130000100_internal_account_soft_delete` thêm `USERS.deleted_at` nullable. Ràng buộc DB yêu cầu tài khoản có ngày xóa ở trạng thái `Locked`. Khóa chính, email duy nhất và các liên kết đến nhân sự, hóa đơn, kho, audit tiếp tục được giữ.

### 6.7. Ảnh bìa do RouteMgr quản lý

- `TRIP_MEDIA` dùng cùng quan hệ với `TRIPS` và cùng khóa duy nhất `(trip_id, placement, sort_order)`. Migration cho phép `Cover` tại vị trí 0 cho ảnh tham chiếu và vị trí 1 cho ảnh RouteMgr tải lên.

### 6.8. Khuyến mãi theo chuyến, số ghế và voucher

- Admin quản lý ưu đãi tại `/admin/promotions`. Mỗi lần tạo giảm giá tuyến hoặc giảm theo số ghế, Admin đặt tên chương trình và chọn tối đa 100 tuyến trekking đang hoạt động. Danh sách hiển thị một dòng mỗi chương trình. Chi tiết gồm các tab Tuyến áp dụng, Hóa đơn và Cấu hình. Voucher cho phép chọn Tuyến đã chọn hoặc Tất cả tuyến. Khi chọn phạm vi riêng, phải có ít nhất một tuyến.
- `PROMOTION_CAMPAIGNS` lưu tên, loại và cấu hình dùng chung. `PROMOTION_CAMPAIGN_TRIPS` dùng khóa chính `(trip_id, campaign_id)`, liên kết nhiều đợt cho cùng tuyến và tra loại từ campaign. Các chương trình cùng loại trên cùng tuyến phải có khoảng áp dụng không chồng lấn, xét `[starts_at, ends_at)`. Thời điểm kết thúc đợt trước có thể trùng thời điểm bắt đầu đợt sau. Group không đặt mốc đầu hoặc cuối được hiểu là không giới hạn phía đó. Tạo hoặc sửa lịch/phạm vi vi phạm trả 409 `PROMOTION_OVERLAP`, kèm campaign gây xung đột. Các thay đổi lịch khóa tuần tự và khóa tuyến để kiểm tra xung đột trong transaction. Danh mục, báo giá và giữ ghế đọc trực tiếp cùng cấu hình campaign theo thời điểm. `TRIPS.fare_policy` chỉ làm nguồn tương thích cho loại chưa thuộc campaign. Khi chuyển sang campaign, xóa bản sao của loại đó. Từ **Tuyến & điểm đón**, Admin sửa giá gốc hoặc mở quản lý chương trình áp dụng.
- Chính sách giá được chọn từ campaign của tuyến theo thời điểm đặt. Với loại chưa thuộc campaign, dùng `TRIPS.fare_policy` để đọc cấu hình cũ. Admin có thể đặt giá ưu đãi theo VNĐ hoặc giảm từ 1% đến 99%. Giá riêng của chuyến vẫn là giá gốc của chuyến nếu có. Chế độ phần trăm tính trên giá gốc mỗi ghế và làm tròn xuống số tiền giảm. Mức giá sau giảm phải thấp hơn giá gốc. Cấu hình bậc mới hoặc được sửa bắt đầu từ 2 ghế với tỷ lệ tăng theo số ghế.
- Migration `20261202000000_trekking_route_promotions` chuyển tự động khi tất cả chuyến nháp hoặc đang mở bán của cùng tuyến có một cấu hình giống nhau, loại trừ chuyến demo và cấu hình có giá ưu đãi cao hơn hoặc bằng giá cơ sở tuyến. Cấu hình khác nhau hoặc thiếu ở một số chuyến được giữ trong cột cũ để tra cứu. Quản trị viên chọn mức dùng chung tại mục Khuyến mãi.
- `VOUCHERS` có mã chuẩn hóa unique, loại giảm, giá trị, đơn tối thiểu, thời hạn, giới hạn lượt và trạng thái tạm dừng. `VOUCHER_TRIPS` liên kết `VOUCHERS` và `TRIPS` qua hai FK với khóa chính ghép. Không có dòng liên kết nghĩa là tất cả tuyến.
- `INVOICES.voucher_id` là FK tùy chọn đến `VOUCHERS`. `fare_breakdown` lưu giá gốc, giá bán mỗi ghế, số ghế, từng khoản giảm, mã và số tiền phải trả tại thời điểm tạo đơn. `quote_key` phục vụ đối chiếu báo giá và idempotency. Hóa đơn trước migration không có snapshot và vẫn đọc theo `total_amount` cũ.
- `INVOICE_PROMOTION_CAMPAIGNS` lưu chương trình giảm giá tuyến hoặc giảm theo số ghế thực sự đã giảm tiền khi giữ ghế. Số tiền giảm đọc từ `fare_breakdown`. Migration `20261206000000_promotion_campaigns` thêm ba bảng, giữ cấu hình từng tuyến và liên kết voucher cũ. Hóa đơn trước migration tiếp tục tra cứu theo bản chốt giá và `voucher_id` sẵn có.
- Migration `20261201000200_remove_payment_review_reason` bỏ cột lý do cũ của voucher nếu chưa có dữ liệu. Migration `20261203000000_record_unavailable_voucher_payment` thêm `payments.voucher_unavailable` để lưu lý do voucher hết lượt khi đối soát. Trạng thái thanh toán, số tiền thực nhận, payload webhook và liên kết hóa đơn tiếp tục được lưu.

### 6.9. Xóa vật tư, nhà cung cấp và phiếu nhập nháp

- Migration `20261204000000_warehouse_soft_delete` thêm `deleted_at` nullable vào `SUPPLY_ITEMS`, `SUPPLIERS` và `STOCK_RECEIPTS`. Vật tư và nhà cung cấp đã xóa phải ở trạng thái ngừng dùng. Phiếu đã xóa phải là Nháp và nhả khóa trùng số hóa đơn dẫn xuất. Số hóa đơn gốc, ID, dòng phiếu và liên kết lịch sử được giữ để truy vết.

## 7. Quy tắc dữ liệu và đồng thời

HRMgr hoặc Admin chốt thù lao khi phân công nhân sự. Khi kết thúc chuyến, trong cùng giao dịch hệ thống ghi phần thù lao còn thiếu cho người thực hiện sau khi trừ khoản Staff đã ghi cho người đó ở chuyến này. Thao tác kết thúc lặp lại chỉ đọc kết quả cũ.

### 7.1. Khóa ghế nguyên tử
```sql
-- PostgreSQL
UPDATE departure_seats
SET status = 'Locked',
    locked_until = now() + make_interval(mins => $ttl),
    invoice_id = $invoice_id
WHERE dep_seat_id = $seat_id
  AND (status = 'Available' OR (status = 'Locked' AND locked_until <= now()));
```
- **Không** dùng điều kiện `OR locked_until < now()` đơn lẻ, vì ghế `Sold` còn `locked_until` cũ sẽ bị khớp và bán trùng.
- Khi chuyển `Sold` hoặc `Available`, luôn đặt `locked_until = NULL`.
- Khóa nhiều ghế: một transaction, theo thứ tự `dep_seat_id` tăng dần để tránh deadlock.
- Truy vấn sơ đồ ghế coi ghế `Locked` đã quá `locked_until` là `Available` (không phụ thuộc cron).
- Khi giữ lại ghế từ một hold hết hạn, transaction booking phải hủy vé `Pending` cũ và xử lý hóa đơn hết hạn trước khi chèn vé mới, để partial unique không phụ thuộc cron dọn trước. Không hủy vé `Valid` hoặc ghi đè ghế `Sold`.
- K02 thực tế khóa invoice cũ và toàn bộ ghế liên quan, kiểm Pending hết hạn, dọn trong cùng transaction rồi UPDATE từng ghế theo ID tăng dần với điều kiện `Available` và đúng departure. Vì hold hết hạn hợp lệ đã được chuyển Available trước đó, bước UPDATE không thể lấy lại ghế của Paid/Valid/Sold. Một row không khớp rollback cả đơn, snapshot và cleanup trước đó.

### 7.2. Ràng buộc nên có
- UNIQUE(`dep_vehicle_id`, `seat_id`) ở `DEPARTURE_SEATS`.
- Partial UNIQUE(`dep_seat_id`) ở `INVOICE_DETAILS` khi `status <> 'Cancelled'`; giữ lịch sử ticket Pending đã hết hạn và cho phép ghế được đặt lại. Không áp dụng hủy vé Valid trong MVP. UNIQUE(`transaction_id`) ở `PAYMENTS`; UNIQUE(`payment_code`) ở `INVOICES`; UNIQUE(`idempotency_key`) ở `REFUNDS` legacy.
- UNIQUE(`customer_id`, `idempotency_key`) ở `INVOICES`; NULL dành cho legacy. Giữ key cùng lịch sử invoice, không dùng TTL ngắn hơn vòng đời retry.
- UNIQUE(`departure_id`, `staff_id`, `role_in_trip`) ở `DEPARTURE_STAFF`.
- Không điều xe vào chuyến nếu khoảng ngày chuyến giao với `VEHICLE_MAINTENANCE`; không phân công tài xế có `license_expiry` trước ngày chuyến.
- Mọi tiền dùng `decimal` (VND, số nguyên), không dùng float.
- UNIQUE(`vehicle_id`, `seat_name`), UNIQUE(`departure_id`, `vehicle_id`), UNIQUE(`departure_id`, `pickup_id`); ngưỡng `REFUND_POLICY_RULES.hours_before_departure` unique để không mơ hồ khi chọn chính sách.
- CHECK: tiền không âm (refund phải > 0), rating 1–5, tỷ lệ hoàn 0–100, số giờ chính sách không âm, sức chứa/min_passengers > 0, tọa độ ghế không âm/tầng >= 1, ngày kết thúc bảo dưỡng >= ngày bắt đầu, deadline <= ngày khởi hành.
- CHECK trạng thái ghế: `Available` không có invoice/expiry; `Locked` có cả invoice và expiry; `Sold` có invoice, expiry NULL. Mỗi FK có index phục vụ truy vấn và kiểm tra tham chiếu.
- Audit thay đổi trạng thái chuyến do scheduler phải ghi cùng transaction với actor hệ thống (`user_id = NULL`) và nguồn `cron`; không mạo danh nhân viên. CHECK DB giới hạn loại sự kiện được phép có actor hệ thống theo 6.4.
- Service bắt buộc kiểm tra quan hệ chéo trong transaction: ghế thuộc đúng xe; điểm đón thuộc đúng tuyến; phân công xe thuộc đúng chuyến và role đúng loại nhân sự; invoice detail/ghế/điểm đón cùng chuyến; payment được refund thuộc đúng invoice; review thuộc vé của customer. FK đơn lẻ chưa kiểm tra các điều kiện này. Máy trạng thái và điều kiện chốt chạy thuộc bước 3–7.

### 7.3. Công thức

MVP v2 báo cáo doanh thu từ payment Success được đối soát, không cộng NeedsReview. Công thức trừ refund và lãi/lỗ bên dưới giữ để giải thích dữ liệu legacy/giai đoạn sau, không phải yêu cầu xây module chi phí/hoàn tiền hiện tại.

Theo quyết định B04 (10/11/2026), một payment `Success` có thể lớn hơn hóa đơn. **Doanh thu vé tính theo `SUM(INVOICES.total_amount)` của hóa đơn `Paid`**; phần thu thừa `PAYMENTS.amount - INVOICES.total_amount` là chênh lệch thu, theo dõi riêng ở đối soát Admin và không cộng vào doanh thu vé. Công thức doanh thu thuần bên dưới dùng `PAYMENTS.amount` nên chỉ phản ánh tiền thực nhận, không phải doanh thu vé.
- Q01/SCRUM-45: doanh thu vé được ghi nhận một lần theo thời điểm ghi payment `Success` đầu tiên; số thực nhận, chênh lệch thu và NeedsReview được nhóm theo ngày ghi payment. Lọc ngày theo `Asia/Ho_Chi_Minh`.
- Mục **Thống kê** (`/admin/statistics`) dành cho Admin. Bảng thu–chi so sánh năm hiện tại và hai năm trước, đồng thời xem được từng quý hoặc tháng trong mỗi năm. Tổng thu là doanh thu vé theo lần thanh toán thành công đầu tiên. Tổng chi ghi nhận gồm thù lao và chi phí trực tiếp theo ngày khởi hành, bảo dưỡng theo ngày bắt đầu, và tiền mua vật tư theo ngày nhập kho. Kỳ tính theo giờ Việt Nam. Chênh lệch bằng tổng thu trừ tổng chi ghi nhận.
- Trang **Chi phí vận hành** mặc định lọc chuyến đã kết thúc. Admin chỉ bổ sung nhiên liệu, cầu đường và phí phát sinh khác khi chuyến ở trạng thái `Ended`. Hệ thống ghi thù lao từ phân công khi kết thúc chuyến. Chi tiết chuyến định giá vật tư đã dùng từ số lượng cấp trừ số lượng hoàn. Tổng chi trong Thống kê ghi tiền mua một lần theo chứng từ nhập kho. Phiếu mới dùng tổng hóa đơn tại thời điểm duyệt, gồm điều chỉnh trên chứng từ. Phiếu cũ có đơn giá dùng số lượng × đơn giá. Các khoản mới dùng VND nguyên dương, khóa chống ghi trùng và audit tiền trong cùng giao dịch.
- Báo cáo tiền vé chọn một năm và xem theo quý, cả năm hoặc khoảng 3, 6, 9, 12 tháng trong năm theo giờ Việt Nam. Bảng chuyến xếp tối đa 10 **chuyến khởi hành** theo doanh thu trong kỳ, dùng ID để phân thứ tự khi bằng tiền. Có thể nhóm theo nhân viên chịu trách nhiệm trên hóa đơn hoặc người mua. Dòng tổng và biểu đồ mặc định tính tất cả bản ghi trong kỳ; chọn một dòng để xem biểu đồ riêng.
- Danh sách hóa đơn, vé, thanh toán gắn hóa đơn và báo cáo vận hành lọc theo chuyến `is_demo=false`. Chi tiết theo ID vẫn được truy cập qua quyền hiện có để đối soát. Số tiền, vé và ghế đã ghi được lưu cùng liên kết lịch sử.
- Số `Pending`/`Paid`/`Expired` đếm các hóa đơn được **tạo trong kỳ**, theo trạng thái hiệu lực khi xem báo cáo. `Pending` có `expires_at` đến hoặc trước mốc đọc tính là `Expired`, dù cron chưa cập nhật DB; `Paid` không đổi. Đây không phải số đơn vừa thanh toán trong kỳ hay ảnh chụp trạng thái lịch sử. Khi hiển thị phải ghi rõ hai mốc này; không sửa dữ liệu khi đọc.
- Số Leader tối thiểu = `CEIL(COUNT(INVOICE_DETAILS WHERE status = 'Valid') / LEADER_RATIO)`.
- Doanh thu thuần chuyến = `SUM(PAYMENTS.amount WHERE status = 'Success')` − `SUM(REFUNDS.amount WHERE status = 'Completed')`.
- Lãi/lỗ chuyến = doanh thu thuần − `SUM(DEPARTURE_COSTS.amount)`. Chi phí bảo dưỡng xe dài hạn không trừ vào một chuyến.

### 7.4. Catalog nguồn và dữ liệu kiểm thử

- Chỉ import snapshot đã review cùng manifest và digest tương ứng; `source_url` là khóa idempotency. Chạy lại giữ nguyên nội dung/giá/điểm đón đã có; cập nhật snapshot mới cần review và kế hoạch refresh riêng.
- Giá tham khảo dùng gói xe khứ hồi + Leader (`KHÁM PHÁ`), ưu tiên ô chọn vé khi phần tiêu đề làm tròn khác nhau. Không lấy giá thấp nhất của vé tự đến hoặc vé không có Leader. Đối chiếu lại giá trước khi mở bán thực tế.
- Chỉ điểm đón xe được review mới vào catalog MVP; điểm hẹn khách `NHẬP HỘI` không trở thành điểm đón vé xe. Truy vấn lựa chọn mới lọc `is_active=true`; vé/lịch sử cũ vẫn giữ FK.
- Chưa có ngày khởi hành nguồn: importer không tạo `Departure` hay suy diễn `pickup_time` từ `HH:mm`. Giữ ngày/giờ fixture tháng 1/2030 và gắn `is_demo=true`. Luồng public/booking thực tế bắt buộc loại `is_demo=true`, kể cả khi status là `Open`; điểm đón không hoạt động không được chọn mới.
- Thay demo dùng một transaction, khóa cùng seed và chặn ghi vào các bảng liên quan trong thời gian ngắn. Chỉ chuyển hai tuyến demo nhận diện chính xác khi chưa có booking/chi phí/ghế giữ hoặc bán; nội dung và danh tính fixture bị thay đổi thì dừng để đối chiếu. Không xóa tuyến, chuyến, vé hoặc bản ghi tài chính.
- Chạy seed fixture trên PostgreSQL cục bộ. Supabase development dùng migration và các lệnh nhập catalog đã đối chiếu. Danh sách chuyến điều hành và chỉ số vận hành loại chuyến có `is_demo=true`. Chuyến thử không cản việc ngừng sử dụng xe hoặc nhân sự khi tài nguyên đã hết phân công vận hành. Các hóa đơn, vé, giao dịch và liên kết lịch sử tiếp tục lưu để tra cứu.

### 7.5. Phiên, giới hạn Auth và audit

- Đăng ký public chỉ nhận email/mật khẩu/họ tên/điện thoại, luôn Customer Active; từ chối `role`, `status` và trường thừa. Email trim/lowercase; bcrypt cost 12, mật khẩu tối thiểu 6 ký tự theo yêu cầu ngày 30/11/2026, tối đa 72 byte UTF-8 và không trim.
- JWT tối đa tuyệt đối 8 giờ; role/status/version được server đối chiếu DB trên request được bảo vệ. Client session update không đổi quyền. Đổi role, khóa, mở khóa hoặc xóa tài khoản đều tăng `auth_version`. Sau khi mở khóa, người dùng phải đăng nhập lại. Proxy chỉ là kiểm tra sơ bộ; protected page/action gọi `getRouteActor`, handler/service kiểm lại quyền.
- Cutover A02 dùng cùng advisory lock `717002` với thay đổi quyền Admin rồi khóa bảng users khi thay enum; role/status/auth_version và audit cùng transaction. Mỗi Accountant tăng version một lần; ghi RoleChanged, và AccountStatusChanged chỉ khi từ Active sang Locked. Audit migration gắn `source=SystemMigration` cùng tên migration; vì audit_logs.user_id bắt buộc, FK trỏ tài khoản bị chuyển đổi và metadata phân biệt đây là tác vụ hệ thống, không gán Admin/người thao tác giả. Không ghi email/password/bank data. Rollback lỗi audit/DDL khôi phục toàn bộ thay đổi; phục hồi schema sau commit không tự mở khóa, hồi quyền hoặc giảm version.
- Counter Upstash Redis dùng fixed window 15 phút tính từ lần thử đầu: login 10/email, đăng ký 3/email. Trên Vercel thêm 50 lần/IP cho mỗi luồng, chỉ tin header của platform khi `VERCEL=1`; host khác/local dùng theo email, public self-host phải cấu hình limiter tại ingress đáng tin cậy. Keys tách namespace app/môi trường, HMAC email/IP bằng Auth secret, không lưu giá trị gốc. Lua tăng counter và gắn TTL nguyên tử, cap tại limit + 1; các lần thử sau không kéo dài TTL. Không dùng quota chung toàn site; analytics tắt.
- Redis thiếu cấu hình/lỗi/quota/timeout thì từ chối Auth có kiểm soát, không fallback RAM. REST timeout 2 giây, không retry counter. Registration trả 503 `AUTH_UNAVAILABLE`; Credentials trả mã lỗi `AUTH_UNAVAILABLE`, không tiết lộ chi tiết Redis/DB. Hết budget login vẫn dùng `CredentialsSignin` chung; registration dùng 429 `RATE_LIMITED`. Kiểm tra phiên hiện có dựa PostgreSQL, không phụ thuộc Redis.
- Admin thay role/status và audit trong cùng transaction; serialize thay đổi quyền bằng advisory lock để bảo vệ Admin Active cuối cùng. Từ chối chuyển role phá liên kết Leader/STAFF. Cấp tài khoản Leader + STAFF atomic thuộc bước nhân sự tiếp theo.
- Admin tạo tài khoản RouteMgr, HRMgr, Leader và Admin từ màn Tài khoản. Tạo Leader gọi chung nghiệp vụ O02 để liên kết hồ sơ nhân sự. Sửa họ tên và điện thoại của Leader đồng bộ hai bản ghi trong cùng transaction. Đổi email tăng `auth_version`.
- Tài khoản bị khóa vẫn hiện ở bộ lọc **Đã khóa** và Admin có thể mở khóa. Admin có thể **Xóa** tài khoản nội bộ hoặc khách hàng. Thao tác này đặt `deleted_at`, chuyển `Locked`, thu hồi phiên và ẩn hồ sơ khỏi tất cả bộ lọc danh bạ. Hóa đơn, vé và nhật ký của tài khoản được giữ nguyên. Việc xóa và ghi audit diễn ra cùng transaction, dùng advisory lock chung với thay đổi quyền để bảo vệ Admin Active cuối cùng.
- O02 (SCRUM-17, branch `feat/staff-personnel`): `GET/POST /api/staff/personnel`, `GET/PATCH/DELETE /api/staff/personnel/:id` cho HRMgr/Admin. Leader bắt buộc kèm `account` {email, password theo luật đăng ký}; server tạo USERS role Leader Active + STAFF trong một transaction và ghi `LeaderAccountCreated`; trùng email trả 409 và không tạo gì. Driver/Assistant không có tài khoản. Driver bắt buộc đủ số/hạng/hạn bằng, hạn ≥ ngày Việt Nam hiện tại; loại khác không nhận dữ liệu bằng lái. `staff_type` không đổi sau khi tạo. Sửa khóa row STAFF `FOR UPDATE` như phân công; nhân sự còn phân công ở chuyến chưa Ended không được chuyển Inactive, hạn bằng Driver phải phủ mọi ngày chuyến đó (409). DELETE chuyển Inactive, idempotent. DTO không trả password_hash/auth_version. Chưa làm: Leader tự xem hồ sơ của mình, khóa tài khoản khi Leader nghỉ (Admin vẫn dùng API access hiện có).
- Audit dùng event allowlist: role/status tài khoản, trạng thái chuyến hoặc số tiền của payment/refund/chi phí. Không nhận mô tả tự do, credentials, thông tin ngân hàng hoặc request dump. Các workflow tiền/chuyến gọi helper trong transaction khi triển khai ở bước tương ứng.
- `GET /api/invoices/:id` là DTO cho owner Customer/Admin, được mở rộng trong K03 theo 7.10; không mở quyền cho RouteMgr ở endpoint Customer. `GET /api/leader/departures` chỉ lấy staff Active, assignment Leader và trạng thái Confirmed/Running/Ended, tối đa 100, không paging; manifest từng chuyến theo L01 (5.4). Admin được xem các chuyến trong nhóm trạng thái này.

### 7.6. Quản lý catalog và khóa tuyến

- Public catalog chỉ trả tuyến `is_active=true`, điểm đón `is_active=true`; tuyến đã khóa trả 404 ở detail/điểm đón/lịch public. API chuyến public chỉ trả `Open`, `is_demo=false`, deadline và ngày khởi hành lớn hơn thời điểm truy vấn.
- Chi tiết tuyến hiển thị xe và vật tư theo chuyến khách chọn. Lịch public trả loại xe, số chỗ, ảnh xe đã phân công, tên, ảnh, đơn vị và số lượng vật tư đang cấp bằng số đã cấp trừ số đã hoàn. Các trường biển số, nhân sự, số lượng từng lượt cấp/hoàn, tồn kho và nội dung phiếu thuộc dữ liệu nội bộ.
- RouteMgr/Admin tạo/sửa/khóa/mở lại tuyến và điểm đón; service đối chiếu role/status/auth_version từ DB. Client không đổi `trip_id` của điểm đón hoặc provenance `source_url`/`source_fetched_at` của tuyến import.
- Khóa tuyến ẩn catalog và chặn tạo chuyến mới/mở lại chuyến trên tuyến đó; không tự hủy/dời/đổi trạng thái chuyến hiện có, không sửa vé/hóa đơn/ghế. Các workflow vận hành cũ tiếp tục dùng ID/FK; MVP không cung cấp hủy/dời chuyến theo mục 8.4.
- Trigger `departures_active_trip_check` kiểm tra parent active khi INSERT Departure, đổi parent hoặc chuyển sang Open; khóa parent bằng `FOR SHARE`, xung đột với khóa cập nhật/khóa tuyến, để tránh race check-then-write. Trạng thái khác của chuyến cũ không bị trigger chặn. Trigger không thay thế kiểm quyền, kiểm quan hệ chéo và máy trạng thái ở services khi triển khai bước chuyến.
- Tạo tuyến, đổi `base_price` và đổi `is_active` ghi audit allowlist trong cùng transaction; khóa row tuyến khi sửa để giá trước/sau nối đúng lịch sử. Không ghi nội dung tuyến, địa chỉ, credentials hoặc request body vào log.
- API catalog dùng DTO, VND/length dạng chuỗi, thời gian UTC ISO; giới hạn pageSize 50. POST tạo mới không có idempotency key, không tự retry sau timeout chưa biết kết quả; PATCH/khóa cùng giá trị không tạo thêm audit giá/trạng thái.
- `TripSummaryDto` và `TripDto` trả `tags` theo thứ tự đã lưu và `difficulty_level` là chuỗi `"1"` đến `"5"` hoặc `null`. Mức tham chiếu lấy từ số vạch được tô trong biểu tượng nguồn. Mức cũ ngoài thang được giữ trong DB và trả `null` cho đến khi nhân viên xác minh lại.
- RouteMgr/Admin nhập tối đa 6 nhãn văn bản, mỗi nhãn 1–60 ký tự, không trùng sau khi chuẩn hóa chữ hoa/thường. PATCH bỏ qua các trường không gửi. Gửi `tags: []` xóa nhãn riêng, `difficulty_level: null` bỏ mức đã đặt. Carousel dùng thông tin gói vé mặc định khi danh sách nhãn rỗng và hiện “Đang cập nhật” khi chưa có độ khó.

### 7.7. Media tuyến và dữ liệu tham chiếu

- Public list có `cover_image_url` nullable, detail có `media` array; chỉ trả media active và tuyến active. DTO gồm placement/order/url/alt/caption/title/body; không trả hash/source provenance. Chưa có media trả null/[], không dùng ảnh Chứa Chan cho mọi tuyến. Các trường hiện có giữ nguyên kiểu và ý nghĩa.
- Source manifest ghép theo canonical `Trip.source_url`, không ID của một DB cụ thể. Hero giữ đúng ảnh đầu trang; không tự ghép ảnh lịch trình thành hero. Caption thiếu để null, alt trung tính; ảnh marketing của nguồn không chứng minh vị trí chụp hoặc xe/Leader đã phân công.
- Upload chỉ qua Storage API, server-only credentials và đúng project development. Object path theo SHA-256, không overwrite; kiểm byte hash trước/sau upload. Allowlist ảnh HTTPS từ gotrail.vn/wp-content/uploads, redirect cùng nguồn, MIME/magic bytes và ceiling 12 MiB/file (nguồn đã xác minh có PNG 9.2 MB). Không ghi URL/token bí mật vào manifest/logs.
- Chỉ viết resolved manifest sau khi toàn bộ ảnh đã được xác minh trên Storage; upload lỗi có thể để lại object chưa gắn DB, không tự xóa object dùng chung. Import DB riêng trong transaction, khóa seed/import, insert-only và dừng khi bản ghi khác snapshot để giữ chỉnh sửa tay; chạy lại không đổi IDs/nội dung/is_active. Dry-run rollback giữ bản ghi nghiệp vụ nhưng sequence có thể tăng.
- Repo chỉ chia sẻ JSON metadata nhỏ và assets UI chung. Member dùng DB riêng có thể seed metadata trỏ kho ảnh tham chiếu public chung. Migration và seed DB không sao chép file Storage.
- RouteMgr/Admin có thể tải ảnh bìa JPG, PNG hoặc WebP tối đa 3 MiB khi tạo hoặc sửa tuyến. Server kiểm loại ảnh và lưu object theo SHA-256 trước khi ghi `TRIP_MEDIA` cùng transaction tạo/sửa tuyến. Nếu cả hai ảnh bìa đang active, list và detail ưu tiên ảnh ở vị trí 1. Import vẫn ghi và so khớp ảnh tham chiếu ở vị trí 0.

### 7.8. Bất biến người phụ trách hóa đơn

- Assignment người phụ trách và snapshot phải nhất quán với transaction tạo invoice. K02 local ngày 28/10 chốt thứ tự: advisory lock theo customer/key → departure FOR SHARE → trip FOR SHARE → buyer/owner users theo ID tăng dần FOR SHARE → tạo invoice mới → các invoice cũ liên quan FOR UPDATE theo ID tăng dần → toàn bộ ghế yêu cầu và ghế của invoice cũ theo dep_seat_id tăng dần FOR UPDATE. Shared row locks xung đột với writer đổi assignment/account/trip; re-read sau khi chờ và giữ tới commit. Account service giữ advisory lock 717002 riêng; booking dùng không gian hai khóa 717025 + hash customer/key, không thay quy tắc account hiện hành.
- Retry một request booking không tạo invoice thứ hai hoặc đổi người đứng tên trên invoice cũ. Thất bại khóa bất kỳ ghế nào rollback cả invoice và snapshot.
- Key so sánh toàn bộ payload đã normalize/sắp theo ghế: departure, seat, pickup, tên/SĐT/liên hệ khẩn cấp/cam kết sức khỏe; cùng key nhưng khác payload trả 409 RESOURCE_CONFLICT. Retry nguyên request trả invoice/snapshot cũ, không gia hạn hold hoặc đổi theo assignment/giá mới. UNIQUE là ràng buộc bền vững; advisory transaction lock tuần tự hóa request trùng trước khi lấy resource locks.
- Đơn mới chỉ vào chuyến Open thật, tuyến/điểm đón active, trước deadline và ngày khởi hành; pickup phải cùng tuyến/chuyến. Giá lấy trong transaction, VND dùng Decimal, limit/TTL theo settings mặc định 10/15. Recheck thời gian sau khi chờ khóa ghế; quá deadline rollback, TTL bắt đầu từ lần kiểm này. Customer không gửi buyer/price/owner/state; Admin kế thừa quyền theo ma trận 3.2 nhưng tạo đơn cho chính actor, không chỉ định Customer khác.
- Đổi tên/khóa/đổi role nhân viên không ghi đè snapshot hoặc cascade xóa invoice. Payment retry không tra người phụ trách hiện tại để thay danh tính lịch sử; điều kiện tiền/ghế vẫn theo 5.2.
- Quyền đọc: Customer own; RouteMgr có invoice.responsible_user_id của mình; Admin toàn bộ. Leader chỉ manifest assigned, HRMgr chỉ số lượng vận hành, không hưởng thêm quyền tiền vì có liên kết nhân sự.
- DTO customer chỉ trả tên/role snapshot cần hiển thị; không trả email, điện thoại riêng, auth_version hoặc hồ sơ nhân viên. Audit đổi phân công lưu actor/old_id/new_id/thời gian; không ghi PII tự do. Từ chối mass assignment các cột trách nhiệm từ payload Customer.
- POST `/api/departures/:id/holds` trả 201 với HoldDto trong envelope/no-store hiện hành, gồm tên/role snapshot và ticket summary; không trả responsible_user_id, số điện thoại/liên hệ khẩn cấp hoặc payload nội bộ. Endpoint yêu cầu phiên hợp lệ và canonical Origin. Quyền đọc invoice chi tiết/RouteMgr thuộc module hóa đơn tiếp theo; K02 không mở rộng GET invoice summary hiện hành.
- Đã kiểm định local: 154 tests, 799 HTTP checks/33 protected methods, 13 nhóm concurrency K02 trên PostgreSQL nhiều kết nối và 4 nhóm hồi quy O03/O04. Đây chưa phải migration Supabase, UI checkout, K03 VietQR, K04 limiter/cron hoặc payment.

### 7.9. Tạo chuyến và phân công O03/O04 — checkpoint 26/10/2026

- Handler → Business service → repository, cùng transaction cho thay đổi và audit. O03 chỉ tạo/sửa Draft và chuyển Draft → Open; các cạnh trạng thái còn lại thuộc O05. RouteMgr/Admin quản lý Draft; Admin mới được đổi người phụ trách đã có. RouteMgr tạo Draft tự nhận trách nhiệm; Admin tạo phải chọn RouteMgr Active.
- Draft đã có xe/phân công không được đổi `departure_date` sang giá trị khác: trả `RESOURCE_CONFLICT`; gỡ phân công trước rồi đổi ngày, sau đó phân công lại để chạy đủ kiểm tra lịch. Gửi lại cùng timestamp không phải đổi lịch. Open trở đi không sửa lịch/giá/điểm đón qua API này.
- Mở bán kiểm tra lại tuyến/điểm đón active, deadline/lịch đón, RouteMgr phụ trách Active, mỗi xe Ready/không bảo dưỡng/không trùng ngày và tập ghế sinh đúng toàn bộ ghế active. Nhân sự đã gán phải Active/đúng loại; Driver có số bằng và hạn bằng còn hiệu lực vào ngày chuyến; Leader có tài khoản Leader Active. Thiếu nhân sự tối thiểu để Confirmed thuộc O05, không chuyển điều kiện đó sang Open.
- HRMgr/Admin ghi phân công. GET assignments cho HRMgr/Admin đọc toàn bộ; RouteMgr đọc chuyến do mình phụ trách; Leader chỉ đọc chuyến mình được gán vai trò Leader, hồ sơ Active và đúng loại Leader, trạng thái Confirmed/Running/Ended. Không trả email/điện thoại hoặc thông tin tài khoản qua DTO phân công.
- Gán xe lại giữ nguyên hàng phân công và `dep_seat_id`, chỉ sinh ghế active chưa có. Không gỡ xe khi có ghế Locked/Sold hoặc lịch sử vé, hoặc khi đây là xe cuối của chuyến không còn Draft. Không thay đổi Sold/nhả ghế của booking. Gán lại cùng nhân sự/vai trò/xe trả phân công hiện có; chuyển xe cần gỡ phân công trước.
- Chống trùng lịch theo **ngày Việt Nam của thời điểm khởi hành**, loại các chuyến Ended/Cancelled/Rescheduled khỏi kiểm tra bận. Chưa có thời điểm kết thúc nên chưa hỗ trợ kiểm tra giao nhau của chuyến nhiều ngày; đây là giới hạn dữ liệu hiện tại.
- Thứ tự khóa: departure `FOR UPDATE`; tuyến trước điểm đón khi cần; xe theo ID tăng dần; nhân sự theo ID tăng dần; tài khoản liên quan `FOR SHARE` khi kiểm điều kiện. Người phụ trách mở chuyến cũng được giữ `FOR SHARE` tới commit. Hai chuyến khác nhau gán cùng nhân sự phải cùng khóa row STAFF trước kiểm lịch và ghi; không chỉ khóa hai departure riêng. Module O02 cập nhật hồ sơ/credential cần giữ quy ước khóa tương thích.
- O05 (SCRUM-20, branch `feat/departure-status-machine`): cùng `PATCH /api/staff/departures/:id` nhận `status` Closed/Confirmed/Running, chỉ đổi trạng thái (gửi kèm field khác trả 422), khóa departure `FOR UPDATE` và ghi `DepartureStatusChanged` cùng transaction. Chỉ đi đúng một cạnh kế tiếp; nhảy cạnh, lặp lại trạng thái hiện tại, Draft/Ended/Cancelled/Rescheduled trả 409 `RESOURCE_CONFLICT`, dữ liệu không đổi. Open → Closed khi tới `booking_deadline` hoặc mọi ghế đã Sold; còn Pending/Locked chỉ chặn đóng sớm theo điều kiện hết ghế, không kéo dài deadline và không nhả hold khi đóng. Closed → Confirmed kiểm lại toàn bộ điều kiện mở bán, số vé Valid ≥ `min_passengers`, mỗi xe ≥ 1 Driver + ≥ 1 Assistant, số Leader ≥ CEIL(vé Valid / `LEADER_RATIO`, mặc định 15). Confirmed → Running do RouteMgr/Admin chủ động chuyển, sớm nhất tại `min(departure_date, pickup_time sớm nhất nếu có)`, kể cả điểm đón thuộc tối hôm trước; không có điểm đón thì dùng `departure_date`. Kiểm lại đầy đủ điều kiện vận hành/crew trước Running (xe, ghế, tư cách nhân sự, số Driver/Assistant/Leader), vì phân công có thể đã đổi sau khi chốt. Running → Ended thuộc L02: `POST /api/leader/departures/:id/end` (không body), chỉ Leader được gán (STAFF Active) hoặc Admin; chuyến ngoài phân công hoặc chưa tới Confirmed trả 404 như manifest L01, Confirmed trả 409; khóa departure `FOR UPDATE`, ghi `DepartureStatusChanged` cùng transaction; gọi lại khi đã Ended trả `changed: false`, không ghi audit lần hai. Không đổi Paid/Valid/Sold, mã vé hay trạng thái check-in.
- Bất biến phân công từ Confirmed: mỗi xe luôn có ≥ 1 Driver + ≥ 1 Assistant và số Leader ≥ CEIL(vé Valid / `LEADER_RATIO`). Ở Confirmed, gỡ nhân sự hoặc gỡ xe chỉ được khi vẫn giữ bất biến (409 nếu làm trống chỗ); không thêm xe mới (xe mới chưa có tổ lái). Thay nhân sự dùng `POST /api/staff/departures/:id/staff` kèm `replace_dep_staff_id` cùng vai trò, cùng xe: gỡ cũ + gán mới trong một transaction, người mới không đủ điều kiện thì giữ nguyên người cũ. Từ Running trở đi khóa toàn bộ phân công. **Đã chốt 03/11/2026:** (1) hết ghế chỉ tính Sold, Pending/Locked không kéo dài booking_deadline; (2) mốc sớm nhất Running theo lịch khởi hành/đón đầu như trên, thay đề xuất đầu ngày.
- A01: Admin không thể giảm `LEADER_RATIO` nếu mức mới khiến chuyến `Confirmed` hoặc `Running` đang thiếu Leader theo công thức trên (trả 409, không đổi setting/audit). Việc xác nhận, đổi trạng thái/phân công và thay đổi tỷ lệ phải phối hợp khóa để cùng lúc không tạo trạng thái thiếu Leader; tăng tỷ lệ vẫn được phép vì không làm tăng số Leader cần có.
- Khi sửa setting, kiểm tra lại trạng thái/quyền phiên Admin sau khi chờ khóa và giữ khóa tài khoản tới lúc transaction hoàn tất; tài khoản đã bị khóa hoặc thu hồi phiên trước đó không được thay đổi cấu hình.
- Booking/K02 phải đọc lại người phụ trách và ghi snapshot trong transaction của chính nó theo 7.8; O03 mở bán thành công không thay thế kiểm tra lúc tạo invoice. Chưa coi snapshot hóa đơn/thanh toán/O05 hoặc UI O06/O07 đã hoàn thành.

### 7.10. DTO hóa đơn và dữ liệu VietQR K03 — checkpoint local 29/10/2026

- K03/SCRUM-26 (assignee live Tiến An): mở rộng GET invoice hiện có, giữ nguyên các field summary và thêm customer_name, chuyến/ghế/hành khách/điểm đón tối thiểu, tên/role snapshot nhân viên và server_time. Handler → bound accountDataService → repository; không sửa schema hoặc transaction giữ ghế K02.
- Service xác minh identity/role từ DB; Customer query theo customer_id của actor, Admin đọc toàn bộ. Khác chủ hoặc không tồn tại cùng trả 404; Guest 401, staff khác 403. RouteMgr assigned dùng M01 riêng. Money là chuỗi VND nguyên từ Decimal; tất cả timestamp là UTC ISO.
- Snapshot nhân viên lấy từ invoice, không JOIN tên/role nhân viên hiện tại; legacy giữ NULL. Không trả responsible_user_id, customer_id, idempotency key, email/điện thoại/cam kết sức khỏe/liên hệ khẩn cấp, credential/session data, ticket QR, raw payment hoặc refund. Tên tuyến/điểm đón/người mua là nhãn hiện hành qua FK, không phải snapshot lịch sử mới.
- payment là union có status: Ready trả bank_id/account_number/account_name của công ty, amount = total_amount, transfer_content = payment_code và qr_url. Chỉ Pending còn expires_at > server_time mới có hướng dẫn; Expired hoặc Pending đã hết hạn trả Expired, Paid/Cancelled trả NotPayable. Không sửa trạng thái invoice/ticket/ghế khi GET, không gia hạn hoặc tự phục hồi hold.
- BANK_ID/BANK_ACCOUNT_NUMBER/BANK_ACCOUNT_NAME được đọc server-side lúc cần; thiếu hoặc sai định dạng trả payment.status=Unavailable, hóa đơn vẫn đọc được. BANK_ID nhận BIN/code/tên viết tắt chữ-số; account 1–19 chữ-số, giữ số 0 đầu; tên ASCII không dấu tối đa 80 ký tự, hiển thị uppercase. Số tiền 0/vượt 13 chữ số hoặc payment_code không tương thích QR không được tạo chỉ dẫn sai; không làm tròn/cắt ngắn hay đổi mã/giá đã lưu.
- qr_url theo [quick link hiện hành của SePay](https://docs.sepay.vn/tao-qr-code-vietqr-dong.html): origin cố định https://vietqr.app, path /img, query acc/bank/amount/des/holder/template=compact được encode. Không nhận tài khoản/số tiền/nội dung/URL từ query của Customer, không gọi provider từ server và không đưa SePay API key vào URL/DTO. URL được tạo không phải bằng chứng tiền đã vào hoặc xác minh chủ tài khoản.
- K03 chỉ cung cấp DTO/link ảnh VietQR; K04 rate limit, K05 UI, P01/P02 webhook/xác nhận Paid/Valid/Sold và P04 phát hành vé QR vẫn là scope riêng. Cấu hình ngân hàng thật và việc quét/chuyển tiền chưa được kiểm định bằng tiền thật trong checkpoint này.

### 7.11. Validation và rate limit giữ ghế K04 — checkpoint local 29/10/2026

- K04/SCRUM-27 (assignee live Tiến An) bảo vệ POST `/api/departures/:id/holds`. Guest trả 401; role khác Customer/Admin trả 403. Handler xác minh phiên, canonical Origin, ID và JSON tối đa 32 KiB; service kiểm tra payload strict, hành khách, cam kết sức khỏe, ID hợp lệ và ghế không trùng. Giới hạn nghiệp vụ `MAX_SEATS_PER_INVOICE` (default 10), điểm đón thuộc chuyến/tuyến đang hoạt động, chuyến Open/còn hạn/không demo và trạng thái ghế vẫn được kiểm tra server-side trong transaction K02.
- Mỗi tài khoản có 10 lần thử/60 giây, dùng chung qua mọi chuyến và idempotency key; Admin cũng chịu giới hạn. Trên Vercel thêm 50 lần thử/60 giây theo IP do platform xác thực (`VERCEL=1`). Local/host khác không tin header IP do browser gửi; public self-host cần limiter tại ingress đáng tin cậy. Cửa sổ tính từ lần thử đầu, không gia hạn TTL khi retry hoặc bị chặn. Retry cùng key cũng tính quota; xác thực/Origin/payload cấu trúc sai không tiêu quota.
- Tái sử dụng Upstash và AUTH_SECRET, không thêm bảng counter hoặc credentials. Namespace mặc định `go-trail:booking:<VERCEL_ENV hoặc NODE_ENV hoặc development>`, có thể tách riêng bằng `BOOKING_RATE_LIMIT_NAMESPACE`. HMAC SHA-256 che user ID/IP; scope và namespace tách quota Booking khỏi Auth. Lua nguyên tử tăng counter/gắn TTL, cap tại limit + 1; Auth giữ cửa sổ/giới hạn hiện hành ở 7.5.
- Hết quota trả 429 `RATE_LIMITED` với `Retry-After` là số giây còn lại (1–60); lỗi/timeout/thiếu cấu hình Redis trả 503 `BOOKING_UNAVAILABLE` với thông báo chung, không fallback RAM. Giữ envelope `{error:{code,message}}` và `Cache-Control: private, no-store`; không lộ endpoint/token/provider error. SDK timeout 2 giây mỗi thao tác, không retry counter. Đọc invoice/phiên hiện có không phụ thuộc Redis.
- Handler → bound `bookingService.holdSeats` → policy service → repository Redis; sau khi được nhận mới vào transaction K02. Không gọi Redis khi đang giữ khóa tài nguyên SQL; transaction vẫn xác minh lại actor và toàn bộ điều kiện K02. 429/503 không tạo/gia hạn invoice, không sửa vé/ghế; idempotent replay giữ nguyên invoice/expires_at. Không thêm migration, cron, payment hoặc UI trong K04.
- Đã kiểm định local: 174 tests, 833 HTTP checks/33 protected methods, 8 nhóm Auth HTTP và kiểm tra quota/TTL/concurrency trên Redis thật. Đây chưa phải CI/review chéo hoặc nghiệm thu UI K05; bằng chứng chi tiết trong tài liệu development nội bộ.

### 7.12. Sổ vật tư I01, danh mục I02 và cấp/hoàn theo chuyến I03

- Một kho MVP. `SUPPLY_ITEMS` là danh mục tên duy nhất, nhóm Food/Drink/Gear/Medical và `unit` mô tả đơn vị đếm, ví dụ "chai 500ml" hoặc "gói 100g". Mọi số lượng là số nguyên theo đơn vị đó. Đơn vị tính cố định từ lúc tạo, kể cả khi chưa có giao dịch hoặc đưa vật tư đã xóa trở lại qua form/Excel; muốn dùng đơn vị khác phải tạo vật tư khác. Giá, tên và ảnh vẫn sửa được. Ảnh vật tư nhận URL HTTPS công khai, gồm Supabase Storage và website ngoài; form, API, Excel và dữ liệu trang chuyến dùng chung quy tắc URL. Không tải ảnh ngoài qua server để xác minh nội dung. `is_active = false` ngừng sử dụng và có thể bật lại. **Xóa** ghi `deleted_at` để rút vật tư không có giao dịch kho hoặc dòng phiếu còn hiệu lực khỏi danh mục, bộ chọn và dữ liệu xuất.
- `SUPPLY_TRANSACTIONS` là sổ cái chỉ ghi thêm: trigger chặn UPDATE/DELETE (SQLSTATE 23001); sửa sai bằng phiếu bù (Receive/Return/Dispose). `quantity > 0`, chiều cộng/trừ lấy từ `txn_type`. Issue (cấp cho chuyến) và Return (hoàn nhập dư) bắt buộc `departure_id`; Receive (nhập kho) và Dispose (xuất hủy/hao hụt) không có chuyến. Mỗi phiếu có `created_by_user_id` và `idempotency_key` UNIQUE toàn bảng, đúng format 16–64 ký tự `[A-Za-z0-9_-]`. FK RESTRICT tới vật tư, chuyến, người thao tác. Migration `20261124000100_supply_recipient` thêm `recipient_staff_id` nullable để giữ tương thích phiếu cũ; API Issue/Return mới bắt buộc ghi nhân sự nhận hoặc trả vật tư của chuyến, phân biệt với người thao tác tạo phiếu.
- Tồn kho = SUM(Receive + Return) − SUM(Issue + Dispose) theo `item_id`, không lưu cột tồn. Tồn của một chuyến = Issue − Return theo (`item_id`, `departure_id`).
- I02/I03 khóa row `supply_items` `FOR UPDATE` trước khi tính tồn để Issue/Dispose không làm tồn âm; Return không vượt số đã cấp ròng cho chuyến. Receive và Issue mới chỉ áp dụng cho vật tư Active; Return vẫn nhận vật tư dư đã cấp kể cả khi vật tư đã ngừng dùng. Retry cùng key trả phiếu cũ, cùng key khác payload trả 409.
- I03 (`SCRUM-69`, quyết định 27/11/2026): chỉ Issue mới cho chuyến `Draft`, `Open`, `Closed`, `Confirmed` hoặc `Running`; không cấp mới cho `Ended` và trạng thái legacy `Cancelled`/`Rescheduled`. Return được phép sau khi kết thúc hoặc với chuyến legacy nếu vẫn còn số dư đã cấp. Issue yêu cầu nhân sự Active được phân công vào chuyến; Return chấp nhận người vẫn được phân công hoặc đã từng nhận đúng vật tư đó của chuyến theo ledger, kể cả khi hồ sơ đã Inactive hoặc đã thay phân công. Khóa chuyến trước vật tư để việc kết thúc chuyến và cấp mới không vượt qua nhau. Retry của phiếu đã ghi vẫn trả kết quả cũ khi trạng thái chuyến, vật tư hoặc nhân sự đã thay đổi.
- Quyền theo ma trận 3.2: HRMgr/Admin ghi; RouteMgr chỉ đọc vật tư chuyến mình phụ trách; Leader chỉ đọc chuyến được phân công với hồ sơ Leader Active, trong `Confirmed`, `Running` hoặc `Ended`. I03 hiện trả tổng cấp/hoàn/tồn của từng vật tư theo chuyến, chưa cung cấp API/UI xem từng phiếu lịch sử; không coi khả năng tra cứu lịch sử là đã hoàn tất chỉ vì ledger đã lưu dữ liệu.
- I02 (`SCRUM-68`) cho HRMgr/Admin gọi `GET/POST /api/staff/supplies` và `GET/PATCH/DELETE /api/staff/supplies/:id`. Các thẻ thống kê kho đếm toàn bộ nhóm đang chọn, theo cả trạng thái đang dùng và ngừng sử dụng. Luồng nhập mới dùng phiếu nhiều dòng thay cho endpoint nhập trực tiếp.
- HRMgr/Admin có thể nhập tối đa 1.000 vật tư từ Excel (.xlsx, trang tính đầu) hoặc CSV UTF-8, tối đa 5 MB. Dòng sai chặn cả lần nhập. Tên đang có trong danh mục được báo và bỏ qua. Tên đã xóa được đưa lại vào danh mục với cùng `item_id` và dữ liệu từ file. Vật tư mới hoặc được đưa lại có tồn bằng 0. Thêm, xóa và đưa lại đều ghi audit. Xuất Excel/CSV hỗ trợ toàn bộ danh mục, bộ lọc đang áp dụng hoặc tối đa 500 dòng được chọn, với tổng giới hạn 5.000 dòng.
- HRMgr/Admin quản lý một đơn giá hiện hành theo đơn vị tính của từng vật tư và danh sách nhà cung cấp. HRMgr lập/sửa phiếu của mình ở trạng thái Nháp hoặc Cần bổ sung, chọn vật tư, số lượng, nhà cung cấp nếu có rồi gửi Admin duyệt. Giá nhập lấy sẵn từ danh mục và được phép thay đổi; tổng tiền tính theo số lượng × giá nhập. Giá mới cập nhật giá vật tư chỉ khi Admin duyệt. Các thông tin nhà cung cấp, hóa đơn và điều chỉnh đã có trên phiếu cũ vẫn được bảo toàn. Giá của từng dòng đã lập được lưu cùng chứng từ để việc thay đổi giá hiện hành không sửa lịch sử.
- Admin xem mọi phiếu và duyệt kèm thanh toán mô phỏng hoặc trả phiếu Chờ duyệt về bổ sung kèm lý do. Khi duyệt, sổ kho, khoản chi, thời điểm thanh toán mô phỏng và audit được ghi một lần trong cùng giao dịch; in phiếu đã duyệt như chứng từ nội bộ, không phải hóa đơn điện tử thật. Phiếu đã duyệt từ trước migration không tự nhận là đã thanh toán mô phỏng. Khóa phiếu và khóa các vật tư theo ID tăng dần; khóa tạo phiếu, phiên bản phiếu và liên kết dòng sổ kho ngăn ghi trùng. Người lập và người duyệt là hai tài khoản khác nhau.
- HRMgr xóa được phiếu Nháp của mình. Thao tác giữ các dòng phiếu, bỏ phiếu khỏi danh sách và số đếm, đồng thời cho lập phiếu mới với cùng số chứng từ. Phiếu đã gửi duyệt, cần bổ sung hoặc đã nhập kho tiếp tục dùng luồng xử lý nghiệp vụ. Thẻ phiếu nhập đếm theo nhà cung cấp đã chọn và phạm vi của vai trò, gồm phiếu của HRMgr hiện tại hoặc tất cả phiếu với Admin.
- HRMgr/Admin xóa được nhà cung cấp khi không còn phiếu đang xử lý. Phiếu đã duyệt tiếp tục tra cứu bằng tên lưu trên chứng từ. Thêm lại nhà cung cấp cùng tên tiếp tục dùng ID cũ. Khi tạo hoặc sửa phiếu, server giữ khóa đọc trên nhà cung cấp và các vật tư theo ID, để thao tác xóa và thao tác lập phiếu cùng dùng dữ liệu đã kiểm tra.
- RouteMgr xem số lượng vật tư thuộc chuyến mình phụ trách. Leader xem số lượng của chuyến được phân công trong các trạng thái I03. API khách giữ phạm vi ảnh, tên, đơn vị và số lượng vật tư dành cho chuyến.
- Q02 dùng ngưỡng `low_stock_threshold` tùy chọn theo từng vật tư; HRMgr/Admin có thể tạo hoặc cập nhật qua I02 bằng số nguyên không âm hoặc `null`. Vật tư Active chưa có ngưỡng (`NULL`) vẫn được cảnh báo khi tồn bằng hoặc dưới 0; có ngưỡng riêng thì cảnh báo khi tồn bằng hoặc dưới ngưỡng đó. Dashboard trả ngưỡng đã lưu (`null` nếu chưa cấu hình), không ghi giá trị mặc định vào DB. UI danh mục hiện chưa có trường chỉnh ngưỡng; không giả định người dùng đã cấu hình các vật tư cũ.

### 7.13. Vòng đời lượt voucher và chốt giá

- Thời hạn hiệu lực gồm thời điểm bắt đầu và loại trừ thời điểm kết thúc. Chỉ hiển thị giá gốc bị gạch nếu giá khuyến mãi thấp hơn giá thường hiện tại. Nếu đổi giá thường làm khuyến mãi không còn hợp lệ, dùng giá thường cho báo giá mới. Hạn mức báo giá theo phút là 30 yêu cầu mỗi tài khoản và 120 yêu cầu mỗi nguồn tin cậy, dùng bộ đếm riêng với giữ ghế.
- Đơn `Pending` chưa hết hạn giữ một lượt, `Paid` tiêu thụ một lượt. Đơn hết TTL trả lượt dù cron chưa đổi trạng thái. Giữ ghế và ghi Paid cùng khóa dòng voucher. Các đường này khóa departure trước voucher và khóa invoice/ghế sau voucher. Cron chỉ khóa invoice/ghế. Đếm lượt theo thời điểm ra quyết định sau khi lấy khóa.
- Giữ ghế ghi liên kết chương trình cùng giao dịch với hóa đơn và các vé. Sửa chương trình hoặc chuyển tuyến sang chương trình khác chỉ ảnh hưởng báo giá mới. Tab Hóa đơn tra cứu theo liên kết đã lưu và vẫn hiển thị đúng khoản giảm lịch sử. Đơn đã qua TTL hiển thị Hết hạn giữ ghế trong tab này.
- Retry cùng idempotency key và cùng dữ liệu trả đúng hóa đơn đã tạo. Đổi mã, báo giá hoặc thông tin ghế/hành khách dưới cùng key trả conflict.
- Khi chuyển tiền sau TTL, sử dụng giá hóa đơn và các điều kiện B04 hiện có. Với voucher, hệ thống kiểm tra còn lượt để dùng lại. Nếu hết lượt, lưu `NeedsReview`, số tiền thực nhận và cờ `payments.voucher_unavailable` để Admin thấy lý do trên màn Đối soát. Không phát thêm vé hoặc tiêu thụ thêm lượt khi webhook được gửi lại.
- Trang chuyến hiển thị các bậc đã cấu hình và giá gốc bị gạch khi giá ưu đãi đang áp dụng. Khách cần đăng nhập trước khi nhập mã giảm giá. Sau khi đăng nhập, trang mở lại đúng chuyến ở phần chọn ghế. Bước chọn ghế hiển thị giảm giá theo số ghế đã chọn. Checkout hiển thị riêng giảm giá tuyến, giảm mua nhiều ghế và mã giảm giá. Mã mới thay mã đang dùng khi báo giá xác nhận hợp lệ. Nếu mã mới bị từ chối, giao diện báo lỗi và giữ báo giá đang áp dụng. Khi mã đang dùng hết hiệu lực, khách cần bỏ hoặc đổi mã trước khi giữ ghế. VietQR lấy `total_amount` sau giảm. Doanh thu vé dựa trên giá đã chốt của đơn Paid.

## 8. Thanh toán và hoàn tiền

### 8.1. SePay: những gì cần biết
- SePay theo dõi tài khoản ngân hàng đã liên kết và gửi **webhook khi có giao dịch mới** (HTTP POST, JSON). Các trường dùng chính: `id` (mã giao dịch), `code` (mã thanh toán nhận diện từ nội dung), `transferType` (`in`/`out`), `transferAmount`, `referenceCode`.
- Cần cấu hình tiền tố mã thanh toán (ví dụ `TB`) trong SePay, bật webhook "Tiền vào", kiểu chứng thực API Key, và bật "bỏ qua giao dịch không có mã" nếu muốn lọc bớt.
- Endpoint webhook phải HTTPS khi chạy thật; khi dev local dùng ngrok hoặc công cụ tương tự.
- Response thành công: HTTP 200/201 với body `{"success": true}`.

### 8.2. Tra cứu thanh toán và hoàn tiền

Admin có API đọc thanh toán P03 để tra cứu số thực nhận và chênh lệch. Màn Đối soát đã được gỡ. URL cũ `/admin/reconciliation` chuyển về `/admin`. RouteMgr hỗ trợ khách với thông tin hóa đơn.

Không cung cấp tạo/duyệt/Completed REFUNDS hoặc nút hoàn tiền. Tiền sai mã/thiếu/thừa/trễ vẫn có bản ghi, không bị bỏ qua hoặc tự tính doanh thu. Trường hợp chưa có cách giải quyết hợp lệ giữ NeedsReview cho Admin; không giả lập hoàn tiền đã thực hiện.

Quy tắc overpayment B04 ngày 10/11/2026 xác nhận chuyển thừa hợp lệ thành `Paid`/`Sold`/`Valid`/`Success`. `PAYMENTS.amount` lưu số tiền thực nhận. API P03 trả chênh lệch so với `total_amount`. MVP giữ số tiền thừa. [Quyết định B04](decisions/003-b04-overpayment-rule.md).

### 8.3. Giai đoạn tương lai

Hủy/hoàn vé và hoàn tiền thủ công/tích hợp ngân hàng có thể được đưa lại nếu còn thời gian. Phải đặc tả lại chính sách, quyền, giới hạn, idempotency, audit và kiểm thử tiền/ghế trước triển khai. Các bảng baseline được giữ không phải yêu cầu xây module đó trong MVP.

### 8.4. Hủy/dời chuyến

Không cung cấp trong MVP theo yêu cầu 17/10/2026. Không triển khai cạnh Cancelled/Rescheduled hoặc dời ngày chuyến đã mở bán, kể cả Admin; không tự hủy vé, nhả Sold hoặc sinh Refund hàng loạt. Khi cần xử lý vận hành bất thường, Admin tiếp nhận thông tin nhưng hệ thống chưa có workflow tài chính/hủy chuyến tương ứng. Muốn hỗ trợ phải mở lại phạm vi, không lách bằng SQL hoặc endpoint sửa trạng thái chung.

## 9. Tác vụ nền

Hạn chế phụ thuộc vào cron: khóa ghế đã tự xử lý hết hạn nhờ 7.1; cron dọn trạng thái và đóng bán chuyến theo điều kiện bên dưới.

| Tác vụ | Mục đích | Tần suất gợi ý |
|---|---|---|
| `expire-invoices` | `Pending` có `expires_at <= now` → `Expired`; chỉ hủy vé Pending và nhả ghế Locked còn thuộc hóa đơn đó | 5 phút |
| `auto-close-departures` | Open → Closed khi đến `booking_deadline` hoặc mọi ghế đã Sold; hold Pending không được tính là Sold | 15 phút |
| `document-alerts` | Cảnh báo bằng lái sắp hết hạn, xe đến hạn bảo dưỡng, thiếu Leader | Hằng ngày |

Route cron nằm ở `/api/cron/*`, bảo vệ bằng header `Authorization: Bearer $CRON_SECRET`. Gói Hobby của Vercel chỉ cho cron chạy tối đa một lần mỗi ngày, nên chạy tần suất cao bằng GitHub Actions hoặc dịch vụ cron ngoài gọi vào route này.

Q03 cung cấp hai route `POST /api/cron/expire-invoices` và `POST /api/cron/auto-close-departures`. Mỗi lần gọi xử lý tối đa 50 invoice hoặc departure; `data.batch_full = true` báo lô đã đầy và có thể cần gọi thêm, không khẳng định chắc chắn còn dữ liệu. Lần chạy trùng hoặc đồng thời an toàn; invoice/departure đang bị transaction khác khóa được bỏ qua và xem lại ở lần sau, còn việc lấy khóa ghế có thể đợi hoặc timeout và cần retry. Thiếu hoặc sai secret bị từ chối; thiếu cấu hình secret trả 503. Hai job dùng transaction riêng để giữ thứ tự khóa của booking/payment.

Endpoint không tự tạo lịch chạy: môi trường triển khai phải cấu hình scheduler gọi `POST` và gửi secret qua header, không ghi secret vào URL/log. Nếu chọn GitHub Actions schedule, workflow phải tồn tại trên default branch (`main`); merge vào `develop` chưa tự bật lịch. Cấu hình scheduler và migration trên database của từng môi trường là các bước triển khai riêng.

## 10. Kiến trúc kỹ thuật: 3 layers

Theo yêu cầu giảng viên, chọn **3 lớp logic**: Presentation → Business → Data Access. Không yêu cầu ba server riêng hoặc chuyển framework sang MVC.

| Layer | Trách nhiệm | Vị trí chính |
| --- | --- | --- |
| Presentation | UI, HTTP/controller, session adapter, response/redirect | `src/app`, `src/components`, adapter Auth.js |
| Business | Validation, phân quyền/ownership, quy tắc nghiệp vụ và điều phối transaction | `src/server/services`, authorization/policy helpers |
| Data Access | Query/projection, khóa DB, thực thi transaction và kết nối storage | `src/server/repositories`, Prisma client, Redis adapter |

Page/handler gọi service; không gọi repository hoặc query Prisma. Service kiểm quyền rồi gọi repository; repository không phụ thuộc ngược vào service/UI/Next.js. Có thể truyền DB/transaction client để dùng chung transaction cho thay đổi nghiệp vụ và audit. Shared schemas/types không tạo thêm một layer. Chi tiết và ví dụ: [architecture.md](architecture.md).

Checkpoint 19/10 đã tách PostgreSQL access cho Auth/account/audit và các portal hiện có. Checkpoint 20/10 trên branch `refactor/catalog-fleet-three-layers` tiếp tục tách query/projection/row lock catalog/fleet vào repositories; service giữ validation/RBAC/DTO và điều phối cùng transaction với audit. Giữ nguyên API, schema và dependency. Module mới áp dụng quy chuẩn ngay từ đầu; chưa suy ra booking/payment/personnel đã được triển khai hoặc mọi adapter kỹ thuật đã được tách hết.

| Thành phần | Lựa chọn |
|---|---|
| Framework | Next.js (App Router) + TypeScript, Route Handlers cho API và webhook |
| ORM | Prisma; câu khóa ghế viết bằng raw SQL (`$executeRaw`) trong `$transaction` |
| Database | PostgreSQL (Neon hoặc Supabase). Ánh xạ kiểu từ ERD: `nvarchar` → `text`/`varchar`, `bit` → `boolean`, `datetime` → `timestamptz`, `decimal` → `numeric(14,0)` cho tiền VND |
| Auth | Auth.js (credentials, session JWT), băm mật khẩu bằng argon2 hoặc bcrypt |
| UI | Tailwind + shadcn/ui, React Hook Form + Zod (dùng chung schema validate client/server) |
| QR | `qrcode` để sinh vé; `html5-qrcode` hoặc tương đương để Leader quét bằng camera điện thoại |
| PDF | In lịch trình tài xế/phụ xe bằng `@react-pdf/renderer` hoặc print CSS |
| Deploy | Vercel + Neon/Supabase; biến môi trường: `DATABASE_URL`, `SEPAY_API_KEY`, `CRON_SECRET`, thông tin tài khoản nhận tiền |

Quy ước mã nguồn: logic nghiệp vụ nằm trong `src/server/services/*` (booking, payment, departure; refund hoãn ngoài MVP), query ở `src/server/repositories/*`. Route handler kiểm biên HTTP/session rồi gọi service; service kiểm lại input/quyền. Thời gian lưu UTC, hiển thị theo `Asia/Ho_Chi_Minh`.

`GET /api/trips` lưu trang danh mục công khai tối đa 60 giây trong Upstash Redis theo cơ sở dữ liệu, môi trường, bộ lọc và phân trang. Tạo, cập nhật hoặc khóa tuyến qua cổng vận hành làm mới cache sau khi giao dịch PostgreSQL hoàn tất. Mỗi lượt tải đọc giá gốc, cấu hình ưu đãi và chuyến đủ điều kiện từ PostgreSQL, kể cả khi trang danh mục được lấy từ Redis. Redis lỗi hoặc thiếu cấu hình thì tải danh mục trực tiếp từ PostgreSQL.

Cổng nội bộ dùng `view=options` ở `GET /api/staff/trips` và `GET /api/staff/trips/:id/pickups` để cache danh sách chọn trong 60 giây. RouteMgr và Admin được kiểm tra quyền hiện tại trước khi truy cập Redis. Khóa cache tách phần công khai, tùy chọn tuyến và tùy chọn điểm đón theo từng tuyến. Tạo, sửa hoặc khóa tuyến làm mới danh sách tuyến sau khi lưu. Tạo, sửa hoặc khóa điểm đón làm mới danh sách điểm đón của tuyến đó. Giá gốc và trạng thái hoạt động của tuyến được đọc lại từ PostgreSQL khi lấy tùy chọn từ cache. Bảng quản lý và các thao tác chọn ghế, lập hóa đơn, thanh toán tiếp tục đọc dữ liệu hiện hành.

## 11. API và màn hình chính

**API**

| Endpoint | Mô tả | Quyền |
|---|---|---|
| `GET /api/trips`, `GET /api/departures/:id/seats` | Tuyến, chuyến, sơ đồ ghế | Public |
| `POST /api/departures/:id/quote` | Tạm tính theo số ghế và voucher | Customer, Admin |
| `GET/POST /api/admin/vouchers`, `PATCH /api/admin/vouchers/:id` | Danh sách, tạo, sửa và tạm dừng voucher | Admin |
| `GET /api/admin/promotions/detail`, `POST /api/admin/promotions/trips`, `PATCH /api/admin/promotions/campaigns/:id` | Xem tuyến, hóa đơn và cấu hình, tạo và sửa chương trình khuyến mãi | Admin |
| `POST /api/departures/:id/holds` | Giữ ghế + tạo hóa đơn (K02 hiện hành) | Customer; Admin kế thừa cho chính actor |
| `GET /api/invoices/:id` | Chi tiết, snapshot nhân viên, trạng thái và dữ liệu/link VietQR (K03) | Chủ hóa đơn Customer, Admin |
| `GET /api/departures/:id/pickups` | Điểm đón đã gán cho chuyến đang mở bán: dep_pickup_id, pickup_id, tên, địa chỉ, giờ UTC; chỉ pickup active cùng tuyến; dùng dep_pickup_id để giữ ghế | Public (Guest/Customer), cùng điều kiện hiển thị như sơ đồ ghế |
| `POST /api/webhooks/sepay` | Nhận thông báo chuyển khoản. P01: xác thực, chỉ `transferType = "in"`, ghi `PAYMENTS` với `transaction_id` UNIQUE, trả `{"success": true}` sau khi ghi bền vững. P02: trong cùng transaction, xác nhận `Paid`/`Sold`/`Valid` kèm `ticket_code` khi đủ điều kiện 5.2/5.2.1, ngược lại `NeedsReview` và không đổi gì khác. Thân phản hồi theo hợp đồng SePay, không bọc `{ data }` | SePay (API Key); mọi session của mọi role đều bị từ chối 401 |
| `GET /api/leader/departures/:id/manifest` | Manifest chuyến được phân công (L01, 5.4): thông tin chuyến, tổng số khách/đã check-in/vắng/chưa đến, `crew` (tài xế/phụ xe: tên, SĐT, biển số), danh sách vé `Valid` của hóa đơn `Paid` kèm ghế và biển số xe, điểm đón, SĐT, liên hệ khẩn cấp, trạng thái và giờ check-in (UTC); không có `ticket_code` hay dữ liệu tiền | Leader được gán; Admin |
| `POST /api/checkin` | `{action:"CheckIn", departure_id, ticket_code}` hoặc `{action:"MarkAbsent", departure_id, detail_id}`; trả `result` (`CheckedIn`/`AlreadyCheckedIn`/`MarkedAbsent`/`AlreadyAbsent`), `changed` và dòng manifest. Lỗi theo 5.4; canonical Origin, thân JSON ≤ 1 KiB | Leader được gán; Admin |
| `PATCH /api/staff/departures/:id` (`status`) | Mở/đóng/chốt/chạy chuyến theo O03/O05; không hủy/dời | RouteMgr, Admin |
| `GET /api/staff/departures/:id/supplies` | Tổng số đã cấp, đã hoàn và còn lại theo vật tư của chuyến; không trả lịch sử từng phiếu | HRMgr, Admin; RouteMgr/Leader theo phạm vi 7.12 |
| `POST /api/staff/supplies/import`, `POST /api/staff/supplies/export` | Thêm mặt hàng từ các dòng danh mục đã kiểm tra hoặc lấy danh sách để xuất Excel/CSV | HRMgr, Admin |
| `GET/POST /api/staff/supplies/receipts`, `GET/PATCH/POST /api/staff/supplies/receipts/:id` | Danh sách, tra cứu phiếu cũ, lập/sửa phiếu, gửi duyệt, duyệt nhập hoặc trả về bổ sung | HRMgr phiếu của mình; Admin đọc và duyệt/trả toàn bộ |
| `POST /api/staff/departures/:id/supplies/issue`, `POST /api/staff/departures/:id/supplies/return` | Cấp/hoàn vật tư theo chuyến, có người nhận/trả, lý do và idempotency theo 7.12 | HRMgr, Admin |
| `POST /api/leader/departures/:id/end` | Kết thúc chuyến Running → Ended (L02); trả `{ departure_id, status, changed }` | Leader được gán; Admin |
| `POST /api/departures/:id/assignments` | Phân công xe, nhân sự | HRMgr, Admin |
| `GET /api/staff/customers` | Danh bạ khách hàng chưa xóa, tìm theo tên/email/SĐT, lọc trạng thái và phân trang. Mỗi dòng có số hóa đơn và lần đặt gần nhất trong phạm vi người đọc | Admin toàn bộ; RouteMgr chỉ khách của hóa đơn mình phụ trách |
| `GET /api/staff/customers/:id` | Hồ sơ khách và lịch sử đặt vé chỉ đọc (hóa đơn, vé, ghế, snapshot nhân viên phụ trách), tối đa 50 hóa đơn mới nhất. Hồ sơ ngoài phạm vi hoặc đã xóa trả `404`. Hóa đơn cũ vẫn truy cập từ module Hóa đơn và vé | Admin toàn bộ; RouteMgr chỉ hóa đơn mình phụ trách |
| `GET /api/staff/dashboard` | Q02: `from_date`/`to_date` theo ngày Việt Nam, lọc tùy chọn theo tuyến/chuyến; số chuyến theo ngày khởi hành, vật tư cấp/hoàn theo ngày ghi phiếu, danh sách vật tư tồn thấp là tồn hiện tại toàn kho và không lọc theo kỳ/tuyến/chuyến. Hai danh sách vật tư phân trang riêng bằng `supplies_after`/`stock_after`, tối đa 50 dòng. Chỉ số tổng hợp không trả PII; doanh thu Admin khớp Q01 theo 7.3 | Admin toàn bộ; RouteMgr số vận hành/khách/vật tư thuộc chuyến mình phụ trách; HRMgr số vận hành và vật tư, không doanh thu/khách |
| `GET /api/admin/reports/revenue/quarterly?year=YYYY` | Tổng quan cả năm cho toàn hệ thống, top 10 tuyến theo doanh thu vé và tổng bốn quý của các tuyến được xếp hạng. Số tiền trả dạng chuỗi VND | Admin |
| `GET /api/admin/reports/finance` | Thu–chi ba năm và tiền vé theo tuyến, chuyến khởi hành, nhân viên phụ trách hoặc người mua. Trong một năm có thể xem theo quý, cả năm hoặc theo tháng. `year=all` trả một cột cho mỗi năm trong phạm vi ba năm. Tham số `limit` (`5`/`10`/`20`/`30`/`40`/`50`, mặc định `10`) điều chỉnh xếp hạng theo `group_by` trong `period_rankings` và số dòng bảng tuyến/chuyến. Bảng nhân viên/khách hàng dùng phân trang 20 dòng. Mỗi kỳ có tổng tiền, xếp hạng và số tiền của các mục còn lại. `can_load_more` cho biết có thể mở rộng Top. `activity` trả phân bố trạng thái chuyến, hóa đơn, vé, điểm danh, thanh toán và phiếu nhập trong phạm vi đã chọn. Số tiền trả dạng chuỗi VND | Admin |
| `GET /api/admin/departure-costs?departure_id=…`, `POST /api/admin/departure-costs` | Xem thù lao, vật tư và chi phí theo chuyến. Bổ sung nhiên liệu, cầu đường, phí phát sinh khác cho chuyến `Ended` | Admin |
| `GET /api/admin/users`, `POST /api/admin/users` | Danh sách tài khoản chưa xóa theo vai trò và trạng thái `Active` hoặc `Locked`. Tạo tài khoản thuộc các vai trò nội bộ | Admin |
| `PATCH /api/admin/users/:id`, `DELETE /api/admin/users/:id` | PATCH cập nhật họ tên/điện thoại/email tài khoản nội bộ. DELETE xóa mềm tài khoản nội bộ hoặc khách hàng và trả thời điểm xóa đã lưu nếu gọi lại | Admin |
| `PATCH /api/admin/users/:id/access` | Đổi vai trò hoặc khóa/mở khóa tài khoản. Áp dụng bảo vệ Admin cuối cùng và quy tắc liên kết Leader | Admin |
| `GET /api/staff/invoices`, `GET /api/staff/invoices/:id` | M01: hóa đơn theo trạng thái/chuyến/khoảng ngày/tìm theo mã thanh toán, tên hoặc SĐT khách, phân trang ≤ 100; chi tiết gồm vé (ghế, hành khách, SĐT, liên hệ khẩn cấp, điểm đón, trạng thái vé và check-in tách riêng) và thanh toán ở mức trạng thái (số tiền, trạng thái, thời gian). Không trả `ticket_code`, cam kết sức khỏe, mã giao dịch/tham chiếu ngân hàng hay raw payload (Admin xem ở P03). Chỉ đọc, ngoài phạm vi trả 404 | Admin toàn bộ; RouteMgr chỉ hóa đơn có `responsible_user_id` của mình |
| `GET /api/staff/tickets` | M01: tra cứu vé theo chuyến, tên/SĐT hành khách, trạng thái vé/check-in; `ticket_code` chỉ khớp **đúng nguyên mã** (không phân biệt hoa thường) và không bao giờ được trả về | Admin toàn bộ; RouteMgr vé của hóa đơn mình phụ trách hoặc chuyến mình phụ trách |

M01 và lịch sử đặt vé phân loại ngay tại thời điểm đọc. Hóa đơn Pending còn hạn khi `expires_at > now`. Từ mốc hết hạn, API trả Expired và các vé Pending của hóa đơn đó được xem là không còn hiệu lực. Bộ lọc, phân trang và nhóm thống kê dùng cùng quy tắc. Trạng thái lưu trữ được xử lý theo luồng giữ ghế và thanh toán.
| `GET /api/account/bookings` | Lịch sử đặt vé của chính mình, tối đa 50 hóa đơn mới nhất, không có `ticket_code` | Customer (chỉ dữ liệu của mình) |
| `GET /api/account/tickets` | "Vé của tôi" (P04): từng vé kèm chuyến, ghế, điểm đón và giờ đón (UTC), đơn giá VND, nhân viên phụ trách (snapshot). `ticket_code` chỉ có khi hóa đơn `Paid` và vé `Valid`; còn lại `null`. `invoice_status` là trạng thái lưu trong DB (giống `/api/invoices/:id`); `hold_expired` là phán quyết của server theo cùng mốc giờ với bộ lọc, nên client không phải so `invoice_expires_at` với đồng hồ máy. Lọc `status=valid\|pending\|expired` (bỏ trống = tất cả; `pending` chỉ gồm giữ chỗ còn hạn, giữ chỗ quá hạn tính vào `expired` mà không ghi gì vào DB), phân trang `page`/`pageSize` ≤ 50. Mã vé do P02 sinh lúc xác nhận; QR vẽ phía client từ `ticket_code` | Customer (chỉ vé của mình); Admin đi qua nhưng chỉ đọc vé của chính mình |

Lịch sử đặt vé giới hạn 50 hóa đơn mới nhất cho tra cứu hỗ trợ; `invoice_count` là tổng trong phạm vi người đọc nên có thể lớn hơn số dòng trả về. Nếu cần xem quá 50 thì bổ sung phân trang cho lịch sử ở bước sau, không nới giới hạn trong handler.
| `GET /api/admin/payments`, `GET /api/admin/payments/:id` | Đối soát P03 (chỉ đọc): lọc `status`/`transaction_id`/`reference_code`/`payment_code`/khoảng ngày, phân trang ≤ 100; mỗi dòng có số tiền nhận, `difference` so với hóa đơn (âm = thiếu, dương = thừa theo B04, không hoàn), khách, chuyến và `review_reason`. P02 không lưu lý do, nên `review_reason` chạy lại đúng thứ tự kiểm tra của P02 trên dữ liệu hiện tại (`unmatched_payment_code`, `underpaid`, `invoice_already_paid`, `invoice_not_payable`, `departure_not_selling`, `no_tickets`, `departure_already_started`, `seats_taken`; `unexplained` khi dữ liệu hiện tại không còn giải thích được) — là gợi ý, không phải dữ kiện lưu trữ. `raw_payload` chỉ ở chi tiết. Không bán ghế, đổi invoice hay chuyển NeedsReview sang Success | Admin |
| `/api/cron/*` | Tác vụ nền | `CRON_SECRET` |

**Màn hình:** trang chủ/catalog; /login và /register chỉ Customer; /staff/login cho nội bộ. Customer: checkout, VietQR/đếm ngược, vé QR và hóa đơn có tên nhân viên phụ trách, chính sách không hủy/hoàn. Leader: /leader, chuyến/manifest/quét QR. RouteMgr: /staff, tuyến/chuyến/manifest, hóa đơn mình chịu trách nhiệm. HRMgr: /staff, xe/nhân sự/phân công/vật tư theo A03. Admin: /admin, tài khoản/cấu hình/audit, phân công trách nhiệm, khuyến mãi theo tuyến và quản lý voucher. Không cung cấp UI hủy/hoàn, đánh giá hoặc lãi-lỗ trong MVP v2. Chuyển Accountant theo A02; contract vật tư đã chốt quyền; schema I01 và API I02/I03 theo 6.3, 7.12; UI cấp/hoàn và tra cứu từng phiếu vẫn cần tích hợp, kiểm thử riêng.

## 12. Yêu cầu phi chức năng

- Không bán trùng ghế dưới tải đồng thời (kiểm thử bằng script bắn nhiều request cùng ghế).
- Webhook idempotent; mọi thao tác tiền có log và dấu vết trong `PAYMENTS`/`REFUNDS`/`AUDIT_LOGS`.
- Dữ liệu ngân hàng khách legacy không mở API mới trong MVP; nếu cần xử lý theo contract riêng chỉ chủ dữ liệu/Admin được tiếp cận, không ghi vào log và không giữ quyền Accountant sau cutover.
- Mật khẩu băm; rate limit đăng nhập và endpoint giữ ghế; phiên Leader dùng được trên điện thoại.
- Responsive, ưu tiên mobile cho khách và Leader.

## 13. Quyết định đã chốt

1. Chỉ nhận chuyển khoản qua SePay; VNPay/MoMo nằm ngoài MVP.
2. Cập nhật 17/10: không hủy/hoàn vé đã mua hoặc triển khai module hoàn tiền trong MVP; thay thế quyết định hoàn thủ công trước đây. Pending vẫn hết hạn/nhả ghế và NeedsReview vẫn phải ghi nhận.
3. `TRIPS` có `city`, `district` và `location_name` để chỉ rõ chuyến núi nằm ở đâu (theo yêu cầu giảng viên). `district` hiểu là quận/huyện hoặc khu vực, có thể để trống nếu không áp dụng.
4. Cập nhật 17/10: hủy/dời chuyến ngoài MVP; quy tắc cũ dời = hủy + hoàn chỉ là lịch sử, không còn AC triển khai.
5. Cơ sở dữ liệu là PostgreSQL.
6. Chốt A03 ngày 21/10: Customer, Leader, RouteMgr, HRMgr, Admin; Accountant cũ → Customer + Locked, tăng auth_version và audit; không tự nâng Admin. A02 đã merge và migrate DB development của người dùng; A04 quyền module vẫn là task riêng. Xem mục 3 và biên bản review.
7. Mỗi hóa đơn có RouteMgr đứng tên theo chuyến, FK + snapshot bất biến; không thêm duyệt thủ công từng thanh toán (5.5).
8. Public login/register chỉ Customer; nội bộ dùng /staff/login rồi về portal theo role, dùng chung Auth và RBAC server (3.4).
9. Chốt O05 ngày 03/11/2026: hết ghế = mọi ghế Sold, Pending/Locked không kéo dài deadline; Running sớm nhất theo giờ khởi hành/đón đầu, do RouteMgr/Admin chuyển và vẫn kiểm đủ điều kiện vận hành/crew (4, 7.9).

## 14. Thứ tự triển khai (cập nhật 17/10/2026)

Đây là các nhóm năng lực, không phải số ticket Jira. Xem [đối chiếu roadmap–Jira](roadmap-jira-comparison.md); snapshot cũ có 8 bước, bước refund đã được hoãn. Code hiện có mới baseline Auth/catalog, không suy ra bước sau đã hoàn thành.

1. Schema/migrations/seed baseline đã có; bổ sung migration người phụ trách theo 6.2 và role sau A03, không reset lịch sử.
2. A03 đã review/chốt contract ngày 21/10; Tiến An thực hiện A02 rồi A04 theo assignee Jira hiện tại, phối hợp Cường và các nhánh đang mở. Auth hai cổng đã có; không làm lại login. C04 quản trị khách hàng/tài khoản vẫn chờ API A01/C03. Xem checkpoint mới nhất trong development.md trước khi chọn task.
3. Xe/nhân sự, tạo chuyến, chỉ định RouteMgr phụ trách hóa đơn, gán xe/sinh ghế, trạng thái Draft→Ended (O01–O07).
4. Giữ ghế + invoice có snapshot người phụ trách + checkout/VietQR, thông báo không hủy/hoàn (K01–K06).
5. SePay + NeedsReview theo quyết định B04 (đã chốt 10/11/2026, hết chốt chặn) + vé QR; quản trị hóa đơn/hiển thị người phụ trách (P01–P06, M01/M02).
6. Leader check-in và kết thúc; quản trị khách hàng và vật tư theo scope v2 có thể chia việc độc lập sau khi contract tương ứng được chốt. ERD/ledger và API vật tư I01–I03 theo 6.3, 7.12; tích hợp và nghiệm thu UI theo phân công.
7. Dashboard doanh thu, cron, kiểm thử end-to-end và báo cáo; không chi phí/lãi-lỗ/đánh giá/hoàn tiền. C00 xác minh chính sách không hủy/hoàn, không triển khai engine refund.

---

## 15. Khởi tạo dự án (Bootstrap)

> Mục này không thêm tính năng mới. Nó chỉ hướng dẫn cách dựng khung dự án để bắt đầu mục 14.

### 15.1. Prompt khởi động (copy cho Antigravity / GPT)

```text
Đọc toàn bộ file PRD này. CHƯA viết code.
1. Tóm tắt lại bằng tiếng Việt, tối đa 15 dòng: các actor, luồng đặt vé -> thanh toán -> vé QR,
   và các ràng buộc chống bán trùng ghế.
2. Trả lời từng điểm ở mục 15.7 (nêu bạn chọn phương án nào và vì sao, hoặc hỏi lại tôi).
3. Đề xuất kế hoạch thực hiện Bước 1 của mục 14 theo checklist ở mục 15.4.
Chờ tôi xác nhận rồi mới tạo file.
```

### 15.2. Stack và nguyên tắc khởi tạo
- Theo mục 10: Next.js (App Router) + TypeScript, Prisma, PostgreSQL, Auth.js (credentials, JWT), Tailwind + shadcn/ui, React Hook Form + Zod, `qrcode`, `html5-qrcode`.
- Dùng phiên bản ổn định mới nhất tại thời điểm khởi tạo và **đối chiếu tài liệu chính thức** của Next.js, Prisma, Auth.js trước khi viết cấu hình, vì API của các thư viện này thay đổi theo phiên bản. Ghi rõ phiên bản trong `package.json`.
- Dùng một package manager duy nhất (npm hoặc pnpm) và commit lockfile.
- TypeScript `strict: true`. Thời gian lưu UTC, hiển thị theo `Asia/Ho_Chi_Minh`.
- Tiền dùng `Decimal`, không dùng `number`/float trong tính toán.

### 15.3. Cấu trúc thư mục đề xuất

```text
trail-bus/
├─ prisma/
│  ├─ schema.prisma
│  ├─ migrations/
│  └─ seed.ts
├─ src/
│  ├─ app/
│  │  ├─ (public)/              # tuyến, chuyến, sơ đồ ghế
│  │  ├─ account/               # Customer: vé của tôi, hóa đơn
│  │  ├─ leader/                # Leader: chuyến, manifest, quét QR
│  │  ├─ staff/                 # login nội bộ + portal RouteMgr/HRMgr; Accountant legacy theo A03
│  │  ├─ admin/                 # Admin
│  │  └─ api/
│  │     ├─ trips/  departures/  invoices/  checkin/
│  │     ├─ webhooks/sepay/
│  │     ├─ admin/payments/      # refunds deferred
│  │     └─ cron/
│  ├─ server/
│  │  ├─ services/              # Business: auth/account, booking, payment, departure
│  │  ├─ repositories/          # Data Access: query, projection, transaction/lock
│  │  ├─ auth/                  # cấu hình Auth.js, helper kiểm quyền
│  │  ├─ audit.ts               # ghi AUDIT_LOGS
│  │  └─ db.ts                  # Prisma client
│  ├─ lib/                      # tiện ích, format ngày giờ
│  └─ schemas/                  # Zod schema dùng chung client/server
├─ scripts/
│  └─ seat-race-test.ts         # bắn nhiều request cùng một ghế (mục 12)
├─ .env.example
└─ README.md
```

Nhóm route `/admin`, `/staff`, `/leader`, `/account` khớp với mục 3.3. Hướng gọi theo mục 10: page/handler → service → repository. Service giữ quy tắc/quyền và điều phối transaction, repository thực thi dữ liệu; không đưa query trở lại page khi tích hợp UI.

### 15.4. Checklist Bước 1: Schema Prisma + migration + seed

**Schema**
- Chuyển toàn bộ ERD mục 6 sang `schema.prisma`. Giữ đúng tên cột. Tên bảng dùng `snake_case` viết thường (ví dụ `departure_seats`, khớp câu SQL ở 7.1), ánh xạ bằng `@@map`.
- Ánh xạ kiểu theo mục 10: `nvarchar` → `String`, `bit` → `Boolean`, `datetime` → `DateTime @db.Timestamptz(6)`, tiền → `Decimal @db.Decimal(14,0)`.
- Cột trạng thái dùng Prisma `enum` với đúng giá trị liệt kê trong ERD và mục 4.
- Đưa đủ các ràng buộc ở 7.2 vào schema hoặc migration.
- Ràng buộc Prisma không biểu diễn được (partial unique index, CHECK) thì viết bằng SQL thủ công trong file migration, có comment giải thích.

**Seed (chạy lặp lại không lỗi, dùng `upsert`)**
- 6 tài khoản mẫu, mỗi role một tài khoản: `Customer`, `Leader`, `RouteMgr`, `HRMgr`, `Accountant`, `Admin`. Mật khẩu dev đọc từ biến môi trường hoặc in ra console, không hard-code mật khẩu dùng cho production.
- `STAFF`: ít nhất 1 Leader (gắn `user_id`), 1 Driver, 1 Assistant (không có `user_id`).
- `VEHICLES` + `VEHICLE_SEATS`: ít nhất 1 xe có sơ đồ ghế đầy đủ.
- `TRIPS` (có `city`, `district`, `location_name`), `PICKUP_POINTS`, vài `DEPARTURES` ở các trạng thái khác nhau.
- `SYSTEM_SETTINGS`: xem điểm 3 ở mục 15.7.
- `REFUND_POLICY_RULES`: fixture baseline cũ có thể còn; không tạo mới workflow/policy hoàn tiền cho MVP hiện hành. Không xóa dữ liệu/seed cũ trong thay đổi tài liệu.

**Hoàn thành khi**
- `prisma validate` qua; `prisma migrate dev` chạy sạch trên DB trống; `prisma db seed` chạy 2 lần liên tiếp không lỗi.
- Đối chiếu từng bảng, cột, khóa ngoại trong `schema.prisma` với mục 6, không thiếu và không thừa.
- Cập nhật mục 6 và 7 của file này nếu có chỗ phải lệch khỏi ERD (theo quy tắc ở mục 0).

### 15.5. Checklist Bước 2: Auth + RBAC + audit log
- Auth.js (credentials, session JWT), băm mật khẩu bằng argon2 hoặc bcrypt, rate limit đăng nhập.
- Middleware kiểm role theo nhóm route (`/admin`, `/staff`, `/leader`, `/account`). Mỗi route handler và service kiểm lại quyền theo hàng dữ liệu (mục 3.3). Không tin quyền do client gửi lên.
- Helper `writeAudit()` cho các thao tác về tiền, đổi trạng thái chuyến và đổi quyền (mục 3.1).
- Không có luồng tự nâng quyền. Đăng ký công khai luôn tạo `role = Customer`.

**Hoàn thành khi**
- Mỗi role đăng nhập được và chỉ vào đúng nhóm route của mình.
- Customer A không đọc được hóa đơn của Customer B (có test).
- Leader chỉ thấy chuyến được phân công và ở trạng thái `Confirmed`, `Running`, `Ended`.

### 15.6. Biến môi trường (`.env.example`)

```bash
DATABASE_URL=
AUTH_SECRET=
SEPAY_API_KEY=
CRON_SECRET=
# Tài khoản nhận tiền, dùng sinh VietQR (tên biến do đề xuất, có thể đổi)
BANK_ID=
BANK_ACCOUNT_NUMBER=
BANK_ACCOUNT_NAME=
```

Tiền tố mã thanh toán (ví dụ `TB`) và webhook "Tiền vào" được cấu hình trên SePay, không nằm trong code (mục 8.1).

### 15.7. Quyết định đã chốt trước khi tạo migration

**Lịch sử: người dùng đã xác nhận 4 quyết định khi bootstrap.** Điểm 4 về hủy/dời đã được thay thế bởi quyết định 17/10: không hỗ trợ trong MVP; các điểm 1–3 còn hiệu lực (Cancelled vẫn dùng để dọn hold Pending hết hạn). Điểm 5 là quyết định B04 chốt ngày 10/11/2026, bổ sung sau bootstrap và không kéo theo migration.

| # | Vấn đề | Quyết định |
|---|---|---|
| 1 | Unique vô điều kiện chặn bán lại ghế sau khi vé bị hủy. | Partial unique `UNIQUE(dep_seat_id) WHERE status <> 'Cancelled'`, lưu bằng SQL trong migration. Mục 6 và 7.2 đã cập nhật. |
| 2 | Mục 5.1: bước 2 khóa ghế và ghi `invoice_id`, nhưng bước 3 mới tạo `INVOICES` (khóa ngoại chưa có). | Trong cùng một transaction: `INSERT INVOICES` trước (`Pending`, `payment_code` duy nhất, ví dụ `TB000123`), rồi khóa ghế theo `dep_seat_id` tăng dần bằng câu UPDATE ở 7.1, rồi `INSERT INVOICE_DETAILS`. Ghế nào `Rows Affected = 0` thì rollback toàn bộ. Nghiệp vụ không đổi, chỉ làm rõ thứ tự thực thi. |
| 3 | Giá trị mặc định của `SYSTEM_SETTINGS`. | Đã chốt `SEAT_TTL_MINUTES = 15`, `MAX_SEATS_PER_INVOICE = 10`, `LEADER_RATIO = 15`. Seed tạo khi chưa có, giữ nguyên giá trị đã chỉnh. |
| 4 | Mục 4 chỉ vẽ mũi tên `Cancelled/Rescheduled` từ `Closed`, nhưng mục 8.4 xử lý hóa đơn `Paid`, mà hóa đơn `Paid` đã tồn tại ngay khi chuyến còn `Open` hoặc đã `Confirmed`. | **Superseded 17/10:** không hỗ trợ hủy/dời trong MVP; giữ enum/lịch sử, chặn các cạnh này ở service. |
| 5 | Mục 5.2: bước 4 nhận `transferAmount >= total_amount` là hợp lệ, nhưng đoạn liệt kê sau 5.2.1 lại đưa cả chuyển **thừa** vào `NeedsReview`. | **B04 chốt 10/11/2026:** chuyển thừa là thanh toán hợp lệ, giữ `>=` ở bước 4 → `Paid`/`Sold`/`Valid`/`Success`. `PAYMENTS.amount` lưu số tiền thực nhận nên chênh lệch tra được, không thêm cột, không migration. MVP không hoàn phần thừa và không tạo `REFUNDS`; `NeedsReview` chỉ còn thiếu tiền, sai mã, ghế đã bị lấy, chuyến/hóa đơn không hợp lệ. Doanh thu vé theo `total_amount` (7.3). Chi tiết: [docs/decisions/003-b04-overpayment-rule.md](decisions/003-b04-overpayment-rule.md). |

### 15.8. Kiểm thử tối thiểu khi tới các bước liên quan
- **Bước 4 (khóa ghế):** `rtk npm run test:bookings:concurrency` chạy `tests/integration/booking-concurrency.mjs` trên PostgreSQL local dùng một lần, nhiều kết nối; 8 khách tranh một ghế có đúng một invoice/ticket/hold commit. Bao gồm retry đồng thời, payload khác cùng key, thứ tự nhiều ghế, cleanup, race assignment/account/payment-state và deadline. Phải chứng minh lỗi ở ghế sau hoàn tác cả hóa đơn/ghế đã acquire trước đó, Sold không đổi, hold mới không bị cleanup cũ nhả; đọc lại DB sau reassignment để đối chiếu FK/name/role snapshot của cả hóa đơn cũ và mới. CI chạy gate này; PGlite không thay thế bằng chứng cạnh tranh thật.
- **Bước 5 (webhook):** gọi 2 lần với cùng `transaction_id` chỉ tạo 1 `PAYMENTS`; chuyển thiếu tiền hoặc sai nội dung cho `NeedsReview` và không đổi trạng thái ghế/hóa đơn. Theo B04: chuyển đúng bằng và chuyển **thừa** đều cho `Success` + `Paid`/`Sold`/`Valid`, với `PAYMENTS.amount` bằng đúng `transferAmount` nhận được (không làm tròn về `total_amount`) và `REFUNDS` vẫn rỗng; webhook trùng của bản thừa tiền cũng chỉ tạo một `PAYMENTS`; thừa tiền nhưng ghế đã bị người khác lấy vẫn `NeedsReview` và không phát hành vé. Dùng Decimal/`numeric(14,0)`, không số thực.
- **Không hủy/hoàn:** Customer/nhân viên/Admin gọi trực tiếp không thể hủy Paid/Valid, nhả Sold hoặc dời/hủy chuyến; Pending hết hạn nhả đúng hold; không tạo Refund. HTTP tests phải gọi cả thao tác bị cấm trên endpoint hiện có và đường dẫn/method hủy/hoàn không được cung cấp; so dữ liệu trước/sau gồm lịch chuyến, hóa đơn/vé/ghế, payment/refund và audit. TTL/reclaim có hiệu lực không đồng nghĩa cron dọn toàn bộ invoice đã triển khai. Policy trên UI cần xác minh cùng checkout tích hợp thực tế. Giữ tests constraint legacy, không viết engine refund.
- **Người phụ trách:** invoice mới có FK + snapshot đúng assignment; thiếu/Locked/sai role bị chặn; rollback/idempotency; race đổi assignment/khóa nhân viên; đổi tên/role sau lập không sửa snapshot; đọc khác owner bị chặn.
- **Hai cổng Auth:** cả hai chiều sai cổng bị chặn trước session; callback độc hại/sai role; redirect anonymous đúng gate không loop; session đã tồn tại, logout, CSRF, shared limiter, auth_version và expiry; browser Customer/Leader mobile.
