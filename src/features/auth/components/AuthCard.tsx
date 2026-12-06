import { Card, CardContent, CardHeader } from "@/components/ui/card";
import AuthHeader from "@/components/common/AuthHeader";
import AuthShell from "@/features/auth/components/AuthShell";
import AuthBack from "@/features/auth/components/AuthBack";

export default function AuthCard({
  children,
  title,
  subtitle,
  backHref = "/",
  backLabel = "Back",
}: {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <AuthShell>
    <div className="w-full max-w-md px-1 py-2">
      <AuthBack href={backHref} label={backLabel} />
      <div className="mx-auto mt-3 w-full max-w-md">
        <Card className="border-[#E5E7EB] bg-white shadow-sm">
          <CardHeader className="space-y-2 px-5 pt-5">
            <AuthHeader />
            <h2 className="text-center text-xl font-semibold text-zinc-950">{title}</h2>
            {subtitle ? <p className="text-center text-sm leading-6 text-zinc-500">{subtitle}</p> : null}
          </CardHeader>
          <CardContent className="px-5 pb-5">{children}</CardContent>
        </Card>
      </div>
    </div>
    </AuthShell>
  );
}
