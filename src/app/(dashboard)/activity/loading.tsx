export default function ActivityLoading() {
  return (
    <main className="px-4 py-6 pb-24 md:px-8">
      <div className="mx-auto max-w-3xl animate-pulse rounded-2xl border border-zinc-200 p-4 dark:border-[#222222]">
        <div className="h-7 w-32 rounded bg-zinc-100 dark:bg-[#141414]" />
        <div className="mt-3 h-4 w-64 rounded bg-zinc-100 dark:bg-[#141414]" />
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="h-16 rounded-xl bg-zinc-100 dark:bg-[#141414]" />
          <div className="h-16 rounded-xl bg-zinc-100 dark:bg-[#141414]" />
        </div>
        <div className="mt-6 space-y-4">
          <div className="h-14 rounded bg-zinc-100 dark:bg-[#141414]" />
          <div className="h-14 rounded bg-zinc-100 dark:bg-[#141414]" />
          <div className="h-14 rounded bg-zinc-100 dark:bg-[#141414]" />
        </div>
      </div>
    </main>
  );
}
