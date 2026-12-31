// HANDOFF.md, written by build.mjs: what each screen holds, its states, its texts and what the engine must offer.
import { WORDS } from './words.mjs';
const S = {
  Main: { parts: ['Three large actions: new document, new sheet, new slides', 'Six templates and All templates', 'Recent Office files from every folder of the storage, with name, folder, time and size, a star and a menu for each', 'Search by name, plain text or a regular expression; filter by kind'], states: ['Files shown', 'Filtered', 'No document has that name', 'To draw later: first use without any file'], engine: ['A list of recent Office files with kind, folder, changed time and size, from the storage index, without opening the files', 'Create an empty docx, xlsx or pptx, and one from a template, in a chosen folder', 'Template files that ship with the app, each with a small picture'] },
  OpenFile: { parts: ['The file grid of the app, with a chosen file', 'Details with Open, More and the setting for a double click', 'The opening card: name, progress, three steps, Stop'], states: ['Chosen', 'Opening, in three steps', 'Open: the editor is in a tab of its own, a second double click goes to that tab', 'Stopped: nothing was changed', 'Failed: leads to StateDamaged or StateOffline'], engine: ['Decide the editor by the content of the file, not only by its ending', 'Report real progress for fetching, unlocking and drawing', 'Stop at any step and forget the plain copy', 'One setting per kind: open here, open in another program, only show'] },
  Document: { parts: ['Head: back, name, save state, tasks, undo, redo, find, comments, versions, share', 'Tools of one task at a time: Write, Insert, Page, Review, View; Table and Picture come up when one is chosen', 'Outline, page, comments with one suggested change, foot with page, words, language, spelling and zoom'], states: ['Text, table or picture chosen', 'Outline and comments shown or hidden; Only the page hides both', 'Suggested change open, accepted, turned down', 'No open comments'], engine: ['A document model with paragraph styles, character looks, lists, tables, pictures, headers, footers, footnotes, contents, sections and page setup', 'Pages laid out with the measurements of the paper', 'Comments and tracked changes read from and written to docx and odt, with author and time', 'Undo and redo over every tool', 'Outline from heading styles; moving a heading moves its part', 'Word count, spelling per language'] },
  DocumentFind: { parts: ['A floating box: what to find, its count, previous, next, what to put there, Replace, All, Same capitals, Whole words, .*'], states: ['Matches with one current', 'None', 'A regular expression that is not valid finds nothing and must say so in the app'], engine: ['Find over the whole document, headers, footnotes, tables and comments, with a time limit for regular expressions', 'Replace keeps the look of the text it replaces, and is one step to undo'] },
  DocumentTable: { parts: ['Task Table: rows, columns, join, split, lines, colour, heading row, stripes, sort, sum, remove', 'Task Picture: replace, crop, turn, text around it, width, description, remove'], states: ['Table chosen', 'Picture chosen, with handles', 'Description box open'], engine: ['Table edits that keep joined cells right', 'Sort a table by a column', 'Pictures with crop, turn and wrap kept in the file format; the description is written as the alternative text of the picture'] },
  DocumentHistory: { parts: ['The chosen version with what was added and taken out', 'List of versions with time, person and name; pin; name; save as a copy', 'Bring this version back, with Undo'], states: ['Earlier version shown', 'Changes hidden', 'Brought back'], engine: ['Versions from the storage, each opened for reading only', 'A comparison of two versions at the level of words, table rows and pictures; for sheets by cell and for slides by slide', 'Bringing back makes a new version and never removes one'] },
  Sheet: { parts: ['Name of the chosen cell and the formula bar', 'Grid with column letters, row numbers and a total', 'Sheet tabs, all sheets, new sheet', 'Tasks Cells, Numbers, Data, Insert, View'], states: ['Cell chosen', 'Editing in the formula bar', 'Formulas shown instead of results', 'To draw later: a formula with a mistake'], engine: ['A calculation engine with the usual functions, references across sheets, and only the changed cells worked out again', 'Number formats per cell, read and written as the format codes of the file', 'A grid that draws only the visible cells', 'csv: ask for the separator and the encoding when they are not clear'] },
  SheetData: { parts: ['Panel: sort by, order, a switch per value, a least cost, rows shown, Show every row', 'Held top row and first column', 'Colour by value'], states: ['Every row', 'Some rows hidden', 'Rows and columns held or not'], engine: ['Sort that moves whole rows and corrects their formulas', 'Filters kept in the file as its own filter', 'Totals that follow the visible rows', 'Held rows and columns kept in the file; colour rules read and written'] },
  SheetChart: { parts: ['A chart over the grid beside the cells it reads', 'Panel: name, kind, cells, numbers, description, copy as a picture, remove'], states: ['Chart chosen or not', 'Bars or columns', 'Numbers on or off, a share when a bar is pointed at or focused'], engine: ['Charts that follow their cells', 'Bars, columns, line, area, scatter and share of a whole, read and written as real charts of the file', 'Kinds it does not know are kept as they are'] },
  Slides: { parts: ['Slide list, stage with the chosen thing, notes', 'Properties of the slide or of the chosen thing', 'Tasks Write, Insert, Arrange, Design, Show'], states: ['Slide chosen', 'Title, text or picture chosen', 'Grid shown', 'Notes or properties hidden'], engine: ['Slides with masters, layouts and themes', 'Things with place, size, order, turn and groups', 'Drag, resize and lines to align to', 'Transitions and movements of the file kept, the common ones played', 'Export as PDF'] },
  SlidesPresent: { parts: ['The slide on the whole screen', 'Bar: back, number, next, light dot, pen, black screen, notes, end', 'Speaker side: time, next slide, notes, keys'], states: ['Running or paused', 'Black screen', 'Light dot, pen', 'Last slide'], engine: ['A second window for the second screen that shows the slide only', 'Keys: arrows, space, B, Esc', 'Pen lines are not written to the file unless the person says so', 'Keep the screen awake during the show'] },
  MenuTab: { parts: ['Search with .*', 'On top: pin, close, close others, reopen, lock', 'Groups: Move this tab, Size, Open tabs'], states: ['Group open or folded', 'Search results from every group', 'Nothing matches'], engine: ['The actions the app has today for tabs', 'Remember which groups were left open', 'Arrow keys move, right and left open and fold a group, Esc closes'] },
  MenuFile: { parts: ['On top: open, share a locked link, download, rename, move to the bin', 'Groups: Take it out, Move and copy, Marks and details'], states: ['Same as the menu of a tab', 'More than one file chosen: actions for one file are not shown'], engine: ['The actions the app has today for files'] },
  MenuEditors: { parts: ['Text: cut, copy, paste, comment, link; Look, Paragraph, Look it up', 'Cell: cut, copy, paste, empty, comment; Rows and columns, Number look, Sort and filter', 'Thing on a slide: cut, copy, make another, remove; Front and back, Size and place, Movement'], states: ['Same as the menu of a tab'], engine: ['The same action list feeds the tools, the menus, the shortcuts and the search of commands'] },
  PhoneDocument: { parts: ['Head: back, name, save state, undo, find, versions', 'The page at the width of the phone', 'Bar: bold, italic, bullets, marker, comments, Tools'], states: ['Find open', 'Comments open', 'Keyboard open: the bar sits on top of it'], engine: ['The same document model, laid out as one long page', 'Reading and writing without a network, sent later'] },
  PhoneDocumentTools: { parts: ['Sheet with a chip per task: Write, Insert, Page, Review, View, Table, Picture, File', 'A tile or a line for every tool'], states: ['One task shown', 'Closed with the button, a tap beside it, or a swipe down'], engine: ['One tool list for computer and phone'] },
  PhoneSheet: { parts: ['Formula bar, grid with held row and column, sheet tabs', 'Bar: bold, money, filter, row, chart, Tools'], states: ['Cell chosen', 'Filter open', 'Chart open'], engine: ['Scroll in both directions with held parts', 'Cells at least 44 high'] },
  PhoneSheetTools: { parts: ['Chips: Cells, Numbers, Data, Insert, View, File'], states: ['One task shown'], engine: ['One tool list for computer and phone'] },
  PhoneSlides: { parts: ['The chosen slide, previous and next, all slides, notes', 'Bar: new slide, bold, picture, properties, notes, Tools'], states: ['Properties open', 'Notes hidden'], engine: ['The show on the phone, or the phone as the speaker side for another screen'] },
  PhoneSlidesTools: { parts: ['Chips: Write, Insert, Arrange, Design, Show, File'], states: ['One task shown'], engine: ['One tool list for computer and phone'] },
  StateLarge: { parts: ['Progress with share, sheet and size; Stop', 'The first rows, grey bars for the rest', 'Steps, and two lighter ways to open'], states: ['Opening', 'Stopped', 'Everything is there'], engine: ['Read the file in parts and hand over the first rows early', 'Real numbers for the progress', 'Open one sheet only; open for reading only', 'A limit for memory, with a plain message when it is reached'] },
  StateSaved: { parts: ['Lock, words for what it means, last save, versions, copies, read back', 'Save while I write, Save now'], states: ['Saved and locked', 'Saving'], engine: ['Lock before sending, send, read back, compare, and only then say saved', 'The number of copies and versions from the storage'] },
  StateOffline: { parts: ['Banner with Try again', 'List of changes that wait', 'Save a copy, with the warning that it is not locked'], states: ['Offline', 'Connected again', 'Changed elsewhere meanwhile: both versions, the person chooses (to draw later)'], engine: ['A locked store on the device for changes that wait', 'Send in order; try again every minute and when the network comes back', 'Find out that the file changed elsewhere before writing over it'] },
  StateKept: { parts: ['Banner with the number of parts', 'Each part where it stands in the page, and in a list with what happens to it'], states: ['A part chosen', 'A part without a place in the page, such as macros'], engine: ['Read the whole file, keep every part it does not know, byte for byte, and write it back', 'Never run macros', 'Ask before saving as a kind of file that cannot hold these parts'] },
  StateDamaged: { parts: ['What is wrong and that nothing was changed', 'Three ways out: open what can be read, last good version, download', 'What was found, to copy'], states: ['One way chosen'], engine: ['Check the file in steps: arrived whole, unlocked, readable', 'Read what can be read, and mark what is missing', 'Find the newest version that opens whole', 'Facts without the content of the file'] },
};
const list = (a) => a.map((x) => `- ${x}`).join('\n');
export function handoff(pages, all, words) {
  const count = {}; for (const w of Object.values(words)) for (const x of w) count[x] = (count[x] ?? 0) + 1;
  const table = (l) => `| English | Cantonese |\n| --- | --- |\n${l.map((x) => `| ${x} | ${WORDS.get(x)} |`).join('\n')}`;
  const shared = Object.keys(count).filter((x) => count[x] >= 6).sort(), out = [`# Material Docs: hand over

The Office editors of Material Storage: documents (docx, odt, rtf), sheets (xlsx, ods, csv) and slides (pptx, odp). This is a design. Nothing in it is built yet.

This file is written by \`node design/material-docs/build.mjs\`. Change \`handoff.mjs\` or \`words.mjs\`, not this file.

## The canvas

\`project/canvas.json\` and \`project/*.dc.html\` are ${all.length} boards on ${pages.length} pages. Every board has a note beside it, and the same three tweaks: \`accent\`, \`motion\` and \`dark\`.

| Page | Boards |
| --- | --- |
${pages.map(([id, n]) => `| ${n} | ${all.filter((b) => b.page === id).map((b) => `\`${b.id}\``).join(', ')} |`).join('\n')}

## Rules for every screen

- The look is the app's own: \`design/material.css\`, \`design/storage.css\`, Google Sans Flex, dark first with a light switch. Glass only on what floats: menus, the find box, sheets on a phone, the bar of the show.
- One task at a time. The tools of a task stand in groups. Nothing is hidden without a home: a phone shows the same tools as tiles, from the same list.
- The save state is always words and an icon beside the name of the file, never a colour alone.
- Buttons with only an icon have a name and a tooltip. Everything works with the keyboard. Targets are at least 40 on the computer and 48 on a phone, cells of a sheet on a phone 44.
- Motion: tools and panels slide in 0.35 to 0.5 s, menus spring open, charts grow, slides move in from the right. All of it stops with \`motion\` off or when the system asks for less motion. Nothing needs the motion to be understood.
- A menu keeps everyday actions on top. The rest stands in named groups that fold. Its search looks through every group.
- Times are written with 24 hours and dates as 2026-12-31.
- The example files, people and numbers are made up.

## What the engine must offer to every editor

- Open from the storage, unlock on the device, edit, lock on the device, save. No plain copy stays behind.
- Keep every part of a file it does not understand, and write it back unchanged.
- A version for every save, undo and redo without a gap, and a safe copy of unsaved work after a crash.
- One list of actions with name, icon, shortcut and state, which feeds the tools, the menus, the phone and the search of commands.
- Several people: comments and suggested changes carry the person and the time. Writing at the same time is not part of this design.
- Text to speech, spelling and languages run on the device.

## Texts used on many screens

${table(shared)}
`];
  for (const [id, name] of pages) {
    out.push(`## Page: ${name}\n`);
    for (const b of all.filter((x) => x.page === id)) {
      const s = S[b.id]; if (!s) throw new Error(`No hand over for ${b.id}`);
      const own = words[b.id].filter((x) => count[x] < 6);
      out.push(`### ${b.title} (\`${b.id}\`, ${b.w} by ${b.h})\n\n**Parts**\n\n${list(s.parts)}\n\n**States**\n\n${list(s.states)}\n\n**The engine must offer**\n\n${list(s.engine)}\n\n**Texts**\n\n${own.length ? table(own) : 'Only texts used on many screens.'}\n`);
    }
  }
  return `${out.join('\n').trimEnd()}\n`;
}
