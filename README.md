# Goon2Gether

A browser extension to watch videos together. Everybody opens the same page in their own browser, and the extension keeps the videos in step. A shared queue takes videos from different sites.

There is no server of our own: the people in a room are connected directly to the host. The video itself never travels between them, only commands such as "playing, at 12:31".

**Status: prototype.** It works between two or more desktop Chrome browsers in the automated tests, which use local pages, and has been tried by hand on YouTube with two computers. The other sites have not been tried yet. See [what is missing](docs/ROADMAP.md).

## Try it

1. Download this repository (**Code**, **Download ZIP**) and unpack it into a folder that can stay where it is.
2. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the `extension` folder. There is nothing to build.
3. Click the extension's icon to open the side panel.
4. Press **Let it update itself** at the bottom of the panel. See [Updates](#updates).
5. One person creates a room and sends the code to the others. The host lets each of them in.

Needs Chrome or Edge 116 or later.

## What it does

| | |
|---|---|
| **Room** | Join with a code of 12 letters and digits. It is shown in groups of four; spaces do not matter. The host lets people in one by one, unless they turn that off, and can remove somebody. The room ends when the host leaves. |
| **In step** | Play, pause, jumps and speed apply to everybody, whoever does it, in the player of the page itself. Small differences are corrected with a slightly different speed, large ones with a jump. |
| **Queue** | Everybody adds, starts, skips and orders videos. People remove their own, the host removes any. The next video opens by itself, in the same tab. |
| **Open tab** | **Play this tab** plays the video that is open in your browser for everybody, from where you are. No link to copy. |
| **Control** | Everybody has it at first. The host can take it from one person or from all, and give it back, in the People tab. The chat says who paused or jumped. |
| **Sites** | Links from [listed sites](extension/shared/sites.js) go straight into the queue. Links from any other site wait until the host approves the video, or the whole site for this room. |
| **Your own pause** | Somebody without control can still pause for themselves. Pressing play catches up. |
| **Ready check** | Opens the video for everybody but keeps it paused. It starts by itself when all have pressed "I'm ready". Also good for a break. Anybody with control can start without the rest. |
| **Chat** | In the side panel, and for a few seconds over the video, also in fullscreen. Each person can turn the messages over the video off. Newcomers do not see earlier messages. |
| **People** | Everybody sees who is in step, loading, paused, or has left the video. |

Emotes are left for later on purpose.

## Updates

Chrome only updates extensions from its own store. Goon2Gether does it by itself, if you give it access to the folder you installed it from:

1. Press **Let it update itself** and choose the folder. Chrome asks whether files there may be edited.
2. Close Chrome and open it again. The panel reminds you of the last step: Chrome asks once more, choose **Allow on every visit**.

From then on it looks for a new version every three hours and installs it when no room and no panel is open. Everybody in a room needs the same version, so it is best if everybody sets this up.

Without this, the panel only tells you that there is a new version. Download it, replace the folder and press the reload button in `chrome://extensions`. A copy you have changed yourself, or made with `git clone`, is overwritten by an update too.

## Privacy

- Installing the extension allows it on all sites, because a video can come from anywhere. **It only runs in the tab that plays the room's video**, and leaves all others alone. You can limit it to some sites in Chrome's settings for the extension; it then asks when a video needs another one.
- To offer the open tab, the panel looks at the address and title of the tab in front while it is open. Nothing is sent before you press a button.
- The connection is direct, so **the host sees the IP address of every guest, and guests see the host's**. Guests do not see each other's. A VPN hides it.
- This is already so while somebody waits to be let in, because the question itself needs the connection. Whoever has the code can see the host's IP address, so only give it to people you trust.
- PeerJS' public server introduces the browsers to each other. It sees IP addresses and room codes, but not links, names or anything else said in the room.
- If two browsers cannot reach each other directly, PeerJS' public relay passes their messages on. They stay encrypted, so the relay cannot read them.
- People in the room see your name, the links you add, what you write and whether your video is playing. Somebody who has not been let in sees none of that.
- Messages go through the host's browser. They are gone when the room ends.
- The video site can tell that the extension shows something in the tab, but not read it.
- Links are shared exactly as pasted. Some sites put personal data into their links.
- To look for updates, your browser asks GitHub for one file every few hours. GitHub sees your IP address, as with any download.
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
