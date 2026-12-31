import './door';
import css from './drive.css?inline';
const s = document.createElement('style'); s.textContent = css; document.head.append(s);
import('../../../ui/src/main').then(() => import('./extra'));
