"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { changeStaffAccessAction, resendStaffInviteAction } from "@/features/staff/actions";
import { staffActions, staffMembershipStatus, type RosterStatus } from "@/features/staff/status";
import { toast } from "@/components/Toast";
import { showPending } from "@/lib/action-message";
import AccessDialog from "./AccessDialog";

export type StaffMember = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  role: string;
  active: boolean;
  invite_code: string | null;
  user_id: string | null;
  invite_expires_at: string | null;
  invite_revoked_at: string | null;
};

const pill: Record<RosterStatus, string> = {
  active: "bg-emerald-50 text-emerald-800 dark:bg-[#10241a] dark:text-[#6ee7b7]",
  paused: "bg-amber-50 text-amber-900 dark:bg-[#2a1d08] dark:text-[#f5c16c]",
  revoked: "bg-rose-50 text-rose-800 dark:bg-[#2a1216] dark:text-[#fda4af]",
  pending: "bg-[#635BFF]/10 text-[#635BFF]",
  expired: "bg-zinc-100 text-zinc-600",
};

const dot: Record<RosterStatus, string> = {
  active: "bg-emerald-500",
  paused: "bg-amber-500",
  revoked: "bg-rose-500",
  pending: "bg-[#635BFF]",
  expired: "bg-zinc-400",
};

const label: Record<RosterStatus, string> = {
  active: "Active",
  paused: "Paused",
  revoked: "Revoked",
  pending: "Pending",
  expired: "Expired",
};

function expiry(value: string | null) {
  if (!value) return "in 14 days";
  return new Date(value).toLocaleDateString("en-NG", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
}

const quietButton = "inline-flex h-11 w-full items-center justify-center rounded-xl border border-zinc-300 bg-white px-3.5 text-sm font-semibold text-zinc-800 disabled:opacity-50 sm:h-10 sm:w-auto";
const primaryButton = "inline-flex h-11 w-full items-center justify-center rounded-xl bg-[#635BFF] px-3.5 text-sm font-semibold text-white hover:bg-[#5146ff] disabled:opacity-50 sm:h-10 sm:w-auto";
const dangerButton = "inline-flex h-11 w-full items-center justify-center rounded-xl border border-rose-200 px-3.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 sm:h-10 sm:w-auto dark:border-rose-900/60 dark:text-rose-300 dark:hover:bg-rose-950/40";

export default function StaffCards({
  members,
  emailConfigured,
  onInviteAgain,
}: {
  members: StaffMember[];
  emailConfigured: boolean;
  onInviteAgain: (member: StaffMember) => void;
}) {
  const router = useRouter();
  const [copied, setCopied] = useState("");
  const [message, setMessage] = useState("");
  const [pendingId, setPendingId] = useState("");
  const [confirm, setConfirm] = useState<{ member: StaffMember; action: "pause" | "resume" | "revoke" } | null>(null);
  const lock = useRef(false);

  const invites = members.filter((member) => !member.user_id);
  const team = members.filter((member) => member.user_id);
  const [tab, setTab] = useState<"team" | "invitations">("team");
  const pendingInvites = invites.filter((member) => staffMembershipStatus(member) === "pending").length;

  async function commit(member: StaffMember, action: "pause" | "resume" | "revoke") {
    if (lock.current) return;
    lock.current = true;
    showPending(() => setPendingId(member.id));
    try {
      const result = await changeStaffAccessAction(member.id, action);
      if (!result.ok) {
        toast(result.message, "error");
        return;
      }
      setConfirm(null);
      toast(result.message);
      router.refresh();
    } catch {
      toast("Could not update staff access. Try again.", "error");
    } finally {
      lock.current = false;
      setPendingId("");
    }
  }

  async function resend(id: string) {
    if (lock.current) return;
    lock.current = true;
    showPending(() => {
      setPendingId(id);
      setMessage("");
    });
    try {
      const formData = new FormData();
      formData.set("id", id);
      const result = await resendStaffInviteAction(formData);
      if (!result.ok) {
        toast(result.message, "error");
        setMessage(result.message);
        return;
      }
      const text = result.emailSent ? "Invitation email sent." : "Invitation saved. The email was not sent.";
      toast(text, result.emailSent ? "ok" : "error");
      setMessage(text);
    } catch {
      toast("Could not send the invitation email.", "error");
      setMessage("Could not send the invitation email.");
    } finally {
      lock.current = false;
      setPendingId("");
    }
  }

  async function copyCode(code: string, id: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(id);
      window.setTimeout(() => setCopied((current) => current === id ? "" : current), 2000);
    } catch {
      setMessage("Could not copy the invite code.");
      toast("Could not copy the invite code.", "error");
    }
  }

  function renderMember(member: StaffMember) {
    const status = staffMembershipStatus(member);
    const actions = staffActions(status, Boolean(member.user_id));
    const initial = member.name.slice(0, 1).toUpperCase();
    const busy = pendingId === member.id;
    return (
      <article key={member.id} className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#635BFF]/10 text-sm font-semibold text-[#635BFF]">{initial}</span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate text-[15px] font-semibold tracking-tight text-zinc-950">{member.name}</h3>
                <p className="mt-0.5 truncate text-sm text-zinc-500">{member.email || "No email"}</p>
              </div>
              <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${pill[status]}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${dot[status]}`} aria-hidden="true" />
                {label[status]}
              </span>
            </div>
            <p className="mt-2 text-sm text-zinc-600">{member.role}</p>
          </div>
        </div>

        {status === "pending" || status === "expired" ? (
          <div className="mt-4 rounded-xl bg-zinc-50 px-3.5 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Invite code</p>
            <p className="mt-1.5 font-mono text-[15px] font-semibold tracking-[0.18em] text-zinc-950">{member.invite_code}</p>
            <p className="mt-1 text-xs text-zinc-500">{status === "expired" ? "This invitation has expired." : `Expires ${expiry(member.invite_expires_at)}`}</p>
          </div>
        ) : null}
        {status === "paused" ? (
          <p className="mt-4 border-l-2 border-amber-400 pl-3 text-sm leading-5 text-zinc-600">Access is suspended. Their role and sales history stay as they are.</p>
        ) : null}
        {status === "revoked" && member.user_id ? (
          <p className="mt-4 border-l-2 border-rose-300 pl-3 text-sm leading-5 text-zinc-600">Access has ended. Invite them again if they should rejoin. Past records stay.</p>
        ) : null}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {status === "pending" ? (
            <>
              <button type="button" className={quietButton} onClick={() => void copyCode(member.invite_code || "", member.id)}>
                {copied === member.id ? "Copied" : "Copy code"}
              </button>
              {emailConfigured ? (
                <button type="button" className={quietButton} disabled={Boolean(pendingId)} onClick={() => void resend(member.id)}>
                  {busy ? "Sending email…" : "Resend email"}
                </button>
              ) : null}
            </>
          ) : null}
          {actions.resume ? <button type="button" className={primaryButton} disabled={Boolean(pendingId)} onClick={() => setConfirm({ member, action: "resume" })}>Resume access</button> : null}
          {actions.pause ? <button type="button" className={quietButton} disabled={Boolean(pendingId)} onClick={() => setConfirm({ member, action: "pause" })}>Pause access</button> : null}
          {actions.revoke ? <button type="button" className={dangerButton} disabled={Boolean(pendingId)} onClick={() => setConfirm({ member, action: "revoke" })}>Revoke access</button> : null}
          {actions.inviteAgain ? <button type="button" className={quietButton} onClick={() => onInviteAgain(member)}>Invite again</button> : null}
        </div>
      </article>
    );
  }

  const selected = "bg-white text-zinc-950 shadow-sm";
  const idle = "text-zinc-500";
  const shown = tab === "team" ? team : invites;

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Staff" className="grid grid-cols-2 gap-1 rounded-2xl bg-zinc-100 p-1">
        <button type="button" role="tab" aria-selected={tab === "team"} className={`h-11 rounded-xl text-sm font-semibold ${tab === "team" ? selected : idle}`} onClick={() => setTab("team")}>
          Team <span className="tabular-nums">{team.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === "invitations"} className={`h-11 rounded-xl text-sm font-semibold ${tab === "invitations" ? selected : idle}`} onClick={() => setTab("invitations")}>
          Invitations <span className="tabular-nums">{pendingInvites}</span>
        </button>
      </div>
      {shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-white px-5 py-10 text-center">
          <p className="font-semibold text-zinc-950">{tab === "team" ? "No team members yet" : "No pending invitations"}</p>
          <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-zinc-500">
            {tab === "team"
              ? "People appear here after they join with an invitation."
              : "Invite someone with their email. Pending invitations stay on this tab."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">{shown.map(renderMember)}</div>
      )}
      {tab === "invitations" && !emailConfigured && invites.length ? <p className="text-xs leading-5 text-zinc-500">Email delivery is not configured. Share the invite code directly.</p> : null}
      {message ? <p className="text-sm text-zinc-600">{message}</p> : null}
      {confirm ? (
        <AccessDialog
          kind={confirm.action}
          name={confirm.member.name}
          pending={pendingId === confirm.member.id}
          onCancel={() => { if (!pendingId) setConfirm(null); }}
          onConfirm={() => void commit(confirm.member, confirm.action)}
        />
      ) : null}
    </div>
  );
}
