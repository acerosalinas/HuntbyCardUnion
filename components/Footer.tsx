import Link from "next/link";

const LINKS = [
  { href: "/how-it-works", label: "How Buying Works" },
  { href: "/terms", label: "Terms of Service" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/refund-policy", label: "Refund & Dispute Policy" },
];

export function Footer() {
  return (
    <footer className="border-t border-card-border">
      <div className="mx-auto flex max-w-[120rem] flex-col items-center gap-3 px-4 py-6 text-xs text-foreground-muted sm:flex-row sm:justify-between sm:px-6 xl:px-8">
        <p>&copy; {new Date().getFullYear()} Hunt by Card Union.</p>
        <nav className="flex flex-wrap items-center justify-center gap-x-5 gap-y-0">
          {LINKS.map((link) => (
            <Link key={link.href} href={link.href} className="inline-block py-2 transition-colors hover:text-gold">
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
