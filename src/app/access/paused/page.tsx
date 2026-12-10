import { redirect } from "next/navigation";
import AccessHold from "@/features/staff/components/AccessHold";
import { accessScreenModel } from "@/features/staff/access";

export const dynamic = "force-dynamic";

export default async function PausedAccessPage() {
  const model = await accessScreenModel("paused");
  if (!model.signedIn) redirect("/login");
  if (model.destination) redirect(model.destination === "/dashboard" ? "/dashboard?restored=1" : model.destination);
  const [primary, ...others] = model.paused;
  if (!primary) redirect("/start");

  return (
    <AccessHold
      mode="paused"
      userId={model.userId}
      businessName={primary.businessName}
      others={others.map((row) => row.businessName)}
    />
  );
}
