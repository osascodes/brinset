import {
  expenseCategoryColor,
  formatExpenseNaira,
  formatExpensePercent,
  type ExpenseSlice,
} from "@/features/analytics/expenses";

export default function ExpenseDonut({ slices, rangeLabel }: { slices: ExpenseSlice[]; rangeLabel: string }) {
  const total = slices.reduce((sum, slice) => sum + Number(slice.amount), 0);
  const summary = slices.length
    ? slices.map((slice) => `${slice.category} ${formatExpenseNaira(slice.amount)} ${formatExpensePercent(slice.percent, slice.amount)}`).join(", ")
    : "No expenses in this period.";

  return (
    <section aria-label={`Expenses by category, ${rangeLabel}. ${summary}`} className="analytics-surface h-full min-w-0 overflow-hidden rounded-lg border border-zinc-200 bg-white p-4 dark:border-[#222222] dark:bg-[#141414]">
      <h2 className="font-semibold">Expenses by category</h2>
      <p className="mt-0.5 truncate text-xs text-zinc-500">{rangeLabel}</p>
      {slices.length === 0 || total <= 0 ? (
        <div className="flex min-h-40 items-center justify-center">
          <p className="text-sm text-zinc-500">No expenses in this period.</p>
        </div>
      ) : (
        <>
          <div className="relative mx-auto mt-4 h-[168px] w-[168px]">
            <Donut slices={slices} total={total} />
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-7 text-center">
              <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-400">Total</p>
              <p className="mt-0.5 max-w-full break-words text-[13px] font-bold leading-tight text-zinc-900">{formatExpenseNaira(total)}</p>
            </div>
          </div>
          <ul className="mt-4 space-y-2">
            {slices.map((slice, index) => (
              <li key={slice.category} className="flex min-w-0 items-center gap-2 text-sm">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: expenseCategoryColor(slice.category, index) }} />
                <span className="min-w-0 flex-1 truncate text-zinc-700">{slice.category}</span>
                <span className="shrink-0 font-medium text-zinc-900">{formatExpenseNaira(slice.amount)}</span>
                <span className="w-12 shrink-0 text-right text-xs text-zinc-500">{formatExpensePercent(slice.percent, slice.amount)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Donut({ slices, total }: { slices: ExpenseSlice[]; total: number }) {
  const size = 168;
  const stroke = 16;
  const radius = (size - stroke) / 2;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;
  const gap = slices.length > 1 ? 3 : 0;
  const usable = Math.max(circumference - gap * slices.length, 0);
  let cursor = 0;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="h-full w-full" aria-hidden="true">
      <circle cx={center} cy={center} r={radius} fill="none" strokeWidth={stroke} className="stroke-zinc-100 dark:stroke-[#222222]" />
      {slices.length === 1 ? (
        <circle cx={center} cy={center} r={radius} fill="none" stroke={expenseCategoryColor(slices[0].category, 0)} strokeWidth={stroke} />
      ) : (
        slices.map((slice, index) => {
          const length = (Number(slice.amount) / total) * usable;
          const dash = `${length} ${circumference - length}`;
          const offset = cursor;
          cursor += length + gap;
          return (
            <circle
              key={slice.category}
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke={expenseCategoryColor(slice.category, index)}
              strokeWidth={stroke}
              strokeDasharray={dash}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${center} ${center})`}
            />
          );
        })
      )}
    </svg>
  );
}
