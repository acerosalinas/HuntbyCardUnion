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
  const [scanError, setScanError] = useState<string | null>(null);

  // One draft per confirmed scan, created immediately (not batched at the
  // end) - so closing the scanner mid-sequence never loses a card the admin
  // already confirmed. The modal is rendered below, outside the
  // Dropzone/RapidFillQueue either/or branch, so the very first confirmed
  // scan (which flips drafts.length from 0 to 1 and swaps that branch) never
  // unmounts the modal out from under the admin.
  //
  // CardScannerModal doesn't await onCapture - it fires this and immediately
  // returns to the live camera view - so any failure here has to be caught
  // and surfaced via scanError ourselves, or it would be a silent unhandled
  // rejection with no feedback and the scanner would look like it swallowed
  // the scan.
  const handleScanCapture = async (file: File) => {
    setScanError(null);
    try {
      const result = await uploadSingleCardImage(file);
      if (!result.url) {
        setScanError(result.error);
        return;
      }
      const [draft] = await createDraftCards([result.url]);
      setDrafts((prev) => [...prev, draft]);
    } catch (err) {
      setScanError(extractErrorMessage(err) ?? "Failed to save scanned card");
    }
  };

  return (
    <>
      {scanError && <p className="text-sm text-sold">{scanError}</p>}
      {drafts.length === 0 ? (
        <BulkUploadDropzone onCreated={setDrafts} onScan={() => setScannerOpen(true)} />
      ) : (
        <RapidFillQueue initialDrafts={drafts} />
      )}
      <CardScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} onCapture={handleScanCapture} />
    </>
  );
}
