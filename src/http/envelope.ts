/** Shared success envelope for every HTTP route. */
export function envelope<T>(data: T): { readonly ok: true; readonly data: T } {
  return { ok: true, data };
}
