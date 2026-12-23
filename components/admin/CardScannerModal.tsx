"use client";

import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { scaleCorners, type Corners } from "@/lib/cardScanner/cornerGeometry";
import { CornerStabilizer } from "@/lib/cardScanner/stabilizer";
import { loadOpenCv, type OpenCv } from "@/lib/cardScanner/opencvLoader";
import { DETECTION_MAX_DIMENSION, detectCardCorners } from "@/lib/cardScanner/detectCard";
import { warpAndEnhanceCard } from "@/lib/cardScanner/warpCard";

export interface CardScannerModalProps {
  open: boolean;
  onClose: () => void;
  /**
   * May return a promise - awaited before the modal returns to the live
   * camera view. A rejection is surfaced inline (near Confirm/Retake, or the
   * fallback's Take Photo) while the modal is still open, instead of being a
   * silent unhandled rejection the admin never sees.
   */
  onCapture: (file: File) => void | Promise<void>;
}

type Phase = "initializing" | "live" | "reviewing" | "fallback";

type Size = { width: number; height: number };

const HINT_DURATION_MS = 2000;
const JPEG_QUALITY = 0.92;
// Canvas strokes can't read Tailwind tokens, so these mirror --gold and
// --ivory from app/globals.css.
const OUTLINE_STABLE = "#d4af37";
const OUTLINE_UNSTABLE = "rgba(255, 255, 240, 0.85)";

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

// The scanning session lives in its own component, mounted only while
// `open` is true, so the parent flipping `open` to false (or unmounting us
// entirely) always unmounts the session and runs its cleanup, and every
// reopen starts from a fresh "initializing" state.
export function CardScannerModal({ open, onClose, onCapture }: CardScannerModalProps) {
  if (!open) return null;
  return <ScannerSession onClose={onClose} onCapture={onCapture} />;
}

function ScannerSession({ onClose, onCapture }: Omit<CardScannerModalProps, "open">) {
  const [phase, setPhase] = useState<Phase>("initializing");
  const [hint, setHint] = useState<string | null>(null);
  const [hasCard, setHasCard] = useState(false);
  const [result, setResult] = useState<HTMLCanvasElement | null>(null);
  const [confirming, setConfirming] = useState(false);
  // Set when onCapture (the upload) rejects for the scan currently shown in
  // review (or picked via the fallback) - shown inline, right here in the
  // still-open modal, since the admin has no other way to learn a confirmed
  // scan didn't actually save (see finding "Important #1").
  const [captureError, setCaptureError] = useState<string | null>(null);
  // Why we fell back to the native picker - shown right in the fallback
  // message since an admin testing this on a phone has no console to check.
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const reviewCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cvRef = useRef<OpenCv | null>(null);
  const rafRef = useRef<number | null>(null);
  const hintTimerRef = useRef<number | null>(null);
  const stabilizerRef = useRef(new CornerStabilizer());
  const detectionCanvasRef = useRef<HTMLCanvasElement | null>(null);
  // Size of the detection canvas the stabilizer's corners were measured in.
  const detectionSizeRef = useRef<Size | null>(null);

  const cancelLoop = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }, []);

  const releaseCamera = useCallback(() => {
    cancelLoop();
    stopStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, [cancelLoop]);

  // Set once the admin closes, so a camera that finishes opening afterwards
  // (before the parent unmounts us) is stopped instead of going live.
  const closedRef = useRef(false);

  const handleClose = useCallback(() => {
    closedRef.current = true;
    releaseCamera();
    onClose();
  }, [releaseCamera, onClose]);

  const showHint = useCallback((message: string) => {
    setHint(message);
    if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => setHint(null), HINT_DURATION_MS);
  }, []);

  // Acquire OpenCV + camera once per session; release everything on unmount.
  useEffect(() => {
    let cancelled = false;

    const streamPromise: Promise<MediaStream> = navigator.mediaDevices?.getUserMedia
      ? navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } } })
      : Promise.reject(new Error("Camera API unavailable"));

    Promise.all([loadOpenCv(), streamPromise]).then(
      ([cv, stream]) => {
        if (cancelled || closedRef.current) {
          stopStream(stream);
          return;
        }
        cvRef.current = cv;
        streamRef.current = stream;
        setPhase("live");
      },
      (err) => {
        // If the camera opened but OpenCV failed (or vice versa), make sure a
        // granted stream doesn't keep the camera light on.
        streamPromise.then(stopStream, () => {});
        if (!cancelled) {
          const reason = err instanceof Error ? err.message : String(err);
          console.error("Card scanner fell back to native picker:", err);
          setFallbackReason(reason);
          setPhase("fallback");
        }
      },
    );

    return () => {
      cancelled = true;
      releaseCamera();
      if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    };
  }, [releaseCamera]);

  // Same conventions as components/ui/Modal.tsx: focus moves into the dialog
  // and back to the opener on close; body scroll is locked; Escape closes.
  // Focus/scroll live in a mount-only effect so a new onClose identity from
  // the parent doesn't bounce focus around.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    // Save whatever the body's overflow already was (e.g. "hidden", set by
    // an ancestor Modal.tsx dialog like EditListingModal) and restore that
    // exact value on close, instead of always resetting to "" - otherwise
    // closing the scanner over an already-open edit modal would unlock
    // scroll on the page behind it while that modal is still open.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      opener?.focus?.();
    };
  }, []);

  useEffect(() => {
    // Registered on the capture phase and stopped here (not just prevented
    // from bubbling to React) so a single Escape press never also reaches
    // Modal.tsx's own bubble-phase document listener when the scanner is
    // opened from inside another dialog (e.g. EditListingModal) - otherwise
    // one Escape would close both dialogs at once, discarding the outer
    // form's unsaved state.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        handleClose();
      }
    };
    document.addEventListener("keydown", onKey, { capture: true });
    return () => document.removeEventListener("keydown", onKey, { capture: true });
  }, [handleClose]);

  // The <video> stays mounted through "live" and "reviewing", so attaching
  // the stream once on mount is enough; Retake never touches getUserMedia.
  const attachVideo = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      el.play().catch(() => {});
    }
  }, []);

  // Live detection loop. Runs only while phase === "live"; leaving "live"
  // (capture, close, unmount) cancels it via this effect's cleanup.
  useEffect(() => {
    if (phase !== "live") return;
    const cv = cvRef.current;
    if (!cv) return;

    // Each live session starts with an empty history, so corners from before
    // a capture/retake can never be reused.
    stabilizerRef.current = new CornerStabilizer();
    setHasCard(false);
    let lastHasCard = false;

    if (!detectionCanvasRef.current) {
      const canvas = document.createElement("canvas");
      // cv.imread reads pixels back every frame.
      canvas.getContext("2d", { willReadFrequently: true });
      detectionCanvasRef.current = canvas;
    }
    const detectionCanvas = detectionCanvasRef.current;

    const tick = () => {
      rafRef.current = requestAnimationFrame(tick);
      const video = videoRef.current;
      const overlay = overlayRef.current;
      if (!video || !overlay || video.readyState < video.HAVE_CURRENT_DATA || !video.videoWidth) return;

      const videoSize = { width: video.videoWidth, height: video.videoHeight };
      const scale = Math.min(1, DETECTION_MAX_DIMENSION / Math.max(videoSize.width, videoSize.height));
      const detectionSize = {
        width: Math.round(videoSize.width * scale),
        height: Math.round(videoSize.height * scale),
      };
      if (detectionCanvas.width !== detectionSize.width) detectionCanvas.width = detectionSize.width;
      if (detectionCanvas.height !== detectionSize.height) detectionCanvas.height = detectionSize.height;
      const detectionCtx = detectionCanvas.getContext("2d");
      if (!detectionCtx) return;
      detectionCtx.drawImage(video, 0, 0, detectionSize.width, detectionSize.height);

      let corners: Corners | null = null;
      try {
        corners = detectCardCorners(cv, detectionCanvas);
      } catch {
        corners = null;
      }
      const stabilizer = stabilizerRef.current;
      stabilizer.push(corners);
      detectionSizeRef.current = detectionSize;

      const current = stabilizer.current();
      if ((current !== null) !== lastHasCard) {
        lastHasCard = current !== null;
        setHasCard(lastHasCard);
      }
      drawOutline(overlay, video, videoSize, detectionSize, current, stabilizer.isStable());
    };
    rafRef.current = requestAnimationFrame(tick);

    return cancelLoop;
  }, [phase, cancelLoop]);

  // Paint the warped result into the visible review canvas.
  useEffect(() => {
    const target = reviewCanvasRef.current;
    if (phase !== "reviewing" || !result || !target) return;
    target.width = result.width;
    target.height = result.height;
    target.getContext("2d")?.drawImage(result, 0, 0);
  }, [phase, result]);

  const handleCapture = () => {
    setCaptureError(null);
    const cv = cvRef.current;
    const video = videoRef.current;
    const corners = stabilizerRef.current.current();
    const detectionSize = detectionSizeRef.current;
    if (!corners || !detectionSize || !cv || !video || !video.videoWidth) {
      showHint("Hold the card steady");
      return;
    }

    const frameSize = { width: video.videoWidth, height: video.videoHeight };
    const frame = document.createElement("canvas");
    frame.width = frameSize.width;
    frame.height = frameSize.height;
    const ctx = frame.getContext("2d");
    if (!ctx) {
      showHint("Couldn't capture, try again");
      return;
    }
    ctx.drawImage(video, 0, 0, frameSize.width, frameSize.height);

    try {
      const warped = warpAndEnhanceCard(cv, frame, scaleCorners(corners, detectionSize, frameSize));
      setResult(warped);
      setPhase("reviewing");
    } catch {
      showHint("Couldn't capture, try again");
    }
  };

  const handleRetake = () => {
    setCaptureError(null);
    setResult(null);
    setPhase("live");
  };

  // Awaits onCapture's upload before returning to the live view, and keeps
  // the review (this confirmed scan's result canvas) on screen if it
  // rejects, with the failure shown right here, so the admin sees it while
  // the scanner is still open instead of only on a page-level banner
  // underneath this full-screen modal (see finding "Important #1").
  const handleConfirm = () => {
    if (!result || confirming) return;
    setConfirming(true);
    setCaptureError(null);
    result.toBlob(
      (blob) => {
        if (!blob) {
          setConfirming(false);
          showHint("Couldn't save the scan, try again");
          return;
        }
        const file = new File([blob], `scan-${Date.now()}.jpg`, { type: "image/jpeg" });
        Promise.resolve()
          .then(() => onCapture(file))
          .then(() => {
            setConfirming(false);
            setResult(null);
            setPhase("live");
          })
          .catch((err: unknown) => {
            setConfirming(false);
            setCaptureError(
              err instanceof Error && err.message ? err.message : "Upload failed - try scanning again.",
            );
          });
      },
      "image/jpeg",
      JPEG_QUALITY,
    );
  };

  // Same await-and-surface-inline treatment as handleConfirm, for the
  // no-camera fallback path.
  const handleFilePicked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || confirming) return;
    setConfirming(true);
    setCaptureError(null);
    Promise.resolve()
      .then(() => onCapture(file))
      .then(() => setConfirming(false))
      .catch((err: unknown) => {
        setConfirming(false);
        setCaptureError(
          err instanceof Error && err.message ? err.message : "Upload failed - try scanning again.",
        );
      });
  };

  const showCamera = phase === "live" || phase === "reviewing";

  // Rendered into document.body (not wherever the caller mounts us) so this
  // fixed inset-0 overlay always covers the full viewport, even when the
  // caller sits inside another dialog whose panel (Modal.tsx's `.glass`,
  // which sets backdrop-filter) would otherwise become our CSS containing
  // block and clip us to that panel's bounds (see finding "Important #2").
  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Card scanner"
      tabIndex={-1}
      className="anim-fade fixed inset-0 z-50 flex flex-col bg-navy-950 text-ivory outline-none"
    >
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-base font-semibold">Scan card</h2>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close scanner"
          className="rounded-full p-2 text-ivory/80 transition-colors hover:bg-ivory/10 hover:text-ivory"
        >
          <X size={20} />
        </button>
      </div>

      <div className="relative min-h-0 flex-1">
        {showCamera && (
          <div className={phase === "reviewing" ? "invisible absolute inset-0" : "absolute inset-0"}>
            <video
              ref={attachVideo}
              muted
              playsInline
              autoPlay
              className="h-full w-full object-contain"
            />
            <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full" />
            {phase === "live" && !hasCard && (
              <p className="absolute inset-x-0 top-4 text-center text-sm text-ivory/90 drop-shadow">
                Position a single card in the frame
              </p>
            )}
          </div>
        )}

        {phase === "reviewing" && (
          <div className="absolute inset-0 flex items-center justify-center p-4">
            <canvas
              ref={reviewCanvasRef}
              aria-label="Scanned card preview"
              className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
            />
          </div>
        )}

        {phase === "initializing" && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-ivory/80">
            Starting camera…
          </div>
        )}

        {phase === "fallback" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="max-w-sm text-sm text-ivory/90">
              The live scanner isn&apos;t available on this device (camera blocked or unavailable).
              You can still take a photo with your camera app.
            </p>
            {fallbackReason && <p className="max-w-sm text-xs text-ivory/50">Details: {fallbackReason}</p>}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={handleFilePicked}
            />
          </div>
        )}

        {hint && (
          <p
            role="status"
            className="absolute inset-x-0 bottom-4 mx-auto w-fit rounded-full bg-navy-950/80 px-4 py-2 text-sm text-gold"
          >
            {hint}
          </p>
        )}
      </div>

      {captureError && (
        <p role="alert" className="px-4 pb-2 text-center text-sm text-sold">
          {captureError}
        </p>
      )}

      <div className="flex items-center justify-center gap-3 px-4 py-4">
        {phase === "live" && (
          <Button type="button" variant="gold" onClick={handleCapture} className="min-w-40">
            <Camera size={18} /> Capture
          </Button>
        )}
        {phase === "reviewing" && (
          <>
            <Button type="button" variant="outline" onClick={handleRetake} className="text-ivory" disabled={confirming}>
              Retake
            </Button>
            <Button type="button" variant="gold" onClick={handleConfirm} disabled={confirming}>
              {confirming ? "Saving..." : "Confirm"}
            </Button>
          </>
        )}
        {phase === "fallback" && (
          <>
            <Button type="button" variant="gold" onClick={() => fileInputRef.current?.click()} disabled={confirming}>
              <Camera size={18} /> {confirming ? "Saving..." : "Take Photo"}
            </Button>
            <Button type="button" variant="outline" onClick={handleClose} className="text-ivory">
              Done
            </Button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

// Draws the detected quad on the overlay, mapping detection-canvas corners
// onto the video's on-screen content box (object-contain letterboxing).
function drawOutline(
  overlay: HTMLCanvasElement,
  video: HTMLVideoElement,
  videoSize: Size,
  detectionSize: Size,
  corners: Corners | null,
  stable: boolean,
) {
  const dpr = window.devicePixelRatio || 1;
  const boxWidth = video.clientWidth;
  const boxHeight = video.clientHeight;
  const pixelWidth = Math.round(boxWidth * dpr);
  const pixelHeight = Math.round(boxHeight * dpr);
  if (overlay.width !== pixelWidth) overlay.width = pixelWidth;
  if (overlay.height !== pixelHeight) overlay.height = pixelHeight;

  const ctx = overlay.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  if (!corners) return;

  const fit = Math.min(boxWidth / videoSize.width, boxHeight / videoSize.height);
  const displayed = { width: videoSize.width * fit, height: videoSize.height * fit };
  const offsetX = (boxWidth - displayed.width) / 2;
  const offsetY = (boxHeight - displayed.height) / 2;
  const points = scaleCorners(corners, detectionSize, displayed);

  ctx.setTransform(dpr, 0, 0, dpr, dpr * offsetX, dpr * offsetY);
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.lineJoin = "round";
  ctx.lineWidth = stable ? 4 : 2;
  ctx.strokeStyle = stable ? OUTLINE_STABLE : OUTLINE_UNSTABLE;
  ctx.setLineDash(stable ? [] : [10, 8]);
  if (stable) {
    ctx.fillStyle = "rgba(212, 175, 55, 0.15)";
    ctx.fill();
  }
  ctx.stroke();
}
