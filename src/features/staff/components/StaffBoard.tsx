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
      </div>
    </div>
  );
}
