import { isExternalPortalUser } from "@/lib/auth/external-portal";
import {
  requirePermission,
  type RequirePermissionResult,
} from "@/lib/auth/requirePermission";
import { BI_PAGE_KEYS, VAT_REGISTER_PAGE_KEY } from "@/lib/auth/rbac-pages";
import { createClient } from "@/lib/supabase/server";

export async function requireVatRegisterRead(): Promise<RequirePermissionResult> {
  return requirePermission(VAT_REGISTER_PAGE_KEY);
}

export async function requireVatRegisterWrite(): Promise<RequirePermissionResult> {
  const perm = await requirePermission(VAT_REGISTER_PAGE_KEY);
  if (!perm.ok) return perm;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("kcw_user_roles")
    .select("role_key")
    .eq("user_id", perm.userId);

  if (error) {
    return { ok: false, status: 403, message: "Forbidden" };
  }

  const roleKeys = (data ?? []).map((row) => row.role_key as string);
  if (isExternalPortalUser(roleKeys)) {
    return { ok: false, status: 403, message: "Forbidden" };
  }

  return perm;
}

async function rejectExternalPortal(
  perm: RequirePermissionResult
): Promise<RequirePermissionResult> {
  if (!perm.ok) return perm;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("kcw_user_roles")
    .select("role_key")
    .eq("user_id", perm.userId);

  if (error) {
    return { ok: false, status: 403, message: "Forbidden" };
  }

  const roleKeys = (data ?? []).map((row) => row.role_key as string);
  if (isExternalPortalUser(roleKeys)) {
    return { ok: false, status: 403, message: "Forbidden" };
  }

  return perm;
}

export async function requireVatSyncRead(): Promise<RequirePermissionResult> {
  const register = await requirePermission(VAT_REGISTER_PAGE_KEY);
  if (register.ok) return register;
  return requirePermission(BI_PAGE_KEYS.vat);
}

export async function requireVatSyncWrite(): Promise<RequirePermissionResult> {
  const register = await requireVatRegisterWrite();
  if (register.ok) return register;
  const overview = await requirePermission(BI_PAGE_KEYS.vat);
  return rejectExternalPortal(overview);
}
