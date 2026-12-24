export function PageSkeleton({ cards = 4 }: { cards?: number }) {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading content">
      {cards > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: cards }).map((_, i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-xl border border-slate-200/80 bg-white/80"
            />
          ))}
        </div>
      ) : null}
      <div className="h-12 animate-pulse rounded-xl border border-slate-200/80 bg-white/80" />
      <div className="h-64 animate-pulse rounded-xl border border-slate-200/80 bg-white/80" />
    </div>
  );
}
