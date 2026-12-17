"use client";

import { useLayoutEffect, useRef } from "react";
import { formatCurrency } from "@/lib/utils";

/**
 * Counts a number up to its value the first time it is shown. It writes straight to the element (no React state), and starts
 * before first paint so the final number never flashes. Reduced motion, and a value of 0, just show the number.
 */
export function CountUp({ value, currency = false, duration = 800 }: { value: number; currency?: boolean; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const format = (n: number) => (currency ? formatCurrency(n) : n.toLocaleString("en-US"));

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || value === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const start = performance.now();
    el.textContent = format(0);
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      el.textContent = format(Math.round(value * (1 - Math.pow(1 - t, 4))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.textContent = format(value);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- format only depends on `currency`, which never changes for a given instance
  }, [value, duration]);

  return (
    <span ref={ref} className="tabular-nums" suppressHydrationWarning>
      {format(value)}
    </span>
  );
}
