import { normalizeImageFile } from "@/lib/imageNormalize";
import { checkImageTypeClientSide } from "@/lib/imageAccept";
import { uploadCardImages } from "@/app/admin/cardActions";

/**
 * Runs one file through the same normalize -> check -> upload pipeline every
 * other card image upload uses (see InventoryForm / BulkUploadDropzone), so
 * callers like the card scanner don't duplicate that logic.
 */
export async function uploadSingleCardImage(
  file: File,
): Promise<{ url: string; error: null } | { url: null; error: string }> {
  const normalized = await normalizeImageFile(file);

  const typeError = checkImageTypeClientSide(normalized);
  if (typeError) return { url: null, error: typeError };

  const formData = new FormData();
  formData.append("files", normalized);
  const urls = await uploadCardImages(formData);
  return { url: urls[0], error: null };
}
