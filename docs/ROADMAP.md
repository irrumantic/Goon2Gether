# Roadmap

## Done: prototype

Room with code, playback in step, queue across sites, approval of unlisted sites, own pause, late joining.

## Done: social basics

Text chat, also over the video. Ready check. The host lets people in and can remove them.

## Done: control for everybody

Everybody pauses, jumps, starts and skips, unless the host takes that away. Playing the open tab. More sites.

## Done: rooms

Settings for one room and for all, four separate rights, votes for people without them, coming back after losing the connection.

## Done: shortcuts

Writing over the video, next video and ready check by keyboard. Media keys and headsets of guests.

## Done: news about versions

The extension looks for new versions and tells the user. It does not install them.

## Try by hand first

The automated tests use local pages. These need real people and real sites:

- [x] YouTube, on two computers.
- [ ] Each other site of the [default list](../extension/shared/sites.js): is the video found, does it follow, does the queue go on at the end?
- [ ] Chat, ready check and votes.
- [ ] Coming back after the Wi-Fi was off for a minute.
- [ ] Two people in different homes, over the public PeerJS server.
- [ ] The ready check on sites with an age question, a cookie notice or a login: can everybody get through it before the start?
- [ ] Messages, and writing with Alt+C, over the fullscreen player of each site.
- [ ] Pausing with a headset or a media key on Windows.
- [ ] Edge.

## Known limits

- **Adverts.** While the host sees an advert, the room follows the advert's position. The end of an advert is not taken for the end of the video. A ready check also pauses adverts, so it does not help to get them out of the way. Not a priority: the owner uses an ad blocker.
- **Videos that start over.** Short videos on picture boards and on X often loop. They never end, so the queue does not go on by itself; somebody has to press Next.
- **Media keys.** If a guest pauses with a media key, a headset or the small floating player, they have to do it twice. See "Everybody controls the video" in the architecture.
- **After the last video.** Sites that start a recommended video by themselves still do that. The room notices that the page changed and stops following it.
- **Some networks cannot connect directly.** Then two people cannot be in the same room. PeerJS had free relays for this, but closed them in December 2023.
- **The room ends with the host**, also when the host's browser crashes. Nobody takes over.
- **Declining does not block.** A declined or removed person who still has the code can ask again. A new room has a new code.
- **Not supported:** live streams, phones, Firefox. Paid services are untested and need an account for each person.

## Next

1. **Hiding IP addresses, then public rooms.** Being planned. Needs something in between, without accounts and without costs that could grow. In a test, everything ran through a relay (`iceTransportPolicy: 'relay'`): the two sides only got to know the address of the relay, also if only one side insisted on it, and the videos stayed in step as well as without it. A guest takes about one message per second and 160 KB per hour. PeerJS no longer has relays; the open Nostr network is being looked at. Open: how strangers are kept in check.
2. **Difficult sites:** versions of different length, somebody taking over from the host.
3. **Emotes.** On hold. Needs own or free artwork.
4. **Release 1.0,** once it is complete enough: a release on GitHub with a ZIP file that contains the folder `extension`. From then on, the news about new versions should follow the releases instead of `main`.
5. **Stores.** The Chrome Web Store has rules about adult content and about which sites an extension leads to. Access to all sites also means a stricter review there. Read them in full before deciding whether and how to publish; the name and the default list matter there.
