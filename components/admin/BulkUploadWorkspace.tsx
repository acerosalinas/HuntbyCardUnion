"use client";

import { useState } from "react";
import { BulkUploadDropzone } from "@/components/admin/BulkUploadDropzone";
import { RapidFillQueue } from "@/components/admin/RapidFillQueue";
import { CardScannerModal } from "@/components/admin/CardScannerModal";
import { uploadSingleCardImage } from "@/lib/uploadSingleCardImage";
import { createDraftCards } from "@/app/admin/cardActions";
import { extractErrorMessage } from "@/lib/utils";
import { CardItem } from "@/types/marketplace";

/** Drop zone until there's at least one draft to fill in, then the Rapid Fill queue editor. */
export function BulkUploadWorkspace({ initialDrafts }: { initialDrafts: CardItem[] }) {
  const [drafts, setDrafts] = useState(initialDrafts);
  const [scannerOpen, setScannerOpen] = useState(false);
  // Running record of scan uploads that failed, not a single string - a
  // later successful scan must never silently overwrite/clear an earlier
  // scan's failure (see finding "Important #1"). This is the page-level
  // record that survives after the scanner closes; CardScannerModal itself
  // already surfaces each failure inline, while it's still open, because
  // onCapture (handleScanCapture below) throws on failure and the modal
  // awaits it.
  const [failedScans, setFailedScans] = useState<string[]>([]);

  // One draft per confirmed scan, created immediately (not batched at the
  // end) - so closing the scanner mid-sequence never loses a card the admin
  // already confirmed. The modal is rendered below, outside the
  // Dropzone/RapidFillQueue either/or branch, so the very first confirmed
  // scan (which flips drafts.length from 0 to 1 and swaps that branch) never
  // unmounts the modal out from under the admin.
  //
  // CardScannerModal awaits onCapture and surfaces a rejection inline next
  // to Confirm/Retake while it's still open - so a failure here must throw,
  // not just record it and return, or the modal would have nothing to catch
  // and the admin could close the scanner believing every confirmed scan
  // saved when one silently didn't.
  const handleScanCapture = async (file: File) => {
    const result = await uploadSingleCardImage(file);
    if (!result.url) {
      const message = result.error ?? "Failed to upload image";
      setFailedScans((prev) => [...prev, message]);
      throw new Error(message);
    }
    try {
      const [draft] = await createDraftCards([result.url]);
      setDrafts((prev) => [...prev, draft]);
    } catch (err) {
      const message = extractErrorMessage(err) ?? "Failed to save scanned card";
      setFailedScans((prev) => [...prev, message]);
      throw err;
    }
  };

  return (
    <>
      {failedScans.length > 0 && (
        <p className="text-sm text-sold">
          {failedScans.length} scanned card{failedScans.length > 1 ? "s" : ""} failed to save and{" "}
          {failedScans.length > 1 ? "aren't" : "isn't"} in the queue below (last error: {failedScans[failedScans.length - 1]}).
        </p>
      )}
      {drafts.length === 0 ? (
        <BulkUploadDropzone onCreated={setDrafts} onScan={() => setScannerOpen(true)} />
      ) : (
        <RapidFillQueue initialDrafts={drafts} />
      )}
      <CardScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} onCapture={handleScanCapture} />
    </>
  );
}
