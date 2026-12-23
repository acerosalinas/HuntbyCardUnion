"use client";

import { useState } from "react";
import { BulkUploadDropzone } from "@/components/admin/BulkUploadDropzone";
import { RapidFillQueue } from "@/components/admin/RapidFillQueue";
import { CardItem } from "@/types/marketplace";

/** Drop zone until there's at least one draft to fill in, then the Rapid Fill queue editor. */
export function BulkUploadWorkspace({ initialDrafts }: { initialDrafts: CardItem[] }) {
  const [drafts, setDrafts] = useState(initialDrafts);
  return drafts.length === 0 ? <BulkUploadDropzone onCreated={setDrafts} /> : <RapidFillQueue initialDrafts={drafts} />;
}
