import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { SellerProfileForm } from "@/components/admin/SellerProfileForm";
import { NotificationEmailForm } from "@/components/admin/NotificationEmailForm";
import { getMySellerProfile } from "@/app/admin/sellerActions";
import { getMyNotificationEmail } from "@/app/admin/notificationEmailActions";

export default async function AdminProfilePage() {
  const [profile, mail] = await Promise.all([getMySellerProfile(), getMyNotificationEmail()]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-foreground-muted">
          This is your public Seller Spotlight — buyers see it on the home page, on{" "}
          <span className="text-foreground">/sellers</span>, and as the &quot;Card Owner&quot; on your listings.
        </p>
        {profile?.handle && (
          <Link
            href={`/sellers/${profile.handle}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-card-border px-3 py-1.5 text-xs font-medium text-foreground-muted transition-colors hover:border-gold/40 hover:text-gold"
          >
            Preview Storefront
            <ExternalLink size={12} />
          </Link>
        )}
      </div>
      {/* Wide screens: the storefront form on the left, private account settings alongside it. */}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,28rem)]">
        <SellerProfileForm profile={profile} />
        <div className="xl:sticky xl:top-[4.5rem]">
          <NotificationEmailForm loginEmail={mail.loginEmail} notificationEmail={mail.notificationEmail} setUp={mail.setUp} />
        </div>
      </div>
    </div>
  );
}
