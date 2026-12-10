"use client";

import { useRef, useState } from "react";
import { createStaffAction, resendStaffInviteAction } from "@/features/staff/actions";
import { staffRoles } from "@/features/staff/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Invite = {
  id: string;
  name: string;
  email: string;
  role: string;
  invite_code: string;
  invite_expires_at: string | null;
  emailSent: boolean;
  emailError: string;
};

function expiry(value: string | null) {
  if (!value) return "14 days";
  return new Date(value).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });
}

export default function StaffForm({ draft = null }: { draft?: { key: number; name: string; phone: string; email: string; role: string } | null }) {
  const [errorMessage, setErrorMessage] = useState("");
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-4">
      {draft ? (
        <div className="rounded-2xl border border-[#635BFF]/20 bg-[#635BFF]/5 px-4 py-3">
          <p className="text-sm font-semibold text-zinc-950">New invitation</p>
          <p className="mt-1 text-sm leading-5 text-zinc-600">
            {draft.name} no longer has access. This sends a new invitation. It does not restore the old membership.
          </p>
        </div>
      ) : null}
      <form
        id="invite-staff"
        key={draft?.key ?? 0}
        className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-5"
        onSubmit={(event) => {
          if (submitting.current) event.preventDefault();
        }}
        action={async (formData) => {
          if (submitting.current) return;
          submitting.current = true;
          setErrorMessage("");
          setPending(true);
          try {
            const created = await createStaffAction(formData);
            setInvite(created);
          } catch (error: unknown) {
            setErrorMessage(error instanceof Error ? error.message : "Could not add staff.");
          } finally {
            submitting.current = false;
            setPending(false);
          }
        }}
      >
        {errorMessage ? <p className="text-sm text-red-500">{errorMessage}</p> : null}
        <div className="space-y-1.5">
          <Label className="text-zinc-600">Full name</Label>
          <Input name="name" placeholder="Enter full name" required defaultValue={draft?.name || ""} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-zinc-600">Phone</Label>
          <Input name="phone" placeholder="Enter phone number" required defaultValue={draft?.phone || ""} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-zinc-600">Email</Label>
          <Input name="email" type="email" placeholder="you@example.com" required defaultValue={draft?.email || ""} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-zinc-600">Role</Label>
          <select name="role" defaultValue={draft?.role || "Sales"} className="h-11 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-950">
            {staffRoles.map((role) => <option key={role} value={role}>{role}</option>)}
          </select>
        </div>
        <Button type="submit" className="h-11 w-full bg-[#635BFF] text-white hover:bg-[#635BFF]/90" disabled={pending}>
          {pending ? "Sending invitation…" : "Invite staff"}
        </Button>
      </form>

      {invite ? (
        <p className="text-sm text-emerald-600">Invitation sent. It appears under Pending invitations.</p>
      ) : null}
    </div>
  );
}
