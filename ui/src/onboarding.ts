// The first minutes, once the account is there: a free place, the look and language, and the files.
// Every step does the real thing, can be skipped, and is where a person left it.
import { nothing } from 'lit';
import { settings } from './settings';
import { btn, icon, plain, select } from './c';
import { refresh } from './load';
import { t, tf, tp } from './i18n';
import { openModal, Modal } from './modal';
import { toast } from './ui';
import { html } from './words';
import { buildLine } from './build';
import { startTour } from './records/tour';
import { me, places } from './files/state';
import { connect } from './files/places-page';
import { choose } from './files/actions';
import { placeIcon, placeName } from './files/details';

const ART = ['cloud', 'palette', 'folder_open'] as const;
export function startOnboarding(): void {
  let step = settings.get().setupStep, finished = false;
  openModal((m: Modal) => {
    const s = settings.get(), update = () => m.redraw(), on = places();
    const steps = [
      { title: tp('Where should the copies go?', '副本擺去邊？'), body: html`<p>${tp('Your files are locked and on this device already. One free place more, and a lost device loses nothing.', '你啲檔案已經上咗鎖喺呢部機。加多一個免費地方，冇咗部機都唔怕。')}</p><div class="f-ways">${(['github', 'dockerhub', ...(me().can.folder ? ['folder'] : ['host'])] as const).map((k) => { const have = on.some((p) => p.kind === k); return html`<button ?disabled=${have} @click=${() => connect(k as 'github')}>${plain() ? nothing : icon(have ? 'check_circle' : placeIcon(k as 'github'))}<span><strong>${placeName({ kind: k as 'github' })}</strong><small>${have ? tp('Connected', '接駁好') : k === 'github' ? tp('Best for most people', '啱大部分人') : k === 'dockerhub' ? tp('A good second copy', '好好嘅第二份') : k === 'folder' ? tp('A USB disk or another drive', 'USB 碟或者另一隻碟') : tp('A computer of yours', '你自己部電腦')}</small></span></button>`; })}</div>` },
      { title: t('ob.look'), body: html`${select(t('set.look'), s.look, [['modern', t('set.look.modern')], ['plain', t('set.look.plain')]], (v) => { settings.set({ look: v as any }); update(); })}${select(t('set.theme'), s.theme, [['system', tp('As this device', '跟部機')], ['light', tp('Light', '光')], ['dark', tp('Dark', '暗')]], (v) => { settings.set({ theme: v as any }); update(); })}${select(t('set.language'), s.language, [['en', 'English'], ['yue', '廣東話'], ['both', 'Both · 雙語']], (v) => { settings.set({ language: v as any }); update(); })}` },
      { title: tp('Put something in', '放啲嘢入嚟'), body: html`<p>${tp('Drop files on the window whenever you like. You can start now.', '隨時將檔案掉入個視窗。而家就可以開始。')}</p><div class="row wrap">${btn(tp('Add files', '加檔案'), () => { choose('root', 'files'); finished = true; m.close(); }, { kind: 'tonal', icon: 'upload_file' })}${btn(tp('Add a folder', '加成個資料夾'), () => { choose('root', 'folder'); finished = true; m.close(); }, { kind: 'tonal', icon: 'drive_folder_upload' })}</div>` },
    ];
    step = Math.min(Math.max(step, 0), steps.length - 1); const cur = steps[step], last = step === steps.length - 1;
    return html`${plain() ? nothing : html`<div class="ob-art at-${step}" aria-hidden="true"><i></i><b>${icon(ART[step])}</b></div><div class="ob-dots" aria-hidden="true">${steps.map((_, i) => html`<i class=${i === step ? 'on' : i < step ? 'done' : ''}></i>`)}</div>`}
      <p class="muted">${tf('ob.step', { step: step + 1, of: steps.length })}</p>${step ? nothing : buildLine()}<h2 class="md-typescale-headline-small">${cur.title}</h2>${cur.body}
      <div class="row ob-go">${step > 0 ? btn(t('ob.back'), () => { step--; settings.set({ setupStep: step }); update(); }, { kind: 'text' }) : nothing}${last ? nothing : btn(t('ob.skip'), () => m.close(), { kind: 'text' })}${btn(last ? t('ob.start') : t('ob.next'), () => { if (last) { finished = true; m.close(); } else { step++; settings.set({ setupStep: step }); update(); } }, { important: true })}</div>`;
  }, { label: tp('Getting started', '開始'), className: 'onboarding', onClose: () => {
    settings.set({ onboarded: true, ...(finished ? { setupStep: 0 } : {}) }); refresh();
    if (finished && !settings.get().tourDone) toast(t('tour.offer'), { action: t('tour.take'), onAction: () => startTour(0), timeout: 12000 });
  } });
}
