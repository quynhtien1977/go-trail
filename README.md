# Go-Trail

**Nền tảng đặt vé xe khứ hồi kết hợp trekking và quản lý vận hành đoàn.**

[![CI Quality Gate](https://github.com/quynhtien1977/go-trail/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/quynhtien1977/go-trail/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Đồ án xây dựng luồng đặt chuyến, giữ ghế, thanh toán VietQR/SePay và check-in QR, đồng thời hỗ trợ quản lý tuyến, xe, nhân sự, vật tư, chứng từ và thu chi. Bản hiện tại phục vụ báo cáo và demo của nhóm.

## Chức năng

| Vai trò | Chức năng chính |
| --- | --- |
| Customer | Xem/lọc tuyến, chọn chuyến/điểm đón/ghế, nhập hành khách, dùng ưu đãi, thanh toán, tra cứu hóa đơn và vé QR |
| Leader | Xem chuyến được phân công, danh sách hành khách, quét QR check-in, đánh dấu vắng, xem vật tư và kết thúc chuyến |
| RouteMgr | Quản lý tuyến/điểm đón, tạo và vận hành chuyến, phân xe, theo dõi hóa đơn/khách trong phạm vi phụ trách |
| HRMgr | Quản lý xe/bảo dưỡng/nhân sự/phân công, danh mục và cấp/hoàn vật tư, nhà cung cấp, lập phiếu nhập |
| Admin | Quản lý tài khoản/quyền, duyệt phiếu nhập, đối soát tiền cần kiểm tra, ưu đãi, chi phí, thống kê và nhật ký |

Các quy tắc trọng tâm gồm giữ ghế có thời hạn, xử lý webhook trùng, kiểm quyền theo vai trò/phân công, lưu giá tại thời điểm lập hóa đơn và sổ kho có lịch sử. Redis phục vụ rate limit và cache danh mục; hóa đơn và giao dịch tiếp tục đọc từ PostgreSQL.

Phạm vi hiện tại chưa có hủy/hoàn vé đã mua hoặc dời chuyến. HRMgr ghi cấp/hoàn kho; Leader xem vật tư của chuyến. Thù lao theo phân công chuyến không phải hệ thống bảng lương tháng đầy đủ.

## Công nghệ và kiến trúc

Next.js App Router · React · TypeScript · Tailwind CSS · shadcn/ui · Prisma · PostgreSQL/Supabase · NextAuth · Upstash Redis · SePay.

Dự án dùng **3 lớp logic** trong cùng ứng dụng:

```text
Presentation                  Business                      Data Access
Pages, Components, API  →  Services và policies  →  Repositories  →  PostgreSQL / Redis
```

| Vị trí | Nội dung |
| --- | --- |
| `src/app/`, `src/components/` | Trang, giao diện và HTTP controllers |
| `src/server/services/` | Validation, quyền/ownership, quy tắc nghiệp vụ và điều phối transaction |
| `src/server/repositories/` | Prisma/SQL, khóa, truy vấn và lưu dữ liệu |
| `src/server/auth/`, `src/server/storage/` | Policy và adapter auth, Redis, object storage |
| `src/schemas/`, `src/types/`, `src/lib/` | Hợp đồng dữ liệu, kiểu dùng chung, HTTP clients và helpers |
| `prisma/` | Models, migrations và công cụ khởi tạo dữ liệu |
| `data/reference/` | Snapshot catalog và metadata ảnh dùng cho import |
| `tests/` | Kiến trúc, nghiệp vụ, HTTP, Redis và tranh chấp đồng thời |

UI/controller gọi service; service quyết định nghiệp vụ và gọi repository. Supabase host PostgreSQL và lưu ảnh; đăng nhập do NextAuth xử lý.

## Cài đặt

### 1. Chuẩn bị

Cần Node.js **24.11.1** theo [`.node-version`](.node-version), npm, Git, một PostgreSQL local hoặc Supabase development project riêng và Upstash Redis REST cho đăng nhập/giữ ghế.

```bash
git clone https://github.com/quynhtien1977/go-trail.git
cd go-trail
npm ci
```

Tạo `.env` từ [`.env.example`](.env.example). Với PowerShell:

```powershell
Copy-Item .env.example .env
```

### 2. Cấu hình môi trường

| Nhóm | Biến và mục đích |
| --- | --- |
| Database | `DATABASE_URL` cho runtime; `DIRECT_URL` cho migration/import nếu dùng kết nối riêng |
| Auth | `AUTH_SECRET` ngẫu nhiên ít nhất 32 ký tự; `NEXTAUTH_URL=http://localhost:3000` khi chạy local |
| Redis | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`; tách `AUTH_RATE_LIMIT_NAMESPACE` và `BOOKING_RATE_LIMIT_NAMESPACE` khi dùng chung Redis |
| Thanh toán | `SEPAY_API_KEY`, `BANK_ID`, `BANK_ACCOUNT_NUMBER`, `BANK_ACCOUNT_NAME` khi kiểm luồng nhận tiền/VietQR |
| Scheduler | `CRON_SECRET` và lịch ngoài gọi hai endpoint cron bằng Bearer header |
| Media | Các biến Storage theo `.env.example`; upload ảnh bìa cần cấu hình server Storage |

`DATABASE_URL` là connection string PostgreSQL ở mục **Connect**, không phải project API URL. Migration/import ưu tiên `DIRECT_URL` rồi đến `DATABASE_URL`. Mỗi thành viên dùng DB riêng; dữ liệu của người khác không tự đi kèm khi clone. Không commit `.env`, mật khẩu, token, DB backup hoặc tài khoản demo.

### 3. Khởi tạo DB và chạy

Kiểm tra URL trỏ đúng DB của mình trước khi chạy:

```bash
npm run db:deploy
npm run dev
```

Mở [localhost:3000](http://localhost:3000). `/register` tạo Customer; tài khoản nội bộ được quản trị viên môi trường cấp. Với DB hoàn toàn mới, liên hệ người phụ trách nhóm để bootstrap Admin theo quy trình nội bộ.

Nếu cần nạp snapshot tuyến và metadata media vào **DB development của mình**:

```bash
npm run db:catalog -- --apply
npm run db:media -- --apply
```

Hai lệnh nạp dữ liệu tham chiếu, không sao chép khách hàng, mật khẩu, hóa đơn hoặc toàn bộ dữ liệu demo của nhóm. Xe, nhân sự, vật tư và chuyến được quản lý qua các màn nghiệp vụ. Import Excel vật tư thêm danh mục; tồn thay đổi qua phiếu nhập được duyệt và nghiệp vụ cấp/hoàn.

`db:seed` dành cho fixture PostgreSQL local có thể bỏ; script không cho seed Supabase. Không reset DB có dữ liệu cần giữ.

Nếu chạy PostgreSQL 17 local bằng Docker:

```bash
docker compose up -d postgres
node scripts/db/local-db.mjs restore
npm run db:status
```

Cấu hình `DATABASE_URL` và `DIRECT_URL` trỏ về `postgresql://postgres:postgres@127.0.0.1:5432/gotrail` trong `.env`. Thư mục `backups/` đã được `.gitignore` để không đưa file dump DB lên Git.

### 4. Thanh toán và cron

Trang VietQR cung cấp hướng dẫn chuyển khoản. Webhook được xác thực và đối chiếu thành công mới xác nhận thanh toán; xem QR không tự chuyển hóa đơn sang Paid. Dùng môi trường kiểm thử khi chuẩn bị demo và kiểm soát việc phát sinh chuyển khoản thật.

`POST /api/cron/expire-invoices` và `POST /api/cron/auto-close-departures` cần scheduler gọi định kỳ. Merge code hoặc đặt `CRON_SECRET` chưa tự tạo lịch chạy. CI chưa tự deploy hoặc migrate DB của thành viên.

## Kiểm tra chất lượng

| Lệnh | Mục đích |
| --- | --- |
| `npm run lint` | ESLint |
| `npm run typecheck` | Sinh Prisma/route types và kiểm TypeScript |
| `npm test` | Các bộ test trên PGlite cô lập |
| `npm run build` | Production build |
| `npm run test:auth:http` | HTTP smoke Auth trên production build |
| `npm run test:catalog:http` | HTTP smoke catalog |
| `npm run test:rbac:http` | Ma trận quyền HTTP với DB và Redis mock cô lập |
| `npm run test:assignments:concurrency` | Tranh chấp phân công trên PostgreSQL dùng một lần, cần Docker |
| `npm run test:bookings:concurrency` | Tranh chấp ghế/thanh toán trên PostgreSQL dùng một lần, cần Docker |
| `npm run audit:check` | Kiểm dependency theo security baseline có thời hạn |
| `npm run db:status` | Kiểm migration trên DB đang cấu hình |

Chạy `npm run build` trước các HTTP smoke suite dùng production server. GitHub Actions kiểm lint, typecheck, tests, concurrency, build, HTTP RBAC và audit; kết quả từng commit ở [Actions](https://github.com/quynhtien1977/go-trail/actions).

## Quy trình nhóm

- `main` giữ bản demo/báo cáo ổn định; `develop` tích hợp các thay đổi tiếp theo.
- Tạo nhánh theo nhiệm vụ từ `develop`, mở PR vào `develop`. Đưa bản ổn định vào `main` bằng PR phát hành.
- Kiểm CI đúng commit mới nhất, ghi kết quả thực tế và giữ đúng tác giả trong lịch sử Git.
- Thay schema phải có migration. Thành viên cập nhật bằng `npm ci` và `npm run db:deploy`; không sửa migration đã áp dụng hoặc thay schema riêng bằng SQL Editor.
- Yêu cầu nghiệp vụ công khai ở [PRD](docs/PRD.md). Tài liệu kiểm định, handoff và hướng dẫn demo nội bộ nhận từ người phụ trách nhóm.

## Nguồn tham khảo và giấy phép

Đồ án tham khảo bố cục giao diện, thông tin tuyến và tư liệu công khai từ [Go-Trail](https://gotrail.vn/). Đây là dự án học tập độc lập, không phải website chính thức của Go-Trail. Dữ liệu giao dịch dùng để demo không phải báo cáo hoạt động thực tế của doanh nghiệp.

Mã nguồn do nhóm xây dựng được phát hành theo [MIT License](LICENSE). Hình ảnh, logo, thương hiệu, nội dung tham chiếu và thư viện bên thứ ba vẫn tuân theo quyền/giấy phép của chủ sở hữu tương ứng; MIT của repo không cấp lại quyền sở hữu những tài sản đó.

Xem [contributors](https://github.com/quynhtien1977/go-trail/graphs/contributors) và lịch sử PR để theo dõi đóng góp của nhóm.
