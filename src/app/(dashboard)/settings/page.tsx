import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { getCurrentBusiness } from "@/features/business/queries";
import { getCurrentUser } from "@/lib/auth/utils";
import BusinessEditor from "@/features/business/components/BusinessEditor";
import PlanCard from "@/features/business/components/PlanCard";
import AppearancePreference from "@/features/settings/components/AppearancePreference";
import { logoutAction } from "@/features/auth/actions";
import { Button } from "@/components/ui/button";

export default async function SettingsPage() {
  const business = await getCurrentBusiness();
  if (!business) redirect("/onboarding");
  if (business.role !== "owner") redirect("/dashboard");
  const user = await getCurrentUser();

  return (
    <main className="px-4 py-8 md:px-8">
      <div className="mx-auto max-w-xl space-y-6">
        <header>
          <h1 className="text-2xl font-semibold text-zinc-950">Settings</h1>
          <p className="mt-2 text-sm text-zinc-500">Manage your shop, storefront, plan, and account.</p>
        </header>

        <BusinessEditor business={business} />
        <PlanCard plan={business.plan} trialEnds={business.trial_ends_at} />

        <section className="rounded-2xl border border-zinc-200 bg-white p-5">
          <h2 className="text-base font-semibold text-zinc-950">Account</h2>
          <p className="mt-1 text-sm text-zinc-500">Your personal account and password.</p>
          <p className="mt-4 text-sm text-zinc-500">Signed in as</p>
          <p className="mt-1 text-sm font-medium text-zinc-950">{user?.email}</p>
          <div className="mt-4 divide-y divide-zinc-100 border-t border-zinc-100">
            <Link href="/account?from=settings" className="flex items-center justify-between py-3 text-sm font-medium text-zinc-950">
              Account details
              <ChevronRight className="h-4 w-4 text-zinc-400" />
            </Link>
            <Link href="/forgot-password?from=settings" className="flex items-center justify-between py-3 text-sm font-medium text-zinc-950">
              Change password
              <ChevronRight className="h-4 w-4 text-zinc-400" />
            </Link>
          </div>
        </section>

        <AppearancePreference />

        <section className="border-t border-zinc-200 pt-6">
          <form action={logoutAction}>
            <Button type="submit" className="h-11 w-full bg-zinc-100 text-zinc-950 hover:bg-white">Log out</Button>
          </form>
        </section>
      </div>
    </main>
  );
}
