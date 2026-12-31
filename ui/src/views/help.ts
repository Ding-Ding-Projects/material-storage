// Offline help: every bundled article with search, plus the tour, setup and keyboard help.
import { zh } from '../cantonese';
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { ARTICLES, Article, inAppLink, picture } from '../records/articles';
import { settings } from '../settings';
import { rendered } from '../records/rendered';
import { newSearch, searchBox, filterBy } from '../regex/search-box';
import { pageHeader, card, empty } from './parts';
import { btn, icon } from '../c';
import { t, tf, tp } from '../i18n';
import { copy, formatTime } from '../ui';
import { theBuild } from '../build';
import { questions } from '../records/faq';
import { SHORTCUTS } from '../records/shortcuts';
import { startTour } from '../records/tour';
import { startOnboarding } from '../onboarding';

const search = newSearch();
const titleOf = (a: Article) => (settings.effective().language === 'yue' && a.titleYue) || zh(a.title);

/** With both languages on, one text comes after the other. */
const textOf = (a: Article): string => { const l = settings.effective().language; return !a.bodyYue || l === 'en' ? a.body : l === 'yue' ? a.bodyYue : `${a.body}\n\n---\n\n${a.bodyYue}`; };

/** What people ask, and what this copy of the app is. */
function beside(): TemplateResult {
  const b = theBuild(), list = questions();
  const facts: [string, string][] = [[tp('Version', '版本'), b?.version ?? tp('Unknown', '唔知')], ...(b?.changed ? [[tp('Updated', '更新'), formatTime(Date.parse(b.changed), { seconds: true })] as [string, string]] : []), [tp('Licence', '授權'), tp('MIT, with extra terms', 'MIT，另有附加條款')]];
  return html`<aside class="h-side" aria-label=${t('nav.questions')}>
    <section class="card"><h2>${icon('quiz')}${tp('People ask', '人哋會問')}</h2>${list.slice(0, 6).map((q) => html`<details class="question" data-user-text><summary>${q.q}</summary>${rendered(q.a, { label: q.q })}</details>`)}<p><a href="#/questions">${tp(`All ${list.length} questions`, `全部 ${list.length} 條問題`)}</a></p></section>
    <section class="card"><h2>${icon('info')}${tp('About', '關於')}</h2><dl class="h-facts">${facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>${btn(tp('Copy details', '複製資料'), () => void copy(facts.map(([k, v]) => `${k}: ${v}`).join('\n'), tp('Details', '資料')), { kind: 'text', icon: 'content_copy' })}</section></aside>`;
}
export function helpView(params: string[] = [], update: () => void = () => {}) {
  const current = ARTICLES.find((a) => a.id === params[0]);
  const found = filterBy(search, ARTICLES, (a) => `${a.title}\n${a.titleYue ?? ''}\n${a.body}\n${a.bodyYue ?? ''}`, update);
  return html`${pageHeader(t('nav.help'), t('help.about'), html`
      ${btn(t('tour.take'), () => startTour(), { kind: 'tonal', icon: 'tour' })}
      ${btn(t('help.setup'), () => startOnboarding(), { kind: 'text', icon: 'checklist' })}
      ${btn(t('nav.questions'), () => { location.hash = '#/questions'; }, { kind: 'text', icon: 'quiz' })}`)}
    <div class="help-layout"><nav aria-label=${t('help.articles')}>
      ${card(html`${searchBox({ label: t('help.search'), state: search, onChange: update })}
        <p class="muted" role="status">${tf('help.count', { shown: found.items.length, all: ARTICLES.length })}</p>
        ${found.items.length ? html`<ul class="article-list" data-user-text>${found.items.map((a) => html`<li data-m="article:${a.id}"><a href="#/help/${a.id}" aria-current=${a === current ? 'page' : nothing}>${titleOf(a)}</a></li>`)}</ul>` : empty(t('help.noMatch'), 'menu_book')}`)}
    </nav>
    <div>${current
      ? card(html`<div data-user-text>${rendered(textOf(current).replace(/^(#+ .*?)\s*\{#[\w-]+\}\s*$/gm, '$1'), { label: titleOf(current), link: (href) => inAppLink(current, href), picture: (src) => picture(current, src), base: 'https://github.com/Ding-Ding-Projects/material-storage/blob/main/' + current.path })}</div>`)
      : html`${card(html`<h2 class="md-typescale-title-large">${t('help.what')}</h2><p>${t('help.what.body')}</p>`)}${card(html`<h2 class="md-typescale-title-large">${t('help.data')}</h2><p>${t('help.data.body')}</p>`)}${card(html`<h2 class="md-typescale-title-large">${t('help.keyboard')}</h2><dl class="faq">${SHORTCUTS.map((s) => html`<dt><kbd>${s.shown}</kbd></dt><dd>${t(s.label)}</dd>`)}</dl><dl class="faq"><dt>${t('help.tabs')}</dt><dd>${t('help.tabs.body')}</dd><dt>${t('help.rightClick')}</dt><dd>${t('help.rightClick.body')}</dd></dl><p class="help">${t('help.pick')}</p>`)}`}</div>${beside()}</div>`;
}
