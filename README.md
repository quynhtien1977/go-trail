# Go-Trail

Ứng dụng đặt vé xe khứ hồi kèm Leader dẫn đoàn trekking

## Trạng thái dự án

Đã có schema/database, dữ liệu mẫu, Auth/RBAC/audit, backend catalog và quản lý tuyến/điểm đón, giao diện đăng nhập/đăng ký, portal theo role, trang chủ và About Us. GitHub Actions đã kiểm tra chất lượng tự động.

Backend catalog có metadata media theo tuyến; giao diện catalog/chi tiết đang tích hợp và nghiệm thu. Quản lý xe/nhân sự/chuyến, booking, thanh toán SePay và check-in QR đang được phát triển.

## Công nghệ

Next.js App Router · React · TypeScript · Tailwind CSS · shadcn/ui · Prisma · PostgreSQL/Supabase · Auth.js · Upstash Redis.

## Cài đặt và chạy

### 1. Lấy mã nguồn

Cài **Node.js 24** theo `.node-version` và dùng npm với `package-lock.json`.

```bash
git clone --branch develop https://github.com/quynhtien1977/go-trail.git
cd go-trail
```

Tạo `.env` từ file mẫu (PowerShell trên Windows):

```powershell
Copy-Item .env.example .env
```

### 2. Cấu hình môi trường

Mỗi thành viên tạo **một project Supabase development riêng**. Điền các biến sau trong `.env`:

| Biến | Giá trị cần điền |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string của DB riêng, lấy ở mục **Connect** trong Supabase |
| `DIRECT_URL` | Direct hoặc **Session pooler** của cùng DB cho migration và import |
| `AUTH_SECRET` | Secret ngẫu nhiên riêng, ít nhất 32 ký tự |
| `NEXTAUTH_URL` | `http://localhost:3000` |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Redis REST endpoint và token dùng cho development |
| `AUTH_RATE_LIMIT_NAMESPACE` | Tên riêng cho mỗi thành viên, ví dụ `go-trail:dev:ten-ban` |

Migration và import ưu tiên `DIRECT_URL` rồi đến `DATABASE_URL`. Dùng connection string PostgreSQL ở mục Connect của project.

Redis có thể dùng riêng hoặc dùng Redis development của nhóm với namespace riêng. Giữ URL ảnh public có sẵn trong `.env.example`; SePay, cron và thông tin ngân hàng chưa cần cấu hình ở bước này. Không chia sẻ `.env` hoặc đưa secrets lên GitHub.

### 3. Khởi tạo DB và chạy ứng dụng

Kiểm tra cả hai URL trỏ đúng DB development của mình, rồi chạy:

```bash
npm ci
npm run db:deploy
npm run db:catalog -- --apply
npm run db:media -- --apply
npm run dev
```

Mở [localhost:3000](http://localhost:3000). Auth/portal cần DB đã migration và Redis hoạt động.

Hai lệnh import nạp catalog được đối chiếu từ Go-Trail và liên kết ảnh từ Supabase Storage. Đăng ký tại `/register` tạo Customer. Người quản trị của từng DB cấp quyền nội bộ và thêm xe, vật tư, nhân sự, lịch khởi hành qua các màn nghiệp vụ.

`npm run db:seed` dành cho PostgreSQL cục bộ dùng để kiểm thử fixture. Đặt `SEED_PASSWORD` riêng cho môi trường này, ít nhất 16 ký tự và tối đa 72 byte UTF-8.

## Khi nhận code mới

```bash
npm ci
npm run db:deploy
npm run dev
```

`db:deploy` áp dụng các migration còn thiếu trên DB của mình. Dùng lại lệnh import khi có bản catalog hoặc manifest ảnh mới.

## Lệnh thường dùng

| Lệnh | Mục đích |
| --- | --- |
| `npm run dev` | Chạy development |
| `npm run lint` | Kiểm tra ESLint |
| `npm run typecheck` | Sinh Prisma Client và kiểm tra TypeScript |
| `npm test` | Tests trên DB PGlite cô lập, không dùng DB Supabase của thành viên |
| `npm run test:catalog:http` | HTTP smoke catalog trên production build có sẵn, DB cô lập |
| `npm run test:rbac:http` | Kiểm ma trận 5 role qua HTTP trên production build có sẵn, DB cô lập; không cần secrets bên ngoài |
| `npm run build` | Build production |
| `npm run db:status` | Xem migrations của DB đang cấu hình |
| `npm run db:media` | Kiểm tra import metadata media bằng transaction rollback; `--apply` để áp dụng vào DB development của mình khi có manifest hoàn chỉnh |
| `npm run audit:check` | Kiểm tra dependency theo baseline của nhóm |

## Cấu trúc dự án

| Thư mục | Nội dung |
| --- | --- |
| `src/app/` | Pages và API |
| `src/server/` | Auth, phân quyền và nghiệp vụ backend |
| `src/schemas/` | Validation |
| `prisma/` | Schema, migrations và seed |
| `data/reference/` | Snapshot catalog dùng chung cho dữ liệu mẫu |
| `tests/` | Unit/integration tests và HTTP smoke |

## Làm việc trong nhóm

- Tạo branch theo nhiệm vụ từ `develop`, ví dụ `feat/trip-catalog`; mở PR vào `develop`. `main` dành cho bản ổn định/release.
- PR cần mô tả thay đổi, cách kiểm thử, đồng đội review và CI của đúng head mới nhất PASS.
- Khi thay cấu trúc DB, PR phải có `schema.prisma` và migration tương ứng. Không sửa migration đã áp dụng; không dùng SQL Editor để thay schema riêng rồi bỏ quên migration.
- Người tạo migration dùng DB local có thể bỏ và shadow DB riêng; các thành viên khác áp dụng file migration bằng `db:deploy`. Không chạy reset trên DB có dữ liệu cần giữ.
- Mỗi người có DB riêng và dùng chung manifest catalog trong repository.
- CI kiểm tra chất lượng; chưa tự deploy hoặc migration DB của thành viên.
- PRD và ghi chú kỹ thuật nội bộ được quản lý riêng, không nằm trong bản clone GitHub; nhận từ người phụ trách trước khi làm nghiệp vụ.
