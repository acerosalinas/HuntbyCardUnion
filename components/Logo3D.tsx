import { cn } from "@/lib/utils";

/** How many slices the logo is built from. The front and back faces are the full-colour artwork; the ones between are darkened to read as the gold edge. */
const SLICES = 22;

/**
 * The card-pair logo as a slowly turning 3D object. It is the same PNG stacked in layers a little way apart (so the silhouette has real
 * thickness from the side), turned with a CSS 3D transform - no WebGL, no extra download. Reduced motion shows it still, at a slight angle.
 */
export function Logo3D({ size = 280, className }: { size?: number; className?: string }) {
  const depth = Math.round(size * 0.085);
  const step = (depth * 2) / (SLICES - 1);
  return (
    <div className={cn("logo3d", className)} style={{ ["--logo-size" as string]: `${size}px` }} aria-hidden="true">
      <div className="logo3d-glow" />
      <div className="logo3d-float">
        <div className="logo3d-stage">
          <div className="logo3d-body">
            {Array.from({ length: SLICES }, (_, i) => {
              const z = -depth + i * step;
              const face = i === 0 || i === SLICES - 1;
              return (
                // eslint-disable-next-line @next/next/no-img-element -- a fixed local asset used as a texture slice
                <img
                  key={i}
                  src="/crdunion.png"
                  alt=""
                  draggable={false}
                  className={cn("logo3d-slice", !face && "logo3d-edge")}
                  style={{ transform: `translateZ(${z.toFixed(2)}px)${i === 0 ? " rotateY(180deg)" : ""}` }}
                />
              );
            })}
          </div>
        </div>
      </div>
      <div className="logo3d-shadow" />
    </div>
  );
}
