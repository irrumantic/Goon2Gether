/* Runs in the watch tab only. On the host's side it reports what the video does; on a guest's side it keeps the video
   where the host's is. It never reads anything of the page but its address, its title and its <video> elements. */
(() => {
  if (globalThis.__goon2gether) return;              // already in this frame
  /* The page belonged to an earlier video and is used again. Only on request: while the next page loads, the old one has to stay silent. */
  globalThis.__goon2gether = { wake() { if (stopped || !port) connect(); } };

  const D = globalThis.G2GDrift, overlay = globalThis.G2GOverlay, TOP = window === top, TICK = 200, REPORT = 500;
  let port = null, video = null, role = { active: false, host: false, may: false }, target = null, stopped = false;
  let trying = false, away = false, correcting = false, jumpedAt = 0, measuring = 0, lead = 0.15, lastReport = 0, lastState = 0, lastInput = 0, lastPage = '', lastArea = 0;
  let mutedByUs = false, started = false, check = null, startAt = 0;
  let ranAt = 0, held = false, slider = false, handAt = 0, intent = null, intentTimer = 0, mine = null;               // mine: what this guest has just done for everybody

  const post = (m) => { try { port?.postMessage(m); } catch { port = null; } };

  function connect() {
    try { port?.disconnect(); } catch { /* it was gone already */ }
    const p = port = chrome.runtime.connect({ name: 'player' });
    stopped = false; started = false; away = false; lastArea = 0;
    p.onDisconnect.addListener(() => { if (p === port) { port = null; quiet(); } });
    p.onMessage.addListener((m) => {
      if (p !== port) return;
      if (m.t === 'stop') { stopped = true; if (m.pause) video?.pause(); quiet(); }
      if (m.t === 'role') { role = { active: m.active, host: !!m.host, may: !!m.may }; startAt = m.start || 0; if (m.active) setCheck(m.check); else quiet(); }
      if (m.t === 'may') { role.may = m.on; away = false; }
      if (m.t === 'do' && role.active) obey(m);
      if (m.t === 'target') target = m.target;
      if (m.t === 'check' && role.active) setCheck(m.check, m.start);
      if (m.t === 'toast' && role.active) overlay.toast(m.who, m.text);
      if (m.t === 'write' && role.active) overlay.write(m.on && !overlay.writing, () => overlay.toast('', 'This page does not allow writing over the video. Use the side panel.'));
    });
    lastPage = '';
  }
  function quiet() { role = { active: false, host: false, may: false }; target = null; mine = null; intent = null; slider = false; clearTimeout(intentTimer); if (video) video.playbackRate = video.defaultPlaybackRate; check = null; overlay.clear(); }

  /* ----- which video ----- */

  const area = (v) => { const r = v.getBoundingClientRect(); return r.width >= 200 && r.height >= 100 ? Math.round(r.width * r.height) : 0; };
  function find() {
    let best = null, size = 0;
    for (const v of document.querySelectorAll('video')) { const a = area(v); if (a > size) { best = v; size = a; } }
    if (best && best !== video) { video = best; for (const e of ['play', 'pause', 'seeking', 'seeked', 'ratechange', 'waiting', 'playing', 'ended']) video.addEventListener(e, onVideo); }
    if (!best && !video?.isConnected) video = null;
    if (!video) size = 0;
    if (Math.abs(size - lastArea) > lastArea * 0.1) { lastArea = size; post({ t: 'video', area: size }); }
  }

  /* ----- our commands, and telling them from what the user does ----- */

  const commands = {};                               // event -> when we last caused it
  /** Was this event our doing? Each command explains one event. */
  function explained(type) { const t = commands[type] ?? 0; commands[type] = 0; return Date.now() - t < 2000; }
  function halt() { if (!video.paused) { commands.pause = Date.now(); video.pause(); } }
  function seek(pos) { commands.seeking = Date.now(); video.currentTime = pos; }
  function setRate(rate) { if (Math.abs(video.playbackRate - rate) > 0.001) { commands.ratechange = Date.now(); video.playbackRate = rate; } }

  /** What the user does outside the page: media keys, a headset, the small floating player. For going on, Chrome tells the page
      that somebody has done something. For pausing it does not, and sites also pause by themselves. So the first pause is undone
      with a word about it, and one more within seconds is meant. */
  let doubt = 0;
  function meant(type) {
    if (type === 'play') return navigator.userActivation.isActive;
    if (type !== 'pause' || role.host || !target?.playing || mine || away || check || video.readyState < 2 || !video.isConnected) return false;
    if (document.hidden && (video.muted || !video.webkitAudioDecodedByteCount)) return false;      // Chrome stops silent videos in the background
    const again = Date.now() - doubt < 5000;
    if (!again && Date.now() - doubt > 60000) overlay.toast('', `Something paused your video. If it was you, pause once more to stop it ${role.may ? 'for everybody' : 'for yourself'}.`);
    doubt = again ? 0 : Date.now();
    return again;
  }

  /** Did the user do this? Chrome hides clicks on its own video controls from the page. There, what counts is whether the page
      was used in the last seconds at all, or the user is in the middle of something. While its slider is dragged, the video is
      paused; it goes on when the slider is let go, however long that takes. */
  function byUser(type) {
    if (explained(type)) return false;
    const sliding = slider;
    if (type === 'play') slider = false;
    const now = Date.now();
    const yes = held || now - lastInput < 1000 || (video.controls && (sliding || navigator.userActivation.isActive || now - handAt < 1500)) || meant(type);
    if (yes) handAt = now;
    return yes;
  }

  function onVideo(e) {
    if (e.currentTarget !== video || !role.active || stopped) return;
    const byHand = byUser(e.type);
    if (role.host) {
      if (check && e.type === 'play') halt();
      if (e.type === 'ended') setTimeout(confirmEnd, 1500, video);
      if (e.type !== 'seeking') report();
    } else if (e.type === 'seeked' && measuring) { lead = Math.min(3, lead / 2 + (Date.now() - measuring) / 2000); measuring = 0; }   // how long this site needs for our jumps
    if (!byHand || check || video.ended) return;
    const playing = { play: true, pause: false }[e.type];
    if (away) { if (playing) { away = false; jumpedAt = 0; } return; }
    if (!role.may) { if (playing === false && target?.playing) { away = true; tellState('away'); } return; }    // without control, a guest still stops for themselves
    if (playing !== undefined && (role.host || playing !== (mine?.playing ?? !!target?.playing))) steer({ playing });
    if (e.type === 'seeking' && !(video.loop && video.currentTime < 0.5)) steer({ pos: true });                 // starting over is not a jump
    if (e.type === 'ratechange' && (role.host || Math.abs(video.playbackRate - (target?.rate ?? 1)) > 0.001)) steer({ rate: true });
  }

  /** The user has done something to the video, and may: it counts for everybody. Sent as soon as the hand is still. */
  function steer(change) {
    intent = { ...intent, ...change };
    if (video.controls && intent.pos && intent.playing === false) slider = true;
    if (!role.host && !intent.rate && target) setRate(target.rate);        // no correction while they are at it
    if (!role.host) mine = { playing: intent.playing ?? mine?.playing ?? !!target?.playing, until: Infinity };
    clearTimeout(intentTimer);
    intentTimer = setTimeout(sendIntent, 250);                             // a double click for fullscreen is over by then
  }
  function sendIntent() {
    // Still dragging? Chrome's own controls do not tell, but they pause the video meanwhile
    const dragging = held || (video?.controls && intent.pos && intent.playing === false && Date.now() - handAt < 1500);
    if (dragging) { intentTimer = setTimeout(sendIntent, 100); return; }
    const m = { ...intent };
    intent = null;
    if (!video || !role.active) { mine = null; return; }
    if (m.pos) m.pos = video.currentTime;
    if (m.rate) m.rate = video.playbackRate;
    if (!role.host && target) {                      // stopped and went on, or only held the key for double speed: nothing has changed
      if (m.playing === target.playing) delete m.playing;
      if (m.rate === target.rate) delete m.rate;
    }
    if (!Object.keys(m).length) { mine = null; return; }
    if (mine) mine.until = Date.now() + 3000;
    post({ t: 'steer', ...m });
  }
  /** Until the host's video has done the same, this one is not pulled back. */
  function agreed(now) {
    return target.playing === !video.paused && Math.abs(target.rate - video.playbackRate) < 0.01 && Math.abs(driftFrom(D.expected(target, now))) < 1.5;
  }
  function loops() { return video.loop && Number.isFinite(video.duration) && video.duration > 0; }
  function driftFrom(want) { const d = video.currentTime - want; return loops() ? D.around(d, video.duration) : d; }

  /** On the host's side: does what a guest did. */
  function obey(m) {
    if (!role.host || !video || check) return;
    if (Number.isFinite(m.rate)) setRate(m.rate);
    if (Number.isFinite(m.pos)) seek(m.pos);
    if (m.playing === true && video.paused) play();
    if (m.playing === false) halt();
  }

  /* ----- host ----- */

  /** Some sites play adverts in the same <video>. After an advert the element goes on; after the real end it stays at the end. */
  function confirmEnd(v) { if (v === video && v.ended && role.active && role.host) post({ t: 'ended' }); }

  function report() {
    const now = Date.now(), playing = !video.paused && !video.ended && !video.seeking && video.readyState >= 3;
    if (playing) ranAt = now;
    // a video that starts over needs a moment for that; everybody's does, so nobody has to stop and wait for the host's
    else if (loops() && !video.paused && video.currentTime < 0.5 && now - ranAt < 1500) return;
    lastReport = now;
    post({ t: 'report', pos: video.currentTime, at: now, rate: video.playbackRate, playing });
  }

  /* ----- guest ----- */

  function follow(now) {
    if (!target || away) return;
    if (mine) {
      if (intent || (now < mine.until && !agreed(now))) return tellState('sync', 0);
      mine = null;
    }
    let want = D.expected(target, now);
    if (video.readyState < 1) return tellState('loading');
    if (loops()) want %= video.duration;
    if (video.ended || (Number.isFinite(video.duration) && want >= video.duration)) return;                    // the next video is coming
    if (!target.playing) {
      halt();
      if (Math.abs(video.currentTime - want) > 0.1 && now - jumpedAt > 1000) { jumpedAt = 0; seek(want); }
      return tellState('sync', 0);
    }
    if (video.paused) return play();
    if (video.seeking || video.readyState < 3) return tellState('loading');
    const drift = driftFrom(want);
    const d = D.decide({ drift, base: target.rate, correcting, sinceJump: now - jumpedAt });
    if (d.jump) { jumpedAt = measuring = now; correcting = false; setRate(target.rate); seek(Math.max(0, want + lead * target.rate)); return tellState('catching', drift); }
    correcting = d.correcting;
    setRate(d.rate);
    tellState(Math.abs(drift) < 0.25 ? 'sync' : 'catching', drift);
  }

  /** Browsers refuse sound until the page was clicked. Then the video starts muted, so the picture is in step at once. */
  async function play() {
    if (trying) return;
    trying = true;
    commands.play = Date.now();
    try { await video.play(); } catch (e) {
      if (e.name === 'NotAllowedError' && !video.muted) {
        video.muted = true; mutedByUs = true;
        overlay.sound(() => { if (video) video.muted = false; mutedByUs = false; overlay.sound(null); });
        await video.play().catch(() => {});
      }
    }
    trying = false;
  }

  function tellState(phase, drift = null) {
    const now = Date.now();
    if (now - lastState < 1000 && phase === tellState.last) return;
    lastState = now; tellState.last = phase;
    post({ t: 'state', phase: mutedByUs && video?.muted && phase === 'sync' ? 'muted' : phase, drift });
  }

  /* ----- ready check: nobody's video runs until it is over ----- */

  function setCheck(c, start) {
    check = c ?? null;
    if (check) { away = false; mine = null; if (role.host && video) halt(); }
    else if (start && role.host && video) play();
    if (!check) return overlay.check(null);
    const names = check.missing.join(', ') + (check.more ? ` and ${check.more} more` : '');
    if (!check.ready) overlay.check('Ready? The video starts when everybody is.', 'I\u2019m ready', () => post({ t: 'ready', on: true }));
    else overlay.check(`You are ready. Waiting for ${names}`, role.may && 'Start now', () => post({ t: 'startNow' }));
  }

  /* ----- the clockwork ----- */

  for (const [e, down] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false], ['keydown']])
    addEventListener(e, (ev) => { if (ev.isTrusted) { lastInput = Date.now(); held = down ?? held; if (!held && intent) steer({}); } }, { capture: true, passive: true });
  addEventListener('blur', () => { held = false; });
  addEventListener('pageshow', (e) => { if (e.persisted && !port) connect(); });       // "back" revives the page without loading it

  setInterval(() => {
    if (!port || stopped) return;
    const page = location.href + '\n' + document.title;
    if (TOP && page !== lastPage) { lastPage = page; post({ t: 'page', href: location.href, title: document.title }); }
    find();
    if (!role.active || !video) return;
    const now = Date.now();
    if (role.host) {
      if (startAt && video.readyState >= 1) { seek(startAt); startAt = 0; }
      if (check) { started = true; halt(); }
      else if (!started) { started = true; if (video.paused) play(); }
      if (now - lastReport >= REPORT) report();
      tellState(video.paused ? 'paused' : video.readyState < 3 ? 'loading' : 'sync', null);
    } else follow(now);
  }, TICK);
  connect();
})();
