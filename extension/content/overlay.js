/* What the extension draws in the watch tab: messages, the box to write one, the ready check and "Click for sound".
   It is a popover, because only the browser's top layer shows over a fullscreen player. The shadow root is closed, so
   the page can see that there is a layer, but not what it says. */
globalThis.G2GOverlay ??= (() => {
  const SHOWN = 8000, MOST = 4;
  const CARD = 'box-sizing:border-box;max-width:100%;padding:10px 14px;border-radius:12px;background:#17151df0;color:#f1eef8;font:15px/1.4 system-ui,sans-serif;overflow-wrap:anywhere;box-shadow:0 4px 16px #0008;';
  let layer = null, top = null, list = null;
  const parts = {};           // what stands at the top: check, sound, write

  function el(tag, css, text) { const e = document.createElement(tag); e.style.cssText = css; if (text != null) e.textContent = text; return e; }

  function open() {
    if (layer) return;
    layer = document.createElement('div');
    layer.popover = 'manual';
    layer.style.cssText = 'all:initial;position:fixed;inset:0;width:auto;height:auto;margin:0;padding:0;border:0;background:none;overflow:hidden;pointer-events:none';
    top = el('div', 'position:absolute;top:16px;left:16px;right:16px;display:flex;flex-direction:column;align-items:center;gap:8px');
    list = el('div', 'position:absolute;left:16px;bottom:72px;width:min(340px,calc(100% - 32px));display:flex;flex-direction:column;align-items:flex-start;gap:6px');
    for (const box of [top, list]) box.setAttribute('aria-live', 'polite');
    list.setAttribute('role', 'region'); list.setAttribute('aria-label', 'Messages from your Goon2Gether room');
    layer.attachShadow({ mode: 'closed' }).append(top, list);
    document.documentElement.append(layer);
    layer.showPopover();
  }
  function tidy() { if (layer && !top.childElementCount && !list.childElementCount) { layer.remove(); layer = null; } }
  document.addEventListener('fullscreenchange', () => { if (layer) { layer.hidePopover(); layer.showPopover(); } });   // back on top

  /** Only a real click counts, not one the page makes up. */
  function button(text, onClick) {
    const b = el('button', 'font:600 16px system-ui,sans-serif;padding:12px 20px;border:0;border-radius:24px;background:#7c3aed;color:#fff;cursor:pointer;pointer-events:auto;box-shadow:0 4px 16px #0008', text);
    b.type = 'button';
    b.addEventListener('click', (e) => { if (e.isTrusted) onClick(); });
    return b;
  }

  function put(name, children) {
    parts[name]?.remove(); delete parts[name];
    if (children) {
      open();
      parts[name] = el('div', 'display:flex;flex-direction:column;align-items:center;gap:8px;max-width:100%');
      parts[name].append(...children);
      top.append(parts[name]);
    }
    tidy();
  }

  return {
    /** A message. It goes away by itself and never catches a click; the chat in the side panel keeps it. */
    toast(who, text) {
      open();
      while (list.childElementCount >= MOST) list.firstElementChild.remove();
      const card = el('div', CARD + 'display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden');
      if (who) card.append(el('strong', 'color:#c4b5fd', who + ' '));
      card.append(text);
      list.append(card);
      setTimeout(() => { card.remove(); tidy(); }, SHOWN);
    },
    sound(onClick) { put('sound', onClick && [button('Click for sound', onClick)]); },
    /** text, and a button if there is something to do */
    check(text, label, onClick) { put('check', text && [el('div', CARD, text), ...(label ? [button(label, onClick)] : [])]); },
    /** The box to write a message, a page of the extension in a frame. onFail: this page does not allow it */
    write(on, onFail) {
      if (!on) { put('write', null); return focus(); }
      if (parts.write) return parts.write.querySelector('iframe').focus();
      const box = el('iframe', 'width:min(560px,calc(100vw - 32px));height:56px;border:0;border-radius:12px;pointer-events:auto;box-shadow:0 4px 16px #0008;background:#17151d');
      box.title = 'Write to your Goon2Gether room';
      const late = setTimeout(() => { put('write', null); onFail(); }, 3000);
      box.addEventListener('load', () => { clearTimeout(late); box.focus(); });
      box.src = chrome.runtime.getURL('content/write.html');
      put('write', [box]);
    },
    get writing() { return !!parts.write; },
    clear() { for (const name of Object.keys(parts)) put(name, null); list?.replaceChildren(); tidy(); },
  };
})();
