import "server-only";
import { compare, hash } from "bcryptjs";
import type { Database } from "@/server/repositories/database";
import { accountAccessSchema, credentialsSchema, customerProfileSchema, registrationSchema } from "@/schemas/auth";
import { createInternalAccountSchema, internalProfileFields, updateInternalAccountSchema, type InternalAccountPatch } from "@/schemas/admin";
import { requireActor, requireRole, type Actor, type AuthDatabase } from "@/server/auth/authorization";
import { consumeRateLimit } from "@/server/auth/rate-limit";
import { writeAudit } from "@/server/audit";
import { AppError } from "@/server/errors";
import { canLoginAtGate, type LoginGate } from "@/lib/auth-portal";
import { bindDb } from "./bind-db";
import { findCredentialUser, insertCustomer, readProfile, withAccountAccessTransaction,
  findAccountWithStaff, countActiveAdmins, changeAccountAccess, readPortalProfile, readAdminOverview, saveCustomerProfile,
  insertLoginAccount, isDuplicateEmail, saveInternalProfile, archiveAccount } from "@/server/repositories/accounts";
import { lockStaff, updateStaff as updateStaffRecord } from "@/server/repositories/staff";
import { createStaff } from "./staff";

const dummyHash = "$2b$12$C6UzMDM.H6dfI/f/IKcEe.5PVdlXjrUdmqu89noDeJtdoqYnFwNZe";

export async function registerCustomer(db: Database, input: unknown) {
  const parsed = registrationSchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const { password, ...profile } = parsed.data;
  const password_hash = await hash(password, 12);
  const user = await insertCustomer(db, { ...profile, password_hash });
  if (!user) throw new AppError("REGISTRATION_UNAVAILABLE", 409);
  return user;
}

export async function authenticateCredentials(db: Database, input: unknown, secret: string, trustedClientIp?: string, gate: LoginGate = "customer") {
  const parsed = credentialsSchema.safeParse(input);
  if (!parsed.success) return null;
  if (trustedClientIp) {
    const source = await consumeRateLimit("login-source", trustedClientIp, secret, 50);
    if (!source.allowed) return null;
  }
  const limit = await consumeRateLimit("login-email", parsed.data.email, secret, 10);
  if (!limit.allowed) return null;
  const user = await findCredentialUser(db, parsed.data.email);
  const valid = await compare(parsed.data.password, user?.password_hash ?? dummyHash);
  if (!user || user.status !== "Active" || !valid) return null;
  // Recheck after the expensive hash operation; a concurrent lock must not create a session.
  const actor = await requireActor(db, user).catch((error: unknown) => {
    if (error instanceof AppError && error.code === "UNAUTHENTICATED") return null;
    throw error;
  });
  if (!actor || !canLoginAtGate(actor.role, gate)) return null;
  return { user_id: user.user_id, email: user.email, full_name: user.full_name,
    role: actor.role, auth_version: actor.auth_version };
}

export async function updateAccountAccess(db: Database, identity: Actor, userId: number, input: unknown) {
  const parsed = accountAccessSchema.safeParse(input);
  if (!parsed.success || !Number.isInteger(userId) || userId < 1 || userId > 2147483647) {
    throw new AppError("INVALID_INPUT", 422);
  }
  return withAccountAccessTransaction(db, async (tx) => {
    const actor = await requireActor(tx, identity);
    requireRole(actor, []);
    const current = await findAccountWithStaff(tx, userId);
    if (!current || current.deleted_at) throw new AppError("NOT_FOUND", 404);
    const role = parsed.data.role ?? current.role;
    const status = parsed.data.status ?? current.status;
    if ((role === "Leader") !== Boolean(current.staff)) throw new AppError("ACCESS_CONFLICT", 409);
    if (role !== "Admin" || status !== "Active") await preserveActiveAdmin(tx, current);
    const changedRole = role !== current.role;
    const changedStatus = status !== current.status;
    if (!changedRole && !changedStatus) {
      return readProfile(tx, userId);
    }
    const updated = await changeAccountAccess(tx, userId, role, status);
    if (changedRole) await writeAudit(tx, actor.user_id, { action: "RoleChanged", record_id: userId, from: current.role, to: role });
    if (changedStatus) await writeAudit(tx, actor.user_id, { action: "AccountStatusChanged", record_id: userId, from: current.status, to: status });
    return updated;
  });
}

async function preserveActiveAdmin(db: AuthDatabase, account: { role: string; status: string }) {
  if (account.role === "Admin" && account.status === "Active" && await countActiveAdmins(db) <= 1) {
    throw new AppError("ACCESS_CONFLICT", 409);
  }
}

export async function createInternalAccount(db: Database, identity: Actor, input: unknown) {
  const actor = await requireActor(db, identity);
  requireRole(actor, ["Admin"]);
  const parsed = createInternalAccountSchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const { role, email, password, full_name, phone } = parsed.data;
  if (role === "Leader") {
    const staff = await createStaff(db, actor, { full_name, phone, staff_type: "Leader", account: { email, password } });
    if (!staff.account) throw new Error("LEADER_ACCOUNT_MISSING");
    return { ...staff.account, role, full_name, phone };
  }
  const password_hash = await hash(password, 12);
  return withAccountAccessTransaction(db, async (tx) => {
    const actor = await requireActor(tx, identity);
    requireRole(actor, ["Admin"]);
    const created = await insertLoginAccount(tx, { email, full_name, phone, password_hash }, role);
    if (!created) throw new AppError("RESOURCE_CONFLICT", 409);
    await writeAudit(tx, actor.user_id, { action: "InternalAccountCreated", record_id: created.user_id, role });
    return created;
  });
}

function assertUserId(userId: number) {
  if (!Number.isInteger(userId) || userId < 1 || userId > 2147483647) throw new AppError("INVALID_INPUT", 422);
}

export async function updateInternalAccount(db: Database, identity: Actor, userId: number, input: unknown) {
  assertUserId(userId);
  const parsed = updateInternalAccountSchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  try {
    return await withAccountAccessTransaction(db, async (tx) => {
      const actor = await requireActor(tx, identity);
      requireRole(actor, ["Admin"]);
      const target = await findAccountWithStaff(tx, userId);
      if (!target || target.deleted_at || target.role === "Customer") throw new AppError("NOT_FOUND", 404);
      // Keep the Staff → User lock order shared with editing the same Leader from Nhân sự.
      if (target.staff) await lockStaff(tx, target.staff.staff_id);
      const current = await readProfile(tx, userId);
      const fields = internalProfileFields.filter(field => parsed.data[field] !== undefined && parsed.data[field] !== current[field]);
      if (!fields.length) return current;
      const patch: InternalAccountPatch = {};
      for (const field of fields) patch[field] = parsed.data[field];
      const { full_name, phone } = patch;
      if (target.staff && (full_name !== undefined || phone !== undefined)) {
        await updateStaffRecord(tx, target.staff.staff_id, {
          ...(full_name === undefined ? {} : { full_name }),
          ...(phone === undefined ? {} : { phone }),
        });
      }
      const updated = await saveInternalProfile(tx, userId, patch);
      await writeAudit(tx, actor.user_id, { action: "InternalAccountUpdated", record_id: userId, fields });
      return updated;
    });
  } catch (error) {
    if (isDuplicateEmail(error)) throw new AppError("RESOURCE_CONFLICT", 409);
    throw error;
  }
}

export async function removeAccount(db: Database, identity: Actor, userId: number, now = new Date()) {
  assertUserId(userId);
  return withAccountAccessTransaction(db, async (tx) => {
    const actor = await requireActor(tx, identity);
    requireRole(actor, ["Admin"]);
    const target = await findAccountWithStaff(tx, userId);
    if (!target) throw new AppError("NOT_FOUND", 404);
    if (target.deleted_at) return { user_id: userId, deleted_at: target.deleted_at.toISOString() };
    await preserveActiveAdmin(tx, target);
    await archiveAccount(tx, userId, now);
    await writeAudit(tx, actor.user_id, target.role === "Customer"
      ? { action: "CustomerAccountDeleted", record_id: userId }
      : { action: "InternalAccountDeleted", record_id: userId, role: target.role });
    return { user_id: userId, deleted_at: now.toISOString() };
  });
}

export async function readCurrentProfile(db: Database, identity: Actor) {
  const actor = await requireActor(db, identity);
  return readProfile(db, actor.user_id);
}

export async function updateCustomerProfile(db: Database, identity: Actor, input: unknown) {
  const actor = await requireActor(db, identity);
  if (actor.role !== "Customer") throw new AppError("FORBIDDEN", 403);
  const parsed = customerProfileSchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  const updated = await saveCustomerProfile(db, actor.user_id, actor.auth_version, parsed.data);
  if (!updated) throw new AppError("UNAUTHENTICATED", 401);
  return updated;
}

export async function readCurrentPortalProfile(db: Database, identity: Actor) {
  const actor = await requireActor(db, identity);
  return readPortalProfile(db, actor.user_id);
}

export async function readAdminPortal(db: Database, identity: Actor) {
  const actor = await requireActor(db, identity);
  requireRole(actor, []);
  return readAdminOverview(db);
}

export async function registerRateLimitedCustomer(db: Database, input: unknown, secret: string, source?: string) {
  const parsed = registrationSchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID_INPUT", 422);
  if (source && !(await consumeRateLimit("registration-source", source, secret, 50)).allowed) throw new AppError("RATE_LIMITED", 429);
  if (!(await consumeRateLimit("registration-email", parsed.data.email, secret, 3)).allowed) throw new AppError("RATE_LIMITED", 429);
  return registerCustomer(db, parsed.data);
}

export const accountsService = bindDb({ registerRateLimitedCustomer, updateAccountAccess, readCurrentProfile, updateCustomerProfile,
  readCurrentPortalProfile, readAdminPortal, createInternalAccount, updateInternalAccount, removeAccount });
