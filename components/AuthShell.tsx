import { ReactNode } from "react";
import { Logo3D } from "@/components/Logo3D";
import { LandingBackdrop } from "@/components/LandingBackdrop";

/**
 * The sign-in / sign-up screen: on a wide screen a stage with the spinning logo on the left and the form on the right; on a phone the
 * logo sits above the form, smaller. The form column keeps the existing form untouched - only the frame around it changed.
 */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="relative isolate overflow-hidden">
      <LandingBackdrop />
      <div className="mx-auto grid min-h-[calc(100dvh-var(--header-height))] max-w-[90rem] items-center gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(24rem,28rem)] lg:gap-16 lg:py-12 xl:px-12">
        <section className="flex flex-col items-center text-center">
          <div className="lg:hidden"><Logo3D size={190} /></div>
          <div className="hidden lg:block"><Logo3D size={360} /></div>
          <h2 className="mt-2 font-display text-2xl font-medium tracking-tight text-foreground sm:text-3xl lg:mt-6 lg:text-5xl">
            Hunt <span className="italic">by Card Union</span>
          </h2>
          <p className="mt-2 max-w-md text-balance text-sm text-foreground-muted sm:text-base lg:mt-4">
            Claim it, message the seller, done. No bidding wars, no waiting rooms.
          </p>
        </section>
        <section className="anim-pop mx-auto w-full max-w-sm rounded-3xl border border-card-border bg-card/80 p-6 shadow-[0_30px_60px_-30px_rgba(0,0,0,0.6)] backdrop-blur-md sm:p-8 lg:max-w-none">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mb-5 mt-1 text-sm text-foreground-muted">{subtitle}</p>}
          {!subtitle && <div className="mb-5" />}
          {children}
        </section>
      </div>
    </div>
  );
}
