"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { forgotPasswordSchema } from "@/features/auth/schema";
import { forgotPasswordAction } from "@/features/auth/actions";
import { actionMessage, showPending } from "@/lib/action-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import AuthCard from "@/features/auth/components/AuthCard";

type FormData = z.infer<typeof forgotPasswordSchema>;

export default function ForgotPasswordPage() {
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [back, setBack] = useState({ href: "/login", label: "Back to sign in" });
  const submitting = useRef(false);

  useEffect(() => {
    const from = new URLSearchParams(window.location.search).get("from");
    if (from === "settings") setBack({ href: "/settings", label: "Back to settings" });
    else if (from === "dashboard") setBack({ href: "/dashboard", label: "Back to dashboard" });
  }, []);

  const form = useForm<FormData>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  const onSubmit = (data: FormData) => {
    showPending(() => {
      setErrorMessage("");
      setSuccessMessage("");
      setPending(true);
    });

    void (async () => {
      try {
        const formData = new FormData();
        formData.append("email", data.email);
        const result = await forgotPasswordAction(formData);
        if (!result.success) {
          setErrorMessage(result.message);
          return;
        }
        setSuccessMessage(result.message);
      } catch (error: unknown) {
        setErrorMessage(actionMessage(error, "Could not send the reset email."));
      } finally {
        submitting.current = false;
        setPending(false);
      }
    })();
  };

  return (
    <AuthCard title="Reset your password">
      <form
        onSubmit={(event) => {
          if (submitting.current) {
            event.preventDefault();
            return;
          }
          submitting.current = true;
          void form.handleSubmit(onSubmit, () => {
            submitting.current = false;
          })(event);
        }}
        className="space-y-6"
      >
        {errorMessage ? (
          <div className="rounded-md border border-red-500 bg-red-500/10 p-3 text-sm text-red-400">
            {errorMessage}
          </div>
        ) : null}
        {successMessage ? (
          <div className="rounded-md border border-green-500 bg-green-500/10 p-3 text-sm text-green-400">
            {successMessage}
          </div>
        ) : null}

        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            {...form.register("email")}
            type="email"
            placeholder="you@example.com"
          />
          {form.formState.errors.email ? (
            <p className="text-sm text-red-500">{form.formState.errors.email.message}</p>
          ) : null}
        </div>

        <Button type="submit" className="h-11 w-full bg-[#635BFF] text-white hover:bg-[#635BFF]/90" disabled={pending}>
          {pending ? "Sending reset link…" : "Send reset link"}
        </Button>
      </form>

      <div className="mt-6 text-center text-sm text-muted-foreground">
        <Link href={back.href} className="font-medium text-[#635BFF] hover:underline">
          {back.label}
        </Link>
      </div>
    </AuthCard>
  );
}
