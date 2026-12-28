/* Everything that decides what a pasted link is, and which site it belongs to. No browser APIs, so it can be unit tested. */

export const MAX_URL = 2000;

/** Turns pasted text into a link the room can use: { url, host } or { error }. */
export function parseVideoUrl(text) {
  let raw = String(text ?? '').trim();
  if (!raw) return { error: 'Paste a link first.' };
  if (raw.length > MAX_URL) return { error: 'That link is too long.' };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = 'https://' + raw;   // "youtube.com/watch?v=..." without the scheme
  let u;
  try { u = new URL(raw); } catch { return { error: 'That is not a valid link.' }; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { error: 'Only http and https links can be added.' };
  if (u.username || u.password) return { error: 'Links with a user name or password cannot be shared.' };
  if (!u.hostname.includes('.') && u.hostname !== 'localhost') return { error: 'That is not a valid link.' };
  if (inSite(u.hostname, 'twitter.com')) u.host = 'x.com';         // twitter.com only leads there, and needs a permission of its own
  if (u.href.length > MAX_URL) return { error: 'That link is too long.' };
  return { url: u.href, host: u.hostname };
}

/** The host name belongs to the site: the same domain, or one below it. */
export const inSite = (host, site) => host === site || host.endsWith('.' + site);

/** The site a link counts as: the listed one if there is one, otherwise its own host name. */
export function siteOf(host, sites) {
  return sites.find((s) => inSite(host, s)) ?? host.replace(/^www\./, '');
}

/** May this link skip the host's approval? Listed sites only count over https. */
export function isListed(url, sites) {
  const u = new URL(url);
  return u.protocol === 'https:' && sites.some((s) => inSite(u.hostname, s));
}

/** The permission Chrome has to grant before the extension may touch a site. */
export function accessPattern(site) {
  const plain = site === 'localhost' || /^[\d.]+$/.test(site) || site.startsWith('[');
  return plain ? `*://${site}/*` : `*://*.${site}/*`;
}

/* Parameters that name the video. Others (time, playlist, tracking) come and go while the same video is open. */
const VIDEO_PARAMS = ['v', 'viewkey', 'video', 'video_id', 'id'];

/** Identifies the page of a video, to notice that somebody walked away from it. */
export function pageKey(href) {
  const u = new URL(href);
  const post = inSite(u.hostname, 'x.com') && u.pathname.match(/\/status\/\d+/);   // the same post, also with its video opened large
  if (post) return 'x.com' + post[0];
  const ids = VIDEO_PARAMS.filter((p) => u.searchParams.has(p)).map((p) => `${p}=${u.searchParams.get(p)}`);
  return u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '') + (ids.length ? '?' + ids.join('&') : '');
}
