/** `@handle` for use inside a sentence, or `friend` when the person has no handle yet (same as web). */
export function atHandle(handle: string | null | undefined): string {
  return handle ? `@${handle}` : 'friend';
}
