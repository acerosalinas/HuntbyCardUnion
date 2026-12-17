"use client";

import { ReactNode, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  BadgeDollarSign,
  BarChart3,
  Boxes,
  CalendarClock,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  CreditCard,
  HandCoins,
  Heart,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  ReceiptText,
  Radio,
  ScrollText,
  Settings,
  ShieldAlert,
  Store,
  UserCog,
  UserRound,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/Logo";
import { PageTransition } from "@/components/shell/PageTransition";
import { ThemeToggle } from "@/components/ThemeToggle";
import { NotificationBell } from "@/components/NotificationBell";
import { useAdminNotifications } from "@/hooks/useAdminNotifications";
import { logout } from "@/app/admin/accountActions";

export type ShellVariant = "admin" | "tracker";

export interface ShellFlags {
  isSuperAdmin?: boolean;
  showTracker?: boolean;
  showSharedSales?: boolean;
}

/** Waiting-count badges shown beside nav items, keyed by href. */
export type ShellBadges = Record<string, number>;

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Only the exact path is active (e.g. "/admin", "/tracker"). */
  exact?: boolean;
}
interface NavGroup {
  label: string;
  items: NavItem[];
}

function adminGroups({ isSuperAdmin, showTracker, showSharedSales }: ShellFlags): NavGroup[] {
  const live: NavItem[] = [
    ...(showTracker ? [{ href: "/tracker", label: "Live Tracker", icon: Radio }] : []),
    ...(showSharedSales ? [{ href: "/admin/my-live-sales", label: "My Live Sales", icon: BarChart3 }] : []),
    ...(isSuperAdmin ? [{ href: "/admin/live-sales", label: "Live Sales", icon: BadgeDollarSign }] : []),
  ];
  return [
    {
      label: "Orders",
      items: [
        { href: "/admin", label: "Pending Payments", icon: Wallet, exact: true },
        { href: "/admin/offers", label: "Incoming Offers", icon: HandCoins },
        { href: "/admin/logs", label: "Sales Log", icon: ScrollText },
        { href: "/admin/disputes", label: "Disputes", icon: ShieldAlert },
      ],
    },
    {
      label: "Stock",
      items: [
        { href: "/admin/inventory", label: "Inventory Manager", icon: Boxes },
        { href: "/admin/wanted", label: "Wanted Cards", icon: Heart },
      ],
    },
    ...(live.length ? [{ label: "Live selling", items: live }] : []),
    {
      label: "Account",
      items: [
        { href: "/admin/profile", label: "My Profile", icon: UserRound },
        ...(isSuperAdmin ? [{ href: "/admin/manage", label: "Manage Admins", icon: UserCog }] : []),
      ],
    },
  ];
}

const TRACKER_GROUPS: NavGroup[] = [
  {
    label: "Sell",
    items: [
      { href: "/tracker", label: "Enter Sales", icon: ReceiptText, exact: true },
      { href: "/tracker/dashboard", label: "Dashboard", icon: LayoutDashboard },
    ],
  },
  {
    label: "People",
    items: [
      { href: "/tracker/customers", label: "Customers & Balances", icon: Users },
      { href: "/tracker/stash", label: "Stash", icon: PackageCheck },
    ],
  },
  {
    label: "Money",
    items: [
      { href: "/tracker/proofs", label: "Proofs", icon: CreditCard },
      { href: "/tracker/plans", label: "Installments", icon: CalendarClock },
      { href: "/tracker/distribution", label: "Distribution", icon: ClipboardList },
    ],
  },
  { label: "Setup", items: [{ href: "/tracker/settings", label: "Settings", icon: Settings }] },
];

const COLLAPSE_KEY = "hbcu-sidebar-collapsed";

export function AppShell({
  variant,
  email,
  roleLabel,
  flags = {},
  badges = {},
  topbarExtra,
  children,
}: {
  variant: ShellVariant;
  email: string;
  roleLabel: string;
  flags?: ShellFlags;
  badges?: ShellBadges;
  /** Page-level controls that belong in the top bar (e.g. the store switch). */
  topbarExtra?: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [pending, setPending] = useState<{ href: string; from: string } | null>(null);
  const adminNotifications = useAdminNotifications(true);

  useEffect(() => {
    setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
  }, []);
  useEffect(() => {
    setDrawer(false);
  }, [pathname]);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawer]);

  const toggleCollapsed = () => {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      return !c;
    });
  };

  const groups = variant === "admin" ? adminGroups(flags) : TRACKER_GROUPS;
  // The clicked link lights up immediately; the real path catches up when the page arrives (pending is dropped on route change).
  const target = pending && pending.from === pathname ? pending.href : null;
  const isActive = (item: NavItem) => {
    const at = target ?? pathname;
    return item.exact ? at === item.href : at.startsWith(item.href);
  };
  const current = groups.flatMap((g) => g.items).find(isActive);
  const sectionTitle = variant === "tracker" ? "Live Tracker" : "Admin";

  const nav = (compact: boolean) => (
    <nav aria-label={`${sectionTitle} sections`} className="flex flex-1 flex-col gap-4 px-3 py-3">
      {groups.map((group) => (
        <div key={group.label}>
          <p className={cn("mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-foreground-muted/80", compact && "sr-only")}>{group.label}</p>
          {compact && <div className="mx-2 mb-1.5 h-px bg-card-border" aria-hidden="true" />}
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const active = isActive(item);
              const Icon = item.icon;
              const badge = badges[item.href] ?? 0;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => item.href !== pathname && setPending({ href: item.href, from: pathname })}
                    title={compact ? item.label : undefined}
                    className={cn(
                      "group relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                      compact && "justify-center",
                      active ? "bg-gold/12 text-foreground" : "text-foreground-muted hover:bg-foreground/5 hover:text-foreground",
                    )}
                  >
                    <Icon size={18} aria-hidden="true" className={cn("shrink-0", active ? "text-gold-ink" : "text-foreground-muted group-hover:text-foreground")} />
                    <span className={cn("min-w-0 flex-1 truncate", compact && "sr-only")}>{item.label}</span>
                    {badge > 0 && (
                      <span
                        className={cn(
                          "inline-flex min-w-5 items-center justify-center rounded-full bg-gold px-1.5 text-xs font-bold tabular-nums text-navy-950",
                          compact && "absolute right-1 top-0.5 h-4 min-w-4 px-1 text-[11px]",
                        )}
                        aria-label={`${badge} waiting`}
                      >
                        {badge}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const brand = (compact: boolean) => (
    <Link href={variant === "tracker" ? "/tracker" : "/admin"} className={cn("flex items-center gap-2.5 px-4", compact && "justify-center px-0")} aria-label={sectionTitle}>
      <Logo src="/crdunion.png" iconOnly />
      <span className={cn("min-w-0 leading-tight", compact && "sr-only")}>
        <span className="block truncate text-sm font-bold">{variant === "tracker" ? "Live Tracker" : "Hunt by Card Union"}</span>
        <span className="block text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-ink">{variant === "tracker" ? "Hunt by Card Union" : "Admin"}</span>
      </span>
    </Link>
  );

  const footer = (compact: boolean) => (
    <div className="border-t border-card-border p-3">
      <Link
        href={variant === "tracker" ? "/admin" : "/"}
        title={compact ? (variant === "tracker" ? "Back to Admin" : "View marketplace") : undefined}
        className={cn("mb-1 flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-foreground-muted transition-colors hover:bg-foreground/5 hover:text-foreground", compact && "justify-center")}
      >
        {variant === "tracker" ? <ArrowLeft size={18} aria-hidden="true" /> : <Store size={18} aria-hidden="true" />}
        <span className={cn(compact && "sr-only")}>{variant === "tracker" ? "Back to Admin" : "View marketplace"}</span>
      </Link>
      <form action={logout}>
        <button
          type="submit"
          title={compact ? "Sign out" : undefined}
          className={cn("flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-foreground-muted transition-colors hover:bg-foreground/5 hover:text-foreground", compact && "justify-center")}
        >
          <LogOut size={18} aria-hidden="true" />
          <span className={cn(compact && "sr-only")}>Sign out</span>
        </button>
      </form>
      {!compact && (
        <div className="mt-2 rounded-lg bg-foreground/5 px-3 py-2">
          <p className="truncate text-xs font-medium">{email}</p>
          <p className="text-[11px] text-gold-ink">{roleLabel}</p>
        </div>
      )}
    </div>
  );

  return (
    <div className="app-shell" data-collapsed={collapsed ? "true" : "false"}>
      {/* Desktop sidebar */}
      <aside className="app-sidebar app-sidebar-fixed fixed inset-y-0 left-0 z-40 hidden flex-col overflow-y-auto overscroll-contain border-r border-card-border lg:flex">
        <div className="flex h-14 shrink-0 items-center border-b border-card-border">{brand(collapsed)}</div>
        {nav(collapsed)}
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={cn("mx-3 mb-2 flex items-center gap-3 rounded-lg px-2.5 py-2 text-xs text-foreground-muted transition-colors hover:bg-foreground/5 hover:text-foreground", collapsed && "justify-center")}
        >
          {collapsed ? <ChevronsRight size={16} aria-hidden="true" /> : <ChevronsLeft size={16} aria-hidden="true" />}
          <span className={cn(collapsed && "sr-only")}>Collapse</span>
        </button>
        {footer(collapsed)}
      </aside>

      {/* Top bar */}
      <header className="app-topbar fixed right-0 top-0 z-30 flex h-14 items-center gap-2 border-b border-card-border px-3 sm:px-5">
        <button
          type="button"
          onClick={() => setDrawer(true)}
          aria-label="Open menu"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-foreground-muted transition-colors hover:bg-foreground/5 hover:text-foreground lg:hidden"
        >
          <Menu size={22} />
        </button>
        <Link href={variant === "tracker" ? "/tracker" : "/admin"} className="flex h-10 w-10 shrink-0 items-center justify-center lg:hidden" aria-label={sectionTitle}>
          <Logo src="/crdunion.png" iconOnly />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-foreground-muted">
            <span className="hidden sm:inline">{sectionTitle}</span>
            {current && <span className="hidden sm:inline"> / </span>}
            {current && <span className="font-semibold text-foreground">{current.label}</span>}
          </p>
        </div>
        <div className="hidden sm:block">{topbarExtra}</div>
        <NotificationBell
          notifications={adminNotifications.notifications}
          onOpen={adminNotifications.refetch}
          onMarkRead={adminNotifications.markRead}
          onMarkAllRead={adminNotifications.markAllRead}
        />
        <ThemeToggle />
      </header>

      {/* Phone drawer */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Close menu" className="anim-fade absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={() => setDrawer(false)} />
          <div className="app-sidebar anim-slide-in absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] flex-col overflow-y-auto overscroll-contain border-r border-card-border shadow-2xl">
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-card-border pr-2">
              {brand(false)}
              <button type="button" onClick={() => setDrawer(false)} aria-label="Close menu" className="flex h-10 w-10 items-center justify-center rounded-lg text-foreground-muted hover:bg-foreground/5">
                <X size={20} />
              </button>
            </div>
            {nav(false)}
            {topbarExtra && <div className="border-t border-card-border px-4 py-3 sm:hidden">{topbarExtra}</div>}
            {footer(false)}
          </div>
        </div>
      )}

      <div className="app-main">
        <PageTransition>{children}</PageTransition>
      </div>
    </div>
  );
}
