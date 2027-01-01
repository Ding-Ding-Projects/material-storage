// The eight things the page reads about a browser for its limits, and nothing else. They become one code here, in the
// browser, mixed with the id of this share, so the code means nothing anywhere else. Only the code is sent, with an order.
// share/test/checks.test.mjs fails when the page reads anything that is not named in this file.
export const CHECKS = [
  ['browser', 'Browser and version', '瀏覽器同版本', () => { const m = /(Edg|OPR|Firefox|FxiOS|CriOS|Chrome|Version)\/([\d.]+)/.exec(navigator.userAgent); return m ? `${{ Edg: 'Edge', OPR: 'Opera', FxiOS: 'Firefox', CriOS: 'Chrome', Version: 'Safari' }[m[1]] ?? m[1]} ${m[2]}` : 'unknown'; }],
  ['system', 'Operating system', '作業系統', () => (/(Windows NT [\d.]+|Android [\d.]+|iPhone OS [\d_]+|CPU OS [\d_]+|Mac OS X [\d_.]+|CrOS|Linux)/.exec(navigator.userAgent)?.[1] ?? 'unknown').replace(/_/g, '.')],
  ['languages', 'Languages', '語言', () => (navigator.languages ?? [navigator.language]).join(', ')],
  ['zone', 'Time zone', '時區', () => Intl.DateTimeFormat().resolvedOptions().timeZone],
  ['screen', 'Screen size and pixel density', '螢幕大小同像素密度', () => `${screen.width} × ${screen.height}, ${devicePixelRatio}`],
  ['colors', 'Color depth', '色彩深度', () => `${screen.colorDepth}`],
  ['touch', 'Touch or not', '有冇觸控', () => (navigator.maxTouchPoints > 0 ? 'yes' : 'no')],
  ['cores', 'Processor cores the browser reports', '瀏覽器報嘅處理器核心數', () => `${navigator.hardwareConcurrency ?? 'unknown'}`],
];
export const NEVER = [['Where you are', '你喺邊'], ['Camera and microphone', '鏡頭同咪高峰'], ['Your fonts', '你有咩字型'], ['Drawing, 3D or sound tests', '畫圖、3D 或者聲音測試'], ['Anything from other sites', '其他網站嘅任何嘢'], ['Your name, email or an account', '你個名、電郵或者戶口']];
/** What a server sees of every visitor anyway, and what the page looks at only to work well. The second kind is never sent. */
export const SEEN = [['Your internet address. It is not kept. Only a mixed-up mark made from it is, for the limits, until the share ends. Cloudflare, which carries the link, sees it too.', '你嘅網絡位址。位址本身唔會留低，淨係留個由佢整出嚟、打亂咗嘅記號用嚟限制次數，分享完就冇。幫手傳送條連結嘅 Cloudflare 都會見到。'], ['Which locked parts you fetch, and when. Not what is in them, and not the names of the files.', '你攞咗邊幾份鎖住嘅嘢同幾時攞。入面係乜、檔案叫咩名就睇唔到。'], ['The short text every browser sends about itself.', '每個瀏覽器都會送嘅自我介紹短句。']];
export const LOCAL = [['Dark or light, and less motion', '深色定淺色，同埋減少動態'], ['How much room this browser gives the page', '瀏覽器俾幾多空間呢個網頁'], ['Whether it can save large files by itself', '識唔識自己儲存大檔案'], ['Your bag and your orders, kept in this browser', '你個袋同訂單，淨係留喺呢個瀏覽器'], ['What is packed already, and whether another tab here has the same bag', '入好咗啲乜，同埋呢度有冇第二個分頁攞住同一個袋']];
export const values = () => CHECKS.map(([id, , , read]) => { let v; try { v = String(read()); } catch { v = 'unknown'; } return [id, v]; });
/** Null where the browser has no way to mix them, which is a page that was not opened over https. Orders work without it. */
export async function codeOf(salt) { if (!globalThis.crypto?.subtle) return null; const b = new TextEncoder().encode(JSON.stringify([salt, ...values()])), h = new Uint8Array(await crypto.subtle.digest('SHA-256', b)); return btoa(String.fromCharCode(...h.subarray(0, 12))).replace(/\+/g, '-').replace(/\//g, '_'); }
