import { getAuthState } from "@/lib/auth/utils";
import { getCurrentBusiness } from "@/features/business/queries";
import { workspaceGate } from "@/features/staff/access";
import { redirect } from "next/navigation";
import AppNav from "@/components/dashboard/AppNav";
import { getAlertCount } from "@/features/notifications/queries";
import SyncSales from "@/features/sales/components/SyncSales";
import SyncCosts from "@/features/expenses/components/SyncCosts";
import SyncPayments from "@/features/debts/components/SyncPayments";
import SyncStock from "@/features/inventory/components/SyncStock";
import AccessWatch from "@/features/staff/components/AccessWatch";
import BillingBanner from "@/features/billing/components/BillingBanner";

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

  let alertCount = 0;
  if (business?.role === "owner") {
    try {
      alertCount = await getAlertCount();
    } catch {
      alertCount = 0;
    }
  }

  return (
    <div className="dashboard-shell min-h-screen bg-zinc-50 text-zinc-950">
      {user ? <AccessWatch userId={user.id} /> : null}
      <SyncSales />
      <SyncCosts />
      <SyncPayments />
      <SyncStock />
      <div className="md:flex">
        <AppNav role={business?.role === "owner" ? "owner" : "staff"} alertCount={alertCount} canSwitch={gate.canSwitch} />
        <div className="dashboard-main min-w-0 flex-1 overflow-x-hidden pb-[calc(100px+env(safe-area-inset-bottom))] md:pb-0">
          {business ? <BillingBanner businessId={business.id} role={business.role === "owner" ? "owner" : "staff"} /> : null}
          {children}
        </div>
      </div>
    </div>
  );
}
