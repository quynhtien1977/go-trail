import { AccountClientError, ROLES } from "../../src/lib/customer-account-ui";
import type { Role } from "../../src/schemas/auth";
import type { AccessPatch, AccountPage, AccountQuery, AccountRow, AccountSource } from "../../src/lib/customer-account-ui";

function foldVietnamese(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
}

export function filterAccounts(rows: readonly AccountRow[], query: AccountQuery): AccountPage {
  const q = foldVietnamese(query.q?.trim() ?? "");
  const roleCounts = Object.fromEntries(ROLES.map((role) => [role, rows.filter((row) => row.role === role).length])) as Record<Role, number>;
  const matched = rows.filter((row) => (!query.role || row.role === query.role) && (!query.status || row.status === query.status)
    && (!q || foldVietnamese(`${row.full_name} ${row.email}`).includes(q)));
  const totalPages = Math.max(1, Math.ceil(matched.length / query.pageSize));
  const page = Math.min(Math.max(1, query.page), totalPages);
  const items = matched.slice((page - 1) * query.pageSize, page * query.pageSize);
  return { items, roleCounts, pagination: { page, pageSize: query.pageSize, totalItems: matched.length, totalPages } };
}

// Test double for account list and access conflicts. Runtime callers use the A01 API.
export function applyAccessPatch(rows: readonly AccountRow[], userId: number, patch: AccessPatch): { rows: AccountRow[]; updated: AccountRow } {
  const current = rows.find((row) => row.user_id === userId);
  if (!current) throw new AccountClientError(404, "NOT_FOUND", "Không tìm thấy tài khoản.");
  const role = patch.role ?? current.role;
  const status = patch.status ?? current.status;
  if ((role === "Leader") !== current.has_staff_profile) throw new AccountClientError(409, "STAFF_LINK", "Vai trò Leader phải gắn với hồ sơ nhân sự.");
  const activeAdmins = rows.filter((row) => row.role === "Admin" && row.status === "Active").length;
  if (current.role === "Admin" && current.status === "Active" && (role !== "Admin" || status !== "Active") && activeAdmins <= 1) {
    throw new AccountClientError(409, "LAST_ADMIN", "Phải còn ít nhất một quản trị viên đang hoạt động.");
  }
  const updated = { ...current, role, status };
  return { rows: rows.map((row) => (row.user_id === userId ? updated : row)), updated };
}

export const DEMO_ACCOUNTS: readonly AccountRow[] = [
  { user_id: 9001, full_name: "Trần Bảo Long", email: "long.tran@gotrail.vn", phone: "0901000001", role: "Admin", status: "Active", created_at: "2026-01-01T02:00:00.000Z", has_staff_profile: false },
  { user_id: 9002, full_name: "Nguyễn Thị Kim Oanh", email: "oanh.nguyen@gotrail.vn", phone: "0901000002", role: "HRMgr", status: "Active", created_at: "2026-01-15T02:00:00.000Z", has_staff_profile: false },
  { user_id: 9003, full_name: "Vũ Đình Trọng", email: "trong.vu@gotrail.vn", phone: "0901000003", role: "RouteMgr", status: "Active", created_at: "2026-01-20T02:00:00.000Z", has_staff_profile: false },
  { user_id: 9004, full_name: "Lê Thị Mai", email: "mai.le@gotrail.vn", phone: "0901000004", role: "RouteMgr", status: "Active", created_at: "2026-01-22T02:00:00.000Z", has_staff_profile: false },
  { user_id: 9005, full_name: "Lê Văn Hoàng", email: "hoang.le@gotrail.vn", phone: "0905112233", role: "Leader", status: "Active", created_at: "2026-02-02T02:00:00.000Z", has_staff_profile: true },
  { user_id: 9006, full_name: "Đỗ Mạnh Dũng", email: "dung.do@gotrail.vn", phone: "0905112244", role: "Leader", status: "Locked", created_at: "2026-02-10T02:00:00.000Z", has_staff_profile: true },
  { user_id: 9007, full_name: "Phan Quốc Huy", email: "huy.phan@gotrail.vn", phone: "0905112255", role: "Leader", status: "Active", created_at: "2026-02-18T02:00:00.000Z", has_staff_profile: true },
  { user_id: 9008, full_name: "Phạm Mai Phương", email: "phuong.pham@gmail.com", phone: "0912345001", role: "Customer", status: "Active", created_at: "2026-03-05T02:00:00.000Z", has_staff_profile: false },
  { user_id: 9009, full_name: "Hoàng Nhật Minh", email: "minh.hoang@gmail.com", phone: "0909554433", role: "Customer", status: "Locked", created_at: "2026-03-12T02:00:00.000Z", has_staff_profile: false },
  { user_id: 9010, full_name: "Nguyễn Hoàng Nam", email: "hoangnam.nguyen@gmail.com", phone: "0912345678", role: "Customer", status: "Active", created_at: "2026-01-15T02:00:00.000Z", has_staff_profile: false },
  { user_id: 9011, full_name: "Trần Thị Mai Anh", email: "maianh.tran@outlook.com", phone: "0988765432", role: "Customer", status: "Active", created_at: "2026-02-22T02:00:00.000Z", has_staff_profile: false },
  { user_id: 9012, full_name: "Võ Thảo Vy", email: "thaovy.vo@gmail.com", phone: "0945667788", role: "Customer", status: "Active", created_at: "2026-06-02T02:00:00.000Z", has_staff_profile: false },
];

export function createDemoAccountSource(initial: readonly AccountRow[] = DEMO_ACCOUNTS): AccountSource {
  let rows = [...initial];
  return {
    isDemo: true,
    async list(query) { return filterAccounts(rows, query); },
    async updateAccess(userId, patch) {
      const result = applyAccessPatch(rows, userId, patch);
      rows = result.rows;
      return result.updated;
    },
  };
}
