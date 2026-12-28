/* What a new version has to look like before it is written to the user's disk. No browser APIs, so it can be unit tested.
   A release is one file: { version, files: { path: text } }. One download, so old and new files cannot get mixed up. */

const VERSION = /^\d{1,5}(\.\d{1,5}){1,3}$/;
const PATH = /^(?!.*(^|\/)\.)[\w.-]+(\/[\w.-]+)*$/;      // plain names below the folder: no "..", no hidden files, nothing absolute

/** Is a newer than b? 0.10.0 is newer than 0.9.9. */
export function isNewer(a, b) {
  const [x, y] = [a, b].map((v) => String(v).split('.').map(Number));
  for (let i = 0; i < 4; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** The release if it is complete and really this extension, otherwise null. */
export function cleanRelease(r, name) {
  if (!r || typeof r !== 'object' || !VERSION.test(r.version) || !r.files || typeof r.files !== 'object') return null;
  const files = Object.entries(r.files);
  if (files.length > 500 || !files.every(([path, text]) => PATH.test(path) && typeof text === 'string')) return null;
  let manifest;
  try { manifest = JSON.parse(r.files['manifest.json']); } catch { return null; }
  if (manifest?.name !== name || manifest.version !== r.version) return null;
  return { version: r.version, files };
}
