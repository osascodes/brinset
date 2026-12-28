import { cache } from "react";
import { cookies } from "next/headers";
import { getAuthState } from "@/lib/auth/utils";
import { BUSINESS_COOKIE, parseBusinessId } from "@/features/business/selection";
import { createServerSupabase } from "@/lib/supabase/server";
import { readAccessDecision } from "@/features/billing/gate";
import {
  accessDestination,
  activeWorkspaces,
  pausedMemberships,
  revokedMemberships,
  type AccessMembership,
  type LiveStatus,
  type MembershipKind,
} from "./status";

function asRows(data: unknown) {
  if (Array.isArray(data)) return data;
  return data ? [data] : [];
}

export function mapAccessRows(data: unknown): AccessMembership[] {
  return asRows(data).flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const record = row as Record<string, unknown>;
    const status = record.status;
    const kind = record.kind;
    if (status !== "active" && status !== "paused" && status !== "revoked") return [];
    if (kind !== "owner" && kind !== "staff") return [];
    if (typeof record.business_id !== "string") return [];
    return [{
      businessId: record.business_id,
      businessName: typeof record.business_name === "string" && record.business_name ? record.business_name : "your business",
      role: typeof record.role === "string" ? record.role : kind,
      kind,
      status,
    } satisfies AccessMembership];
  });
}

async function queryMyAccess(): Promise<AccessMembership[]> {
  const supabase = await createServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];

  const rpc = await supabase.rpc("my_access");
  if (!rpc.error) return mapAccessRows(rpc.data);

  const [{ data: owned }, { data: staff }] = await Promise.all([
    supabase.from("businesses").select("id, name").eq("owner_id", user.id),
    supabase.from("staff_members").select("business_id, role, active, invite_revoked_at, businesses(name)").eq("user_id", user.id),
  ]);

  const rows: AccessMembership[] = (owned ?? []).map((shop) => ({
    businessId: shop.id,
    businessName: shop.name || "your business",
    role: "owner",
    kind: "owner" as MembershipKind,
    status: "active" as LiveStatus,
  }));

  for (const member of staff ?? []) {
    const shop = Array.isArray(member.businesses) ? member.businesses[0] : member.businesses;
    const status: LiveStatus = member.invite_revoked_at ? "revoked" : member.active ? "active" : "paused";
    rows.push({
      businessId: member.business_id,
      businessName: shop?.name || "your business",
      role: member.role || "staff",
      kind: "staff",
      status,
    });
  }
  return rows;
}

export const loadMyAccess = cache(queryMyAccess);

export function readMyAccessFresh() {
  return queryMyAccess();
}

export const readSelectedBusinessId = cache(async function readSelectedBusinessId() {
  const store = await cookies();
  return parseBusinessId(store.get(BUSINESS_COOKIE)?.value);
});

export async function workspaceGate() {
  const { user, offline } = await getAuthState();
  if (!user || offline) return { destination: null as string | null, canSwitch: false };
  const rows = await loadMyAccess();
  const selected = await readSelectedBusinessId();
  return {
    destination: accessDestination(rows, "/dashboard", selected),
    canSwitch: activeWorkspaces(rows).length > 1,
  };
}

export async function blockedDestination() {
  const gate = await workspaceGate();
  return gate.destination;
}

export async function canOperateBusiness(businessId: string) {
  const supabase = await createServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;

  const { data: owned, error: ownedError } = await supabase
    .from("businesses")
    .select("id")
    .eq("id", businessId)
    .eq("owner_id", user.id)
    .maybeSingle();
  if (ownedError) return false;
  if (owned) return true;

  const { data: memberships, error } = await supabase
    .from("staff_members")
    .select("active, invite_revoked_at")
    .eq("business_id", businessId)
    .eq("user_id", user.id);
  if (error) return false;
  return (memberships ?? []).some((row) => row.active && !row.invite_revoked_at);
}

export async function refuseInactiveAccess(businessId: string) {
  const allowed = await canOperateBusiness(businessId);
  if (!allowed) return "Your access to this business is not active";
  const decision = await readAccessDecision(businessId);
  if (!decision) return null;
  if (!decision.canUseShop) return "This shop's paid features are paused. The owner can restore them from Billing. Nothing was deleted.";
  const supabase = await createServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return "You must be signed in";
  const { data: owned } = await supabase.from("businesses").select("id").eq("id", businessId).eq("owner_id", user.id).maybeSingle();
  if (!owned && decision.featurePlan !== "pro") return "Staff access is part of the Pro plan. Ask the owner to upgrade. Shop records stay as they are.";
  return null;
}

export async function accessScreenModel(kind: "paused" | "revoked") {
  const { user } = await getAuthState();
  const rows = user ? await loadMyAccess() : [];
  const selected = user ? await readSelectedBusinessId() : null;
  return {
    userId: user?.id || "",
    paused: pausedMemberships(rows),
    revoked: revokedMemberships(rows),
    destination: accessDestination(rows, kind === "paused" ? "/access/paused" : "/access/ended", selected),
    signedIn: Boolean(user),
  };
}
