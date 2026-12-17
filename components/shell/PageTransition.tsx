"use client";

import { ReactNode } from "react";
import { usePathname } from "next/navigation";

/**
 * Fades and lifts a page in whenever the route changes. The wrapper is re-created per pathname (the key), so the CSS entrance
 * replays on every navigation; the surrounding chrome (header, sidebar) never re-mounts. `skipShell` is for the site-wide
 * instance, which must leave /admin and /tracker alone because those render their own transition inside the app shell.
 */
export function PageTransition({ children, skipShell = false }: { children: ReactNode; skipShell?: boolean }) {
  const pathname = usePathname() ?? "";
  const inShell = pathname.startsWith("/tracker") || (pathname.startsWith("/admin") && !pathname.startsWith("/admin/login"));
  if (skipShell && inShell) return <>{children}</>;
  return (
    <div key={pathname} className="page-enter">
      {children}
    </div>
  );
}
