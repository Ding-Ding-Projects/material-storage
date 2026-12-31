import { describe, expect, it } from 'vitest';
import { computerLine, verdict } from '../src/views/tools/models/fit';

const GB = 1e9, pc = { memory: 32 * GB, free: 20 * GB, threads: 16, disk: 200 * GB };
describe('what a model is likely to do here', () => {
  it('runs well when the graphics card holds it', () => { const v = verdict(5.2 * GB, { ...pc, cards: [{ name: 'RTX', memory: 12 * GB }] }); expect(v.is).toBe('well'); expect(v.why).toContain('12 GB'); });
  it('is limited when only part fits on the card, or it is large for a processor', () => { expect(verdict(20 * GB, { ...pc, cards: [{ name: 'RTX', memory: 12 * GB }] }).is).toBe('limits'); expect(verdict(5.2 * GB, pc).is).toBe('limits'); });
  it('a small one runs well on the processor', () => expect(verdict(1.3 * GB, pc).is).toBe('well'));
  it('is unlikely when memory or the disk is too small', () => { expect(verdict(40 * GB, pc).is).toBe('unlikely'); expect(verdict(5 * GB, { ...pc, disk: 2 * GB }).why).toContain('disk'); expect(verdict(5 * GB, { ...pc, disk: 2 * GB }, { here: true }).is).toBe('limits'); });
  it('an unknown size or computer is never guessed', () => { expect(verdict(0, pc).is).toBe('unknown'); expect(verdict(5 * GB, undefined).is).toBe('unknown'); });
  it('shared memory counts once', () => expect(verdict(20 * GB, { ...pc, memory: 24 * GB, cards: [{ name: 'Apple', memory: 16 * GB, shared: true }] }).is).toBe('unlikely'));
  it('a longer context needs more', () => expect(verdict(9 * GB, { ...pc, cards: [{ name: 'RTX', memory: 12 * GB }] }, { context: 131072 }).is).not.toBe('well'));
  it('knows a model made of experts by its name, and says when memory is in use', () => {
    const big = { ...pc, memory: 80 * GB, free: 38 * GB, cards: [{ name: 'RTX', memory: 8.6 * GB }] }; expect(verdict(19 * GB, big, { name: 'qwen3:30b-a3b' }).is).toBe('well'); expect(verdict(19 * GB, big, { name: 'gemma3:27b' }).is).toBe('limits');
    expect(verdict(19 * GB, big).why).toMatch(/Perhaps 2 words a second/); expect(verdict(48 * GB, big, { name: 'x-80b-a3b' }).why).toContain('Only 38 GB of memory is free right now');
  });
  it('says what it rests on', () => { expect(computerLine(pc)).toContain('no graphics card found'); expect(computerLine({ ...pc, cards: [{ name: 'RTX 4070', memory: 12 * GB }] })).toContain('RTX 4070 12 GB'); });
});
