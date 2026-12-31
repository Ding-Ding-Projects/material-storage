// Every design is tied to the screen that follows it, so a new design, a lost screen or a renamed part shows here.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { render, TemplateResult } from 'lit';
import { viewFor } from '../src/shell';
// @ts-expect-error a plain module that the scripts use as well
import { drawn, parity, same } from '../../scripts/parity.mjs';

const root = resolve(__dirname, '../..'), list = parity() as Record<string, { title: string; width: number; height: number; by: string; screen?: string; stage?: string; window?: string; parts: string[]; differs?: string }>, canvas = JSON.parse(readFileSync(resolve(root, 'design/canvas.json'), 'utf8')), boards = (canvas.boards ?? canvas) as Record<string, { title: string; w: number; h: number }>;
describe('the designs and the screens', () => {
  it('has every design once, with the title and the size it has now', () => {
    const files = readdirSync(resolve(root, 'design/boards')).filter((f) => f.endsWith('.dc.html')).sort(); expect(Object.keys(boards).sort()).toEqual(files); expect(Object.keys(list).map((k) => `${k}.dc.html`).sort()).toEqual(files);
    for (const [k, b] of Object.entries(boards)) expect(list[k.replace('.dc.html', '')], k).toMatchObject({ title: b.title, width: b.w, height: b.h });
  });
  it('shares parts that are really drawn, and says what differs in a whole sentence', () => {
    for (const [k, e] of Object.entries(list)) { expect(e.parts.length, k).toBeGreaterThan(0); const t = drawn(k); expect(e.parts.filter((p) => !same(t, p)), k).toEqual([]); if (e.parts.length < 3) expect(e.differs, `${k} shares little, so it has to say why`).toBeTruthy(); if (e.differs !== undefined) expect(e.differs, k).toMatch(/^[A-Z].{20,}\.$/s); expect(['app', 'visitor', 'extension', 'test'], k).toContain(e.by); }
  });
  it('names a screen that is there', () => {
    const el = document.createElement('div');
    for (const [k, e] of Object.entries(list)) { if (e.by === 'app') expect(!!(e.screen || e.stage || e.window), k).toBe(true); if (!e.screen) continue; const [name, ...params] = e.screen.split('/').map(decodeURIComponent); render(viewFor({ name, params, raw: e.screen } as never) as TemplateResult, el); expect(el.querySelector('.lost'), `${k}: ${e.screen}`).toBeNull(); }
  });
});
