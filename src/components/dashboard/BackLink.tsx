import Link from "next/link";
import { ChevronLeft } from "lucide-react";

export default function BackLink({ href, label = "Back" }: { href: string; label?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 text-sm font-medium text-zinc-600 hover:text-zinc-950 dark:text-[#A3A3A3] dark:hover:text-white">
      <ChevronLeft className="h-4 w-4" />
      {label}
    </Link>
  );
}
