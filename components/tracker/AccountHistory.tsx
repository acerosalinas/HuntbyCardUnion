"use client";

import { useState } from "react";
import { History } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { AccountLogInput, buildAccountLog } from "@/lib/tracker/accountLog";
import { cn, formatCurrency } from "@/lib/utils";

const balanceText = (n: number) => (n > 0 ? `${formatCurrency(n)} owed` : n < 0 ? `${formatCurrency(-n)} credit` : "Settled");

/** Every card and payment of one customer in date order with a running balance. Closed until asked for - it can be long. */
export function AccountHistory(props: AccountLogInput) {
  const [open, setOpen] = useState(false);
  const entries = buildAccountLog(props);
  const doubles = entries.filter((e) => e.doublePaid);

  return (
    <section className="rounded-2xl border border-card-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">Account history</h3>
          <p className="text-xs text-foreground-muted">Every card and payment in date order, with what they owe after each one.</p>
        </div>
        <Button type="button" variant="outline" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <History size={14} /> {open ? "Hide history" : "Show history"}
        </Button>
      </div>

      {doubles.length > 0 && (
        <p role="alert" className="mt-3 rounded-lg border border-sold/40 bg-sold-bg px-3 py-2 text-sm text-sold">
          {doubles.length === 1 ? "A payment looks" : `${doubles.length} payments look`} recorded twice. Open the history and check the lines marked in red.
        </p>
      )}

      {open && (
        <ul className="mt-3 divide-y divide-card-border border-t border-card-border text-sm">
          {entries.map((e) => (
            <li key={`${e.kind}-${e.id}`} className={cn("flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2", e.doublePaid && "rounded-lg bg-sold-bg px-2")}>
              <span className="w-24 shrink-0 text-xs text-foreground-muted">{e.date}</span>
              <span className="min-w-0 flex-1 basis-40">{e.label}</span>
              <span className={cn("w-24 shrink-0 text-right tabular-nums", e.kind !== "CARD" && "text-available")}>
                {e.kind === "CARD" ? `+${formatCurrency(e.charged)}` : `−${formatCurrency(e.paid)}`}
              </span>
              <span className={cn("w-32 shrink-0 text-right text-xs font-semibold tabular-nums", e.balance > 0 ? "text-pending" : e.balance < 0 ? "text-sold" : "text-available")}>
                {e.kind === "SHIPPING_PAYMENT" ? "(shipping)" : balanceText(e.balance)}
              </span>
              {e.doublePaid && (
                <span className="basis-full text-xs font-medium text-sold">
                  {formatCurrency(e.doublePaid.extra)} of this pays cards that were already paid: {e.doublePaid.cards.slice(0, 4).join(", ")}
                  {e.doublePaid.cards.length > 4 ? ` and ${e.doublePaid.cards.length - 4} more` : ""}. Check it against the actual transfer before deleting anything.
                </span>
              )}
            </li>
          ))}
          {entries.length === 0 && <li className="py-3 text-center text-foreground-muted">Nothing yet.</li>}
        </ul>
      )}
    </section>
  );
}
