import { requireAdmin } from "@/lib/adminAuth";
import { loadSharedTrackers } from "@/lib/tracker/sharedData";
import { ConsignmentInfo } from "@/components/tracker/LiveFooter";
import { round2 } from "@/lib/tracker/money";
import { formatCurrency } from "@/lib/utils";

export const dynamic = "force-dynamic";

const STATUS = {
  PAID: { label: "Paid", cls: "text-available" },
  PARTIAL: { label: "Partly paid", cls: "text-pending" },
  UNPAID: { label: "Not paid yet", cls: "text-sold" },
} as const;

function Stat({ label, value, tone, children }: { label: string; value: string; tone?: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-card-border bg-card p-4">
      <div className="flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-foreground-muted">
        {label}
        {children}
      </div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${tone ?? ""}`}>{value}</div>
    </div>
  );
}

/** Read-only: an admin linked to a card owner of someone's Live Tracker sees just that owner's cards, what was received and what is still pending. */
export default async function MyLiveSalesPage() {
  const admin = await requireAdmin();
  const trackers = await loadSharedTrackers(admin.id);

  if (trackers.length === 0) {
    return <p className="py-10 text-center text-sm text-foreground-muted">No Live Tracker has been shared with you.</p>;
  }

  return (
    <div className="space-y-10">
      {trackers.map((t) => {
        const total = round2(t.lives.reduce((n, l) => n + l.total, 0));
        const received = round2(t.lives.reduce((n, l) => n + l.paid, 0));
        const fee = round2(t.lives.reduce((n, l) => n + l.fee, 0));
        const hasFee = t.lives.some((l) => l.fee > 0);
        return (
          <section key={`${t.sharedBy}-${t.ownerName}`} className="space-y-5">
            <div>
              <h2 className="text-lg font-bold">{t.ownerName}&apos;s live sales</h2>
              <p className="text-sm text-foreground-muted">Shared by {t.sharedBy} · only the cards tagged to you · read-only</p>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Stat label="Total received" value={formatCurrency(received)} tone="text-available" />
                <Stat label="Total pending" value={formatCurrency(Math.max(0, round2(total - received)))} tone="text-pending" />
                <Stat label="Total sales" value={formatCurrency(total)} />
              </div>
              {hasFee && (
                <>
                  <hr className="border-card-border" />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Stat label="Amount*" value={formatCurrency(round2(total - fee))} />
                    <Stat label="Total consignment fee" value={formatCurrency(fee)}>
                      <ConsignmentInfo />
                    </Stat>
                  </div>
                  <p className="text-xs text-foreground-muted">*Total sales less the consignment fee.</p>
                </>
              )}
            </div>

            {t.lives.length === 0 && <p className="text-sm text-foreground-muted">No cards tagged to you yet.</p>}
            {t.lives.map((l) => (
              <div key={l.liveId} className="overflow-hidden rounded-xl border border-card-border">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-foreground/5 px-3 py-2.5 text-sm">
                  <span>
                    <span className="font-semibold">{l.liveDate}</span> · {l.title} <span className="text-xs text-foreground-muted">· {l.rows.length} card{l.rows.length === 1 ? "" : "s"}</span>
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
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-card-border bg-foreground/5 px-3 py-2 text-sm">
                  <span>
                    Received <strong className="text-available">{formatCurrency(l.paid)}</strong>
                  </span>
                  <span>
                    Pending <strong className="text-pending">{formatCurrency(Math.max(0, round2(l.total - l.paid)))}</strong>
                  </span>
                  <span>
                    Total sales <strong>{formatCurrency(l.total)}</strong>
                  </span>
                  {l.fee > 0 && (
                    <span>
                      Consignment fee <strong>{formatCurrency(l.fee)}</strong>
                    </span>
                  )}
                </div>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
