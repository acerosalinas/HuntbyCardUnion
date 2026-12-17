/**
 * Shown the instant an admin sidebar link is clicked, while the next page's data loads. Without a loading file Next keeps the old
 * page on screen until the new one is fully ready, so the click looks ignored.
 */
export default function AdminLoading() {
  return (
    <div role="status" aria-label="Loading" className="animate-pulse space-y-4">
      <div className="h-8 w-56 rounded-lg bg-card" />
      <div className="space-y-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-16 rounded-2xl border border-card-border bg-card" />
        ))}
      </div>
    </div>
  );
}
