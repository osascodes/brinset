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

  const { data: membership } = await supabase.rpc("current_membership");
  const row = Array.isArray(membership) ? membership[0] : membership;
  if (row?.id) {
    if (row.role === "owner") {
      const { data: owned } = await supabase.from("businesses").select("id").eq("id", row.id).eq("owner_id", user.id).maybeSingle();
      if (owned) return withPlan(supabase, row);
    } else {
      const { data: memberships } = await supabase
        .from("staff_members")
        .select("active, invite_revoked_at, role")
        .eq("user_id", user.id)
        .eq("business_id", row.id);
      const open = (memberships ?? []).find((item) => item.active && !item.invite_revoked_at);
      if (open) return withPlan(supabase, { ...row, role: open.role || row.role });
    }
  }

  const { data: ownedRows } = await supabase
    .from("businesses")
    .select(businessFields)
    .eq("owner_id", user.id)
    .limit(1);
  const owned = ownedRows?.[0];
  if (owned) return { ...owned, role: "owner" };

  const { data: staffRows } = await supabase
    .from("staff_members")
    .select(`role, active, invite_revoked_at, businesses(${businessFields})`)
    .eq("user_id", user.id)
    .eq("active", true)
    .is("invite_revoked_at", null)
    .limit(1);

  const staff = staffRows?.[0];
  if (!staff?.active || staff.invite_revoked_at) return null;
  const shop = Array.isArray(staff.businesses) ? staff.businesses[0] : staff.businesses;
  if (!shop) return null;
  return { ...shop, role: staff.role || "staff" };
}
