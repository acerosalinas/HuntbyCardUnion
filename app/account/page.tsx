import { redirect } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, ClipboardList, Heart, PackageSearch, Settings, UserCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { getCurrentBuyer } from "@/lib/buyerAuth";
import { logout } from "./actions";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const buyer = await getCurrentBuyer();
  if (!buyer) {
    redirect("/account/login?from=%2Faccount");
  }

  const links = [
    { href: "/account/dibs", label: "My Dibs", hint: "Cards you've claimed and their payment status", icon: PackageSearch },
    { href: "/account/orders", label: "My Live Orders", hint: "Invoices, installments and payments from live sales", icon: ClipboardList },
    { href: "/account/wishlist", label: "My Wishlist", hint: "Saved cards and the cards you've requested", icon: Heart },
    { href: "/account/disputes", label: "My Disputes", hint: "Report a problem or follow up on one", icon: AlertTriangle },
    { href: "/account/edit", label: "Edit Profile", hint: "Your name, handle and contact details", icon: Settings },
  ];

  return (
    <div className="mx-auto grid max-w-[90rem] items-start gap-6 px-4 py-8 sm:px-6 sm:py-10 lg:grid-cols-[minmax(18rem,22rem)_minmax(0,1fr)] xl:px-8">
      <section className="rounded-2xl border border-card-border bg-card p-5 lg:sticky lg:top-[calc(var(--header-height)+1.5rem)]">
        <div className="flex items-center gap-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-gold/40 bg-navy-950 text-gold">
            <UserCircle size={26} />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold">{buyer.handle}</h1>
            <p className="text-sm text-foreground-muted">Your account</p>
          </div>
        </div>
        <dl className="mt-4 space-y-2 border-t border-card-border pt-4 text-sm">
          <div>
            <dt className="text-xs uppercase tracking-wide text-foreground-muted">Name</dt>
            <dd className="text-foreground">{buyer.fullName}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-foreground-muted">Email</dt>
            <dd className="break-all text-foreground">{buyer.email}</dd>
          </div>
        </dl>
        <form action={logout} className="mt-5">
          <Button type="submit" variant="outline" className="w-full">
            Log Out
          </Button>
        </form>
      </section>

      <nav aria-label="Account sections" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {links.map(({ href, label, hint, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="group flex items-start gap-3 rounded-2xl border border-card-border bg-card p-4 transition-colors hover:border-gold/50"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-foreground/5 text-gold-ink transition-colors group-hover:bg-gold/15">
              <Icon size={18} aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">{label}</span>
              <span className="block text-sm text-foreground-muted">{hint}</span>
            </span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
