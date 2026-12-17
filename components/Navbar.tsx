"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, LayoutGrid, Menu, ShoppingCart } from "lucide-react";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/Logo";
import { ConnectionBanner } from "@/components/ConnectionBanner";
import { SearchBar } from "@/components/SearchBar";
import { CategoryFilters } from "@/components/CategoryFilters";
import { RarityFilter } from "@/components/RarityFilter";
import { PokemonTypeFilter } from "@/components/PokemonTypeFilter";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CartNavLink } from "@/components/CartNavLink";
import { MyDibsNavLink } from "@/components/MyDibsNavLink";
import { AccountNavLink } from "@/components/AccountNavLink";
import { useNavPending } from "@/components/NavPendingProvider";
import { NotificationBell } from "@/components/NotificationBell";
import { MobileNavDrawer } from "@/components/MobileNavDrawer";
import { AdminMobileNavDrawer } from "@/components/AdminMobileNavDrawer";
import { useBuyerIdentity } from "@/components/BuyerIdentityProvider";
import { useCart } from "@/components/CartProvider";
import { useAdminSession } from "@/hooks/useAdminSession";
import { useBuyerNotifications } from "@/hooks/useBuyerNotifications";
import { useAdminNotifications } from "@/hooks/useAdminNotifications";

const AUTH_PATH_PREFIXES = [
  "/account/login",
  "/account/signup",
  "/account/check-email",
  "/account/complete-profile",
  "/account/forgot-password",
  "/account/reset-password",
  "/account/on-hold",
];

const OWN_ROUTES = new Set(["account", "admin", "api", "auth", "card", "cart", "catalog", "how-it-works", "marketplace", "privacy", "refund-policy", "sellers", "terms", "tracker"]);

function isFranchisePath(pathname: string | null): boolean {
  const parts = (pathname ?? "").split("/").filter(Boolean);
  return parts.length === 1 && !OWN_ROUTES.has(parts[0]);
}

export function Navbar() {
  const pathname = usePathname();
  const { pending, markPending } = useNavPending();
  const { buyer } = useBuyerIdentity();
  const { items } = useCart();
  const adminSession = useAdminSession();
  const isAdmin = pathname?.startsWith("/admin");
  // The admin dashboard and the Live Tracker run inside their own app shell (sidebar + top bar), so the site header is hidden there. Only the admin sign-in page keeps it.
  const isTracker = pathname === "/tracker" || Boolean(pathname?.startsWith("/tracker/")) || Boolean(isAdmin && !pathname?.startsWith("/admin/login"));
  const isLanding = pathname === "/";
  const isAuthPage = AUTH_PATH_PREFIXES.some((p) => pathname?.startsWith(p));
  const showBrowseControls = !isAdmin && !isLanding && !isAuthPage;
  // The category chips and rarity filters only do something on the card grids: /marketplace and a franchise page
  // (a single path segment that is not one of the app's own routes). Elsewhere (cart, account, ...) they were noise.
  const showFilterRow = showBrowseControls && (pathname === "/marketplace" || isFranchisePath(pathname));
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Called once here (not by two independent <BuyerNotificationBell>/
  // <AdminNotificationBell> instances, one per mobile/desktop row) since
  // both rows are always in the DOM at once (CSS just hides one) - two
  // instances meant two competing Realtime subscriptions to the same
  // channel, which crashed the page. One shared subscription/poll, fed
  // into a <NotificationBell> in each row instead.
  const buyerNotifications = useBuyerNotifications();
  const adminNotifications = useAdminNotifications(false);

  // A link inside either drawer already closes it on click (see
  // MobileNavDrawer/AdminMobileNavDrawer), but this covers every other way
  // the route can change (browser back/forward, a redirect, etc.).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- closing a drawer left open from a previous route, not synchronizing render state
    setDrawerOpen(false);
  }, [pathname]);

  // This whole top bar (the connection-lost banner, when shown, plus the
  // header) is `fixed`, not `sticky`, so it's out of normal document flow
  // and every page needs top padding equal to its actual rendered height or
  // content renders underneath it. That height isn't constant - it's
  // taller on pages with the browse-controls row, taller still while
  // ConnectionBanner is showing, and differs between the mobile/desktop
  // layouts - so it's measured here and published as a CSS variable (see
  // app/globals.css) that <main> reads, instead of a single guessed padding
  // value that would clip content or leave a gap depending on the page.
  // ResizeObserver picks up all of those size changes on its own, so this
  // only needs to run once on mount, not re-run per dependency.
  const topBarRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // The standalone /tracker workspace has its own header, so this bar is
    // hidden there and must not reserve any space above <main>.
    if (isTracker) {
      document.documentElement.style.setProperty("--header-height", "0px");
      return;
    }
    const topBar = topBarRef.current;
    if (!topBar) return;
    const setHeightVar = () => {
      document.documentElement.style.setProperty("--header-height", `${topBar.offsetHeight}px`);
    };
    setHeightVar();
    const observer = new ResizeObserver(setHeightVar);
    observer.observe(topBar);
    return () => observer.disconnect();
  }, [isTracker]);

  if (isTracker) return null;

  return (
    <>
      <div ref={topBarRef} className="fixed inset-x-0 top-0 z-40">
        <ConnectionBanner />
        <header className="header-edge bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[120rem] flex-col gap-2 px-4 py-2.5 sm:gap-3 sm:px-6 xl:px-8 sm:py-3">
        {/* Mobile (<768px): single integrated row - logo, search, quick-access icons, hamburger. Primary nav lives in the drawer instead of a second row. */}
        <div className="flex flex-1 items-center gap-2 md:hidden">
          <Link href="/" className="flex h-11 w-11 shrink-0 items-center justify-center" aria-label="Hunt by Card Union home">
            <Logo src="/crdunion.png" iconOnly />
          </Link>
          {showBrowseControls && <SearchBar className="min-w-0 flex-1" />}
          {isAuthPage ? (
            <div className="ml-auto">
              <ThemeToggle />
            </div>
          ) : isAdmin ? (
            <div className="ml-auto flex items-center gap-1">
              <NotificationBell
                notifications={adminNotifications.notifications}
                onOpen={adminNotifications.refetch}
                onMarkRead={adminNotifications.markRead}
                onMarkAllRead={adminNotifications.markAllRead}
              />
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open menu"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-foreground-muted transition-colors hover:bg-foreground/5 hover:text-foreground"
              >
                <Menu size={22} />
              </button>
            </div>
          ) : (
            // Stays mounted (not conditionally removed) while `pending` is
            // true so it keeps reserving its layout width - unmounting it
            // here would free up flex space that SearchBar's flex-1
            // immediately expands into. See the desktop row below for the
            // full version of this comment.
            <div className={cn("ml-auto flex items-center gap-1", pending && "invisible")}>
              {buyer && (
                <Link
                  href="/cart"
                  aria-label="Cart"
                  className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-foreground-muted transition-colors hover:bg-foreground/5 hover:text-foreground"
                >
                  <ShoppingCart size={20} />
                  {items.length > 0 && (
                    <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[11px] font-bold text-navy-950">
                      {items.length}
                    </span>
                  )}
                </Link>
              )}
              {buyer && (
                <NotificationBell
                  notifications={buyerNotifications.notifications}
                  onMarkRead={buyerNotifications.markRead}
                  onMarkAllRead={buyerNotifications.markAllRead}
                />
              )}
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open menu"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-foreground-muted transition-colors hover:bg-foreground/5 hover:text-foreground"
              >
                <Menu size={22} />
              </button>
            </div>
          )}
        </div>

        {/* Desktop (>=768px): full horizontal navbar, everything inline. */}
        <div className="hidden flex-1 items-center gap-4 md:flex">
          <Link href="/" className="shrink-0">
            <Logo src="/crdunion.png" />
          </Link>
          {showBrowseControls && <SearchBar className="max-w-md flex-1" />}
          <div className="ml-auto flex items-center gap-1">
            {isAdmin ? (
              <>
                <Link
                  href="/"
                  className="rounded-lg px-3 py-2 text-sm font-medium text-foreground-muted transition-colors hover:bg-foreground/5 hover:text-foreground"
                >
                  View Marketplace
                </Link>
                <NotificationBell
                  notifications={adminNotifications.notifications}
                  onOpen={adminNotifications.refetch}
                  onMarkRead={adminNotifications.markRead}
                  onMarkAllRead={adminNotifications.markAllRead}
                />
              </>
            ) : isAuthPage ? null : (
              // Stays mounted (not conditionally removed) while `pending` is
              // true so it keeps reserving its layout width - unmounting it
              // here would free up flex space that SearchBar's flex-1
              // immediately expands into. `invisible` hides the stale
              // content without touching layout; see NavPendingProvider.
              // markPending only fires below when signed out - a signed-in
              // click never redirects (no auth gate to bounce through), so
              // there's nothing stale to hide and the group should never
              // flicker for the common logged-in case.
              <div className={cn("flex items-center gap-1", pending && "invisible")}>
                <Link
                  href="/marketplace"
                  onClick={buyer ? undefined : markPending}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-foreground-muted transition-colors hover:bg-foreground/5 hover:text-foreground"
                >
                  <LayoutGrid size={18} />
                  Marketplace
                </Link>
                <CartNavLink />
                <MyDibsNavLink />
                <AccountNavLink />
                <NotificationBell
                  notifications={buyerNotifications.notifications}
                  onMarkRead={buyerNotifications.markRead}
                  onMarkAllRead={buyerNotifications.markAllRead}
                />
                {adminSession.isAdmin && (
                  <Link
                    href="/admin"
                    title="Back to Admin Dashboard"
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-gold transition-colors hover:bg-gold/10"
                  >
                    <LayoutDashboard size={18} />
                    Admin
                  </Link>
                )}
              </div>
            )}
            <ThemeToggle />
          </div>
        </div>

        {showFilterRow && (
          <div className="-mx-4 flex flex-nowrap items-center gap-2 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0 *:shrink-0">
            <CategoryFilters />
            <RarityFilter className="w-auto" />
            <PokemonTypeFilter className="w-auto" />
          </div>
        )}
        </div>
        </header>
      </div>

      {/*
        Rendered outside <header>, not inside it: the header's backdrop-blur-md
        (backdrop-filter) makes it a new containing block for `position: fixed`
        descendants, same as `transform` would. A Drawer nested inside it had
        its "fixed inset-0" sized to the header's own small box instead of the
        viewport, squashing the drawer into a sliver that overlapped the page
        instead of covering it.
      */}
      {!isAuthPage &&
        (isAdmin ? (
          <AdminMobileNavDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} session={adminSession} />
        ) : (
          <MobileNavDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} isAdmin={adminSession.isAdmin} />
        ))}
    </>
  );
}
