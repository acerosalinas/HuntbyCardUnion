import { normalizeImageFile } from "@/lib/imageNormalize";
import { checkImageTypeClientSide } from "@/lib/imageAccept";
import { extractErrorMessage } from "@/lib/utils";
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
  try {
    const urls = await uploadCardImages(formData);
    const url = urls[0];
    if (!url) return { url: null, error: "Failed to upload image" };
    return { url, error: null };
  } catch (err) {
    return { url: null, error: extractErrorMessage(err) ?? "Failed to upload image" };
  }
}
