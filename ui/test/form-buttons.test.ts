// No button made by the control factories may send the form it sits in: each has its own handler, and a
// Material button is a submit button unless told otherwise. On the sign-up form that once made the account
// the moment "Make one for me" was pressed.
import { describe, expect, it } from 'vitest';
import { html, render } from 'lit';
import { btn, iconBtn } from '../src/c';
import { gate } from '../src/files/auth';

const show = (v: unknown) => { const el = document.createElement('div'); document.body.append(el); render(v as any, el); return el; };
const BUTTONS = 'md-filled-button, md-filled-tonal-button, md-outlined-button, md-text-button, md-icon-button';

describe('buttons inside a form', () => {
  it('every kind of button is a plain button', () => {
    const el = show(html`<form>${(['filled', 'tonal', 'outlined', 'text'] as const).map((kind) => btn(kind, () => {}, { kind }))}${iconBtn('visibility', 'Show it', () => {})}</form>`);
    const all = [...el.querySelectorAll(BUTTONS)]; expect(all).toHaveLength(5);
    for (const b of all) expect(b.getAttribute('type'), b.tagName).toBe('button');
  });
  it('on the sign-up form only the hidden submit button sends it', () => {
    const el = show(gate()), form = el.querySelector('form')!;
    const all = [...form.querySelectorAll(BUTTONS)]; expect(all.length).toBeGreaterThan(3);
    for (const b of all) expect(b.getAttribute('type'), b.textContent ?? '').toBe('button');
    expect(form.querySelectorAll('button[type=submit]')).toHaveLength(1);
    for (const b of form.querySelectorAll('button:not([type=submit])')) expect(b.getAttribute('type')).toBe('button');
  });
});
