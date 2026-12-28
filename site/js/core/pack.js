// Small things packed into the address of a page, so that they survive a reload and can be sent to others.
export const pack = (x) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(x))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
/** The other way round, or null for anything that is not such a packet. */
export function unpack(s) {
  try {
    const raw = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
}
