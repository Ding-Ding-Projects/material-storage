// The Windows drive shows these screens too. It is no browser, and it is not the main app: each page has to say what is true there.
import { render } from 'lit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const g = globalThis as any, settle = () => new Promise((r) => setTimeout(r, 0));
const text = (v: unknown): string => { const el = document.createElement('div'); render(v as any, el); return el.textContent!.replace(/\s+/g, ' '); };
let had: unknown;
beforeEach(() => { had = g.materialStorage; vi.resetModules(); });
afterEach(() => { g.materialStorage = had; });

describe('where the screens run', () => {
  it('the drive shows its real folder and opens it, and never speaks of a browser', async () => {
    const open = vi.fn(async () => ({ ok: true })); g.materialStorage = { dataFolder: { path: async () => 'C:\\Made up\\Drive', open } };
    const { dataFolderView } = await import('../src/views/data-folder'); dataFolderView(); await settle();
    const el = document.createElement('div'); render(dataFolderView(), el); expect(el.textContent).toContain('C:\\Made up\\Drive'); expect(el.textContent).not.toMatch(/browser|瀏覽器/i);
    [...el.querySelectorAll<HTMLElement>('md-filled-tonal-button, button')].find((b) => /Open the folder/.test(b.textContent!))!.click(); expect(open).toHaveBeenCalledOnce();
  });
  it('the drive names the main app where something needs it', async () => {
    g.materialStorage = { dataFolder: {} }; const { WHY_NO_BRIDGE } = await import('../src/bridge'); expect(WHY_NO_BRIDGE).toMatch(/main app/); expect(WHY_NO_BRIDGE).not.toMatch(/browser/i);
    const machines = text((await import('../src/views/tools/machines')).view([])); expect(machines).toMatch(/main app/); expect(machines).not.toMatch(/A browser/);
  });
  it('a browser page still says that it is one', async () => {
    delete g.materialStorage; const { dataFolderView } = await import('../src/views/data-folder'); expect(text(dataFolderView())).toMatch(/A browser decides/); expect((await import('../src/bridge')).WHY_NO_BRIDGE).toMatch(/browser/);
  });
  it('the main app keeps its two folders with their buttons', async () => {
    const f = { profile: 'C:\\P', saves: 'C:\\S' }; g.materialStorage = { data: { get: async () => ({ ...f, defaults: f }) }, dataFolder: {} };
    const { dataFolderView } = await import('../src/views/data-folder'); dataFolderView(); await settle(); const t = text(dataFolderView()); expect(t).toContain('C:\\P'); expect(t).toContain('C:\\S');
  });
});
