import { canOperateBusiness, loadMyAccess, readSelectedBusinessId } from "@/features/staff/access";
import { selectedWorkspace } from "@/features/staff/status";
import { createServerSupabase } from "@/lib/supabase/server";

const businessFields = "id, name, phone, category, slug, logo_url, instagram, tiktok, website, hero_url, store_headline, store_description, address, plan, trial_ends_at";

async function withPlan<T extends { id: string; plan?: string | null; trial_ends_at?: string | null }>(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  row: T,
) {
  if (row.trial_ends_at || row.plan) return row;
  const { data: extra } = await supabase.from("businesses").select("plan, trial_ends_at").eq("id", row.id).maybeSingle();
  return { ...row, ...extra };
}

export async function getCurrentBusiness() {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const [rows, selectedId] = await Promise.all([loadMyAccess(), readSelectedBusinessId()]);
  const chosen = selectedWorkspace(rows, selectedId);
  if (!chosen) return null;
  if (!(await canOperateBusiness(chosen.businessId))) return null;

  const role = chosen.kind === "owner" ? "owner" : chosen.role || "staff";
  const rpc = await supabase.rpc("current_membership", { p_business_id: chosen.businessId });
  const rpcRow = !rpc.error ? (Array.isArray(rpc.data) ? rpc.data[0] : rpc.data) : null;
  if (rpcRow?.id === chosen.businessId) return withPlan(supabase, { ...rpcRow, role });

  if (chosen.kind === "owner") {
    const { data: owned } = await supabase
      .from("businesses")
      .select(businessFields)
      .eq("id", chosen.businessId)
      .eq("owner_id", user.id)
      .maybeSingle();
    if (!owned) return null;
    return { ...owned, role: "owner" };
  }

  const { data: staffRows } = await supabase
    .from("staff_members")
    .select(`role, active, invite_revoked_at, businesses(${businessFields})`)
    .eq("user_id", user.id)
    .eq("business_id", chosen.businessId)
    .eq("active", true)
    .is("invite_revoked_at", null)
    .limit(1);
  const staff = staffRows?.[0];
  if (!staff?.active || staff.invite_revoked_at) return null;
  const shop = Array.isArray(staff.businesses) ? staff.businesses[0] : staff.businesses;
  if (!shop) return null;
  return { ...shop, role: staff.role || role };
}
