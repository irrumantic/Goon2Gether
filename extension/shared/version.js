/* Version numbers, as in the manifest: "0.10.0". */
export const isVersion = (v) => typeof v === 'string' && /^\d{1,5}(\.\d{1,5}){1,3}$/.test(v);

/** Is a newer than b? 0.10.0 is newer than 0.9.9. */
export function isNewer(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 4; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}
