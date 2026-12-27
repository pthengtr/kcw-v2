import { ROLE_ADMIN, ROLE_EXTERNAL } from "@/lib/auth/rbac-pages";
import { createClient } from "@/lib/supabase/server";

/**
 * Support only needs role keys, so read them directly: getMyPageAccess() would
 * repeat auth.getUser() and also load page permissions on every request.
 */
export async function requireStaffUser() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user?.id) {
    return { ok: false as const, status: 401, message: "Unauthorized" };
  }

  const { data: roles } = await supabase
    .from("kcw_user_roles")
    .select("role_key")
    .eq("user_id", user.id);
  const roleKeys = (roles ?? []).map((r) => r.role_key as string);

  if (roleKeys.length === 0) {
    return { ok: false as const, status: 403, message: "No role" };
  }
  if (roleKeys.includes(ROLE_EXTERNAL) && !roleKeys.includes(ROLE_ADMIN)) {
    return {
      ok: false as const,
      status: 403,
      message: "External users cannot open support",
    };
  }
  return { ok: true as const, supabase, userId: user.id };
}
