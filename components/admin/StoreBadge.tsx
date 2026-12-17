import { Store } from "lucide-react";
import { cn } from "@/lib/utils";
import type { StoreLabel } from "@/lib/storeLabels";

/** Small "whose store is this" tag, shown on rows in the Super Admin's "All stores" lists. Renders nothing for a plain admin. */
export function StoreBadge({ store, className }: { store?: StoreLabel | null; className?: string }) {
  if (!store) return null;
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none",
        store.mine ? "border-gold/50 bg-gold/10 text-gold-ink" : "border-card-border bg-foreground/5 text-foreground-muted",
        className,
      )}
      title={store.mine ? "Your store" : `Store: ${store.name}`}
    >
      <Store size={11} aria-hidden="true" className="shrink-0" />
      <span className="truncate">{store.mine ? "Your store" : store.name}</span>
    </span>
  );
}
