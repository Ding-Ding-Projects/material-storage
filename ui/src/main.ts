import { zh } from './cantonese';
import { keepScale } from './viewport';
import '@fontsource-variable/google-sans-flex/full.css';
import '@fontsource-variable/google-sans-code';
import 'material-symbols/rounded.css';
import './md';
import modernCss from './styles/app.css?inline';
import shellCss from './styles/shell.css?inline';
import recordsCss from './styles/records.css?inline';
import personalCss from './styles/personal.css?inline';
import lookCss from './styles/modern.css?inline';
import workspaceCss from './styles/workspace.css?inline';
import dockviewCss from './styles/dockview.css?inline';
import { applyTheme, themeKey, watchSystem } from './theme';
import { spread, watchPress } from './motion/drama';
import { shapeVars } from './shapes';
import { watchFrames } from './glass';
import { settings } from './settings';
import { startShell, initTabs } from './shell';
import { saveVocabulary } from './vocab';
import { startOwnWords } from './own-words';
import { celebrate } from './celebrate';
import { sound, toast } from './ui';
import { maybeDimSum } from './dimsum';
import { t } from './i18n';
import { start as startFiles } from './files/start';
import filesCss from './styles/files.css?inline';
import vaultCss from './styles/vault.css?inline';
import docsCss from './styles/docs.css?inline';
import docsBothCss from './styles/docs-both.css?inline';
import hubCss from './styles/hub.css?inline';
import apiCss from './styles/api.css?inline';
import toolsCss from './styles/tools.css?inline';
import webCss from './styles/web.css?inline';
import machinesCss from './styles/machines.css?inline';
import glassCss from './styles/glass.css?inline';
import googleCss from './styles/google.css?inline';
import polishCss from './styles/polish.css?inline';
import { watchSliders } from './fill';

keepScale();

// The docked panels are placed by their own rules in both looks, and so are the marks of Find and the pages on paper.
const dock = document.createElement('style');
dock.textContent = `${dockviewCss}\n${docsBothCss}`;
document.head.prepend(dock);
const modern = document.createElement('style');
modern.id = 'modern-look';
modern.textContent = [modernCss, shellCss, recordsCss, lookCss, personalCss, workspaceCss, toolsCss, apiCss, machinesCss, webCss, hubCss, glassCss, googleCss, filesCss, vaultCss, docsCss, polishCss].join('\n');
document.head.append(modern);
for (const [name, value] of Object.entries(shapeVars())) document.documentElement.style.setProperty(name, value);
// What was answered during the one-command setup.
const first = (globalThis as any).materialStorage?.first; if (first?.look || first?.language) settings.set(first);
applyTheme();
watchSystem();
watchFrames(() => applyTheme());
watchPress();
watchSliders();
let shade = themeKey();
settings.subscribe(() => { const now = themeKey(); if (now === shade) applyTheme(); else { shade = now; spread(() => applyTheme()); } });
setInterval(() => applyTheme(), 60_000); // schedules can switch looks while the app is open
startOwnWords();
initTabs();
// The iPhone app draws its own frame when its new look is switched on.
const phone = (globalThis as any).Capacitor?.getPlatform?.() === 'ios' ? await import('./ios') : undefined;
if (phone?.inUse()) phone.start();
startShell(document.getElementById('app')!);

// Drop a personal-wording JSON anywhere on the window.
addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', async (e) => {
  // Over the files a JSON is a file like any other.
  const f = e.dataTransfer?.files?.[0];
  if (e.defaultPrevented || !f || !/json$/i.test(f.name + f.type) || f.size > 2_000_000) return;
  e.preventDefault();
  const r = saveVocabulary(await f.text());
  if (r.ok) celebrate(r.vocabulary.name);
  else { sound('invalid'); toast(`The dropped file was not used: ${zh(r.error)}`, { tone: 'error' }); }
});

startFiles();
if (phone) void import('./ios/live').then((l) => l.start());
if (settings.get().onboarded) maybeDimSum();
