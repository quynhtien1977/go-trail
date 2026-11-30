import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { CustomerProfileInput, Role } from "@/schemas/auth";
import type { InternalAccountPatch } from "@/schemas/admin";

export type AccountDatabase = PrismaClient | Prisma.TransactionClient;
const publicUser = { user_id: true, email: true, full_name: true, phone: true, role: true, status: true } as const;

export function findCredentialUser(db: AccountDatabase, email: string) {
  return db.user.findUnique({ where: { email }, select: { ...publicUser, password_hash: true, auth_version: true } });
}
export function findIdentity(db: AccountDatabase, user_id: number) {
  return db.user.findUnique({ where: { user_id }, select: { user_id: true, role: true, status: true, auth_version: true } });
}
export function readProfile(db: AccountDatabase, user_id: number) {
  return db.user.findUniqueOrThrow({ where: { user_id }, select: publicUser });
}
export async function saveCustomerProfile(db: AccountDatabase, user_id: number, auth_version: number, data: CustomerProfileInput) {
  const [updated] = await db.user.updateManyAndReturn({
    where: { user_id, auth_version, role: "Customer", status: "Active" }, data, select: publicUser,
  });
  return updated;
}
export function readPortalProfile(db: AccountDatabase, user_id: number) {
  return db.user.findUniqueOrThrow({ where: { user_id }, select: { ...publicUser, created_at: true } });
}
export async function readAdminOverview(db: AccountDatabase) {
  const [usersCount, recentUsers, settings] = await Promise.all([
    db.user.groupBy({ by: ["role"], where: { deleted_at: null }, _count: { user_id: true } }),
    db.user.findMany({ where: { deleted_at: null }, take: 10, orderBy: { user_id: "desc" },
      select: { user_id: true, email: true, full_name: true, role: true, status: true, created_at: true } }),
    db.systemSetting.findMany({ select: { setting_key: true, setting_value: true, description: true } }),
  ]);
  return { usersCount, recentUsers, settings };
}
type LoginAccountInput = Pick<Prisma.UserCreateInput, "email" | "password_hash" | "full_name" | "phone">;

export function isDuplicateEmail(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

export async function insertLoginAccount(db: AccountDatabase, data: LoginAccountInput, role: Role) {
  try {
    return await db.user.create({ data: { ...data, role, status: "Active" }, select: publicUser });
  } catch (error) {
    if (isDuplicateEmail(error)) return null;
    throw error;
  }
}
export function insertCustomer(db: AccountDatabase, data: LoginAccountInput) {
  return insertLoginAccount(db, data, "Customer");
}
export function withAccountAccessTransaction<T>(db: PrismaClient, work: (tx: Prisma.TransactionClient) => Promise<T>) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(717002)::text`;
    return work(tx);
  });
}
export function findAccountWithStaff(db: AccountDatabase, user_id: number) {
  return db.user.findUnique({ where: { user_id },
    select: { ...publicUser, deleted_at: true, staff: { select: { staff_id: true } } } });
}
export function countActiveAdmins(db: AccountDatabase) {
  return db.user.count({ where: { role: "Admin", status: "Active" } });
}
export function changeAccountAccess(db: AccountDatabase, user_id: number, role: Role, status: "Active" | "Locked") {
  return db.user.update({ where: { user_id }, data: { role, status, auth_version: { increment: 1 } }, select: publicUser });
}

export function saveInternalProfile(db: AccountDatabase, user_id: number, patch: InternalAccountPatch) {
  return db.user.update({ where: { user_id }, select: publicUser,
    data: { ...patch, ...(patch.email !== undefined ? { auth_version: { increment: 1 } } : {}) } });
}

export function archiveInternalAccount(db: AccountDatabase, user_id: number, deleted_at: Date) {
  return db.user.update({ where: { user_id }, select: { user_id: true, deleted_at: true },
    data: { status: "Locked", auth_version: { increment: 1 }, deleted_at } });
}
