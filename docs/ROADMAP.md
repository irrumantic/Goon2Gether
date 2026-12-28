# Roadmap

## Done: prototype

Room with code, playback in step, queue across sites, approval of unlisted sites, own pause, late joining.

## Done: social basics

Text chat, also over the video. Ready check. The host lets people in and can remove them.

## Done: control for everybody

Everybody pauses, jumps, starts and skips, unless the host takes that away. Playing the open tab. More sites.

## Done: rooms

Settings for one room and for all, four separate rights, votes for people without them, coming back after losing the connection.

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
- [ ] Messages over the fullscreen player of each site.
- [ ] Edge.

## Known limits

- **Adverts.** While the host sees an advert, the room follows the advert's position. The end of an advert is not taken for the end of the video. A ready check also pauses adverts, so it does not help to get them out of the way. Not a priority: the owner uses an ad blocker.
- **Videos that start over.** Short videos on picture boards and on X often loop. They never end, so the queue does not go on by itself; somebody has to press Next.
- **Keys outside the page.** A guest who pauses with a media key, a headset or the small floating player is not recognised as the one who did it, and their video goes on. On the host's side these work.
- **After the last video.** Sites that start a recommended video by themselves still do that. The room notices that the page changed and stops following it.
- **Some networks cannot connect directly.** Behind a strict router or company network everything depends on PeerJS' free public relay, which has not been tried and gives no guarantees.
- **The room ends with the host**, also when the host's browser crashes. Nobody takes over.
- **Declining does not block.** A declined or removed person who still has the code can ask again. A new room has a new code.
- **No writing in fullscreen.** Messages can be read there, but the panel is needed to answer.
- **Not supported:** live streams, phones, Firefox. Paid services are untested and need an account for each person.

## Next

1. **Shortcuts:** writing in fullscreen, next video, ready, and media keys for guests.
2. **Hiding IP addresses, then public rooms.** Being planned. In a test, everything ran through a relay (`iceTransportPolicy: 'relay'`): the two sides only got to know the address of the relay, and the videos stayed in step as well as without it. A guest takes about one message per second and 160 KB per hour. Open: whose relay, and how strangers are kept in check.
3. **Difficult sites:** versions of different length, somebody taking over from the host.
4. **Emotes.** On hold. Needs own or free artwork.
5. **Release 1.0,** once it is complete enough: a release on GitHub with a ZIP file that contains the folder `extension`. From then on, the news about new versions should follow the releases instead of `main`.
6. **Stores.** The Chrome Web Store has rules about adult content and about which sites an extension leads to. Access to all sites also means a stricter review there. Read them in full before deciding whether and how to publish; the name and the default list matter there.
