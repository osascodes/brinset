"use client";

import { useState } from "react";

const options = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
] as const;

export default function AppearancePreference() {
  const [choice, setChoice] = useState<(typeof options)[number]["id"]>("system");

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5">
      <h2 className="text-base font-semibold text-zinc-950">Appearance</h2>
      <p className="mt-1 text-sm text-zinc-500">
        Choose a dashboard theme. This preference is not applied yet.
      </p>
      <div className="mt-4 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Dashboard theme">
        {options.map((option) => {
          const selected = choice === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setChoice(option.id)}
              className={`h-11 rounded-lg border text-sm font-semibold ${
                selected
                  ? "border-[#635BFF] bg-[#635BFF]/10 text-[#635BFF]"
                  : "border-zinc-200 text-zinc-700"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
