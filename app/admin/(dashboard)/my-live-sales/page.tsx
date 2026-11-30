import { requireAdmin } from "@/lib/adminAuth";
import { loadSharedTrackers } from "@/lib/tracker/sharedData";
import { formatCurrency } from "@/lib/utils";

export const dynamic = "force-dynamic";

const STATUS = {
  PAID: { label: "Paid", cls: "text-available" },
  PARTIAL: { label: "Partly paid", cls: "text-pending" },
  UNPAID: { label: "Not paid yet", cls: "text-sold" },
} as const;

/** Read-only: an admin linked to a card owner of someone's Live Tracker sees just that owner's cards and whether they are paid. */
export default async function MyLiveSalesPage() {
  const admin = await requireAdmin();
  const trackers = await loadSharedTrackers(admin.id);

  if (trackers.length === 0) {
    return <p className="py-10 text-center text-sm text-foreground-muted">No Live Tracker has been shared with you.</p>;
  }

  return (
    <div className="space-y-8">
      {trackers.map((t) => {
        const total = t.lives.reduce((n, l) => n + l.total, 0);
        const paid = t.lives.reduce((n, l) => n + l.paid, 0);
        return (
          <section key={`${t.sharedBy}-${t.ownerName}`} className="space-y-4">
            <div>
              <h2 className="text-lg font-bold">
                {t.ownerName}&apos;s live sales <span className="text-sm font-normal text-foreground-muted">· shared by {t.sharedBy}</span>
              </h2>
              <p className="text-sm text-foreground-muted">
                Only the cards tagged to you. Read-only. Sold {formatCurrency(total)} · collected {formatCurrency(paid)} · still to collect{" "}
                <span className="font-semibold text-pending">{formatCurrency(Math.max(0, total - paid))}</span>
              </p>
            </div>
            {t.lives.length === 0 && <p className="text-sm text-foreground-muted">No cards tagged to you yet.</p>}
            {t.lives.map((l) => (
              <div key={l.liveId} className="overflow-hidden rounded-xl border border-card-border">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-foreground/5 px-3 py-2.5 text-sm">
                  <span>
                    <span className="font-semibold">{l.liveDate}</span> · {l.title} <span className="text-xs text-foreground-muted">· {l.rows.length} card{l.rows.length === 1 ? "" : "s"}</span>
                  </span>
                  <span className="text-xs text-foreground-muted">
                    {formatCurrency(l.paid)} of {formatCurrency(l.total)} paid
                  </span>
                </div>
                <ul className="divide-y divide-card-border">
                  {l.rows.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{r.cardName}</span> <span className="text-foreground-muted">· {r.customerName}</span>
                      </span>
                      <span className="tabular-nums">{formatCurrency(r.amount)}</span>
                      <span className={`w-24 text-right text-xs font-semibold ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
