// An iPhone enlarges the page when a field with small text is pressed, and after two quick taps. The app's own window does not
// take two fingers, so the page then stayed enlarged, cut off at the right and under the clock.
// With a largest scale of 1 the page is never enlarged by itself. Safari still lets two fingers enlarge it.
// Android would forbid that too, so only Apple's phones and tablets get it.
export function keepScale(doc: Document = document, apple = globalThis.CSS?.supports?.('-webkit-touch-callout', 'none') ?? false): void {
  const m = doc.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (apple && m && !/maximum-scale/.test(m.content)) m.content += ', maximum-scale=1';
}
