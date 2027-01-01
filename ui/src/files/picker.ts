// Asks the system for files. The box that does it stays in the page until the answer is there: one that is only held by a
// variable can be cleared from memory while the picker is open, on an iPhone above all, and then the files never arrive.
export interface Wanted { many?: boolean; folder?: boolean; camera?: boolean; accept?: string }

const waiting = new Set<HTMLInputElement>();
/** The files that were picked, and an empty list when the person called it off. */
export function askFiles(o: Wanted = {}): Promise<File[]> {
  return new Promise((ok) => {
    // A browser that does not say that a picker was closed leaves its box behind. The next one clears it up.
    for (const old of waiting) old.dispatchEvent(new Event('cancel'));
    const i = document.createElement('input'); i.type = 'file'; i.multiple = !!o.many; if (o.accept) i.accept = o.accept;
    if (o.folder) (i as any).webkitdirectory = true; if (o.camera) i.capture = 'environment';
    i.className = 'asks-files'; i.tabIndex = -1; i.setAttribute('aria-hidden', 'true'); i.style.cssText = 'position:fixed;inset:0 auto auto 0;width:1px;height:1px;opacity:0;pointer-events:none';
    const end = (l: File[]) => { if (!waiting.delete(i)) return; i.remove(); ok(l); };
    i.addEventListener('change', () => end([...(i.files ?? [])])); i.addEventListener('cancel', () => end([]));
    waiting.add(i); document.body.append(i); i.click();
  });
}
