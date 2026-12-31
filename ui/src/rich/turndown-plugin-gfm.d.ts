declare module '@joplin/turndown-plugin-gfm' { import type TurndownService from 'turndown'; export const gfm: (s: TurndownService) => void; }
declare module 'turndown' {
  export default class TurndownService {
    constructor(o?: Record<string, string>);
    use(p: (s: TurndownService) => void): this;
    addRule(name: string, rule: { filter: string[] | ((n: HTMLElement) => boolean); replacement: (text: string, n: HTMLElement) => string }): this;
    escape(s: string): string;
    turndown(html: string): string;
  }
}
