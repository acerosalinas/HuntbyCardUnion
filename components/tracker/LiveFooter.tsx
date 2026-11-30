"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { CONSIGNMENT_TIERS, liveFooter } from "@/lib/tracker/consignment";
import { formatCurrency } from "@/lib/utils";

/** Under a live's table: total sales, how much of it is paid / unpaid, and (consignment lives) the consignment fee with a "how is it calculated" pop-up. */
export function LiveFooter({ cards, consignment }: { cards: { amount: number; paid: number }[]; consignment: boolean }) {
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hover || pinned;
  const f = liveFooter(cards);
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-card-border bg-foreground/5 px-3 py-2 text-sm">
      <span>
        Total sales <strong>{formatCurrency(f.total)}</strong>
      </span>
      <span>
        Paid <strong className="text-available">{formatCurrency(f.paid)}</strong>
      </span>
      <span>
        Unpaid <strong className={f.unpaid > 0 ? "text-pending" : "text-available"}>{formatCurrency(f.unpaid)}</strong>
      </span>
      {consignment && (
        <span className="relative inline-flex items-center gap-1.5" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
          Consignment fee <strong>{formatCurrency(f.fee)}</strong>
          <button
            type="button"
            aria-label="How the consignment fee is calculated"
            aria-expanded={open}
            onClick={() => setPinned((p) => !p)}
            className="rounded-full p-0.5 text-foreground-muted hover:bg-foreground/10 hover:text-foreground"
          >
            <Info size={14} />
          </button>
          {open && (
            <div role="dialog" aria-label="How the consignment fee is calculated" className="absolute bottom-full right-0 z-20 mb-2 w-72 rounded-xl border border-card-border bg-card p-3 text-xs shadow-lg sm:left-0 sm:right-auto">
              <p className="mb-2 font-semibold">Flat fee by price tier</p>
              <p className="mb-2 text-foreground-muted">One flat fee per card, based on its price. Added up for every card listed above.</p>
              <ul className="divide-y divide-card-border">
                {CONSIGNMENT_TIERS.map((t) => (
                  <li key={t.label} className="flex justify-between gap-3 py-1">
                    <span className="font-medium">{t.label}</span>
                    <span>{t.fee}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-foreground-muted">A price exactly on a border takes the lower tier (₱300 pays ₱30, ₱500 pays ₱50).</p>
            </div>
          )}
        </span>
      )}
    </div>
  );
}
