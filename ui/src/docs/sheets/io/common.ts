// What the two package formats share: functions newer than the file formats, and colours.

/** Functions that files write with a prefix, so older programs know they are not theirs. */
export const NEWER = new Set(('AVERAGEIF AVERAGEIFS BETA CEILING.MATH CEILING.PRECISE CONCAT COUNTIFS DAYS FLOOR.MATH FLOOR.PRECISE IFERROR IFNA IFS ISOWEEKNUM MAXIFS MINIFS MODE.SNGL NUMBERVALUE PERCENTILE.INC QUARTILE.INC RANK.AVG RANK.EQ STDEV.P STDEV.S SUMIFS SWITCH TEXTJOIN UNICHAR UNICODE VAR.P VAR.S XLOOKUP XMATCH XOR').split(' '));
// These came with the 2007 format itself and are written without a prefix.
for (const old of ['AVERAGEIF', 'AVERAGEIFS', 'COUNTIFS', 'IFERROR', 'SUMIFS']) NEWER.delete(old);

export const colour = (text: string | undefined): string | undefined => (text && /^#[0-9a-fA-F]{6}$/.test(text) ? text.toLowerCase() : undefined);

/** The part of a sheet with its cells. It is most of the file and is written anew as a whole, so writing never reads it. */
export const CELLS = 'sheetData';
