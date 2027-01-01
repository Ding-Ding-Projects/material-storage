// What the frame of the editor asks of an engine, whatever kind of file it edits. The frame owns the title, the save
// state, versions and saving; an engine owns the page and says what can be done on it. One list of actions feeds the
// toolbar, the menus, the tiles of a phone and the command search.
import { extOf } from '../files/kinds';

export interface Task { id: string; label: string; icon: string }
export interface DocAction {
  id: string; label: string; icon: string;
  /** The task whose toolbar holds it. */
  task: string;
  /** Actions of one group sit together. */
  group: string;
  shortcut?: string;
  on?: boolean;
  /** Why it cannot be used now. */
  off?: string;
  /** A list to pick from; `run` then gets the value picked. */
  choices?: [value: string, label: string][];
  value?: string;
  /** Whether the name is written on the button, not only its icon. */
  named?: boolean;
  run(value?: string): void;
}
export interface Spot { text: string; level: number; show(): void }
export interface Kept { label: string; text: string; count: number; show(): void }
/** One run of words that can be searched (a paragraph, a cell), and a stretch of it. */
export interface Piece { id: number; text: string }
export interface Hit { id: number; from: number; to: number }
export interface Finding {
  pieces(): Piece[];
  /** Marks the places, the current one more strongly, and brings it into sight when asked. */
  mark(hits: Hit[], current: number, reveal?: boolean): void;
  /** One step of undo. */
  replace(edits: (Hit & { text: string })[]): void;
  /** Where on the screen the current place is, or nothing when there is none. */
  where(): DOMRect | undefined;
  /**
   * Goes back to writing. The caret stands behind the place given, which the person was brought to, unless the person
   * has gone elsewhere in the page since: then, and without a place, it stands where the person was.
   */
  leave(hit?: Hit): void;
}
export interface Editing {
  find: Finding;
  /** Numbers about the whole file: words, characters and the like. */
  count(): [label: string, value: number][];
  /** A copy of the pages for paper. */
  printable(): HTMLElement;
  /** Takes in what is still being composed by an input method, before the document is saved or left. */
  settle(): void;
  /** Runs this now, or as soon as the word being composed has ended, which moving the page would cut short. */
  written(run: () => void): void;
  /** Keeps where the caret is. Calling the result gives the page the focus again with the caret there. */
  hold(): () => void;
  /** The whole file as it stands, in its own format. */
  bytes(): Uint8Array;
  tasks(): Task[];
  actions(): DocAction[];
  undo(): void;
  redo(): void;
  history(): { undo: boolean; redo: boolean };
  /** Short facts for the bar below the page. */
  facts(): string[];
  outline(): Spot[];
  /** Parts that are written back unchanged and cannot be edited. */
  kept(): Kept[];
  notes: string[];
  /** Whether the file chooses letter colours of its own, which ask for white paper. */
  coloured: boolean;
  destroy(): void;
}
/** What was typed in a small window, made into what is meant, or why it cannot be. */
export type Judged = { value: string } | { wrong: string };
export interface Asks {
  text(title: string, first: string, good: (typed: string) => Judged): Promise<string | null>;
  picture(): Promise<Uint8Array | null>;
  say(message: string): void;
}
export interface Engine {
  open(bytes: Uint8Array, name: string, host: HTMLElement, o: { readOnly: boolean; onChange: () => void; onLook?: () => void; ask: Asks }): Editing;
}

const TEXT = ['docx', 'odt', 'rtf'];
/** Whether a file of this name opens in the editor. */
export const canEdit = (name: string): boolean => TEXT.includes(extOf(name));
export const engineFor = (name: string): Promise<Engine> => (canEdit(name) ? import('./text-engine').then((m) => m.textEngine) : Promise.reject(new Error('No editor for this kind of file.')));
