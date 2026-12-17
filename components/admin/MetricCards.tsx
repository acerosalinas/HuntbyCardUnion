import Link from "next/link";
import { LayoutGrid, PhilippinePeso, Clock, HandCoins } from "lucide-react";
import { cn } from "@/lib/utils";
import { CountUp } from "@/components/ui/CountUp";

interface Metrics {
  activeListings: number;
  totalSalesValue: number;
  pendingPayments: number;
  openOffers: number;
}

export function MetricCards({ metrics }: { metrics: Metrics }) {
  // Each card jumps to the screen that explains its number. The two that are
  // waiting on the admin (payments to confirm, offers to answer) get a gold
  // marker while the count is above zero so they read as "needs you".
  const items = [
    { label: "Active Listings", value: <CountUp value={metrics.activeListings} />, icon: LayoutGrid, href: "/admin/inventory", needsAction: false },
    { label: "Total Sales Value", value: <CountUp value={metrics.totalSalesValue} currency />, icon: PhilippinePeso, href: "/admin/logs", needsAction: false },
    { label: "Pending Payments", value: <CountUp value={metrics.pendingPayments} />, icon: Clock, href: "/admin", needsAction: metrics.pendingPayments > 0 },
    { label: "Open Offers", value: <CountUp value={metrics.openOffers} />, icon: HandCoins, href: "/admin/offers", needsAction: metrics.openOffers > 0 },
  ];

  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-card-border bg-card-border lg:grid-cols-4">
      {items.map(({ label, value, icon: Icon, href, needsAction }) => (
        <Link key={label} href={href} className="group flex items-center gap-3 bg-card px-4 py-3.5 transition-colors hover:bg-foreground/[0.03] sm:px-5 sm:py-4">
          <span
            className={cn(
              "hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg sm:flex",
              needsAction ? "bg-gold/15 text-gold-ink" : "bg-foreground/5 text-foreground-muted group-hover:text-foreground",
            )}
          >
            <Icon size={18} aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block text-xs font-medium leading-tight text-foreground-muted">{label}</span>
            <span className="block text-xl font-bold tabular-nums text-foreground sm:text-2xl">{value}</span>
          </span>
          {needsAction && <span className="ml-auto h-2 w-2 shrink-0 rounded-full bg-gold" title="Needs your attention" />}
        </Link>
      ))}
    </div>
  );
}
