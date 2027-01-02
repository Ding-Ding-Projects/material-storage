// True while the lock screen lies over files that are still open, because work goes on behind it. Nothing may then say
// the name of a file.
export const veil = { on: false, /** From the moment the files begin to lock until this page has heard that they are. */ shutting: false };
