// Which code page words that are not UTF-8 were written in.

// Common letters of each, to tell which of the two Chinese code pages some bytes were meant for.
const SIMPLE = new Set('的一是在不了有人这中大为上个国我以要他时来用们生到作地于出就对会可发年动同工也能下过子说面方后多定行学所经文件报告图片视频资料新建夹副本照计划总结表单名称数据公司项目管理合约');
const FULL = new Set('的一是在不了有人這中大為上個國我以要他時來用們生到作地於出就對會可發年動同工也能下過子說面方後多定行學所經文件報告圖片視頻資料新建夾副本照計劃總結表單名稱數據公司項目管理合約');
const common = (raws: Uint8Array[], page: string, list: Set<string>) => raws.reduce((n, r) => n + [...new TextDecoder(page).decode(r)].filter((c) => list.has(c)).length, 0);

/** The code page of words that are not UTF-8: the names in an archive, or the start of a text. Chinese ones are pairs of bytes throughout, somewhere two pairs
 *  in a row with a high second byte, which accented western letters next to plain ones are not. */
export function codePage(raws: Uint8Array[], lead = 0xa1, last = 0xf9, partial = false): 'big5' | 'gbk' | 'windows-1252' {
  let chinese = false, simple = true;
  for (const raw of raws) for (let i = 0, run = 0, high = false; i < raw.length; i++) {
    const a = raw[i], b = raw[i + 1];
    if (a < 0x80) { run = 0; high = false; continue; }
    // The start of a longer text may end in the middle of a letter.
    if (b === undefined && partial) break;
    if (!(a >= lead && a <= last && ((b >= 0x40 && b <= 0x7e) || (b >= 0xa1 && b <= 0xfe)))) return 'windows-1252';
    i++; run++; if (b >= 0xa1) high = true; if (run > 1 && high) chinese = true;
    if (b < 0xa1 || !(a <= 0xa3 || (a >= 0xb0 && a <= 0xf7))) simple = false;
  }
  if (!chinese) return 'windows-1252';
  return simple && common(raws, 'gbk', SIMPLE) > common(raws, 'big5', FULL) ? 'gbk' : 'big5';
}
