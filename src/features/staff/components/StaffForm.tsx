"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createStaffAction } from "@/features/staff/actions";
import { staffRoles } from "@/features/staff/schema";
import { actionMessage, showPending } from "@/lib/action-message";
import { toast } from "@/components/Toast";
import { CheckCircle2 } from "lucide-react";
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

export default function StaffForm({
  draft = null,
  onInvited,
}: {
  draft?: { key: number; name: string; phone: string; email: string; role: string } | null;
  onInvited?: () => void;
}) {
  const router = useRouter();
  const [errorMessage, setErrorMessage] = useState("");
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const [invite, setInvite] = useState<Invite | null>(null);
  const role = draft && (staffRoles as readonly string[]).includes(draft.role) ? draft.role : "Sales";
  const draftKey = draft?.key ?? 0;
  const [seenKey, setSeenKey] = useState(draftKey);
  if (seenKey !== draftKey) {
    setSeenKey(draftKey);
    setErrorMessage("");
    setPending(false);
    if (draft) setInvite(null);
  }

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
          if (submitting.current) {
            event.preventDefault();
            return;
          }
          submitting.current = true;
          showPending(() => {
            setErrorMessage("");
            setInvite(null);
            setPending(true);
          });
        }}
        action={async (formData) => {
          try {
            const created = await createStaffAction(formData);
            if (!created.ok) {
              setErrorMessage(created.message);
              toast(created.message, "error");
              return;
            }
            setInvite(created);
            onInvited?.();
            router.refresh();
          } catch (error: unknown) {
            const message = actionMessage(error, "Could not send the invitation. Try again.");
            setErrorMessage(message);
            toast(message, "error");
          } finally {
            submitting.current = false;
            setPending(false);
          }
        }}
      >
        {errorMessage ? <p className="text-sm text-red-600" role="alert">{errorMessage}</p> : null}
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
          <select name="role" defaultValue={role} className="h-11 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-950">
            {staffRoles.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
        <Button type="submit" className="h-11 w-full bg-[#635BFF] text-white hover:bg-[#635BFF]/90" disabled={pending} aria-busy={pending}>
          {pending ? "Sending invitation…" : "Invite staff"}
        </Button>
      </form>

      {invite ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center px-4 pb-24 pt-6 sm:p-6" role="presentation">
          <button type="button" className="absolute inset-0 bg-zinc-950/50" aria-label="Close invitation confirmation" onClick={() => setInvite(null)} />
          <div role="dialog" aria-modal="true" aria-labelledby="invite-sent-title" className="relative w-full max-w-[400px] rounded-3xl border border-zinc-200 bg-white p-5 shadow-xl sm:p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <h2 id="invite-sent-title" className="mt-4 text-lg font-semibold text-zinc-950">Invitation sent</h2>
            <p className="mt-1 text-sm leading-6 text-zinc-600">
              {invite.emailSent
                ? `${invite.name} can join from the email sent to ${invite.email}.`
                : "The invitation is ready. The email was not sent, so share the code directly."}
            </p>
            <div className="mt-4 rounded-2xl bg-[#F4F4F9] px-4 py-3 text-sm">
              <p className="font-semibold text-zinc-950">{invite.name}</p>
              <p className="mt-0.5 text-zinc-600">{invite.email}</p>
              <p className="mt-2 text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500">Role</p>
              <p className="mt-0.5 font-medium text-zinc-950">{invite.role}</p>
              {!invite.emailSent ? <p className="mt-2 font-mono tracking-[0.14em] text-zinc-950">{invite.invite_code}</p> : null}
            </div>
            <Button type="button" className="mt-5 h-12 w-full bg-[#635BFF] text-white hover:bg-[#5146ff]" onClick={() => setInvite(null)}>Done</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
