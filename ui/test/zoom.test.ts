// @vitest-environment jsdom
// Fingers on a picture: two enlarge it around where they are, one moves it, two quick taps go in and out, a swipe goes on.
import { beforeEach, expect, it } from 'vitest';
import { hands, Look, lookStyle, plainLook, zoomTo } from '../src/files/zoom';

let look: Look, box: HTMLElement, steps: number[], h: ReturnType<typeof hands>, clock = 1000;
beforeEach(() => {
  look = plainLook(); steps = []; clock += 5000; box = document.createElement('div'); box.innerHTML = '<img>';
  Object.defineProperties(box, { clientWidth: { value: 400 }, clientHeight: { value: 800 } }); box.getBoundingClientRect = () => ({ left: 0, top: 100, width: 400, height: 800 }) as DOMRect;
  Object.defineProperties(box.querySelector('img')!, { offsetWidth: { value: 400 }, offsetHeight: { value: 300 } });
  h = hands(() => look, () => {}, (by) => steps.push(by));
});
const ev = (type: string, id: number, x: number, y: number, after = 16) => ({ type, pointerId: id, clientX: x, clientY: y, button: 0, pointerType: 'touch', timeStamp: (clock += after), currentTarget: box }) as unknown as PointerEvent;
const tap = (x: number, y: number) => { h.down(ev('pointerdown', 1, x, y)); h.up(ev('pointerup', 1, x, y, 40)); };

it('enlarges with two fingers and keeps what is between them where it is', () => {
  h.down(ev('pointerdown', 1, 250, 500)); h.down(ev('pointerdown', 2, 350, 500)); h.move(ev('pointermove', 1, 200, 500)); h.move(ev('pointermove', 2, 400, 500));
  expect(look.zoom).toBeCloseTo(2); expect(look.moving).toBe(true);
  // The point under the fingers was 100 right of the middle; at twice the size it is still there.
  expect(look.x + 100 * look.zoom).toBeCloseTo(100);
  h.up(ev('pointerup', 1, 200, 500)); h.up(ev('pointerup', 2, 400, 500)); expect(look.moving).toBe(false); expect(steps).toEqual([]);
});
it('moves an enlarged picture with one finger, never past its edge', () => {
  zoomTo(look, 3, box); h.down(ev('pointerdown', 1, 100, 500)); h.move(ev('pointermove', 1, 150, 500)); expect(look.x).toBe(50);
  h.move(ev('pointermove', 1, 5000, 5000)); expect(look.x).toBe(400); expect(look.y).toBe(50); h.up(ev('pointerup', 1, 5000, 5000)); expect(steps).toEqual([]);
});
it('goes in and out with two quick taps, and not with two slow ones', () => {
  tap(200, 500); tap(202, 501); expect(look.zoom).toBe(2.5); tap(200, 500); tap(200, 500); expect(look.zoom).toBe(1); expect([look.x, look.y]).toEqual([0, 0]);
  clock += 2000; tap(200, 500); clock += 1000; tap(200, 500); expect(look.zoom).toBe(1);
});
it('goes to the next and the one before with a swipe, only at the plain size', () => {
  const swipe = (to: number) => { h.down(ev('pointerdown', 1, 200, 500)); h.move(ev('pointermove', 1, 200 + to, 505)); h.up(ev('pointerup', 1, 200 + to, 505)); };
  swipe(-120); swipe(120); expect(steps).toEqual([1, -1]); zoomTo(look, 2, box); swipe(-120); expect(steps).toEqual([1, -1]);
});
it('never gets smaller than the screen or lost after turning', () => { zoomTo(look, 0.1, box); expect(look.zoom).toBe(1); look.turned = 90; zoomTo(look, 12.5, box); expect(look.zoom).toBe(12); expect(lookStyle(look)).toContain('rotate(90deg) scale(12)'); });
