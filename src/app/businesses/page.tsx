import Link from "next/link";
import { redirect } from "next/navigation";
import { selectBusinessAction } from "@/features/business/actions";
import { loadMyAccess, readSelectedBusinessId } from "@/features/staff/access";
import { accessDestination, activeWorkspaces, unavailableWorkspaces } from "@/features/staff/status";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function roleLabel(kind: string, role: string) {
  if (kind === "owner" || role === "owner") return "Owner";
  return role ? role.charAt(0).toUpperCase() + role.slice(1) : "Staff";
}

export default async function BusinessesPage() {
  const supabase = await createServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const rows = await loadMyAccess();
  const selected = await readSelectedBusinessId();
  const dest = accessDestination(rows, "/businesses", selected);
  if (dest) redirect(dest);

  const choices = activeWorkspaces(rows);
  const closed = unavailableWorkspaces(rows);
  const owns = rows.some((row) => row.kind === "owner" && row.status === "active");

  return (
    <main className="flex min-h-screen items-center justify-center bg-white px-4 py-8 text-zinc-950 dark:bg-[#000000] dark:text-white">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-5 flex justify-center">
          <img src="/brinset-logo.png" alt="Brinset" className="h-11 w-auto object-contain" />
        </Link>
        <h1 className="text-center text-2xl font-semibold">Choose a business</h1>
        <p className="mt-2 text-center text-sm leading-6 text-zinc-500">You have more than one workspace. Open the one you want to work in. The others stay as they are.</p>
        <div className="mt-6 space-y-3">
          {choices.map((choice) => {
            const current = choice.businessId === selected;
            return (
              <form key={`${choice.kind}-${choice.businessId}`} action={selectBusinessAction}>
                <input type="hidden" name="businessId" value={choice.businessId} />
                <button type="submit" className="flex w-full items-center gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-4 text-left hover:border-[#635BFF] hover:bg-[#635BFF]/5 dark:border-[#222222] dark:bg-[#0D0D0D]">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#635BFF]/10 text-sm font-semibold text-[#635BFF]">
                    {choice.businessName.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{choice.businessName}</span>
                    <span className="mt-0.5 block text-sm text-zinc-500">{roleLabel(choice.kind, choice.role)}</span>
                  </span>
                  {current ? <span className="shrink-0 rounded-full bg-[#635BFF]/10 px-2.5 py-1 text-[11px] font-semibold text-[#635BFF]">Current</span> : null}
                </button>
              </form>
            );
          })}
        </div>
        {closed.length ? (
          <div className="mt-6">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Not open</h2>
            <ul className="mt-2 space-y-2">
              {closed.map((row) => (
                <li key={`${row.status}-${row.businessId}`} className="rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3 dark:border-[#222222] dark:bg-[#0D0D0D]">
                  <p className="truncate font-medium text-zinc-700">{row.businessName}</p>
                  <p className="mt-0.5 text-sm text-zinc-500">{row.status === "paused" ? "Access is paused. Your other businesses are unchanged." : "Access has ended. A new invitation is required."}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {owns ? null : (
          <Link href="/onboarding" className="mt-6 flex h-11 items-center justify-center text-sm font-medium text-[#635BFF]">
            Set up your own shop
          </Link>
        )}
      </div>
    </main>
  );
}
