"use client";

import { ReactNode } from "react";
import { usePathname } from "next/navigation";

/** Renders its children only on one exact path - for page furniture that belongs to a single screen but is declared in a shared layout. */
export function OnlyAt({ path, children }: { path: string; children: ReactNode }) {
  return usePathname() === path ? <>{children}</> : null;
}
