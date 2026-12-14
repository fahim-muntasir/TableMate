/**
 * Flips the first signature character of a signed guest cookie. The final
 * base64url character can share decoded bytes with another character because
 * its low bits are unused, so tampering at the end is not reliably invalid.
 */
export function tamperCookieSignature(cookie: string): string {
  const signatureStart = cookie.lastIndexOf('.') + 1;

  if (signatureStart === 0 || signatureStart >= cookie.length) {
    throw new Error('expected a signed guest cookie');
  }

  const current = cookie[signatureStart] ?? 'A';
  const replacement = current === 'A' ? 'B' : 'A';

  return `${cookie.slice(0, signatureStart)}${replacement}${cookie.slice(
    signatureStart + 1,
  )}`;
}
