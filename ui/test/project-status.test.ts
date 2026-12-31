import { describe, it, expect } from 'vitest';
import { checksOf } from '../src/views/project-status';

const run = (name: string, status: string, conclusion: string | null, minute: number) => ({ name, status, conclusion, path: '.github/workflows/x.yml', run_started_at: `2026-12-26T05:${minute}:00Z`, updated_at: `2026-12-26T05:${minute}:30Z`, html_url: `https://github.com/x/${minute}`, head_commit: { message: 'What\n\nmore' } });
describe('how the project is doing', () => {
  it('takes the newest real result, and says when one is running', () => {
    const c = checksOf([run('CI', 'in_progress', null, 30), run('CI', 'completed', 'failure', 20), run('CI', 'completed', 'success', 10), run('Release', 'completed', 'cancelled', 30), run('Release', 'completed', 'success', 20), run('Look', 'completed', 'skipped', 30), run('Look', 'completed', 'success', 15), run('.github/x.yml', 'completed', 'failure', 40)]);
    expect(c.map((x) => [x.name, x.state, x.running, x.url])).toEqual([['CI', 'bad', true, 'https://github.com/x/20'], ['Look', 'good', false, 'https://github.com/x/15'], ['Release', 'good', false, 'https://github.com/x/20']]);
  });
});
