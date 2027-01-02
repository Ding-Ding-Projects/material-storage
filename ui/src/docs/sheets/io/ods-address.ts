// Cell addresses inside an attribute of an OpenDocument file, such as "$'My sheet'.$A$1:.B2". The
// cell is found first and the sheet name read backwards from its dot, never past the address before
// it, so the time grows with the length of the value and no faster.
import { colIndex } from '../model';

export interface Address { sheet?: string; r: number; c: number }

const CELL = /\.\$?([A-Z]{1,3})\$?(\d{1,7})/g;
const IN_NAME = /[^\s.'\[\]:;,()=<>]/;
const NOT_FIRST = /[$+*/&"-]/;

export function addresses(value: string): Address[] {
  const out: Address[] = [];
  let done = 0;
  for (const m of value.matchAll(CELL)) {
    let sheet: string | undefined;
    let i = m.index - 1;
    if (i >= done && value[i] === "'") {
      for (i--; i >= done; i--) {
        if (value[i] !== "'") continue;
        if (i > done && value[i - 1] === "'") { i--; continue; }
        sheet = value.slice(i + 1, m.index - 1).replace(/''/g, "'");
        break;
      }
    } else {
      while (i >= done && IN_NAME.test(value[i])) i--;
      i++;
      while (i < m.index && NOT_FIRST.test(value[i])) i++;
      if (i < m.index) sheet = value.slice(i, m.index);
    }
    out.push({ sheet, r: Number(m[2]) - 1, c: colIndex(m[1]) });
    done = m.index + m[0].length;
  }
  return out;
}
