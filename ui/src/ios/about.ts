// The sheet with everything about a file: where it is, whether the iPhone can lose it, its older versions, what others see.
import { tp, t } from '../i18n';
import { bytes } from '../kit/format';
import { formatTime } from '../ui';
import type { Item } from '../files/client';
import { act, copyPlaces, folder, full, places } from '../files/state';
import { placeIcon, placeName } from '../files/details';
import { hrefOf, inside, NOOK } from '../files/nook';
import { view } from '../files/viewer';
import * as pick from '../files/pick';
import * as a from '../files/actions';
import type { Line, Page, Part } from './describe';
import { chooseFrom, fileMenu, menu, sheet, sifted } from './menus';
import { dotOf } from './files';

const go = (hash: string) => () => { location.hash = hash; };
/** What a person wants to know first: would the file be lost with the iPhone? Only a place that has all of it counts. */
export function keeps(w: { packs: number; places: Record<string, number> } | undefined, on: { id: string; trouble?: unknown; away?: unknown }[]): { safe: boolean; n: number } {
  const n = w?.packs ? on.filter((p) => !p.trouble && (w.places[p.id] ?? 0) >= w.packs).length : 0; return { safe: n > 0, n };
}
export function about(one?: Item): boolean {
  const first = one ?? (pick.count() === 1 ? pick.items()[0] : undefined);
  if (!first && pick.count() > 1) { fileMenu(undefined, 'list'); return true; }
  const at = /^#\/files\/([^/?]+)/.exec(location.hash)?.[1], here = at ? folder(at).value?.folder : undefined, x0 = first ?? here; if (!x0) return false;
  sheet('about', (s): Page => {
    const x = full(x0.id).value, file = x0.kind === 'file', w = x?.where, on = places().filter((p) => !p.off), k = keeps(w, copyPlaces()), l = [x ?? x0] as Item[];
    const fact = (id: string, title: string, sub: string, icon: string, o: Partial<Line> = {}): Line => ({ id, title, sub, icon, ...o });
    const parts: (Part | false | undefined)[] = [
      file && { id: 'safe', style: 'cards', items: [{ id: 'safe', title: !x ? tp('Looking', '睇緊') : k.safe ? tp('The iPhone can lose it', '部 iPhone 冇咗都唔怕') : tp('Keep the app on this iPhone', '唔好刪呢部 iPhone 嘅 app'), icon: k.safe ? 'cloud_done' : 'mobile', tone: k.safe ? 'green' : 'tc',
        sub: !x ? undefined : k.safe ? tp(`All of it is at ${k.n === 1 ? 'one storage place' : `${k.n} storage places`}, so deleting the app loses nothing of it.`, `成個檔案喺 ${k.n} 個儲存地方，刪咗 app 都唔會冇。`) : on.length ? tp('No storage place has all of it yet. Deleting the app now would lose it.', '仲未有儲存地方有晒成個檔案，而家刪 app 就會冇咗。') : tp('It is nowhere else. Deleting the app would lose it.', '其他地方都冇，刪 app 就會冇咗。'), ...(on.length || !x ? {} : { after: 'next', run: go('#/places') }) }] },
      { id: 'quick', style: 'tiles', items: [
        !inside(x0) && { id: 'share', title: tp('Share', '分享'), icon: 'link', tone: 'sc', run: () => a.share(l) }, { id: 'star', title: (x ?? x0).star ? tp('Unstar', '除星') : tp('Star', '加星'), icon: 'star', tone: 'sc', run: () => void a.star(l) }, { id: 'more', title: tp('More', '更多'), icon: 'more_horiz', tone: 'sc', run: () => menu(a.menuFor(l, 'list')) },
      ] },
      file && { id: 'where', style: 'lines', title: tp('Where it is', '擺咗喺邊'), items: [
        fact('here', tp('This iPhone', '呢部 iPhone'), !w || w.here >= w.packs ? tp('all of it', '全部') : w.here ? tp('a part', '一部分') : tp('not kept here', '冇留喺度'), 'mobile'),
        ...on.map((p) => { const n = w?.places[p.id] ?? 0, ok = !!w?.packs && n >= w.packs; return fact(`place ${p.id}`, placeName(p), p.away ? tp('another device sees to it', '另一部機睇住') : p.trouble ? tp('has a problem', '有啲問題') : ok ? tp('there', '喺度') : n ? `${Math.round((n / w!.packs) * 100)}%` : tp('not yet', '未送到'), placeIcon(p.kind), { tone: p.trouble ? 'ec' : undefined, after: 'next', run: go('#/places') }); }),
        !on.length && fact('connect', tp('Connect a storage place', '接駁儲存地方'), tp('So a lost device loses nothing', '冇咗部機都唔怕'), 'add_link', { after: 'next', run: go('#/places') }),
      ] },
      { id: 'facts', style: 'lines', title: tp('About it', '關於佢'), items: [
        fact('size', tp('Size', '大細'), file ? bytes(x0.size) : x ? tp(`${bytes(x.inside.size)} in ${x.inside.files} ${x.inside.files === 1 ? 'file' : 'files'}`, `${x.inside.files} 個檔案，${bytes(x.inside.size)}`) : '', 'data_usage'), fact('changed', tp('Changed', '改過'), formatTime(x0.mtime), 'schedule'),
        x && fact('in', tp('In', '喺'), x.path.length > 1 ? x.path.at(-2)!.name : inside(x) ? tp('Private vault', '私人夾萬') : t('nav.files'), 'folder', { after: 'next', run: go(inside(x) ? hrefOf(x.path.at(-2)?.id ?? NOOK) : x.path.length > 1 ? `#/files/${x.path.at(-2)!.id}` : '#/files') }),
        !!x?.note && fact('note', tp('Note', '筆記'), x.note, 'sticky_note_2'), !!x?.tags.length && fact('tags', tp('Tags', '標籤'), x.tags.join(', '), 'label'),
      ] },
      !!x?.history && x.history.length > 1 && { id: 'versions', style: 'lines', title: tp('Versions', '版本'), items: x.history.map((v) => fact(`version ${v.id}`, formatTime(v.at), `${bytes(v.size)}${v.device ? `, ${v.device}` : ''}${v.now ? `, ${tp('now', '而家')}` : ''}`, 'history', v.now ? {} : { after: 'next', run: () => chooseFrom(formatTime(v.at), 'history', [['look', tp('Look at it', '睇下')], ['back', tp('Bring back', '攞返')]], '', (c) => (c === 'look' ? view(x0, undefined, false, v.id) : void act('bringBack', { id: x0.id, version: v.id }, tp('That version is back. The other one is kept.', '嗰個版本返咗嚟，另一個照留。')))) })) },
      file && { id: 'others', style: 'note', title: tp('What others can see', '其他人見到乜'), items: [{ id: 'others', title: tp('Blocks of random bytes with random names. Not the file name, its real size or its folder.', '一嚿嚿亂碼，連個名都係亂嘅。睇唔到檔名、真正大細同資料夾。') }] },
    ];
    return { id: 'about', theirs: true, title: x0.name, sub: dotOf(x ?? x0).dotLabel, ...sifted('about', s, tp('Search the details', '搵詳情'), parts) };
  });
  return true;
}
