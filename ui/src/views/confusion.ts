// The confused-duckling tab: one page that answers "what is the app doing right now?".
import { nothing } from 'lit';
import { jobs, Job } from '../jobs';
import { pageHeader, card, empty } from './parts';
import { t, tf } from '../i18n';
import { icon, iconBtn, plain, progress } from '../c';
import { tp } from '../i18n';
import { allWork, meter, percent, type Work } from '../workbar';
import { formatTime } from '../ui';
import { queueList } from '../records/queue-view';
import { queue } from '../records/queue';
import { html, jobName } from '../words';
import { zh } from '../cantonese';

const time = (ms: number) => formatTime(ms, { date: false, seconds: true });

function jobRow(j: Job) {
  return html`<li class="job ${j.state}"><strong>${zh(j.kind)}: <span data-user-text>${jobName(j.title)}</span></strong>
    ${j.waitsOn ? html`<span class="muted">${tf('queue.after', { name: j.waitsOn })}</span>` : nothing}
    ${j.state === 'running' ? progress() : nothing}
    <ol class="job-steps">${j.steps.map((s) => html`<li>${zh(s.label)} <time>${time(s.at)}</time></li>`)}</ol>
    ${j.error ? html`<p class="plain-words">${t('confusion.wrong')} ${j.error} <a href="#/problems">${t('confusion.log')}</a></p>` : nothing}</li>`;
}

/** Work that tells how far it is: downloads, answers, programs and models, the ones that wait for a person too. */
const workRow = (w: Work) => html`<li class="job ${w.held ? '' : 'running'}" data-key=${w.id}><div class="row">${plain() ? nothing : icon(w.icon)}<strong class="f1" data-user-text>${w.href ? html`<a href=${w.href}>${w.title}</a>` : w.title}</strong><b>${percent(w)}</b>${w.pause ? iconBtn('pause', `${tp('Pause', '暫停')}: ${w.title}`, w.pause) : nothing}${w.resume ? iconBtn('play_arrow', `${tp('Go on', '繼續')}: ${w.title}`, w.resume) : nothing}${w.stop ? iconBtn('stop', `${tp('Stop', '停')}: ${w.title}`, w.stop) : nothing}</div>
  <p class="plain-words">${w.detail ?? tp('Working', '做緊')}</p>${meter(w)}</li>`;
const byJobs = (w: Work) => w.id.startsWith('j:');

export function confusionView() {
  const work = allWork().filter((w) => !byJobs(w)), going = work.filter((w) => !w.waiting && !w.held), line = work.filter((w) => w.waiting), held = work.filter((w) => w.held);
  const running = jobs.running();
  const failed = jobs.failed();
  const calm = !running.length && !failed.length && !queue.all().length && !work.length;
  return html`${pageHeader(t('confusion.title'), t('confusion.about'))}
  ${calm ? card(empty(t('confusion.calm'), 'sentiment_satisfied')) : nothing}
  <div class="grid">
    ${card(html`<h2 class="md-typescale-title-large">${tf('confusion.running', { count: running.length + going.length })}</h2>${running.length + going.length ? html`<ul class="jobs">${going.map(workRow)}${running.map(jobRow)}</ul>` : html`<p>${t('confusion.none')}</p>`}`)}
    ${card(html`<h2 class="md-typescale-title-large">${tf('confusion.waiting', { count: queue.all().length + line.length + held.length })}</h2>${line.length + held.length ? html`<ul class="jobs">${line.map((w) => html`<li class="job" data-key=${w.id}><strong data-user-text>${w.title}</strong><p class="plain-words">${tp('Starts by itself when there is room.', '有位就會自己開始。')}</p></li>`)}${held.map(workRow)}</ul>` : nothing}${queue.all().length || !(line.length + held.length) ? queueList() : nothing}`)}
    ${card(html`<h2 class="md-typescale-title-large">${tf('confusion.problems', { count: failed.length })}</h2>${failed.length ? html`<ul class="jobs">${failed.map(jobRow)}</ul>` : html`<p>${t('confusion.none')}</p>`}`)}
    ${card(html`<h2 class="md-typescale-title-large">${t('confusion.help')}</h2><dl class="faq">
      <dt>${t('confusion.q.node')}</dt><dd>${t('confusion.a.node')}</dd>
      <dt>${t('confusion.q.grey')}</dt><dd>${t('confusion.a.grey')}</dd>
      <dt>${t('confusion.q.missing')}</dt><dd>${t('confusion.a.missing')}</dd>
    </dl><p><a href="#/questions">${t('nav.questions')}</a> · <a href="#/help">${t('nav.help')}</a></p>`)}
    ${card(html`<h2 class="md-typescale-title-large">${t('confusion.done')}</h2>${jobs.done().length ? html`<ul class="jobs compact">${jobs.done().slice(0, 10).map((j) => html`<li>${zh(j.kind)}: <span data-user-text>${jobName(j.title)}</span> <span class="muted">${j.ended ? j.ended - j.started : 0} ms</span></li>`)}</ul>` : html`<p>${t('confusion.none')}</p>`}`)}
  </div>`;
}
