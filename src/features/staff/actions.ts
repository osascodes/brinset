"use server";

import { cookies, headers } from "next/headers";
import { randomInt } from "crypto";
import { createServerSupabase } from "@/lib/supabase/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { BUSINESS_COOKIE, businessCookieOptions, parseBusinessId } from "@/features/business/selection";
import { getCurrentBusiness } from "@/features/business/queries";
import { proFeatureBlock } from "@/features/billing/gate";
import { readMyAccessFresh } from "@/features/staff/access";
import { evaluateInviteAcceptance, inviteAcceptanceMessage } from "@/features/staff/invite";
import { planStaffInvite, type StaffInviteRow } from "@/features/staff/invite-plan";
import { accessDestination } from "@/features/staff/status";
import { staffSchema } from "./schema";
import { sendStaffInviteEmail } from "./email";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

const inviteAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function inviteCode() {
  return Array.from({ length: 8 }, () => inviteAlphabet[randomInt(inviteAlphabet.length)]).join("");
}

type InviteRecord = {
  id: string;
  name: string;
  email: string;
  role: string;
  invite_code: string;
  invite_expires_at: string | null;
};

export type StaffInviteResult =
  | ({ ok: true; emailSent: boolean; emailError: string } & InviteRecord)
  | { ok: false; message: string };

type StaffRosterRow = StaffInviteRow & {
  name?: string | null;
  role?: string | null;
  invite_code?: string | null;
};

const inviteSelect = "id, name, email, role, invite_code, invite_expires_at, user_id, active, invite_revoked_at";

async function staffRows(businessId: string) {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("staff_members")
    .select(inviteSelect)
    .eq("business_id", businessId);
  return { rows: (data ?? []) as StaffRosterRow[], error };
}

function asInvite(row: StaffRosterRow): InviteRecord | null {
  if (!row.name || !row.email || !row.role || !row.invite_code) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    invite_code: row.invite_code,
    invite_expires_at: row.invite_expires_at ?? null,
  };
}

export async function createStaffAction(formData: FormData): Promise<StaffInviteResult> {
  const parsed = staffSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone"),
    email: formData.get("email"),
    role: formData.get("role"),
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message || "Check the staff details and try again." };

  const business = await getCurrentBusiness();
  if (!business || business.role !== "owner") return { ok: false, message: "Only the owner can add staff." };
  const planBlocked = await proFeatureBlock(business.id, "staff");
  if (planBlocked) return { ok: false, message: planBlocked };

  const supabase = await createServerSupabase();
  const email = parsed.data.email.trim().toLowerCase();
  const loaded = await staffRows(business.id);
  if (loaded.error) return { ok: false, message: "Could not check existing staff. Try again." };

  const plan = planStaffInvite(loaded.rows, email);
  if (plan.action === "reject") return { ok: false, message: plan.message };

  let invite: InviteRecord | null = null;
  if (plan.action === "reuse") {
    const reused = loaded.rows.find((row) => row.id === plan.id);
    invite = reused ? asInvite(reused) : null;
    if (!invite) return { ok: false, message: "Could not create the invitation. Try again." };
  } else {
    if (plan.retireId) {
      const { error: retireError } = await supabase
        .from("staff_members")
        .update({ active: false, invite_revoked_at: new Date().toISOString() })
        .eq("id", plan.retireId)
        .eq("business_id", business.id)
        .is("user_id", null)
        .eq("active", true)
        .is("invite_revoked_at", null);
      if (retireError) return { ok: false, message: "Could not replace the expired invitation. Try again." };
    }

    for (let attempt = 0; attempt < 3 && !invite; attempt += 1) {
      const code = inviteCode();
      const { data, error } = await supabase
        .from("staff_members")
        .insert({
          business_id: business.id,
          name: parsed.data.name,
          phone: parsed.data.phone,
          email,
          role: parsed.data.role,
          invite_code: code,
        })
        .select("id, name, email, role, invite_code, invite_expires_at")
        .single();
      if (!error && data) {
        invite = data;
        break;
      }
      if (error?.code !== "23505") return { ok: false, message: "Could not create the invitation. Try again." };
      const again = await staffRows(business.id);
      if (again.error) return { ok: false, message: "Could not create the invitation. Try again." };
      const next = planStaffInvite(again.rows, email);
      if (next.action === "reject") return { ok: false, message: next.message };
      if (next.action === "reuse") {
        const reused = again.rows.find((row) => row.id === next.id);
        invite = reused ? asInvite(reused) : null;
      }
    }
  }

  if (!invite) return { ok: false, message: "Could not create the invitation. Try again." };

  let delivery = { emailSent: false, emailError: "" };
  try {
    delivery = await deliverInvite(invite);
  } catch {
    delivery = { emailSent: false, emailError: "Could not send the invitation email." };
  }
  revalidatePath("/staff");
  return { ok: true, ...invite, ...delivery };
}

async function deliverInvite(invite: { id: string; name: string; email: string; role: string; invite_code: string; invite_expires_at: string | null }) {
  const business = await getCurrentBusiness();
  const supabase = await createServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  const headerList = await headers();
  const origin = process.env.NEXT_PUBLIC_APP_URL || headerList.get("origin") || "http://localhost:3000";
  const result = await sendStaffInviteEmail({
    to: invite.email,
    staffName: invite.name,
    ownerName: String(user?.user_metadata?.full_name || user?.email || "The shop owner"),
    shopName: business?.name || "your shop",
    role: invite.role,
    code: invite.invite_code,
    expiresAt: invite.invite_expires_at,
    joinUrl: `${origin}/join?code=${invite.invite_code}`,
  });
  if (result.sent) {
    await supabase.from("staff_members").update({ invite_email_sent_at: new Date().toISOString() }).eq("id", invite.id);
  }
  return { emailSent: result.sent, emailError: result.error || "" };
}

export async function resendStaffInviteAction(formData: FormData): Promise<{ ok: true; emailSent: boolean; emailError: string } | { ok: false; message: string }> {
  const id = String(formData.get("id") || "");
  const business = await getCurrentBusiness();
  if (!business || business.role !== "owner" || !id) return { ok: false, message: "Missing invite." };
  const supabase = await createServerSupabase();
  const { data: invite, error } = await supabase
    .from("staff_members")
    .select("id, name, email, role, invite_code, invite_expires_at")
    .eq("id", id)
    .eq("business_id", business.id)
    .is("user_id", null)
    .eq("active", true)
    .is("invite_revoked_at", null)
    .maybeSingle();
  if (error || !invite) return { ok: false, message: "Invite not found." };
  if (invite.invite_expires_at && new Date(invite.invite_expires_at).getTime() <= Date.now()) {
    return { ok: false, message: "This invite has expired. Create a new one." };
  }
  try {
    const delivery = await deliverInvite(invite);
    revalidatePath("/staff");
    return { ok: true, ...delivery };
  } catch {
    return { ok: false, message: "Could not send the invitation email." };
  }
}

const accessMessages = {
  paused: "Staff access paused.",
  restored: "Staff access restored.",
  revoked: "Staff access revoked.",
} as const;

export async function changeStaffAccessAction(memberId: string, action: "pause" | "resume" | "revoke") {
  const id = String(memberId || "");
  const business = await getCurrentBusiness();
  if (!business || business.role !== "owner" || !id) return { ok: false as const, message: "Only the owner can change staff access." };
  const planBlocked = await proFeatureBlock(business.id, "staff");
  if (planBlocked) return { ok: false as const, message: planBlocked };

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("set_staff_access", { p_member_id: id, p_action: action });
  if (!error && data) {
    revalidatePath("/staff");
    revalidatePath("/activity");
    const key = String(data) as keyof typeof accessMessages;
    return { ok: true as const, message: accessMessages[key] || "Staff access updated." };
  }

  const missing = error?.code === "PGRST202" || /set_staff_access/i.test(error?.message || "");
  if (!missing) return { ok: false as const, message: error?.message || "Could not update staff access." };

  const { data: member, error: readError } = await supabase
    .from("staff_members")
    .select("id, name, user_id, active, invite_revoked_at, role")
    .eq("id", id)
    .eq("business_id", business.id)
    .maybeSingle();
  if (readError || !member) return { ok: false as const, message: "Staff member not found." };

  let event: keyof typeof accessMessages;
  let patch: { active: boolean; invite_revoked_at?: string | null };
  if (action === "pause") {
    if (!member.user_id || member.invite_revoked_at || !member.active) return { ok: false as const, message: "This staff member cannot be paused." };
    patch = { active: false };
    event = "paused";
  } else if (action === "resume") {
    if (!member.user_id || member.invite_revoked_at || member.active) return { ok: false as const, message: "Revoked access cannot be restored. Send a new invitation." };
    patch = { active: true };
    event = "restored";
  } else {
    if (member.invite_revoked_at) return { ok: false as const, message: "Access is already revoked." };
    patch = { active: false, invite_revoked_at: new Date().toISOString() };
    event = "revoked";
  }

  const { error: updateError } = await supabase.from("staff_members").update(patch).eq("id", id).eq("business_id", business.id);
  if (updateError) return { ok: false as const, message: updateError.message };

  const { data: { user } } = await supabase.auth.getUser();
  const { error: eventError } = await supabase.from("staff_access_events").insert({
    business_id: business.id,
    staff_member_id: id,
    staff_name: member.name,
    action: event,
    actor_id: user?.id,
  });
  if (eventError) {
    await supabase.from("staff_members").update({
      active: member.active,
      invite_revoked_at: member.invite_revoked_at,
    }).eq("id", id).eq("business_id", business.id);
    const ready = /staff_access_events/i.test(eventError.message);
    return { ok: false as const, message: ready ? "Apply the staff access migration, then try again." : eventError.message };
  }

  revalidatePath("/staff");
  revalidatePath("/activity");
  return { ok: true as const, message: accessMessages[event] };
}

async function readRecheck() {
  const supabase = await createServerSupabase();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw error;
  if (!user) return { ok: true as const, destination: "/login" };
  const rows = await readMyAccessFresh();
  const store = await cookies();
  const selected = parseBusinessId(store.get(BUSINESS_COOKIE)?.value);
  const dest = accessDestination(rows, "/access/paused", selected);
  if (dest === "/dashboard") return { ok: true as const, destination: "/dashboard?restored=1" };
  if (dest) return { ok: true as const, destination: dest };
  if (!rows.some((row) => row.status === "paused")) return { ok: true as const, destination: "/start" };
  return { ok: true as const, status: "paused" as const };
}

export async function recheckAccessAction() {
  try {
    return await readRecheck();
  } catch {
    try {
      return await readRecheck();
    } catch {
      return { ok: false as const, message: "Could not check access. Try again." };
    }
  }
}

export async function joinStaffAction(formData: FormData): Promise<{ ok: false; message: string }> {
  const code = String(formData.get("code") || "").trim().toUpperCase();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const name = String(formData.get("name") || "").trim();
  const denied = (message: string) => ({ ok: false as const, message });
  if (!/^[A-Z0-9]{6,8}$/.test(code)) return denied("Enter the invite code");
  if (!email.includes("@")) return denied("Enter the invited email");
  if (password.length < 6) return denied("Password must be at least 6 characters");

  const supabase = await createServerSupabase();
  const { data: valid, error: previewError } = await supabase.rpc("check_staff_invite", { p_code: code, p_email: email });
  if (previewError) return denied(previewError.message || "Could not check this invite.");
  if (!valid) return denied("Invite code or email is not valid. Use the email the owner invited.");

  const { data: created, error: signUpError } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: name } },
  });
  if (signUpError) return denied(signUpError.message || "Could not create the account.");
  if (!created.session) return denied("Turn off Confirm email in Supabase Auth, then try again.");
  await supabase.auth.setSession({ access_token: created.session.access_token, refresh_token: created.session.refresh_token });

  let joined: string | null = null;
  const { data: rpcJoined, error } = await supabase.rpc("accept_staff_invite", { p_code: code });
  if (!error && rpcJoined) {
    joined = rpcJoined;
  } else if (error && !/Could not find the function/i.test(error.message) && error.code !== "PGRST202") {
    return denied(error.message || "Could not join the shop.");
  } else {
    const admin = createAdminSupabase();
    const userId = created.user?.id;
    const { data: { user: sessionUser } } = await supabase.auth.getUser();
    const authUser = sessionUser ?? created.user;
    const authEmail = authUser?.email;
    const emailConfirmedAt = authUser?.email_confirmed_at;
    if (admin && userId) {
      const { data: invite } = await admin
        .from("staff_members")
        .select("id, business_id, email, user_id, active, invite_revoked_at, invite_expires_at")
        .eq("invite_code", code)
        .maybeSingle();
      const { data: already } = invite
        ? await admin
          .from("staff_members")
          .select("id")
          .eq("business_id", invite.business_id)
          .eq("user_id", userId)
          .is("invite_revoked_at", null)
          .neq("id", invite.id)
          .limit(1)
        : { data: [] };
      const decision = evaluateInviteAcceptance({
        authenticatedEmail: authEmail,
        emailConfirmedAt,
        invite: invite
          ? {
              email: invite.email,
              userId: invite.user_id,
              active: invite.active,
              revokedAt: invite.invite_revoked_at,
              expiresAt: invite.invite_expires_at,
            }
          : null,
        alreadyMember: Boolean(already && already.length),
      });
      const rejection = inviteAcceptanceMessage(decision);
      if (rejection || !invite) return denied(rejection || "Invite code is not valid.");
      const { data: updated, error: adminError } = await admin
        .from("staff_members")
        .update({ user_id: userId, active: true })
        .eq("id", invite.id)
        .is("user_id", null)
        .eq("active", true)
        .is("invite_revoked_at", null)
        .select("id")
        .maybeSingle();
      if (adminError || !updated) {
        return denied(error?.message || adminError?.message || "Could not link this login to the shop");
      }
      joined = updated.id;
    } else {
      return denied(error?.message || "Could not link this login to the shop");
    }
  }
  if (!joined) return denied("Could not link this login to the shop");
  revalidatePath("/", "layout");
  const { data: linked } = await supabase
    .from("staff_members")
    .select("business_id, role, businesses(name)")
    .eq("id", joined)
    .maybeSingle();
  if (linked?.business_id) {
    const store = await cookies();
    store.set(BUSINESS_COOKIE, linked.business_id, businessCookieOptions());
  }
  const shop = Array.isArray(linked?.businesses) ? linked.businesses[0] : linked?.businesses;
  redirect(`/dashboard?joined=${encodeURIComponent(shop?.name || "the shop")}&role=${encodeURIComponent(linked?.role || "Sales")}`);
}
