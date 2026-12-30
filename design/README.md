# Design

Google's Material Design 3 with a little glass: solid tones made from one colour, and glass only for what floats
for a while. Type is Google Sans Flex, icons are Material Symbols.

- `boards/`: one file per screen, with working controls. `canvas.json` gives each its own page.
- `build.mjs`: writes them. `kit.mjs` has the controls, `storage.css` what is special to this app, and
  `material.css` the shared look.

Run `node design/build.mjs`. Names, sizes and numbers on the screens are examples.
