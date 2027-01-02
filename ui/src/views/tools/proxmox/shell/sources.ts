// Where the lists in the forms come from. Each one is asked from the server when a form that needs it opens.
import { tp } from '../../../../i18n';
import { guests, nodes, storages } from '../client';
import { json, lines, room, tabs } from './kit';

export interface Choice { v: string; t: string }
interface Source { cmd: string; read: (t: string) => Choice[] }
const plain = (t: string): Choice[] => lines(t).map((x) => ({ v: x, t: x })), two = (t: string): Choice[] => tabs(t).filter(([a]) => a).map(([a, ...b]) => ({ v: a.trim(), t: [a.trim(), ...b.filter(Boolean)].join(', ') }));
type B = { path: string; size: number; type: string; fstype?: string; model?: string; serial?: string; mountpoints?: (string | null)[]; children?: B[] };
const walk = (t: string, want: (b: B) => boolean): Choice[] => { const out: Choice[] = [], go = (b: B) => { if (want(b)) out.push({ v: b.path, t: [b.path, room(b.size), b.model?.trim(), b.fstype, (b.mountpoints ?? []).filter(Boolean).join(' ')].filter(Boolean).join(', ') }); (b.children ?? []).forEach(go); }; (json<{ blockdevices?: B[] }>(t, {}).blockdevices ?? []).forEach(go); return out; };
const LS = 'lsblk -Jbo PATH,SIZE,TYPE,FSTYPE,MODEL,SERIAL,MOUNTPOINTS', whole = (b: B) => (b.type === 'disk' || b.type === 'mpath') && !/^\/dev\/(zd|rbd|nbd|loop|zram)/.test(b.path);
/** The lasting name of a disk, so a pool finds it again behind another plug. */
const byId = `for d in $(lsblk -dnpo NAME,TYPE | awk '$2=="disk"{print $1}' | grep -vE '^/dev/(zd|rbd|nbd|loop|zram)'); do i=$(find /dev/disk/by-id -type l ! -name 'wwn-*' ! -name 'nvme-eui*' ! -name 'nvme-nvme*' ! -name 'dm-*' ! -name 'lvm-*' -lname "*/\${d##*/}" 2>/dev/null | sort | head -n 1 || true); printf '%s\\t%s\\t%s\\n' "\${i:-$d}" "\${d##*/}" "$(lsblk -dnro SIZE,MODEL "$d" | sed 's/\\\\x20/ /g')"; done`;
const freeById = byId.replace('; do i=', `; do [ -z "$(lsblk -nro FSTYPE,MOUNTPOINT "$d" | tr -d ' \\n')" ] || continue; i=`);

export const SOURCES: Record<string, Source> = {
  pools: { cmd: 'zpool list -H -o name,size,free 2>/dev/null || true', read: two }, foreignpools: { cmd: `zpool import -d /dev/disk/by-id 2>/dev/null | sed -n 's/^ *pool: //p' || true`, read: plain },
  datasets: { cmd: 'zfs list -H -t filesystem,volume -o name,used 2>/dev/null || true', read: two }, zsnaps: { cmd: 'zfs list -H -t snapshot -o name,used -S creation 2>/dev/null | head -n 2000 || true', read: two },
  vdevs: { cmd: `zpool status -P 2>/dev/null | awk '/^ *pool:/{p=$2} /^\\t +[^ ]/ && $1!="NAME"{print $1"\\t"p"\\t"$2}' || true`, read: two },
  disks: { cmd: byId, read: two }, freedisks: { cmd: freeById, read: two }, parts: { cmd: LS, read: (t) => walk(t, (b) => b.type === 'part') }, blockdevs: { cmd: LS, read: (t) => walk(t, (b) => whole(b) || b.type === 'part' || b.type === 'lvm' || b.type === 'crypt' || b.type.startsWith('raid')) },
  vgs: { cmd: `vgs --noheadings --separator '\t' -o vg_name,vg_free 2>/dev/null || true`, read: two }, pvs: { cmd: `pvs --noheadings --separator '\t' -o pv_name,vg_name,pv_free 2>/dev/null || true`, read: two },
  lvs: { cmd: `lvs --noheadings --separator '\t' -o vg_name,lv_name,lv_size 2>/dev/null | awk -F'\\t' '{gsub(/ /,"",$1); print $1"/"$2"\\t"$3}' || true`, read: two }, thinpools: { cmd: `lvs --noheadings --separator '\t' -S 'segtype=thin-pool' -o vg_name,lv_name,lv_size 2>/dev/null | awk -F'\\t' '{gsub(/ /,"",$1); print $1"/"$2"\\t"$3}' || true`, read: two },
  mounts: { cmd: `{ findmnt -rno TARGET -t ext2,ext3,ext4,xfs,btrfs,vfat,exfat,ntfs,ntfs3,nfs,nfs4,cifs,zfs,iso9660 2>/dev/null; awk '$1!~/^#/ && $2~/^\\//{print $2}' /etc/fstab; } | sed 's/\\\\x20/ /g; s/\\\\040/ /g' | sort -u`, read: plain }, btrfs: { cmd: 'findmnt -rno TARGET -t btrfs 2>/dev/null || true', read: plain }, swaps: { cmd: 'swapon --show=NAME,SIZE --noheadings', read: (t) => lines(t).map((x) => x.split(/\s+/)).map(([v, s]) => ({ v, t: `${v}, ${s}` })) },
  kernels: { cmd: `ls /boot/vmlinuz-* 2>/dev/null | sed 's#.*/vmlinuz-##' | sort -rV`, read: plain }, kernelpackages: { cmd: `apt-cache search --names-only '^(proxmox|pve)-kernel-[0-9]+\\.[0-9]+$' | awk '{print $1}' | sort -rV`, read: plain }, efientries: { cmd: `efibootmgr 2>/dev/null | sed -nE 's/^Boot([0-9A-F]{4})\\*? ([^\\t]*).*/\\1\\t\\2/p' || true`, read: two },
  units: { cmd: `systemctl list-unit-files --type=service,timer,socket --no-legend --no-pager | awk '{print $1"\\t"$2}'`, read: two }, packages: { cmd: `dpkg-query -W -f='\${Package}\\t\${Version}\\n'`, read: two }, modules: { cmd: `lsmod | awk 'NR>1{print $1}' | sort`, read: plain },
  nics: { cmd: `ls /sys/class/net | grep -vE '^(lo|tap|veth|fwbr|fwpr|fwln)'`, read: plain }, realnics: { cmd: `for n in /sys/class/net/*; do [ -e "$n/device" ] && printf '%s\\t%s\\t%s\\n' "\${n##*/}" "$(cat "$n/address")" "$(cat "$n/operstate")"; done; true`, read: two },
  pci: { cmd: `lspci -Dnn | grep -vE 'Host bridge|PCI bridge|ISA bridge|SMBus' | sed -E 's/^0000://; s/ /\\t/'`, read: two }, osds: { cmd: `ceph osd tree -f json 2>/dev/null || true`, read: (t) => (json<{ nodes?: { id: number; type: string; name: string; status?: string; device_class?: string }[] }>(t, {}).nodes ?? []).filter((x) => x.type === 'osd').map((x) => ({ v: String(x.id), t: [x.name, x.device_class, x.status].filter(Boolean).join(', ') })) }, cephpools: { cmd: 'ceph osd pool ls 2>/dev/null || true', read: plain },
  sysusers: { cmd: `awk -F: '($3>=1000&&$3<60000)||$3==0{print $1}' /etc/passwd`, read: plain }, zones: { cmd: 'timedatectl list-timezones', read: plain }, repls: { cmd: `pvesr list 2>/dev/null | awk 'NR>1{print $1"\\t"$2}' || true`, read: two },
};
/** Lists the web page of Proxmox knows already, so nothing is asked twice. */
export function known(from: string, s: string, n: string): Choice[] | undefined {
  const [k, what] = from.split(' '), mine = guests(s).filter((g) => g.node === n), name = (g: { vmid: number; name: string; node: string }) => `${g.vmid} ${g.name}`;
  if (k === 'vms') return mine.filter((g) => g.type === 'qemu').map((g) => ({ v: String(g.vmid), t: name(g) })); if (k === 'cts') return mine.filter((g) => g.type === 'lxc').map((g) => ({ v: String(g.vmid), t: name(g) }));
  if (k === 'guests' || k === 'allguests') return (k === 'guests' ? mine : guests(s)).map((g) => ({ v: `${g.type === 'lxc' ? 'ct' : 'vm'}${g.vmid}`, t: k === 'guests' ? name(g) : tp(`${name(g)} on ${g.node}`, `${name(g)}，喺 ${g.node}`) }));
  if (k === 'nodes') return nodes(s).map((x) => ({ v: String(x.node), t: String(x.node) })); if (k === 'storages') return storages(s, n).filter((x) => !what || String(x.content ?? '').includes(what)).map((x) => ({ v: String(x.storage), t: [x.storage, x.maxdisk ? tp(`${room(Number(x.maxdisk) - Number(x.disk ?? 0))} free`, `吉 ${room(Number(x.maxdisk) - Number(x.disk ?? 0))}`) : ''].filter(Boolean).join(', ') }));
  return undefined;
}
