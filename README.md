# Goon2Gether

A browser extension to watch videos together. Everybody opens the same page in their own browser, and the extension keeps the videos in step. A shared queue takes videos from different sites.

There is no server of our own: the people in a room are connected directly to the host. The video itself never travels between them, only commands such as "playing, at 12:31".

**Status: prototype.** It works between two or more desktop Chrome browsers in the automated tests, which use local pages, and has been tried by hand on YouTube with two computers. The other sites have not been tried yet. See [what is missing](docs/ROADMAP.md).

## Try it

1. Download this repository (**Code**, **Download ZIP**) and unpack it into a folder that can stay where it is, or clone it with Git.
2. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the `extension` folder. There is nothing to build.
3. Click the extension's icon to open the side panel.
4. One person creates a room and sends the code to the others. The host lets each of them in.

Needs Chrome or Edge 116 or later.

## What it does

| | |
|---|---|
| **Room** | Join with a code of 12 letters and digits. It is shown in groups of four; spaces do not matter. The host lets people in one by one, unless they turn that off, and can remove somebody. The room ends when the host leaves. |
| **Settings** | **Customize** sets up one room before you create it. **Settings** at the top decides what every new room starts with. |
| **Lost connection** | Whoever loses the connection gets back in by themselves within three minutes, with their name, rights and videos, and without asking the host again. |
| **In step** | Play, pause, jumps and speed apply to everybody, whoever does it, in the player of the page itself. Small differences are corrected with a slightly different speed, large ones with a jump. |
| **Queue** | Everybody adds, starts, skips and orders videos. People remove their own, the host removes any. The next video opens by itself, in the same tab. |
| **Open tab** | **Play this tab** plays the video that is open in your browser for everybody, from where you are. No link to copy. |
| **Rights** | At first everybody can control the video, choose the videos, add videos and write in the chat. The host can take each of these from one person or from all, and give it back, in the People tab. The chat says who paused or jumped. |
| **Votes** | Only for people without the right: they can vote to skip, to pause or to go on. More than half of the people in the room have to agree. The host can turn votes off. |
| **Sites** | Links from [listed sites](extension/shared/sites.js) go straight into the queue. Links from any other site wait until the host approves the video, or the whole site for this room. |
| **Your own pause** | Somebody without control can still pause for themselves. Pressing play catches up. |
| **Ready check** | Opens the video for everybody but keeps it paused. It starts by itself when all have pressed "I'm ready". Also good for a break. Anybody who can control the video can start without the rest. |
| **Chat** | In the side panel, and for a few seconds over the video, also in fullscreen. Each person can turn the messages over the video off. Newcomers do not see earlier messages. |
| **Shortcuts** | **Alt+C** writes a message over the video, also in fullscreen; Enter sends it. **Alt+N** goes to the next video, or votes for it. **Alt+R** starts a ready check, or answers one. You can change them in the settings. |
| **People** | Everybody sees who is in step, loading, paused, or has left the video. |

Emotes are left for later on purpose.

## Updates

Goon2Gether looks for a new version every three hours. If there is one, its icon shows **NEW**, and the panel says which one. You can turn that off at the bottom of the panel, or press **Check for updates** whenever you like. Everybody in a room needs the same version.

It does not install anything by itself: browsers only do that for extensions from their own store. How to get the new version depends on how you got this one:

- **As a ZIP file:** download it again and replace the content of your folder with the new one.
- **With Git:** run `git pull` in your copy.

Then open the panel. It notices the new files and offers to **Restart** with them. The button **Update** in `chrome://extensions` does the same.

Coming from version 0.5.0 or older, you have to do more, once: remove Goon2Gether in `chrome://extensions` and load the folder again. Since 0.6.0 the browser recognises it, also from another folder, and keeps your name and settings.

## Privacy

- Installing the extension allows it on all sites, because a video can come from anywhere. **It only runs in the tab that plays the room's video**, and leaves all others alone. You can limit it to some sites in Chrome's settings for the extension; it then asks when a video needs another one.
- To offer the open tab, the panel looks at the address and title of the tab in front while it is open. Nothing is sent before you press a button.
- The connection is direct, so **the host sees the IP address of every guest, and guests see the host's**. Guests do not see each other's. A VPN hides it.
- This is already so while somebody waits to be let in, because the question itself needs the connection. Whoever has the code can see the host's IP address, so only give it to people you trust.
- PeerJS' public server introduces the browsers to each other. It sees IP addresses and room codes, but not links, names or anything else said in the room.
- A public server of Google tells each browser its own address, which it needs for the direct connection. It learns nothing else.
- There is no relay. If two browsers cannot reach each other directly, for example behind a strict router, they cannot be in the same room.
- People in the room see your name, the links you add, what you write and whether your video is playing. Somebody who has not been let in sees none of that.
- Messages go through the host's browser. They are gone when the room ends.
- The video site can tell that something is shown in the tab, but not read it. What you type over the video goes to a page of the extension, not to the site.
- Links are shared exactly as pasted. Some sites put personal data into their links.
- To look for new versions, your browser asks GitHub for one small file every three hours, unless you turn that off. GitHub sees your IP address, as with any page you open there.
- Nothing is stored except your name and a few settings, in your own browser. There are no statistics.

## Development

```bash
npm install
npm test
npm run test:e2e
```

`npm test` checks the rules without a browser. `npm run test:e2e` starts real browsers with the extension, a local connection server and local pages that stand in for the video sites; it needs `ffmpeg` and `openssl`, and Playwright's Chromium (`npx playwright install chromium`).

How it is built: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). What comes next: [docs/ROADMAP.md](docs/ROADMAP.md).

## Credits

The idea of a room with social features around a synchronised video comes from Funscript Party by JorkFH, who gave permission to build on that project. Goon2Gether takes ideas from it, not code.

[PeerJS](https://peerjs.com) 1.5.5 is included under the [MIT licence](extension/vendor/peerjs.LICENSE). No licence has been chosen for Goon2Gether itself yet.
