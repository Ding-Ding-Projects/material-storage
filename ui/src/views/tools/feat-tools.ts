// The tools that run entirely on this device: nothing is uploaded.
import type { Tool } from './registry';

export const LOCAL_TOOLS: Tool[] = [
  { id: 'converter', icon: 'sync_alt', titleKey: 'tools.converter', about: ['Documents, pictures, sound, tables, archives and PDF pages', '文件、圖片、聲音、表格、壓縮檔同 PDF 頁'], words: 'file convert word docx excel xlsx epub parquet 7z rar png jpeg webp csv json yaml pdf zip tar wav markdown', load: () => import('./converter') },
  { id: 'base64', icon: 'code', titleKey: 'tools.base64', about: ['Text and files to Base64 and back, and data URLs', '文字同檔案轉 Base64 再轉返轉頭，仲有 data URL'], words: 'encode decode data url', load: () => import('./base64') },
  { id: 'types', icon: 'data_object', titleKey: 'tools.types', about: ['JSON or JSON Schema into code types', '由 JSON 或者 JSON Schema 整出程式類型'], words: 'quicktype typescript rust go python schema', load: () => import('./types') },
  { id: 'json', icon: 'account_tree', titleKey: 'tools.json', about: ['Tree, text and table over one document, with checks', '一份文件，樹狀、文字、表格任揀，仲會幫你查'], words: 'json editor path query schema validate tidy format', load: () => import('./json') },
  { id: 'web', icon: 'web', titleKey: 'tools.web', about: ['Drag a site together and run it in Docker', '拖拖拉拉砌個網站，用 Docker 行'], words: 'website web app builder docker html page landing drag drop space static compose dockerfile', load: () => import('./web') },
  { id: 'writer', icon: 'edit_note', titleKey: 'tools.writer', about: ['Formatted text, saved as Markdown, a web page or plain text', '有格式嘅文字，存做 Markdown、網頁或者純文字'], words: 'write text rich editor markdown html document notes word', load: () => import('./writer') },
  { id: 'regex', icon: 'manage_search', titleKey: 'tools.regex', about: ['Make a pattern, see what it finds and what it puts in its place', '砌個 pattern，睇佢搵到乜、換成乜'], words: 'regular expression pattern match replace test', load: () => import('./regex') },
  { id: 'colour', icon: 'palette', titleKey: 'tools.colour', about: ['Any colour in every notation, with its contrast', '任何顏色嘅所有寫法，仲有對比度'], words: 'color hex rgb hsl oklch cmyk eyedropper contrast names', load: () => import('./colour') },
];
