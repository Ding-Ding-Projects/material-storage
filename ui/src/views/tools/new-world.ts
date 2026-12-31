// A new world for one server, with every choice its version offers. The lists come from the
// version's own server file; the area can be drawn on a map of chunks or typed.
import { TemplateResult, nothing, svg } from 'lit';
import { html } from '../../words';
import { tp } from '../../i18n';
import { btn, icon, iconBtn, select, textField, toggle } from '../../c';
import { load, redraw, refresh } from '../../load';
import { pathField } from '../../pathfield';
import { newSearch, searchBox, filterBy } from '../../regex/search-box';
import { note, panel, seg } from './parts';

export interface Area { x: number; z: number; width: number; depth: number }
interface Rule { name: string; type: 'boolean' | 'number' | 'unknown'; min?: number; max?: number }
interface Limit { type: 'boolean' | 'number'; min?: number; max?: number; step?: number }
interface Flat { biome: string; features?: boolean; lakes?: boolean; layers: { block: string; height: number }[]; structure_overrides?: string | string[] }
type Values = Record<string, string | number | boolean>;
interface Choices { version: string; presets: string[]; biomes: string[]; structures: string[]; blocks: string[]; rules: Rule[]; flats: Record<string, Flat>; noise: Values; dimension: Values; limits: Record<string, Limit> }
interface Making { state: 'working' | 'done' | 'failed' | 'stopped'; step: string; done: number; total: number; name: string; since: number; now: number; ended?: number; path?: string; error?: string; errorZh?: string }
type Ask = <T>(op: `mc-${string}`, more?: object) => Promise<T>;

export const MOST = 1000;
const FRESH = () => ({
  id: '', name: '', seed: '', preset: 'normal', difficulty: 'normal', gamemode: 'survival', hardcore: false, structures: true,
  area: { x: -50, z: -50, width: 100, depth: 100 } as Area, border: false, spawn: false, sx: '0', sy: '80', sz: '0',
  layers: [] as { block: string; height: string }[], biome: 'plains', features: false, lakes: false, picked: [] as string[],
  noise: {} as Values, dimension: {} as Values, rules: {} as Record<string, string>, to: 'server' as 'server' | 'folder' | 'zip', folder: '',
});
let d = FRESH();
let said = '';
let started = false;
const ruleSearch = newSearch();
const structureSearch = newSearch();

const short = (id: string) => id.replace(/^minecraft:/, '');
const nice = (id: string) => { const s = short(id).replace(/_/g, ' '); return s[0].toUpperCase() + s.slice(1); };
const options = (ids: string[]): [string, string][] => ids.map((i) => [i, nice(i)]);
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
export const fit = (a: Area): Area => ({ x: Math.round(a.x), z: Math.round(a.z), width: clamp(Math.round(a.width), 1, MOST), depth: clamp(Math.round(a.depth), 1, MOST) });

/* The map */

type Drag = { kind: 'move' | 'draw' | 'size'; from: [number, number]; start: Area; edge?: [number, number]; view: number };
let drag: Drag | undefined;
const reach = (a: Area) => Math.max(20, Math.ceil(Math.max(Math.abs(a.x), Math.abs(a.z), Math.abs(a.x + a.width), Math.abs(a.z + a.depth)) * 1.25));

/** What the area becomes when the pointer has gone from one chunk to another. */
export function dragged(g: Pick<Drag, 'kind' | 'from' | 'start' | 'edge'>, to: [number, number]): Area {
  const [dx, dz] = [Math.round(to[0] - g.from[0]), Math.round(to[1] - g.from[1])];
  const s = g.start;
  if (g.kind === 'move') return fit({ ...s, x: s.x + dx, z: s.z + dz });
  const box = g.kind === 'draw' ? { l: Math.floor(g.from[0]), t: Math.floor(g.from[1]), r: Math.floor(g.from[0]) + dx, b: Math.floor(g.from[1]) + dz }
    : { l: s.x + (g.edge![0] < 0 ? dx : 0), t: s.z + (g.edge![1] < 0 ? dz : 0), r: s.x + s.width + (g.edge![0] > 0 ? dx : 0), b: s.z + s.depth + (g.edge![1] > 0 ? dz : 0) };
  return fit({ x: Math.min(box.l, box.r), z: Math.min(box.t, box.b), width: Math.abs(box.r - box.l) || 1, depth: Math.abs(box.b - box.t) || 1 });
}

export function keyed(a: Area, key: string, size: boolean, big: boolean): Area | undefined {
  const step = big ? 10 : 1;
  const way = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[key];
  if (!way) return undefined;
  return fit(size ? { ...a, width: a.width + way[0], depth: a.depth + way[1] } : { ...a, x: a.x + way[0], z: a.z + way[1] });
}

function map(): TemplateResult {
  const a = d.area;
  const view = drag?.view ?? reach(a);
  const at = (e: PointerEvent): [number, number] => { const r = (e.currentTarget as Element).getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 2 * view - view, ((e.clientY - r.top) / r.height) * 2 * view - view]; };
  const down = (e: PointerEvent) => {
    const p = at(e);
    const grab = view / 14;
    const near = (v: number, low: number, high: number) => (Math.abs(v - low) < grab ? -1 : Math.abs(v - high) < grab ? 1 : 0);
    const inside = (v: number, low: number, high: number, by = 0) => v > low - by && v < high + by;
    const edge: [number, number] = [near(p[0], a.x, a.x + a.width), near(p[1], a.z, a.z + a.depth)];
    const close = inside(p[0], a.x, a.x + a.width, grab) && inside(p[1], a.z, a.z + a.depth, grab);
    drag = { kind: close && (edge[0] || edge[1]) ? 'size' : close ? 'move' : 'draw', from: p, start: a, edge, view };
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* the pointer is gone already */ }
    e.preventDefault();
    (e.currentTarget as HTMLElement).focus();
  };
  const move = (e: PointerEvent) => { if (drag) { d.area = dragged(drag, at(e)); redraw(); } };
  const up = () => { drag = undefined; redraw(); };
  const step = view > 400 ? 100 : view > 120 ? 50 : view > 40 ? 16 : 4;
  const lines: number[] = [];
  for (let n = -Math.floor(view / step) * step; n <= view; n += step) lines.push(n);
  const dot = view / 45;
  return html`<svg class="mc-map" viewBox="${-view} ${-view} ${2 * view} ${2 * view}" tabindex="0" role="application"
    aria-label=${tp(`Map of chunks. The area is ${a.width} by ${a.depth}, from ${a.x}, ${a.z}. Arrows move it, Shift with arrows changes its size, Control goes ten at a time.`, `區塊地圖。範圍係 ${a.width} 乘 ${a.depth}，由 ${a.x}, ${a.z} 開始。箭嘴移位，Shift 加箭嘴改大細，Control 每次十格。`)}
    @pointerdown=${down} @pointermove=${move} @pointerup=${up} @pointercancel=${up}
    @keydown=${(e: KeyboardEvent) => { const n = keyed(d.area, e.key, e.shiftKey, e.ctrlKey); if (n) { e.preventDefault(); d.area = n; redraw(); } }}>
    ${lines.map((n) => svg`<line class=${n === 0 ? 'zero' : ''} x1=${n} x2=${n} y1=${-view} y2=${view}></line><line class=${n === 0 ? 'zero' : ''} y1=${n} y2=${n} x1=${-view} x2=${view}></line>`)}
    ${svg`<rect class="area" x=${a.x} y=${a.z} width=${a.width} height=${a.depth} rx=${Math.min(view / 60, a.width / 4, a.depth / 4)}></rect>`}
    ${[a.x, a.x + a.width].flatMap((x) => [a.z, a.z + a.depth].map((z) => svg`<circle class="grip" cx=${x} cy=${z} r=${dot}></circle>`))}
    ${d.spawn ? svg`<circle class="start" cx=${Number(d.sx) / 16 || 0} cy=${Number(d.sz) / 16 || 0} r=${dot * 0.8}></circle>` : nothing}
  </svg>`;
}

const number = (label: string, value: number, put: (n: number) => void, o: { min: number; max: number; step?: number; supporting?: string }) => html`<div class="mc-count">
  ${iconBtn('remove', tp(`Less: ${label}`, `減：${label}`), () => { put(clamp(value - (o.step ?? 1), o.min, o.max)); redraw(); }, value <= o.min)}
  ${textField(label, String(value), (v) => { const n = Number(v); if (v.trim() && Number.isFinite(n)) { put(clamp(n, o.min, o.max)); redraw(); } }, { type: 'number', supporting: o.supporting })}
  ${iconBtn('add', tp(`More: ${label}`, `加：${label}`), () => { put(clamp(value + (o.step ?? 1), o.min, o.max)); redraw(); }, value >= o.max)}</div>`;

/* The parts that depend on the kind of world */

const PRESETS: Record<string, [string, string]> = {
  normal: ['Usual', '一般'], flat: ['Flat', '超平坦'], large_biomes: ['Large biomes', '巨型生態域'], amplified: ['Amplified, very high mountains', '放大化，山好高'],
  single_biome_surface: ['One biome everywhere', '成個世界一種生態域'], debug_all_block_states: ['Every block on show', '展示所有方塊'],
};

function useFlat(f: Flat, all: string[]): void {
  d.layers = f.layers.map((l) => ({ block: short(l.block), height: String(l.height) }));
  d.biome = short(f.biome); d.features = !!f.features; d.lakes = !!f.lakes;
  d.picked = [f.structure_overrides ?? []].flat().map(short).filter((s) => all.includes(s));
}

function flat(c: Choices): TemplateResult {
  if (!d.layers.length) { const first = c.flats.classic_flat ?? Object.values(c.flats)[0]; if (first) useFlat(first, c.structures); }
  const { items } = filterBy(structureSearch, c.structures, (s) => `${s} ${nice(s)}`, redraw);
  const swap = (i: number, by: number) => { const [l] = d.layers.splice(i, 1); d.layers.splice(i + by, 0, l); redraw(); };
  const top = d.layers.length - 1;
  return panel(tp('Layers', '地層'), html`<div class="t-pad t-stack">
    ${select(tp('Start from', '由呢個開始'), '', [['', tp('Choose a ready-made one', '揀個現成嘅')], ...options(Object.keys(c.flats))], (v) => { if (v) { useFlat(c.flats[v], c.structures); redraw(); } })}
    <ol class="mc-layers">${[...d.layers].reverse().map((l, r) => { const i = top - r; return html`<li>
      ${select(tp('Block', '方塊'), l.block, options(c.blocks), (v) => { l.block = v; redraw(); })}
      ${textField(tp('Blocks thick', '幾多格厚'), l.height, (v) => { l.height = v; redraw(); }, { type: 'number' })}
      <span class="row">${iconBtn('arrow_upward', tp('Move up', '移上'), () => swap(i, 1), i === top)}${iconBtn('arrow_downward', tp('Move down', '移落'), () => swap(i, -1), i === 0)}${iconBtn('delete', tp('Take this layer away', '攞走呢層'), () => { d.layers.splice(i, 1); redraw(); }, d.layers.length < 2)}</span></li>`; })}</ol>
    <p class="muted">${tp(`Top first. ${d.layers.reduce((n, l) => n + (Number(l.height) || 0), 0)} blocks in all.`, `最頂行先。總共 ${d.layers.reduce((n, l) => n + (Number(l.height) || 0), 0)} 格。`)}</p>
    <div class="row">${btn(tp('Add a layer on top', '喺頂加一層'), () => { d.layers.push({ block: c.blocks.includes('stone') ? 'stone' : c.blocks[0], height: '1' }); redraw(); }, { kind: 'tonal', icon: 'add' })}</div>
    ${select(tp('Biome', '生態域'), d.biome, options(c.biomes), (v) => { d.biome = v; redraw(); })}
    ${toggle(tp('Trees, plants and ores of that biome', '嗰個生態域嘅樹、植物同礦'), d.features, (v) => { d.features = v; redraw(); })}
    ${toggle(tp('Lava lakes', '熔岩湖'), d.lakes, (v) => { d.lakes = v; redraw(); })}
    ${searchBox({ label: tp('Find a structure', '搵建築'), state: structureSearch, onChange: redraw, id: 'mc-structure-search' })}
    <div class="mc-settings">${items.map((s) => toggle(nice(s), d.picked.includes(s), (v) => { d.picked = v ? [...d.picked, s] : d.picked.filter((x) => x !== s); redraw(); }))}</div></div>`);
}

const FIELDS: Record<string, [string, string]> = {
  sea_level: ['Sea level', '海平面'], default_block: ['The ground is made of', '地底係咩方塊'], default_fluid: ['The sea is made of', '海係咩方塊'], aquifers_enabled: ['Underground lakes', '地下湖'], ore_veins_enabled: ['Large ore veins', '大礦脈'], disable_mob_generation: ['No animals in new land', '新地方冇動物'],
  min_y: ['Lowest block', '最低嗰格'], height: ['Height of the world', '世界高度'], logical_height: ['Highest a portal can lead', '傳送門去到幾高'], ambient_light: ['Light without any lamp', '冇燈都有嘅光'], coordinate_scale: ['Size against the other worlds', '同其他維度嘅比例'],
  monster_spawn_block_light_limit: ['Monsters appear up to this lamp light', '燈光幾光以下出怪'], has_skylight: ['Daylight', '有日光'], has_ceiling: ['A ceiling of bedrock', '有天花'], natural: ['Compasses work and people can sleep', '指南針同瞓覺有用'],
  ultrawarm: ['Water dries up at once', '水即刻乾'], bed_works: ['Beds work', '張床用得'], respawn_anchor_works: ['Respawn anchors work', '重生錨用得'], piglin_safe: ['Piglins do not turn into zombies', '豬布林唔會變喪屍'], has_raids: ['Raids', '有突襲'],
};
const WET = ['water', 'lava', 'air'];

function tuned(c: Choices, base: Values, put: Values, limits?: Record<string, Limit>): TemplateResult {
  return html`<div class="mc-settings">${Object.entries(base).map(([k, was]) => {
    const now = put[k] ?? was;
    const label = FIELDS[k] ? tp(...FIELDS[k]) : k;
    const set = (v: string | number | boolean) => { if (v === was) delete put[k]; else put[k] = v; redraw(); };
    if (typeof was === 'boolean') return html`<div>${toggle(label, now === true, set)}</div>`;
    if (typeof was === 'string') return html`<div>${select(label, String(now), options(k === 'default_fluid' ? WET.filter((b) => c.blocks.includes(b)) : c.blocks), set)}</div>`;
    const l = limits?.[k] ?? { min: -2032, max: 4064, step: 1 };
    return html`<div>${number(label, Number(now), set, { min: l.min!, max: l.max!, step: l.step || 1, supporting: `${l.min} - ${l.max}${(l.step ?? 1) > 1 ? tp(`, in steps of ${l.step}`, `，每級 ${l.step}`) : ''}` })}</div>`;
  })}</div>`;
}

function rules(c: Choices): TemplateResult {
  const { items } = filterBy(ruleSearch, c.rules, (r) => r.name, redraw);
  const changed = Object.values(d.rules).filter((v) => v !== '').length;
  return panel(tp('Game rules', '遊戲規則'), html`<details class="t-pad mc-more"><summary>${changed ? tp(`${changed} of ${c.rules.length} chosen`, `揀咗 ${changed} / ${c.rules.length} 條`) : tp(`All ${c.rules.length} as the game has them`, `${c.rules.length} 條都跟遊戲原本`)}</summary><div class="t-stack">
    ${searchBox({ label: tp('Find a rule', '搵規則'), state: ruleSearch, onChange: redraw, id: 'mc-rule-search' })}
    <div class="mc-settings">${items.map((r) => { const v = d.rules[r.name] ?? ''; const put = (x: string) => { d.rules[r.name] = x; redraw(); };
      if (r.type === 'boolean') return html`<div>${select(r.name, v, [['', tp('As the game has it', '跟遊戲原本')], ['true', tp('On', '開')], ['false', tp('Off', '熄')]], put)}</div>`;
      if (r.type === 'number') return html`<div>${textField(r.name, v, put, { type: 'number', placeholder: tp('As the game has it', '跟遊戲原本'), supporting: r.min === undefined ? undefined : tp(`${r.min} or more`, `${r.min} 或以上`) })}</div>`;
      return html`<div class="muted">${r.name}: ${tp('a kind of value this app does not know yet', '呢種值程式仲未識')}</div>`; })}</div></div></details>`);
}

function ready(c: Choices): string {
  if (!d.name.trim()) return tp('Give the world a name.', '幫個世界改個名。');
  if (d.to !== 'server' && !d.folder.trim()) return tp('Choose the folder it goes to.', '揀個資料夾放。');
  if (d.preset === 'flat' && d.layers.some((l) => !(Number.isInteger(Number(l.height)) && Number(l.height) > 0))) return tp('Every layer needs a thickness.', '每層都要有厚度。');
  if (d.spawn && [d.sx, d.sy, d.sz].some((v) => !v.trim() || !Number.isInteger(Number(v)))) return tp('The starting place needs three whole numbers.', '出生點要三個整數。');
  const odd = c.rules.find((r) => r.type === 'number' && d.rules[r.name] && !Number.isInteger(Number(d.rules[r.name])));
  return odd ? tp(`${odd.name} needs a whole number.`, `${odd.name} 要整數。`) : '';
}

export function request(c: Choices): object {
  const one = d.preset === 'single_biome_surface';
  return {
    name: d.name.trim(), seed: d.seed.trim(), preset: d.preset, difficulty: d.difficulty, gamemode: d.gamemode, hardcore: d.hardcore, structures: d.structures, area: d.area, border: d.border,
    ...(d.spawn ? { spawn: { x: Number(d.sx), y: Number(d.sy), z: Number(d.sz) } } : {}),
    ...(d.preset === 'flat' ? { flat: { biome: d.biome, features: d.features, lakes: d.lakes, structures: d.picked, layers: d.layers.map((l) => ({ block: l.block, height: Number(l.height) })) } } : { noise: d.noise }),
    ...(one ? { biome: d.biome } : {}), dimension: d.dimension,
    rules: Object.fromEntries(c.rules.filter((r) => (d.rules[r.name] ?? '') !== '').map((r) => [r.name, r.type === 'boolean' ? d.rules[r.name] === 'true' : Number(d.rules[r.name])])),
    to: d.to === 'server' ? { kind: 'server' } : { kind: d.to, folder: d.folder.trim() },
  };
}

const span = (ms: number) => { const m = Math.round(ms / 60_000); return m < 1 ? tp('under a minute', '唔使一分鐘') : m < 90 ? tp(`${m} min`, `${m} 分鐘`) : tp(`${(m / 60).toFixed(1)} hours`, `${(m / 60).toFixed(1)} 個鐘`); };

function progress(id: string, w: Making, ask: Ask): TemplateResult {
  const names: Record<string, string> = { start: tp('Starting the server that makes it', '開緊負責整嘅伺服器'), area: tp('Making the land', '生成緊地形'), save: tp('Saving', '儲存緊'), copy: tp('Copying and checking', '抄緊同對緊') };
  if (w.state === 'working') {
    const spent = w.now - w.since;
    const left = w.step === 'area' && w.done > w.total / 50 ? (spent / w.done) * (w.total - w.done) : undefined;
    return html`<section class="t-panel mc-making" aria-live="polite"><header><h2>${tp(`Making ${w.name}`, `整緊 ${w.name}`)}</h2>${btn(tp('Stop', '停'), () => { void ask('mc-new-world-stop', { id }).then(() => refresh('mc:', true)); }, { kind: 'tonal', icon: 'stop' })}</header>
      <div class="t-pad t-stack"><progress max=${w.total} .value=${w.done} aria-label=${names[w.step]}></progress>
      <p>${names[w.step]}: ${tp(`${w.done.toLocaleString()} of ${w.total.toLocaleString()} chunks`, `${w.done.toLocaleString()} / ${w.total.toLocaleString()} 個區塊`)}${left === undefined ? nothing : html`, ${tp(`time left at this speed: ${span(left)}`, `照呢個速度仲要：${span(left)}`)}`}</p>
      <p class="muted">${tp('You can use every other page meanwhile.', '等嘅時候其他頁照用得。')}</p></div></section>`;
  }
  if (w.state === 'done') return note('ok', w.path ? tp(`${w.name} is ready: ${w.path}`, `${w.name} 整好咗：${w.path}`) : tp(`${w.name} is ready. Press Use under Worlds to play it.`, `${w.name} 整好咗。喺「世界」撳「用」就玩得。`));
  if (w.state === 'stopped') return note('plain', tp('Stopped. Nothing was kept.', '停咗，冇留低任何嘢。'));
  return note('bad', tp(w.error ?? '', w.errorZh ?? w.error ?? ''));
}

export function newWorldPage(s: { id: string; version: string; eula: boolean; state: string }, ask: Ask): TemplateResult {
  if (d.id !== s.id) { d = { ...FRESH(), id: s.id }; said = ''; started = false; }
  const now = load<Making | null>(`mc:making:${s.id}`, () => ask('mc-new-world-view', { id: s.id }), (w) => {
    if (w?.state === 'working') setTimeout(() => { if (document.querySelector('.mc-making')) refresh('mc:making:', true); }, 1000);
    return w ? progress(s.id, w, ask) : html``;
  });
  if (!started) return html`${now}${panel(tp('A new world', '新世界'), html`<div class="t-pad t-stack">
    <p>${tp(`The world types, biomes, structures, blocks and game rules of ${s.version} are read from Mojang's own server file, so you choose from what that version really has.`, `${s.version} 有咩世界、生態域、建築、方塊同遊戲規則，全部由 Mojang 個伺服器檔讀出嚟，所以揀到嘅都係嗰個版本真係有嘅。`)}</p>
    <p class="muted">${tp('The first time takes about a minute and fetches that file if it is not here yet.', '第一次大約要一分鐘，未有嗰個檔就會先下載。')}</p>
    <div class="row">${btn(tp('Read what this version has', '睇下呢個版本有乜'), () => { started = true; redraw(); }, { icon: 'public' })}</div></div>`)}`;
  return html`${now}${load<Choices>(`mc:choices:${s.id}`, () => ask('mc-new-world-choices', { id: s.id }), (c) => {
    if (!c.presets.includes(d.preset)) d.preset = c.presets[0];
    const a = d.area;
    const blocked = !s.eula ? tp('Accept the Minecraft licence under Overview first.', '去「概覽」同意 Minecraft 授權條款先。') : d.to === 'server' && s.state !== 'stopped' ? tp('Stop the server to add a world to it, or choose a folder or a ZIP.', '停咗伺服器先加得入去，或者揀資料夾或者 ZIP。') : ready(c);
    const terrain = d.preset !== 'flat' && !d.preset.startsWith('debug');
    const go = async () => {
      said = '';
      try { await ask('mc-new-world', { id: s.id, world: request(c) }); } catch (e) { said = (e as Error).message; }
      refresh('mc:making:', true); redraw();
      // How far it is stands at the top of the page.
      if (!said) for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 100)); const box = document.querySelector('.mc-making'); if (box) { box.scrollIntoView({ block: 'center' }); break; } }
    };
    return html`<div class="t-split mc-new">
      ${panel(tp('How large', '幾大'), html`<div class="t-pad t-stack">${map()}
        <p class="muted">${tp('Drag the area to move it, its edges to change its size, or draw a new one beside it. Each square is a group of chunks; the thick lines meet at 0, 0.', '拖個範圍可以移位，拖邊可以改大細，喺旁邊拖就畫過個新嘅。每格係一組區塊，粗線相交嗰度係 0, 0。')}</p>
        <div class="mc-settings"><div>${number(tp('Width in chunks', '闊（區塊）'), a.width, (n) => { d.area = fit({ ...a, width: n }); }, { min: 1, max: MOST })}</div><div>${number(tp('Depth in chunks', '深（區塊）'), a.depth, (n) => { d.area = fit({ ...a, depth: n }); }, { min: 1, max: MOST })}</div>
          <div>${number(tp('West edge', '西邊'), a.x, (n) => { d.area = fit({ ...a, x: n }); }, { min: -1_800_000, max: 1_800_000 })}</div><div>${number(tp('North edge', '北邊'), a.z, (n) => { d.area = fit({ ...a, z: n }); }, { min: -1_800_000, max: 1_800_000 })}</div></div>
        <p><strong>${tp(`${(a.width * 16).toLocaleString()} by ${(a.depth * 16).toLocaleString()} blocks, ${(a.width * a.depth).toLocaleString()} chunks`, `${(a.width * 16).toLocaleString()} 乘 ${(a.depth * 16).toLocaleString()} 格，${(a.width * a.depth).toLocaleString()} 個區塊`)}</strong></p>
        <p class="muted">${tp(`Roughly ${Math.max(1, Math.round(a.width * a.depth * 0.008))} MB on disk. The time left is shown once it runs, because it depends on this computer.`, `大約佔 ${Math.max(1, Math.round(a.width * a.depth * 0.008))} MB。仲要幾耐要行起先知，因為要睇呢部電腦幾快。`)}</p>
        <div class="row">${btn(tp('Centre on 0, 0', '放返 0, 0 正中'), () => { d.area = fit({ ...a, x: -a.width / 2, z: -a.depth / 2 }); redraw(); }, { kind: 'text', icon: 'my_location' })}</div>
        ${toggle(tp('Put the world border around it', '世界邊界圍住呢個範圍'), d.border, (v) => { d.border = v; redraw(); })}
        ${toggle(tp('Choose where players start', '自己揀出生點'), d.spawn, (v) => { d.spawn = v; if (v) { d.sx = String((a.x + a.width / 2) * 16); d.sz = String((a.z + a.depth / 2) * 16); } redraw(); })}
        ${d.spawn ? html`<div class="t-options">${textField('X', d.sx, (v) => { d.sx = v; redraw(); }, { type: 'number' })}${textField(tp('Height', '高度'), d.sy, (v) => { d.sy = v; redraw(); }, { type: 'number' })}${textField('Z', d.sz, (v) => { d.sz = v; redraw(); }, { type: 'number' })}</div>` : nothing}</div>`)}
      ${panel(tp('What kind', '咩世界'), html`<div class="t-pad t-stack">
        ${textField(tp('Name of the world', '世界名'), d.name, (v) => { d.name = v; redraw(); })}
        ${textField(tp('World generation number or word', '世界生成碼或者一個字'), d.seed, (v) => { d.seed = v; redraw(); }, { supporting: tp('Empty makes a different world each time.', '留空每次都唔同。') })}
        <div class="row">${btn(tp('Pick one at random', '隨機揀一個'), () => { d.seed = String(crypto.getRandomValues(new BigInt64Array(1))[0]); redraw(); }, { kind: 'text', icon: 'casino' })}</div>
        ${select(tp('World type', '世界種類'), d.preset, c.presets.map((p): [string, string] => [p, PRESETS[p] ? tp(...PRESETS[p]) : nice(p)]), (v) => { d.preset = v; redraw(); })}
        ${d.preset === 'single_biome_surface' ? select(tp('Biome', '生態域'), d.biome, options(c.biomes), (v) => { d.biome = v; redraw(); }) : nothing}
        ${select(tp('Difficulty', '難度'), d.difficulty, [['peaceful', tp('Peaceful', '和平')], ['easy', tp('Easy', '簡單')], ['normal', tp('Normal', '普通')], ['hard', tp('Hard', '困難')]], (v) => { d.difficulty = v; redraw(); })}
        ${select(tp('Game mode', '遊戲模式'), d.gamemode, [['survival', tp('Survival', '生存')], ['creative', tp('Creative', '創造')], ['adventure', tp('Adventure', '冒險')], ['spectator', tp('Spectator', '旁觀')]], (v) => { d.gamemode = v; redraw(); })}
        ${toggle(tp('Hardcore', '極限模式'), d.hardcore, (v) => { d.hardcore = v; redraw(); }, tp('One life only', '得一條命'))}
        ${toggle(tp('Villages, temples and other structures', '村莊、神殿呢啲建築'), d.structures, (v) => { d.structures = v; redraw(); })}</div>`)}</div>
      ${d.preset === 'flat' ? flat(c) : nothing}
      ${terrain && Object.keys(c.noise).length ? panel(tp('Terrain', '地形'), html`<div class="t-pad">${tuned(c, c.noise, d.noise)}</div>`) : nothing}
      ${Object.keys(c.dimension).length ? panel(tp('How the world works', '世界點運作'), html`<details class="t-pad mc-more"><summary>${Object.keys(d.dimension).length ? tp(`${Object.keys(d.dimension).length} changed`, `改咗 ${Object.keys(d.dimension).length} 樣`) : tp('As the game has it', '跟遊戲原本')}</summary>${tuned(c, c.dimension, d.dimension, c.limits)}</details>`) : nothing}
      ${rules(c)}
      ${panel(tp('Where it goes', '放去邊'), html`<div class="t-pad t-stack mc-form">
        ${seg(tp('Where the world goes', '世界放去邊'), d.to, [['server', tp('This server', '呢個伺服器')], ['folder', tp('A folder', '資料夾')], ['zip', 'ZIP']], (v) => { d.to = v as typeof d.to; redraw(); })}
        ${d.to === 'server' ? html`<p class="muted">${tp('Added beside its other worlds, after a backup.', '備份之後加喺佢其他世界旁邊。')}</p>` : pathField({ id: 'mc-world-to', label: tp('Folder', '資料夾'), value: d.folder, kind: 'folder', onChange: (v) => { d.folder = v; }, update: redraw })}
        <p class="muted">${tp('Nothing is ever replaced, and what was written is read back before it counts.', '永遠唔會取代任何嘢，寫完會讀返出嚟對過先算數。')}</p>
        ${said ? note('bad', said) : nothing}
        <div class="row">${btn(tp('Make the world', '整世界'), () => void go(), { icon: 'public', disabled: !!blocked })}</div>${blocked ? html`<p class="muted">${blocked}</p>` : nothing}</div>`)}`;
  })}`;
}
