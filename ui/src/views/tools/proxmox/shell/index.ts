// Every job, look and file in one place, in the order people meet them.
import './boot';
import './zfs';
import './disks';
import './pass';
import './guests';
import './cluster';
import './packages';
import './services';
import './network';
import './system';
import './ceph';
import type { W } from './kit';

export interface Part { id: string; icon: string; t: W; s: W }
export const PARTS: Part[] = [
  { id: 'guests', icon: 'healing', t: ['Machines in trouble', '機有問題'], s: ['Unlock, repair, look inside, bring in and out', '解鎖、修復、睇入面、搬入搬出'] },
  { id: 'zfs', icon: 'database', t: ['ZFS', 'ZFS'], s: ['Pools, their drives, folders, snapshots, checks', '池、磁碟、資料夾、快照、檢查'] },
  { id: 'disks', icon: 'hard_drive', t: ['Disks and LVM', '磁碟同 LVM'], s: ['Room, partitions, folders on disks, health', '位、分割區、磁碟資料夾、健康'] },
  { id: 'boot', icon: 'power_settings_new', t: ['Starting up', '開機'], s: ['Kernels, the boot drives, what the kernel is told', '核心、開機磁碟、核心設定'] },
  { id: 'packages', icon: 'system_update_alt', t: ['Packages and updates', '套件同更新'], s: ['Install, hold back, mend, the next version', '安裝、扣住、修復、下一版'] },
  { id: 'services', icon: 'tune', t: ['Services and logs', '服務同日誌'], s: ['Everything that runs, by itself or by the clock', '所有行緊同定時嘅嘢'] },
  { id: 'network', icon: 'lan', t: ['Network and firewall', '網絡同防火牆'], s: ['Names of the cards, tests, what listens', '網絡卡名、測試、邊個開住埠'] },
  { id: 'pass', icon: 'memory', t: ['Passing hardware through', '直通硬件'], s: ['Graphics cards and other cards for a machine', '將顯示卡同其他卡俾部機'] },
  { id: 'cluster', icon: 'hub', t: ['The cluster', '叢集'], s: ['Votes, a tie breaker, certificates, leaving it', '票、決勝一票、證書、離開'] },
  { id: 'system', icon: 'dns', t: ['The server itself', '伺服器本身'], s: ['Name, clock, memory, keys, people, mail', '名、時鐘、記憶體、鎖匙、人、信'] },
  { id: 'ceph', icon: 'workspaces', t: ['Ceph care', 'Ceph 護理'], s: ['Install, repair, tune, remove', '安裝、修復、調校、移除'] },
  { id: 'files', icon: 'description', t: ['Settings files', '設定檔案'], s: ['Every file Proxmox reads, as a form or as text', 'Proxmox 讀嘅每個檔案，表格或者文字'] },
];
export { JOBS, LOOKS, jobOf } from './kit';
export { FILES } from './files';
