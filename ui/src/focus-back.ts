// What hands the focus back when a menu or a window of its own closes. A page that is written in gets the focus with
// the caret at its start, so the selection it had is handed back with it: what follows is done where the person was.
// When the person was taken to another page meanwhile, that place may be out of sight. The page in front has it then.
export function focusBack(before = document.activeElement as HTMLElement | null): () => void {
  const page = before?.closest('[contenteditable]'), written = !!page && page.getAttribute('contenteditable') !== 'false', s = written ? getSelection() : null;
  const at = s?.anchorNode && s.focusNode && before!.contains(s.anchorNode) ? { a: s.anchorNode, i: s.anchorOffset, b: s.focusNode, j: s.focusOffset } : null;
  const address = location.hash;
  return () => {
    hand();
    if (location.hash !== address && (!document.activeElement || document.activeElement === document.body)) document.getElementById('content')?.focus({ preventScroll: true });
  };
  function hand(): void {
    if (!before?.isConnected) return;
    before.focus(written ? { preventScroll: true } : undefined);
    // Words that were drawn again meanwhile are no longer there to select.
    if (at && before.contains(at.a) && before.contains(at.b)) try { getSelection()?.setBaseAndExtent(at.a, at.i, at.b, at.j); } catch { /* shorter now */ }
  }
}
