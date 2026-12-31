# Drawings of every shared feature

One finished screen for each feature in [docs/FEATURES.md](../../docs/FEATURES.md), with its other moments and, where it
differs, its form on a phone. They use the look of [the other drawings](../README.md). Everything on a board can be pressed.

- `parts.json`: which feature is in which of the three parts. One canvas holds 40 pages, so there are three.
- `kit.mjs`, `features.css`, `icons.json`: the controls, what the boards add to the shared look, and the icons (Material Symbols).
- `words.mjs` and its neighbours: the screens, by theme. `index.mjs` is the first page of each part.
- `notes.mjs`: names, notes, what is built, and where a drawing is ahead of the app.
- `heights.json`: how tall each board has to be, measured in a browser.

Run `node design/features/build.mjs`. It writes `boards/`, which is not kept here. Names, sizes and numbers are examples.

`DIFFERENCES.md` lists where a drawing is ahead of the app. `node design/features/differences.mjs` writes it from `notes.mjs`.
