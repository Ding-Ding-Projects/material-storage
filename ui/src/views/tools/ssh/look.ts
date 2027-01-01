import css from './ssh.css?inline';
if (typeof document !== 'undefined' && !document.getElementById('ssh-look')) { const st = document.createElement('style'); st.id = 'ssh-look'; st.textContent = css; document.head.append(st); }
