// Reads the designs of the app from ../design/boards and draws them with src/board.js.
import { readFileSync } from 'node:fs';
import './src/board.js';
const B = globalThis.MiniBoard, dir = new URL('../design/boards/', import.meta.url), kept = {};
export function appBoard(id) {
  if (kept[id]) return kept[id];
  const s = readFileSync(new URL(`${id}.dc.html`, dir), 'utf8'), part = (a, b, from = 0) => { const i = s.indexOf(a, from); if (i < 0) throw new Error(`${id}: no ${a}`); return s.slice(i + a.length, s.indexOf(b, i + a.length)); };
  const css = part('<style>', '</style>').replace(/^\s*body\{margin:0\}\s*/, '').trim(), template = part('</helmet>', '</x-dc>').trim(), at = s.indexOf('data-dc-script'), script = s.slice(s.indexOf('>', s.indexOf("'>", at)) + 1, s.lastIndexOf('</script>')).trim();
  const raw = JSON.parse(/data-props='([^']*)'/.exec(s)[1]), props = Object.fromEntries(Object.entries(raw).filter(([k]) => k[0] !== '$').map(([k, v]) => [k, v.default])), { width: w, height: h } = raw.$preview;
  if (/<\/?(?:x-import|dc-import)/.test(template)) throw new Error(`${id} uses a part this page cannot draw`);
  const code = `(DCLogic) => {\n${script}\nreturn Component;\n}`, html = (dark = false) => B.make(template, { ...props, dark: props.dark === true || dark }, (0, eval)(code)).html();
  return (kept[id] = { id, css, w, h, night: props.dark === true, html, js: `MiniBoard.start(${JSON.stringify(template).replace(/<\//g, '<\\/')}, ${JSON.stringify(props)}, ${code.replace(/<\//g, '<\\/')});\n` });
}
