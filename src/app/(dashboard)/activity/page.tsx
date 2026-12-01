import { redirect } from "next/navigation";
import { getCurrentBusiness } from "@/features/business/queries";
import { activityCounts, getActivity } from "@/features/activity/queries";
import ActivityView from "@/features/activity/components/ActivityView";

export default async function ActivityPage() {
  const business = await getCurrentBusiness();
  if (!business) redirect("/onboarding");
  const { items } = await getActivity();
  const counts = activityCounts(items);

  return (
    <main className="px-4 py-6 pb-24 md:px-8">
      <div className="mx-auto max-w-3xl">
        <ActivityView items={items} today={counts.today} week={counts.week} />
      </div>
    </main>
  );
}
