"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { joinStaffAction } from "@/features/staff/actions";
import { actionMessage, isNextRedirect, showPending } from "@/lib/action-message";
import AuthCard from "@/features/auth/components/AuthCard";
import PasswordInput from "@/features/auth/components/PasswordInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Suspense } from "react";

type Invite = { name: string; email: string; role: string; shop: string };

function JoinForm() {
  const params = useSearchParams();
  const [errorMessage, setErrorMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [code, setCode] = useState(params.get("code")?.toUpperCase() || "");
  const [invite, setInvite] = useState<Invite | null>(null);
  const [checking, setChecking] = useState(false);
  const [inviteError, setInviteError] = useState("");
  const submitting = useRef(false);

  useEffect(() => {
    if (code.length < 6) {
      setInvite(null);
      setInviteError("");
      setChecking(false);
      return;
    }
    let cancelled = false;
    setChecking(true);
    setInviteError("");
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/staff-preview?code=${encodeURIComponent(code)}`);
        const result = await response.json();
        if (cancelled) return;
        if (result.invite) {
          setInvite(result.invite);
          setInviteError("");
        } else {
          setInvite(null);
          setInviteError(result.limited ? "Too many attempts. Try again shortly." : "This invite is invalid, expired, or already used.");
        }
      } catch {
        if (cancelled) return;
        setInvite(null);
        setInviteError("Could not check this invite. Try again.");
      } finally {
        if (!cancelled) setChecking(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [code]);

  return (
    <AuthCard
      title="Join a shop"
      subtitle="Enter the invite code shared by your shop owner to set up your staff account."
      backHref="/login"
      backLabel="← Back to log in"
    >
      <form
        className="space-y-3"
        onSubmit={(event) => {
          if (submitting.current) {
            event.preventDefault();
            return;
          }
          submitting.current = true;
          showPending(() => {
            setErrorMessage("");
            setPending(true);
          });
        }}
        action={async (formData) => {
          try {
            const result = await joinStaffAction(formData);
            if (result?.ok === false) {
              setErrorMessage(result.message);
              submitting.current = false;
              setPending(false);
            }
          } catch (error: unknown) {
            if (isNextRedirect(error)) return;
            setErrorMessage(actionMessage(error, "Could not join the shop. Try again."));
            submitting.current = false;
            setPending(false);
          }
        }}
      >
        {errorMessage ? <p className="rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-600">{errorMessage}</p> : null}
        <div className="space-y-1.5">
          <Label>Invite code</Label>
          <Input
            name="code"
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8))}
            placeholder="Enter your 8-character invite code"
            autoCapitalize="characters"
            required
          />
          {checking ? <p className="text-xs text-zinc-500">Checking invite…</p> : null}
          {inviteError ? <p className="text-xs font-medium text-red-600">{inviteError}</p> : null}
          {invite ? (
            <div className="flex items-center gap-3 rounded-xl border border-[#635BFF]/30 bg-[#635BFF]/10 px-3 py-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#635BFF] text-sm font-semibold text-white">
                {invite.shop.slice(0, 1).toUpperCase()}
              </span>
              <span className="text-sm font-medium text-zinc-950 dark:text-white">Joining {invite.shop} as {invite.role}</span>
            </div>
          ) : null}
        </div>
        {invite ? (
          <>
            <div className="space-y-1.5">
              <Label>Full name</Label>
              <Input name="name" value={invite.name} readOnly className="bg-zinc-50" />
            </div>
            <div className="space-y-1.5">
              <Label>Email</Label>
              <Input name="email" type="email" value={invite.email} readOnly className="bg-zinc-50" />
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Input value={invite.role} readOnly className="bg-zinc-50" />
            </div>
          </>
        ) : null}
        <div className="space-y-1.5">
          <Label>Create password</Label>
          <PasswordInput name="password" placeholder="At least 8 characters" autoComplete="new-password" required />
        </div>
        <Button type="submit" className="h-11 w-full bg-[#635BFF] text-white hover:bg-[#635BFF]/90" disabled={pending || !invite}>
          {pending ? "Joining shop…" : "Join shop"}
        </Button>
      </form>
      <p className="mt-3 text-center text-[12px] leading-5 text-zinc-400">
        By creating an account, you agree to Brinset's{" "}
        <Link href="/terms" className="font-medium text-[#635BFF]">Terms of Service</Link> and{" "}
        <Link href="/privacy" className="font-medium text-[#635BFF]">Privacy Policy</Link>.
      </p>
      <div className="mt-4 text-center text-sm text-zinc-500">
        Already joined? <Link href="/login" className="font-medium text-[#635BFF]">Log in</Link>
      </div>
    </AuthCard>
  );
}

export default function JoinPage() {
  return (
    <Suspense>
      <JoinForm />
    </Suspense>
  );
}
