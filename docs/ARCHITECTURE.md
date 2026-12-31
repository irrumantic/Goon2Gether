# Architecture

## The parts

```
 side panel  <-->  offscreen document  <-->  other people (WebRTC, through PeerJS)
 (buttons)         (the room)
                      |        \
             service worker     player script in the watch tab
             (tabs, permissions)
```

| Part | Files | Job |
|---|---|---|
| Rules | `extension/shared/` | Settings, people, rights, votes, chat, ready check, links, sites, queue, approvals, clock. No browser APIs, so they are unit tested. |
| Room | `extension/offscreen/room.js` | The state of the room and everything that connects the other parts. |
| Connection | `extension/offscreen/link.js` | Peer-to-peer messages. |
| Service worker | `extension/background.js` | Opens the watch tab and puts the player script into it. |
| Player | `extension/content/player.js`, `drift.js` | Reads the host's video, steers a guest's video. |
| Overlay | `extension/content/overlay.js`, `write.html` | Draws messages, the ready check, the sound button and the box to write in over the video. |
| New versions | `extension/updates.js`, `extension/shared/version.js` | Looks for a newer version and tells the user. |
| Panel | `extension/sidepanel/` | Shows the room, passes clicks on. |

**Why an offscreen document?** Chrome stops a service worker after about 30 seconds without work, and the side panel can be closed at any time. Either would end the connection. An offscreen document stays, but may only use `chrome.runtime`, so tabs and permissions go through the service worker.

## Who decides

The host's `RoomState` is the only one that counts. Guests send requests; the host checks each one and sends a snapshot of the room to everybody. A guest with a changed extension can therefore not approve anything, and not touch the video once the host has taken control from them. In the other direction, guests check what the host sends: links must be http or https, must belong to the site that is shown, and the site must be allowed in the guest's own browser before anything opens.

Text from other people is only ever written as text, never as HTML. Links in the chat are not clickable.

**Getting in.** Somebody with the code is connected before the host has decided, because the question itself needs the connection. Until then they are on `RoomState`'s waiting list: `toGuests` in `room.js` leaves them out of everything that is sent, and whatever they send is ignored. Always use `toGuests` for news about the room, not `link.broadcast`. Guests are not told who is waiting.

**Rights.** `person.rights` says what somebody may do; the list is in `settings.js`. `control`: play, pause, jumps, speed and the ready check. `videos`: which video is on, and the order of the queue. `add` and `chat`: what they say. Everybody has all of them at first. Approving links and people, removing others, rights and settings stay with the host. `RoomState.can()` decides. Somebody with `control` but without `videos` can still jump to the end of a video, after which the next one begins.

**Votes.** Only people without a right can vote for what it allows. More than half of the people who are present have to agree. The host counts as present but does not vote, because they can simply do it; so with one guest, a vote is no more than a request. Votes to pause or go on expire after 30 seconds.

**Names.** The host makes them unique, also against lookalikes with invisible characters, and removes brackets, so that nobody can pass for another person or for "(host)".

People have an id that is only valid in the room. The host keeps their connection ids to itself, because a guest who knew one could call another guest directly and learn their IP address.

## Messages

JSON text over one ordered connection between each guest and the host.

| From a guest | |
|---|---|
| `hello {v, name, ticket, last}` | First message. `v` is the protocol version and has to match. `ticket` and `last` only when coming back. |
| `end` | Goodbye. Without it, the place is kept for a while. |
| `vote {kind, on}` | `skip`, `pause` or `play`. |
| `add {url, now, pos}`, `remove {id}`, `withdraw {id}` | Queue, and taking back a link that waits for approval. |
| `say {text}` | A message for the chat. The host adds the name and the time, and limits how many come at once. |
| `ready {on}` | Answer to a ready check. |
| `play {id}`, `next {id}`, `move {id, step}`, `ask`, `startNow` | Queue and ready check, for people with the right. `next` names the video to leave, so that two people at once do not skip two. |
| `steer {id, playing, pos, rate}` | This person paused, jumped or changed the speed. Only what changed. |
| `status {phase, drift}` | How the guest's video is doing. |
| `ping {c}` | Clock measurement. |

A guest whose connection breaks before the first answer calls again, up to three times.

| From the host | |
|---|---|
| `waiting` | Answer to `hello`: the host has to decide first. |
| `welcome {you, ticket, room}`, `refused {text}` | The person is in, or is not. `refused` also ends the stay of somebody who is removed. |
| `room {room}` | Snapshot of people, queue, links waiting for approval, current video, ready check. |
| `line {line}` | One line of the chat: `{id, kind, at, by, name, text}`. `kind` is `chat`, or `event` for "Kim joined". Not part of the snapshot, so newcomers do not get earlier ones. |
| `sync {id, p}` | Position of the current video: `{playing, pos, at, rate}`. |
| `added {status or error}`, `notice {text}` | Answers for one guest. |
| `pong {c, h}`, `end` | Clock measurement; the room is closed. |

Both sides send `alive` every 2 seconds. Whoever stays silent for 15 seconds is treated as gone.

## Losing the connection

A guest who goes on purpose says `end`. If a connection breaks without it, the host keeps the place for three minutes: name, rights and videos in the queue. The person counts as `lost`; nobody waits for them in a ready check or a vote.

The guest calls again every few seconds, with the `ticket` from `welcome`. It is a secret between this guest and the host and never part of the room's snapshot. With it, the host puts them back into their place and sends the messages after `last`. It also works if the host has not noticed the break yet; the old connection is then dropped. Without a valid ticket, because the time is over or the host has removed the person, they stand at the door like anybody else.

The guest's video goes on meanwhile. If it was the host who lost the connection, all guests do the same. If the host's browser is gone, they give up after three minutes.

## Staying in step

1. **One clock.** Guests measure how far their clock is from the host's. The answer with the shortest round trip counts (`HostClock`).
2. **The host announces** "at this moment my video was at this position, at this speed", when something changes and at least every 2 seconds.
3. **Each guest calculates** where the video should be now, five times a second, and compares (`drift.js`):
   - under 0.06 s: nothing
   - up to 0.8 s: up to 10 % faster or slower, until the difference is under 0.02 s
   - more: a jump. It aims a little ahead, by the time earlier jumps needed on this site.

If the host's video is loading, it counts as paused, and everybody waits.

A video with `loop` starts over instead of ending. The distance is then measured around the end, and the moment of starting over does not count as loading.

## Everybody controls the video

There is still one leading video, the host's. If a guest pauses, their player tells the host's player to pause, and everybody follows that one, including the guest.

1. **Was it the user?** Players also change by themselves, and because of us. `player.js` remembers its own commands; one event is explained by each. Of the rest, only what happens within a second of a key or click, or while the mouse is held down, is the user's. Chrome hides clicks on its own video controls (`<video controls>`) from the page; there, `navigator.userActivation` has to do. Media keys, headsets and the small floating player also leave no key or click. When somebody goes on with them, Chrome sets `userActivation`. When somebody pauses, it does not, and that looks the same as a site that pauses by itself, as X does while scrolling. So the first such pause is undone with a word about it, and another one within five seconds is taken as meant.
2. **What did they want?** Changes are collected until the hand is still, so dragging the seek bar is one jump.
3. **Until the host's video has done the same,** the guest's player is not pulled back, for 3 seconds at most.

## Playing the open tab

The panel reads the address of the tab in front and the position of its largest video. For the person who pressed the button, that tab becomes the watch tab without loading again. The number of the tab stays in their own browser (`A.adopt`); the others only get the link and the position.

A page that belonged to an earlier video has a player script at rest. It is only woken for this. Waking it at every event of the tab would let the old page answer while the next one loads.

## Ready check

`RoomState.check` lists who is ready. While it exists, the host's player keeps its video paused, whatever the page does, and the guests follow that as they follow any pause. `settle()` runs before every snapshot and ends the check when everybody is ready; somebody who leaves is not waited for, somebody who joins is. If all guests leave, the check ends and nothing starts.

The question is asked in the panel and over the video. A click on the page has a second use: from then on the browser allows sound there.

## Over the video

Browsers refuse sound on a page that was never clicked. The video then starts muted, so that the picture is in step at once, with a button for the sound.

Everything the extension draws there is in one `popover`, because only the top layer shows over a fullscreen player. Its shadow root is closed and it is made by the content script, so the page cannot read the messages. Messages do not catch clicks, and disappear after 8 seconds.

The box to write in (`write.html`) is a page of the extension in a frame, inside that shadow root. If it were part of the site's page, the site could read every key, and its own shortcuts would react to them. The page has to be listed as `web_accessible_resources`; `use_dynamic_url` keeps sites from finding out with it that the extension is installed.

Shortcuts come from `chrome.commands`, so they work whatever has the focus. The service worker passes them on, and `command()` in `room.js` does what the button in the panel would do. If the panel is closed, answers show over the video.

While the panel is closed, the extension's icon counts unread messages and, for the host, people and links that wait for an answer.

## Sites and permission

There are two separate questions:

1. **May this link enter the queue?** The room's question. Listed sites (`sites.js`, https only) pass, everything else needs the host. Once a link is in the queue, it opens in everybody's browser when its turn comes.
2. **May the extension touch this site?** Yes, all sites, granted once at installation. Asking for every site was tried first and was only in the way. The access is used for the watch tab, and for the tab in front while the panel is open.

People can still limit the extension to some sites in Chrome's settings. Then the page of a video from another site is not opened. They see the whole link and a button, and the others see why that person is missing. `background.js` checks this before it opens anything.

## New versions

The `key` in the manifest gives the extension the same id everywhere. Without it, the browser derives the id from the folder, and another folder means a new extension without name and settings. It is a public key; the private half was thrown away, because nothing is signed with it.

The extension is loaded by hand, so the browser does not update it. `updates.js` only looks and tells:

- **Is there something newer?** Every three hours and at the start of the browser, the service worker reads the version from the manifest in the public repository. The icon shows NEW until the user has seen the news in the panel. In a room, the icon belongs to the room.
- **Has it arrived in the folder?** An extension reads its own files from the disk. If the manifest there is newer than the one that is running, somebody has replaced the files or run `git pull`, and the panel offers `chrome.runtime.reload()`.

Ways to install new versions without the user were tried and dropped, all on Windows: a signed package that the browser updates itself is switched off by Chrome, Edge and Brave unless an administrator allows it in the registry; a helper program that writes the files is too much to ask for; access to the folder from within the extension takes three steps and does not exist in Brave.

## Measured

Two Chromium browsers on one computer, a simulated line with 100 to 220 ms delay in each direction, and the guest's clock set wrong by 7 seconds. Positions are read inside the pages, independently of the extension. The goal was 0.25 s.

| | Worst difference | Median |
|---|---|---|
| 10 minutes without touching anything | 64 ms | 1 to 24 ms |
| After the host jumps | 56 ms | 5 to 49 ms |
| After a guest without control jumps away | 42 ms | 8 to 41 ms |
| At 1.5x speed | 210 ms | 4 to 58 ms |
| Somebody who joins later | 60 ms | 8 to 51 ms |
| After a guest pauses, plays, jumps or drags for everybody * | 85 ms | 5 to 51 ms |
| Short video that starts over by itself * | 57 ms | 9 to 19 ms |

Final runs of versions 0.1.0 to 0.7.0 together, with other browser tests running at the same time. Lines with * are from 0.3.0 only, with 60 to 120 ms delay. A host who waited alone for 7 minutes could still be joined.

A crashed browser is noticed after about 16 seconds.

380 guests joined in pairs at the same moment without a failure. Before all connections shared one certificate (`link.js`), about 1 in 100 failed.
