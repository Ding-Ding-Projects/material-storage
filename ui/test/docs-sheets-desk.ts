// The real grid on a page of its own, for the tests that reach past the screen into the cells.
import { Editor, type Range, type Workbook } from '../src/docs/sheets';
import { Grid } from '../src/docs/sheets/screen/grid';

export function desk(host: HTMLElement, of: Workbook | Editor) {
  const editor = of instanceof Editor ? of : new Editor(of);
  const grid = new Grid(host, editor, { readOnly: false, changed: () => {}, looked: () => {}, say: () => {}, funnel: () => {}, chart: () => {} });
  const pen = host.querySelector<HTMLTextAreaElement>('.sx-pen')!; pen.focus();
  return { grid, editor, sheet: grid.sheet, pen, select: (r: Range) => grid.choose(r), destroy: () => grid.destroy() };
}
