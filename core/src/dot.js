// The four states that a person sees as a small dot, from the one true word of the engine about a file.
// The engine counts folders with this and the screens draw with it, so both always mean the same.
//
//   up     every part and the lists that name them are at enough places
//   go     something of it is being sent right now
//   not    only on this device, waiting, or safe with fewer copies than were asked for, also when the next one cannot be made
//   bad    it needs the person
//   check  nobody has looked yet

/** One file. */
export function dotOf(s) {
  if (!s) return undefined; if (s.s === 'fail') return 'bad'; if (s.s === 'check') return 'check';
  if ((s.s === 'safe' || s.s === 'spread') && s.done !== false && !s.short) return 'up';
  return s.next || s.s === 'send' || (s.s === 'list' && !s.idle) ? 'go' : 'not';
}
/** One folder, or many files together: the state that matters most of all that is inside, deep down. While something
 *  is on its way that is said before what still waits behind it, because the circle then shows how far all of it is. */
export const dotOfAll = (f) => (!f?.files ? undefined : f.bad ? 'bad' : f.go ? 'go' : f.not ?? f.open ? 'not' : f.unknown ? 'check' : 'up');
