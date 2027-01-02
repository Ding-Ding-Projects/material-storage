// What the frame of the editor asks of an engine, whatever kind of file it edits. The frame owns the title, the save
// state, versions and saving; an engine owns the page and says what can be done on it. One list of actions feeds the
// toolbar, the menus, the tiles of a phone and the command search.
import type { TemplateResult } from 'lit';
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
  /** One step of undo. Gives how many were replaced when that may be fewer than were asked for; why is then said already. */
  replace(edits: (Hit & { text: string })[]): number | void;
  /** Where on the screen the current place is, or nothing when there is none. */
  where(): DOMRect | undefined;
  /**
   * Goes back to writing. The caret stands behind the place given, which the person was brought to, unless the person
   * has gone elsewhere in the page since: then, and without a place, it stands where the person was.
   */
  leave(hit?: Hit): void;
}
/**
 * What an engine adds when it fills the whole space under the toolbar with a view of its own, as the grid of a workbook
 * does, instead of lying on paper. The frame then leaves out what belongs to pages: outline, white paper and words counted.
 */
export interface Desk {
  /** The tools under the thumb on a phone, by the id of their action. */
  quick: string[];
  /** The groups of actions in the menu of what was pressed last, in this order, and the name and picture of a group. */
  menu(): { groups: string[]; names: Record<string, [label: string, icon: string]> };
  /** Keys that work here and have no action of their own. */
  keys(): [key: string, label: string][];
  /** What stands beside it now, such as the settings of a chart. */
  side(): { label: string; body: TemplateResult; close(): void } | undefined;
  /** How large it is drawn, in percent, and how far that goes. */
  zoom: { least: number; most: number; set(percent: number): void };
  /** Grows whenever the facts may differ though nothing was changed, as when other cells are chosen. */
  looked(): number;
  /** The facts about what is chosen, for a screen with no room for the others. Empty when there is nothing to add up. */
  brief(): string[];
}
/**
 * What an engine adds that lays out a workplace of its own, as slides do, where a text has one page of paper. The frame
 * then gives it all the room there is and leaves out what only belongs to a page: outline, white paper, page alone.
 */
export interface Workplace {
  /** Ids of the actions under the thumb on a phone. */
  quick: string[];
  /** Buttons at the end of the header. The last is the main one. */
  lead(): DocAction[];
  zoom(percent: number): void;
  /** What the numbers of `count` leave out. */
  countNote: string;
  /** Groups of actions in the menu of the place the pointer is at. */
  menu(at: MouseEvent): string[];
  /** Names and icons for groups of actions the frame does not know. */
  groups: Record<string, [label: string, icon: string]>;
  /** Keys that have no button. */
  keys(): [key: string, label: string][];
  /** A key pressed anywhere in the window. True when it was used. */
  key(e: KeyboardEvent): boolean;
  /** Takes away what stands over the whole window. Called when the files are locked. */
  rest(): void;
}
export interface Editing {
  desk?: Desk;
  place?: Workplace;
  find: Finding;
  /** Numbers about the whole file: words, characters and the like. */
  count(): [label: string, value: number][];
  /** A copy of the pages for paper. */
  /** A press on the paper beside or below the words, at a place on the screen. */
  near?(x: number, y: number): void;
  printable(): HTMLElement;
  /** Takes in what is still being composed by an input method, before the document is saved or left. */
  settle(): void;
  /** Runs this now, or as soon as the word being composed has ended, which moving the page would cut short. */
  written(run: () => void): void;
  /** Keeps where the caret is. Calling the result gives the page the focus again with the caret there. */
  hold(): () => void;
  /** The whole file as it stands, in its own format. */
  bytes(): Uint8Array;
  /** The same, as it stands now, but written without holding up the page. For engines whose files can be large. */
  later?(): Promise<Uint8Array>;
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
  /** Reads a file that is opened next without holding up the page. For engines whose files can be large. */
  ready?(bytes: Uint8Array, name: string): Promise<void>;
  open(bytes: Uint8Array, name: string, host: HTMLElement, o: { readOnly: boolean; onChange: () => void; onLook?: () => void; ask: Asks }): Editing;
}

const TEXT = ['docx', 'odt', 'rtf'], SHEETS = ['xlsx', 'ods', 'csv'], SLIDES = ['pptx', 'odp'];
export const isSheet = (name: string): boolean => SHEETS.includes(extOf(name));
export const isSlides = (name: string): boolean => SLIDES.includes(extOf(name));
/** Whether a file of this name opens in the editor. */
export const canEdit = (name: string): boolean => TEXT.includes(extOf(name)) || isSheet(name) || isSlides(name);
/** The code of an engine is fetched when a file of its kind is opened, and not before. */
export const engineFor = (name: string): Promise<Engine> => (isSheet(name) ? import('./sheet-engine').then((m) => m.sheetEngine)
  : isSlides(name) ? import('./slides-engine').then((m) => m.slidesEngine)
  : canEdit(name) ? import('./text-engine').then((m) => m.textEngine) : Promise.reject(new Error('No editor for this kind of file.')));
