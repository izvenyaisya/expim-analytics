export function DashboardSkeleton() {
  return (
    <div className="space-y-5">
      {/* KPI cards skeleton */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm"
          >
            <div className="h-3 w-28 animate-pulse rounded bg-slate-200" />
            <div className="mt-4 h-7 w-32 animate-pulse rounded bg-slate-200" />
            <div className="mt-3 h-4 w-24 animate-pulse rounded bg-slate-100" />
          </div>
        ))}
      </div>

      {/* Insights skeleton */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-sm">
        <div className="h-4 w-48 animate-pulse rounded bg-slate-200" />
        <div className="mt-3 h-3 w-4/5 animate-pulse rounded bg-slate-100" />
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-20 animate-pulse rounded-lg bg-slate-100"
            />
          ))}
        </div>
      </div>

      {/* Charts skeleton */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="h-80 animate-pulse rounded-xl border border-slate-200/80 bg-white lg:col-span-7" />
        <div className="h-80 animate-pulse rounded-xl border border-slate-200/80 bg-white lg:col-span-5" />
      </div>

      {/* Tables skeleton */}
      <div className="h-64 animate-pulse rounded-xl border border-slate-200/80 bg-white" />
    </div>
  );
}
