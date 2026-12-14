/** TikTok usernames: letters, numbers, dots and underscores, 2-24 characters (no spaces). */
const TIKTOK_HANDLE = /^[A-Za-z0-9._]{2,24}$/;

/**
 * Accepts what a seller is likely to paste - "mypage", "@mypage" or a link such as https://www.tiktok.com/@mypage?lang=en - and returns the
 * bare username, "" when left empty, or null when it isn't a valid TikTok username.
 */
export function normalizeTikTokHandle(input: string): string | "" | null {
  let value = input.trim();
  if (value === "") return "";
  const fromLink = value.match(/tiktok\.com\/@?([^/?#\s]+)/i);
  if (fromLink) value = fromLink[1];
  value = value.replace(/^@+/, "");
  return TIKTOK_HANDLE.test(value) ? value : null;
}

export const tiktokUrl = (handle: string): string => `https://www.tiktok.com/@${handle}`;
