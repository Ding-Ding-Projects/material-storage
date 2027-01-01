// Proxmox servers of a person's own, managed from every version of the app.
import type { Tool } from './registry';

export const FEAT_PROXMOX: Tool[] = [
  { id: 'proxmox', icon: 'dns', titleKey: 'tools.proxmox', about: ['Your Proxmox servers, their machines, storage and backups', '你啲 Proxmox 伺服器、機、儲存同備份'], words: 'proxmox pve virtual machine vm container lxc qemu kvm server cluster node backup snapshot storage firewall console vnc ceph', load: () => import('./proxmox') },
];
