import test from 'node:test';
import assert from 'node:assert/strict';
import { accessPattern, isListed, pageKey, parseVideoUrl, siteOf } from '../../extension/shared/urls.js';
import { DEFAULT_SITES } from '../../extension/shared/sites.js';

test('links are accepted with and without the scheme', () => {
  assert.equal(parseVideoUrl(' youtube.com/watch?v=abc ').url, 'https://youtube.com/watch?v=abc');
  assert.equal(parseVideoUrl('http://example.com/a').url, 'http://example.com/a');
});
test('anything that is not a web link is refused', () => {
  for (const bad of ['', '   ', 'hello', 'javascript:alert(1)', 'file:///etc/passwd', 'chrome://settings', 'data:text/html,x',
    'https://user:secret@example.com/', 'https://' + 'a'.repeat(2100) + '.com', null, undefined, {}])
    assert.ok(parseVideoUrl(bad).error, String(bad));
});
test('only the listed domains and their subdomains skip the approval', () => {
  const ok = (u) => isListed(u, DEFAULT_SITES);
  assert.ok(ok('https://www.youtube.com/watch?v=1') && ok('https://m.youtube.com/') && ok('https://es.pornhub.com/view_video.php?viewkey=1'));
  for (const fake of ['https://notyoutube.com/', 'https://youtube.com.evil.net/', 'https://evil.net/youtube.com', 'https://evil.net/?u=https://youtube.com',
    'http://youtube.com/watch?v=1', 'https://youtube.com@evil.net/']) assert.ok(!ok(fake), fake);
});
test('a link belongs to its listed site, or to its own host', () => {
  assert.equal(siteOf('m.youtube.com', DEFAULT_SITES), 'youtube.com');
  assert.equal(siteOf('www.example.com', DEFAULT_SITES), 'example.com');
});
test('access is asked for one site only', () => {
  assert.equal(accessPattern('youtube.com'), '*://*.youtube.com/*');
  assert.equal(accessPattern('localhost'), '*://localhost/*');
  assert.equal(accessPattern('192.168.1.4'), '*://192.168.1.4/*');
});
test('the page of a video stays the same while its time or playlist changes', () => {
  const k = pageKey('https://www.youtube.com/watch?v=abc');
  assert.equal(pageKey('https://youtube.com/watch?v=abc&t=30s&list=x#top'), k);
  assert.notEqual(pageKey('https://www.youtube.com/watch?v=other'), k);
  assert.notEqual(pageKey('https://www.youtube.com/'), k);
});
test('links from twitter.com become links to x.com', () => {
  assert.deepEqual(parseVideoUrl('https://mobile.twitter.com/a/status/12?s=20'), { url: 'https://x.com/a/status/12?s=20', host: 'x.com' });
  assert.equal(parseVideoUrl('https://nottwitter.com/a').host, 'nottwitter.com');
});
test('every site on the list lets its own videos through', () => {
  for (const u of ['https://twitter.com/a/status/1', 'https://x.com/a/status/1', 'https://rule34video.com/video/1/x/', 'https://pmvhaven.com/video/x', 'https://www.iwara.tv/video/x',
    'https://rule34.xxx/index.php?page=post&s=view&id=1', 'https://gelbooru.com/index.php?page=post&s=view&id=1', 'https://danbooru.donmai.us/posts/1'])
    assert.ok(isListed(parseVideoUrl(u).url, DEFAULT_SITES), u);
});
test('two posts of a site with one address for all of them are two pages', () => {
  const post = (id) => pageKey('https://gelbooru.com/index.php?page=post&s=view&tags=x&id=' + id);
  assert.notEqual(post(1), post(2));
});
test('opening the video of a post large does not leave the post', () => {
  assert.equal(pageKey('https://x.com/a/status/12/video/1'), pageKey('https://x.com/a/status/12?s=20'));
  assert.notEqual(pageKey('https://x.com/a/status/12'), pageKey('https://x.com/a/status/13'));
  assert.notEqual(pageKey('https://x.com/a'), pageKey('https://x.com/a/status/12'));
});
