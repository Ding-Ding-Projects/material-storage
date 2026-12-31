// These fail if the server pages, or what they ask the host for, are taken away.
import { describe, it, expect, beforeAll } from 'vitest';
import { inside } from './inside';
import { startShell } from '../src/shell';

const server = { id: 'abc123abc123', name: 'Garden', version: '1.21.4', port: 25565, memoryMb: 2048, java: 21, eula: false, state: 'stopped', downloaded: true, players: [], log: [], forceAfter: 60000, crashed: false };
const asked: string[] = [];
const answers: Record<string, unknown> = { 'mc-list': [server], 'mc-status': { java: 21, folder: 'servers' }, 'mc-view': server, 'mc-door': { on: false, open: false, port: 25566, pagePort: 25580, serverPort: 25565, near: [], codes: 0, tunnel: false, whitelist: true, verified: true, history: [] }, 'mc-settings': { values: { motd: 'Hello' }, known: { motd: { type: 'text' } } }, 'mc-players': { online: [], allowed: ['Robin'], ops: [], banned: [] }, 'mc-backups': [], 'mc-versions': [{ id: '1.21.4', type: 'release', released: '' }] };

describe('the Minecraft server pages', () => {
  let root: HTMLElement;
  beforeAll(async () => {
    await inside();
    (globalThis as any).materialStorage = { bridge: { capabilities: async () => ({ git: true, rad: false, docker: false }), run: async (op: { op: string }) => { asked.push(op.op); return { ok: true, output: JSON.stringify(answers[op.op] ?? null) }; } } };
    root = document.createElement('div'); document.body.append(root); location.hash = '#/tools'; startShell(root);
  });
  const show = async (hash: string, expected: RegExp) => {
    location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    for (let i = 0; i < 100 && !expected.test(root.textContent ?? ''); i++) await new Promise((r) => setTimeout(r, 50));
    expect(root.textContent).toMatch(expected);
  };
  it('lists servers and draws each page from the host answers', async () => {
    await show('#/tools/servers', /Garden[\s\S]*Java 21 is installed/);
    await show('#/tools/servers/new', /Make the server/);
    await show(`#/tools/servers/${server.id}`, /Minecraft licence/);
    await show(`#/tools/servers/${server.id}/console`, /One command|Nothing yet/);
    await show(`#/tools/servers/${server.id}/settings`, /Find a setting|Stopped/);
    await show(`#/tools/servers/${server.id}/players`, /Robin[\s\S]*Open the door/);
    await show(`#/tools/servers/${server.id}/backups`, /No backup yet/);
    // On another computer: where players connect, and what to do when its files are still there.
    Object.assign(server, { where: 'far', host: 'pat@192.168.1.20:2222', away: true });
    await show(`#/tools/servers/${server.id}`, /newest files are still on 192\.168\.1\.20[\s\S]*Bring the files back/);
    [...root.querySelectorAll('md-filled-button, button')].find((b) => b.textContent!.includes('Bring the files back'))!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await show(`#/tools/servers/${server.id}`, /The files are here again/); expect(asked).toContain('mc-bring');
    for (const op of ['mc-list', 'mc-view', 'mc-settings', 'mc-players', 'mc-backups', 'mc-versions']) expect(asked).toContain(op);
  });
});
