// A new, empty presentation: one title slide, and the layouts most slides need, 13⅓ by 7½ inches wide as PowerPoint makes it.
import { writeZip } from '../../tools/convert/archive';

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';
const O = 'http://schemas.openxmlformats.org/';
const NS = `xmlns:a="${O}drawingml/2006/main" xmlns:r="${O}officeDocument/2006/relationships" xmlns:p="${O}presentationml/2006/main"`;
const TYPE = 'application/vnd.openxmlformats-officedocument.';
const pt = (n: number): number => n * 12700;
type Spot = [x: number, y: number, w: number, h: number];
const xfrm = ([x, y, w, h]: Spot): string => `<a:xfrm><a:off x="${pt(x)}" y="${pt(y)}"/><a:ext cx="${pt(w)}" cy="${pt(h)}"/></a:xfrm>`;
const rels = (...list: [string, string][]): string => `${HEAD}<Relationships xmlns="${O}package/2006/relationships">${list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${O}officeDocument/2006/relationships/${type}" Target="${target}"/>`).join('')}</Relationships>`;
const tree = (inner: string, name = ''): string => `<p:cSld${name ? ` name="${name}"` : ''}><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${inner}</p:spTree></p:cSld>`;
const box = (id: number, name: string, ph: string, at?: Spot, body = '<a:bodyPr/>', list = '<a:lstStyle/>'): string => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr>${at ? xfrm(at) : ''}</p:spPr><p:txBody>${body}${list}<a:p/></p:txBody></p:sp>`;

const W = 960, H = 540, L = 66, WIDE = W - 2 * L;
const TITLE: Spot = [L, 30, WIDE, 90], BODY: Spot = [L, 140, WIDE, 340];
const LAYOUTS: [name: string, type: string, inner: string][] = [
  ['Title Slide', 'title', box(2, 'Title', 'type="ctrTitle"', [120, 110, 720, 170], '<a:bodyPr anchor="b"/>', '<a:lstStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="5400"/></a:lvl1pPr></a:lstStyle>') + box(3, 'Subtitle', 'type="subTitle" idx="1"', [120, 296, 720, 110], '<a:bodyPr/>', '<a:lstStyle><a:lvl1pPr marL="0" indent="0" algn="ctr"><a:buNone/><a:defRPr sz="2400"/></a:lvl1pPr></a:lstStyle>')],
  ['Title and Content', 'obj', box(2, 'Title', 'type="title"') + box(3, 'Content', 'idx="1"')],
  ['Two Contents', 'twoObj', box(2, 'Title', 'type="title"') + box(3, 'Content left', 'sz="half" idx="1"', [L, 140, WIDE / 2 - 12, 340]) + box(4, 'Content right', 'sz="half" idx="2"', [W / 2 + 12, 140, WIDE / 2 - 12, 340])],
  ['Title Only', 'titleOnly', box(2, 'Title', 'type="title"')],
  ['Blank', 'blank', ''],
];
const colour = (name: string, hex: string): string => `<a:${name}><a:srgbClr val="${hex}"/></a:${name}>`;
const fonts = (face: string): string => `<a:latin typeface="${face}"/><a:ea typeface=""/><a:cs typeface=""/>`;
const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
const line = (w: number): string => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${fill}<a:prstDash val="solid"/></a:ln>`;
const THEME = `${HEAD}<a:theme xmlns:a="${O}drawingml/2006/main" name="Plain"><a:themeElements><a:clrScheme name="Plain">${[['dk1', '1A1B21'], ['lt1', 'FFFFFF'], ['dk2', '2A3550'], ['lt2', 'EAF0FF'], ['accent1', '2155CD'], ['accent2', '00682E'], ['accent3', 'B25000'], ['accent4', '7B3FBF'], ['accent5', 'C1211F'], ['accent6', '5F6368'], ['hlink', '2155CD'], ['folHlink', '7B3FBF']].map(([n, h]) => colour(n, h)).join('')}</a:clrScheme><a:fontScheme name="Plain"><a:majorFont>${fonts('Arial')}</a:majorFont><a:minorFont>${fonts('Arial')}</a:minorFont></a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line(6350)}${line(12700)}${line(19050)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
const ink = '<a:solidFill><a:schemeClr val="tx1"/></a:solidFill>';
const levels = (make: (n: number) => string): string => Array.from({ length: 9 }, (_, i) => make(i)).join('');
const STYLES = `<p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:buNone/><a:defRPr sz="4000" b="1">${ink}<a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${levels((n) => `<a:lvl${n + 1}pPr marL="${228600 + n * 342900}" indent="-228600" algn="l"><a:spcBef><a:spcPts val="${n ? 500 : 1000}"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="${[2800, 2400, 2000][n] ?? 1800}">${ink}<a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${n + 1}pPr>`)}</p:bodyStyle><p:otherStyle>${levels((n) => `<a:lvl${n + 1}pPr marL="${n * 342900}" algn="l"><a:defRPr sz="1800">${ink}<a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${n + 1}pPr>`)}</p:otherStyle></p:txStyles>`;

export function emptySlides(): Uint8Array {
  const ids = LAYOUTS.map((_, i) => i + 1), part = (name: string, kind: string) => `<Override PartName="/ppt/${name}.xml" ContentType="${TYPE}${kind}+xml"/>`;
  const files: Record<string, string> = {
    '[Content_Types].xml': `${HEAD}<Types xmlns="${O}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${part('presentation', 'presentationml.presentation.main')}${part('slideMasters/slideMaster1', 'presentationml.slideMaster')}${ids.map((n) => part(`slideLayouts/slideLayout${n}`, 'presentationml.slideLayout')).join('')}${part('slides/slide1', 'presentationml.slide')}${part('theme/theme1', 'theme')}</Types>`,
    '_rels/.rels': rels(['officeDocument', 'ppt/presentation.xml']),
    'ppt/presentation.xml': `${HEAD}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="${pt(W)}" cy="${pt(H)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels(['slideMaster', 'slideMasters/slideMaster1.xml'], ['slide', 'slides/slide1.xml'], ['theme', 'theme/theme1.xml']),
    'ppt/theme/theme1.xml': THEME,
    'ppt/slideMasters/slideMaster1.xml': `${HEAD}<p:sldMaster ${NS}>${tree(box(2, 'Title', 'type="title"', TITLE, '<a:bodyPr anchor="ctr"><a:normAutofit/></a:bodyPr>') + box(3, 'Text', 'type="body" idx="1"', BODY, '<a:bodyPr><a:normAutofit/></a:bodyPr>')).replace('<p:cSld>', '<p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>')}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${ids.map((n) => `<p:sldLayoutId id="${2147483648 + n}" r:id="rId${n}"/>`).join('')}</p:sldLayoutIdLst>${STYLES}</p:sldMaster>`,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels(...ids.map((n): [string, string] => ['slideLayout', `../slideLayouts/slideLayout${n}.xml`]), ['theme', '../theme/theme1.xml']),
    'ppt/slides/slide1.xml': `${HEAD}<p:sld ${NS}>${tree(box(2, 'Title', 'type="ctrTitle"') + box(3, 'Subtitle', 'type="subTitle" idx="1"'))}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
    'ppt/slides/_rels/slide1.xml.rels': rels(['slideLayout', '../slideLayouts/slideLayout1.xml']),
  };
  LAYOUTS.forEach(([name, type, inner], i) => {
    files[`ppt/slideLayouts/slideLayout${i + 1}.xml`] = `${HEAD}<p:sldLayout ${NS} type="${type}" preserve="1">${tree(inner, name)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
    files[`ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`] = rels(['slideMaster', '../slideMasters/slideMaster1.xml']);
  });
  return writeZip(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, new TextEncoder().encode(text)])));
}
