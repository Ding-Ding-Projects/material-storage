// Reads the page aloud with the voices of the device. Nothing is sent by this page; a voice marked "over the internet" is the browser's own matter.
const S = globalThis.speechSynthesis;
export const there = !!S && 'SpeechSynthesisUtterance' in globalThis;
const RE = { en: /^en\b/i, yue: /^(yue|zh[-_](hant[-_])?hk)/i };
export const voices = (l) => (there ? S.getVoices().filter((v) => RE[l].test(v.lang)) : []);
export const onvoices = (f) => { if (!there) return () => {}; S.addEventListener?.('voiceschanged', f); return () => S.removeEventListener?.('voiceschanged', f); };
/** The voice that speaks now: the chosen one, or else the best of the device. `lost` says that the chosen one is not here. */
export function voice(l, uri) { const all = voices(l), v = uri && all.find((x) => x.voiceURI === uri); return { v: v || all.find((x) => x.default) || all.find((x) => x.localService) || all[0], lost: !!uri && !v }; }
// Long pieces make some browsers stop half way, so they are cut at the ends of sentences.
export const pieces = (s) => (s.replace(/\s+/g, ' ').trim().match(/[^.!?。！？]+[.!?。！？]*\s*/g) || []).reduce((l, x) => { if (l.length && l.at(-1).length + x.length < 180) l[l.length - 1] += x; else l.push(x); return l; }, []);
/** Reads a list of [element, [[language, text], …]] one after the other. */
export class Reader {
  constructor(o) { Object.assign(this, o); this.i = -1; this.run = 0; }
  start(list, i = 0) { this.stop(true); this.list = list; this.go(i); }
  go(i) {
    const my = ++this.run; S.cancel(); if (this.held) { this.held = false; S.resume(); } this.i = i; const x = this.list?.[i]; if (!x) return this.stop(); this.onat?.(x[0], i, this.list.length);
    const say = x[1].flatMap(([l, s]) => { const { v } = voice(l, this.pick(l)); return v ? pieces(s).map((p) => [v, p]) : []; });
    const next = (k) => { if (my !== this.run) return; if (k >= say.length) return this.go(i + 1); const u = new SpeechSynthesisUtterance(say[k][1]), r = this.rate(); u.voice = say[k][0]; u.lang = say[k][0].lang; u.rate = r.rate; u.pitch = r.pitch; u.onend = () => next(k + 1); u.onerror = (e) => { if (my === this.run && !/interrupted|canceled/.test(e.error)) this.stop(false, e.error); }; this.keep = u; S.speak(u); };
    next(0);
  }
  pause() { this.held = !this.held; this.held ? S.pause() : S.resume(); return this.held; }
  stop(quiet, why) { this.run++; this.held = false; if (there) { S.cancel(); S.resume(); } const on = this.list; this.list = null; if (on && !quiet) this.onstop?.(why); }
}
