"use server";

import { cookies, headers } from "next/headers";
import { randomInt } from "crypto";
import { createServerSupabase } from "@/lib/supabase/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { BUSINESS_COOKIE, businessCookieOptions } from "@/features/business/selection";
import { getCurrentBusiness } from "@/features/business/queries";
import { loadMyAccess, readSelectedBusinessId } from "@/features/staff/access";
import { evaluateInviteAcceptance, inviteAcceptanceMessage } from "@/features/staff/invite";
import { accessDestination } from "@/features/staff/status";
import { staffSchema } from "./schema";
import { sendStaffInviteEmail } from "./email";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

const inviteAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function inviteCode() {
  return Array.from({ length: 8 }, () => inviteAlphabet[randomInt(inviteAlphabet.length)]).join("");
}

export async function createStaffAction(formData: FormData) {
  const parsed = staffSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone"),
    email: formData.get("email"),
    role: formData.get("role"),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message || "Invalid staff");

  const business = await getCurrentBusiness();
  if (!business || business.role !== "owner") throw new Error("Only the owner can add staff");

  const supabase = await createServerSupabase();
  const email = parsed.data.email.toLowerCase();
  const { data: linked } = await supabase
    .from("staff_members")
    .select("id, active, invite_revoked_at, user_id")
    .eq("business_id", business.id)
    .ilike("email", email)
    .not("user_id", "is", null);
  const current = (linked ?? []).find((row) => !row.invite_revoked_at);
  if (current?.active) throw new Error("This person already has access.");
  if (current) throw new Error("This person's access is paused. Resume their access instead of sending a new invitation.");

  const { data: existing } = await supabase
    .from("staff_members")
    .select("id, name, email, role, invite_code, invite_expires_at, invite_revoked_at")
    .eq("business_id", business.id)
    .eq("email", email)
    .is("user_id", null)
    .eq("active", true)
    .is("invite_revoked_at", null)
    .maybeSingle();

  const expired = existing?.invite_expires_at && new Date(existing.invite_expires_at).getTime() <= Date.now();
  if (existing && expired) {
    await supabase.from("staff_members").update({ active: false, invite_revoked_at: new Date().toISOString() }).eq("id", existing.id).eq("business_id", business.id);
  }
  let invite: { id: string; name: string; email: string; role: string; invite_code: string; invite_expires_at: string | null } | null =
    existing && !expired ? existing : null;
  if (!invite) {
    let lastError = "Could not create invite";
    for (let attempt = 0; attempt < 3; attempt += 1) {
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
      lastError = error?.message || lastError;
      if (error?.code === "23505") {
        const { data: reused } = await supabase
          .from("staff_members")
          .select("id, name, email, role, invite_code, invite_expires_at")
          .eq("business_id", business.id)
          .eq("email", email)
          .is("user_id", null)
          .eq("active", true)
          .is("invite_revoked_at", null)
          .maybeSingle();
        if (reused) {
          invite = reused;
          break;
        }
      }
      if (error?.code !== "23505") throw new Error(lastError);
    }
  }
  if (!invite) throw new Error("Could not create invite");

  const delivery = await deliverInvite(invite);
  revalidatePath("/staff");
  return { ...invite, ...delivery };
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

export async function resendStaffInviteAction(formData: FormData) {
  const id = String(formData.get("id") || "");
  const business = await getCurrentBusiness();
  if (!business || business.role !== "owner" || !id) throw new Error("Missing invite");
  const supabase = await createServerSupabase();
  const { data: invite, error } = await supabase
    .from("staff_members")
    .select("id, name, email, role, invite_code, invite_expires_at")
    .eq("id", id)
    .eq("business_id", business.id)
    .is("user_id", null)
    .maybeSingle();
  if (error || !invite) throw new Error("Invite not found");
  if (invite.invite_expires_at && new Date(invite.invite_expires_at).getTime() <= Date.now()) {
    throw new Error("This invite has expired. Create a new one.");
  }
  const delivery = await deliverInvite(invite);
  revalidatePath("/staff");
  return { ...invite, ...delivery };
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

export async function recheckAccessAction() {
  const supabase = await createServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const rows = await loadMyAccess();
  const selected = await readSelectedBusinessId();
  const dest = accessDestination(rows, "/access/paused", selected);
  if (dest === "/dashboard") redirect("/dashboard?restored=1");
  if (dest) redirect(dest);
  if (!rows.some((row) => row.status === "paused")) redirect("/start");
  return { status: "paused" as const };
}

export async function joinStaffAction(formData: FormData) {
  const code = String(formData.get("code") || "").trim().toUpperCase();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const name = String(formData.get("name") || "").trim();
  if (!/^[A-Z0-9]{6,8}$/.test(code)) throw new Error("Enter the invite code");
  if (!email.includes("@")) throw new Error("Enter the invited email");
  if (password.length < 6) throw new Error("Password must be at least 6 characters");

  const supabase = await createServerSupabase();
  const { data: valid, error: previewError } = await supabase.rpc("check_staff_invite", { p_code: code, p_email: email });
  if (previewError) throw new Error(previewError.message);
  if (!valid) throw new Error("Invite code or email is not valid. Use the email the owner invited.");

  const { data: created, error: signUpError } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: name } },
  });
  if (signUpError) throw new Error(signUpError.message);
  if (!created.session) throw new Error("Turn off Confirm email in Supabase Auth, then try again.");
  await supabase.auth.setSession({ access_token: created.session.access_token, refresh_token: created.session.refresh_token });

  let joined: string | null = null;
  const { data: rpcJoined, error } = await supabase.rpc("accept_staff_invite", { p_code: code });
  if (!error && rpcJoined) {
    joined = rpcJoined;
  } else if (error && !/Could not find the function/i.test(error.message) && error.code !== "PGRST202") {
    throw new Error(error.message);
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
      if (rejection || !invite) throw new Error(rejection || "Invite code is not valid.");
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
        throw new Error(error?.message || adminError?.message || "Could not link this login to the shop");
      }
      joined = updated.id;
    } else {
      throw new Error(error?.message || "Could not link this login to the shop");
    }
  }
  if (!joined) throw new Error("Could not link this login to the shop");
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
