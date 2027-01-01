// The look of the Proxmox and SSH pages. It comes with them, so nobody who uses neither carries it along.
import css from './proxmox.css?inline';
if (typeof document !== 'undefined' && !document.getElementById('pv-look')) { const st = document.createElement('style'); st.id = 'pv-look'; st.textContent = css; document.head.append(st); }
