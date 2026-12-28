import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentBusiness } from "@/features/business/queries";
import { getStaff } from "@/features/staff/queries";
import StaffBoard from "@/features/staff/components/StaffBoard";
import { allowsFeature } from "@/features/billing/policy";
import { readAccessDecision } from "@/features/billing/gate";

export default async function StaffPage() {
  const business = await getCurrentBusiness();
  if (!business) redirect("/onboarding");
  if (business.role !== "owner") redirect("/dashboard");
  const access = await readAccessDecision(business.id);
  if (access && !allowsFeature(access, "staff")) {
    return (
      <main className="px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto max-w-xl rounded-2xl border border-zinc-200 bg-white p-6">
          <h1 className="text-2xl font-semibold text-zinc-950">Staff is on Pro</h1>
          <p className="mt-2 text-sm leading-6 text-zinc-600">{access.restricted ? access.reason : "Staff accounts are part of Pro. Existing staff records stay in the shop."}</p>
          <Link href="/billing" className="mt-5 inline-flex h-11 items-center rounded-lg bg-[#635BFF] px-4 text-sm font-semibold text-white">Review billing</Link>
        </div>
      </main>
    );
  }
  const staff = await getStaff();
  const emailConfigured = Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);

  return (
    <main className="px-4 py-6 md:px-8 md:py-8">
      <div className="mx-auto max-w-5xl">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">Staff</h1>
        <p className="mt-2 max-w-xl text-sm leading-6 text-zinc-500">
          Invite people into this business. Pause suspends access for now. Revoke ends it. Sales and activity stay either way.
        </p>
        <div className="mt-6">
          <StaffBoard members={staff} emailConfigured={emailConfigured} />
        </div>
      </div>
    </main>
  );
}
