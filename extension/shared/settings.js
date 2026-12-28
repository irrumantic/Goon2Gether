/* What a room can be set to. The host's browser keeps the usual settings; a room starts with them, or with others. */

/** What people may do, besides being there. In the words of "You can …". */
export const RIGHTS = {
  control: 'control the video',          // play, pause, jumps, speed and the ready check, for everybody
  videos: 'choose the videos',           // start, skip and order what is in the queue
  add: 'add videos',
  chat: 'write in the chat',
};

/** Among friends: everybody may do everything, only the door is guarded. */
export const DEFAULTS = {
  ask: true,                             // the host lets people in one by one
  votes: true,                           // people without a right can vote for what they may not do
  rights: Object.fromEntries(Object.keys(RIGHTS).map((r) => [r, true])),        // of whoever arrives
};

/** Settings from the storage or from the panel. Whatever is missing or makes no sense is as usual. */
export function cleanSettings(s) {
  const bool = (v, or) => (typeof v === 'boolean' ? v : or);
  return {
    ask: bool(s?.ask, DEFAULTS.ask), votes: bool(s?.votes, DEFAULTS.votes),
    rights: Object.fromEntries(Object.keys(RIGHTS).map((r) => [r, bool(s?.rights?.[r], DEFAULTS.rights[r])])),
  };
}
