"use client";

import { useState } from "react";
import StaffCards, { type StaffMember } from "./StaffCards";
import StaffForm from "./StaffForm";

export default function StaffBoard({ members, emailConfigured }: { members: StaffMember[]; emailConfigured: boolean }) {
  const [draft, setDraft] = useState<{ key: number; name: string; phone: string; email: string; role: string } | null>(null);

  return (
    <div className="grid gap-8 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start">
      <StaffForm draft={draft} onInvited={() => setDraft(null)} />
      <div>
        {members.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300 bg-white px-5 py-10 text-center">
            <p className="font-semibold text-zinc-950">No staff yet</p>
            <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-zinc-500">Invite someone with their email. They join from the code, then you can pause or revoke access later.</p>
          </div>
        ) : (
          <StaffCards
            members={members}
            emailConfigured={emailConfigured}
            onInviteAgain={(member) => {
              setDraft({
                key: Date.now(),
                name: member.name,
                phone: member.phone || "",
                email: member.email || "",
                role: member.role,
              });
              document.getElementById("invite-staff")?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          />
        )}
      </div>
    </div>
  );
}
