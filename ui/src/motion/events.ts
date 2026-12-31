// What to show when something big really happened, or failed.
import { say } from '../words';
import { moment, Moment, travelMark } from './moment';

const BIG: Record<string, [Moment, string]> = { 'discussion.merge': ['merged', 'Merged'], 'repo.create': ['published', 'Published'], 'endpoint.resume': ['online', 'Online now'] };
const BETWEEN: Record<string, 'in' | 'out'> = { download: 'in', upload: 'out' };

/** changed says whether anything really happened; unknown shows no travel. */
export function reported(op: string, ok: boolean, changed?: boolean): void {
  const big = BIG[op];
  if (big) { if (!ok || changed !== false) moment(ok ? big[0] : 'failed', say(ok ? big[1] : 'That did not work')); }
  else if (ok && BETWEEN[op] && changed) travelMark(BETWEEN[op], say('This computer'), say('Hugging Face'));
}
