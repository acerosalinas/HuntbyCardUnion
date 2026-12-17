"use client";

import { ReactNode, useState } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

/** A panel that is always open on wide screens, but folds behind a button on phones and tablets so it does not push the content under it off-screen. */
export function CollapseBelowXl({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-gold/40 bg-card px-4 py-3 text-sm font-semibold text-foreground transition-colors hover:border-gold xl:hidden"
      >
        <span className="inline-flex items-center gap-2">
          <Plus size={16} className="text-gold-ink" aria-hidden="true" />
          {label}
        </span>
        <ChevronDown size={16} aria-hidden="true" className={cn("text-foreground-muted transition-transform duration-200", open && "rotate-180")} />
      </button>
      <div className={cn("max-xl:mt-3", !open && "max-xl:hidden")}>{children}</div>
    </div>
  );
}
