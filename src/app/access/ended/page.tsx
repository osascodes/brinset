import { redirect } from "next/navigation";
import AccessHold from "@/features/staff/components/AccessHold";
import { accessScreenModel } from "@/features/staff/access";

export const dynamic = "force-dynamic";

export default async function EndedAccessPage() {
  const model = await accessScreenModel("revoked");
  if (!model.signedIn) redirect("/login");
  if (model.destination) redirect(model.destination === "/dashboard" ? "/dashboard?restored=1" : model.destination);
  const [primary, ...others] = model.revoked;
  if (!primary) redirect("/start");

  return (
    <AccessHold
      mode="revoked"
      userId={model.userId}
      businessName={primary.businessName}
      others={others.map((row) => row.businessName)}
    />
  );
}
