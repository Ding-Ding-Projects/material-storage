# Design

Google's Material Design 3 with a little glass: solid tones made from one colour, and glass only for what floats
for a while. Type is Google Sans Flex, icons are Material Symbols.

- `boards/`: one file per screen, with working controls. `canvas.json` gives each its own page.
- `build.mjs`: writes them. `kit.mjs` has the controls, `storage.css` what is special to this app, and
  `material.css` the shared look.

- `material-docs/`: the editors for documents, sheets and slides, 25 boards on 7 pages. `node design/material-docs/build.mjs`
  writes them. They are not built in the app yet; `HANDOFF.md` there says what each screen needs.
- `phone/`: the whole app arranged for a phone, 55 boards on 9 pages. `node design/phone/build.mjs`
  writes them. Not built in the app yet; ARRANGEMENT.md says where every feature goes, HANDOFF.md what
  each board needs.

Run `node design/build.mjs`. Names, sizes and numbers on the screens are examples.
