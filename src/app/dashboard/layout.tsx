import { getAuthState } from "@/lib/auth/utils";
import { getCurrentBusiness } from "@/features/business/queries";
import { workspaceGate } from "@/features/staff/access";
import { redirect } from "next/navigation";
import AppNav from "@/components/dashboard/AppNav";
import AccessWatch from "@/features/staff/components/AccessWatch";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, offline } = await getAuthState();
  if (!user && !offline) redirect("/login");
  const gate = user && !offline ? await workspaceGate() : { destination: null, canSwitch: false };
  if (gate.destination) redirect(gate.destination);

  let business = null;
  try {
    business = await getCurrentBusiness();
  } catch {
    business = null;
  }

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-950">
      {user ? <AccessWatch userId={user.id} /> : null}
      <div className="md:flex">
        <AppNav role={business?.role === "owner" ? "owner" : "staff"} canSwitch={gate.canSwitch} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
