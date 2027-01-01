// Plain words for the names of Proxmox's fields: name, English, Cantonese. What is not here keeps the server's own name
// and description, so nothing is ever hidden because a word is missing.
import { tp } from '../../../i18n';
import { html } from '../../../words';
import { TemplateResult } from 'lit';

const T = `node|Server|伺服器
vmid|Number of the machine|機嘅號碼
newid|Number of the new machine|新機嘅號碼
name|Name|名
hostname|Name|名
comment|Note|備註
comments|Note|備註
description|Notes|備註
type|Kind|種類
id|Name|名
enable|On|開
enabled|On|開
disable|Off|停用
storage|Storage|儲存
action|What happens|點處理
timeout|Seconds to wait|等幾多秒
force|Even if something stands in the way|有嘢阻住都照做
bwlimit|Speed limit in KiB/s|速度上限（KiB/s）
cidr|Address with its size, like 192.0.2.0/24|地址連大細，例如 192.0.2.0/24
cidr6|IPv6 address with its size|IPv6 地址連大細
iface|Network card|網卡
proto|Protocol|協定
source|From|由
dest|To|去
dport|Port it goes to|去邊個埠
sport|Port it comes from|由邊個埠嚟
icmp-type|Kind of ping|ping 嘅種類
log|Write it down|記低
macro|Ready-made rule|現成規則
pos|Place in the list|排第幾
moveto|Move to place|搬去第幾位
nodes|Servers|伺服器
target|To which server|去邊部伺服器
vms|Machines|機
mode|How|方式
userid|User|用戶
snapname|Name of the snapshot|快照嘅名
port|Port|埠
mailto|Mail to|電郵俾
mailto-user|Mail to users|電郵俾用戶
pool|Pool|資源池
poolid|Name of the pool|資源池嘅名
rename|New name|新名
group|Group|群組
groups|Groups|群組
groupid|Name of the group|群組嘅名
url|Address|地址
service|Service|服務
path|Path|路徑
realm|Signs in with|登入方式
schedule|When|幾時
map|Which ones|邊啲
mtu|Packet size (MTU)|封包大細（MTU）
server|Address of the server|伺服器地址
username|User name|用戶名
password|Password|密碼
confirmation-password|Your own password|你自己嘅密碼
token|Key|鎖匙
template|Template|範本
size|Size|大細
disk|Disk|磁碟
online|Keep it running meanwhile|邊搬邊行
fingerprint|Fingerprint of the certificate|證書指紋
cores|Processor cores|處理器核心
sockets|Processor sockets|處理器插座
vcpus|Cores switched on now|而家開咗幾多核心
cpu|Processor type|處理器型號
cpulimit|Most it may use, in cores|最多用幾多核心
cpuunits|Weight when the server is busy|伺服器忙嗰陣嘅比重
memory|Memory in MB|記憶體（MB）
balloon|Least memory in MB|最少記憶體（MB）
swap|Swap in MB|交換空間（MB）
shares|Weight for memory|記憶體比重
nameserver|DNS servers|DNS 伺服器
searchdomain|Search domain|搜尋網域
onboot|Start with the server|跟伺服器一齊開
startup|Order of starting|開機次序
ostype|System inside|入面係咩系統
protection|Cannot be deleted|唔可以刪除
tags|Tags|標籤
hotplug|Change while it runs|行緊都改得
agent|Guest agent|客戶端代理
acpi|ACPI|ACPI
bios|Start-up|開機方式
boot|Starts from|由邊度開機
kvm|Hardware help (KVM)|硬件加速（KVM）
localtime|Clock in local time|時鐘用本地時間
machine|Machine type|主機板型號
numa|NUMA|NUMA
scsihw|Disk controller|磁碟控制器
tablet|Mouse that follows yours|滑鼠跟住你行
vga|Display|顯示
audio0|Sound|聲音
efidisk0|UEFI settings disk|UEFI 設定磁碟
tpmstate0|Safe chip (TPM)|安全晶片（TPM）
rng0|Source of chance|隨機數來源
watchdog|Watchdog|看門狗
hookscript|Script of your own|自己嘅腳本
args|Extra words for QEMU|俾 QEMU 嘅額外參數
ciuser|User|用戶
cipassword|Password|密碼
citype|Kind of cloud-init|cloud-init 種類
ciupgrade|Install updates at first start|第一次開機裝更新
sshkeys|SSH keys|SSH 鎖匙
smbios1|What the board says it is|主機板自稱係乜
freeze|Wait at start|開機先停住
keyboard|Keyboard|鍵盤
vmstatestorage|Storage for saved memory|放記憶體狀態嘅儲存
arch|Processor family|處理器架構
cmode|Kind of console|主控台種類
console|Console|主控台
tty|Number of consoles|主控台數目
features|Extras|額外功能
unprivileged|Without rights outside|冇外面權限
rootfs|System disk|系統磁碟
timezone|Time zone|時區
entrypoint|Program it starts with|開機行邊個程式
env|Environment|環境變數
ostemplate|System template|系統範本
ssh-public-keys|SSH keys|SSH 鎖匙
full|A copy of its own|獨立複製
format|Format|格式
start|Start afterwards|之後開機
unique|New network addresses|換新網絡地址
archive|Backup|備份
restore|Bring back a backup|還原備份
with-local-disks|Also move disks that lie only here|淨係喺呢度嘅磁碟都搬埋
targetstorage|To which storage|去邊個儲存
target-storage|To which storage|去邊個儲存
restart|Restart it for the move|搬嗰陣重開
vmstate|Keep the memory too|連記憶體都留
bridge|Bridge|橋接
bridge_ports|Cards of the bridge|橋接用邊啲網卡
bridge_vlan_aware|Knows VLANs|識 VLAN
bridge_vids|VLAN numbers|VLAN 號碼
slaves|Cards bound together|綁埋一齊嘅網卡
bond_mode|How they are bound|點樣綁
bond-primary|First card|主網卡
bond_xmit_hash_policy|How traffic is spread|流量點分
gateway|Router|路由器
gateway6|IPv6 router|IPv6 路由器
address|Address|地址
address6|IPv6 address|IPv6 地址
netmask|Netmask|子網絡遮罩
autostart|Start with the server|跟伺服器一齊開
vlan-id|VLAN number|VLAN 號碼
vlan-raw-device|On which card|喺邊張網卡上面
tag|VLAN number|VLAN 號碼
trunks|VLANs let through|放行嘅 VLAN
firewall|Firewall|防火牆
rate|Speed limit in MB/s|速度上限（MB/s）
model|Card model|網卡型號
macaddr|Hardware address|硬件地址
hwaddr|Hardware address|硬件地址
mac|Hardware address|硬件地址
link_down|Cable pulled|拔咗線
queues|Queues|佇列
ip|Address|地址
ip6|IPv6 address|IPv6 地址
gw|Router|路由器
gw6|IPv6 router|IPv6 路由器
file|Where it lies|喺邊度
volume|Where it lies|喺邊度
cache|Cache|快取
discard|Give back unused room|交還冇用嘅位
ssd|Say it is an SSD|話佢係 SSD
iothread|Thread of its own|自己一條執行緒
aio|How it reads and writes|讀寫方式
backup|In backups|有備份
replicate|Copied to other servers|抄去其他伺服器
ro|Read only|淨係可以讀
serial|Serial number|序號
media|Kind|種類
mbps|Most MB/s|最多 MB/s
mbps_rd|Most MB/s read|讀取最多 MB/s
mbps_wr|Most MB/s written|寫入最多 MB/s
iops|Most actions a second|每秒最多動作
shared|Every server sees it|每部伺服器都見到
mp|Path inside|入面嘅路徑
acl|Access lists|存取清單
quota|Quotas|配額
mountoptions|Mount options|掛載選項
host|Device of the server|伺服器嘅裝置
mapping|Shared name|共用名
mdev|Kind of slice|分割種類
pcie|As PCI Express|當做 PCI Express
x-vga|First display|主顯示
rombar|Show its ROM|顯示 ROM
usb3|USB 3|USB 3
cputype|Processor type|處理器型號
flags|Extra abilities|額外能力
hidden|Hide that it is virtual|唔話佢知自己係虛擬
clipboard|Clipboard|剪貼簿
driver|Driver|驅動
device|Device|裝置
order|Place in the order|排第幾
up|Seconds before the next|下一部之前等幾多秒
down|Seconds to shut down|關機俾幾多秒
compress|Squeeze|壓縮
exclude|Leave out|唔包
all|All machines|全部機
notes-template|Note on each backup|每份備份寫咩備註
notification-mode|How it tells you|點樣通知
mailnotification|When it mails|幾時電郵
prune-backups|How many to keep|留幾多份
protected|Keep for good|永久保留
fleecing|Helper disk while it runs|備份時用嘅幫手磁碟
ionice|How gently|有幾客氣
lockwait|Minutes to wait for a lock|等鎖幾多分鐘
stopwait|Minutes to wait for stopping|等停機幾多分鐘
performance|Speed|速度
repeat-missed|Catch up when missed|錯過咗就補做
keep-all|Keep all|全部留
keep-last|Newest|最新
keep-hourly|Hours|鐘頭
keep-daily|Days|日
keep-weekly|Weeks|星期
keep-monthly|Months|月
keep-yearly|Years|年
content|What may lie there|可以放咩
export|Folder it offers|分享嘅資料夾
share|Share|分享名
domain|Domain|網域
options|Options|選項
is_mountpoint|Only when mounted|掛咗先用
preallocation|Set room aside|預先留位
mkdir|Make the folder|開資料夾
create-base-path|Make the folder|開資料夾
create-subdirs|Make folders inside|開入面嘅資料夾
max-protected-backups|Most backups kept for good|最多永久保留幾多份
datastore|Datastore|資料庫
namespace|Part of it|分區
encryption-key|Encryption key|加密鎖匙
vgname|Volume group|磁碟區群組
thinpool|Thin pool|精簡池
saferemove|Overwrite when deleting|刪除時覆寫
sparse|Take only the room used|用幾多佔幾多
blocksize|Block size|區塊大細
portal|Portal|入口
snapshot-as-volume-chain|Snapshots as chains|快照做鏈
expire|Ends on|幾時到期
firstname|First name|名
lastname|Last name|姓
email|Email|電郵
email_from|Mail comes from|電郵由邊個寄
from-address|Mail comes from|電郵由邊個寄
keys|Second step keys|第二步鎖匙
privsep|Only its own rights|淨係用自己嘅權限
tokenid|Name of the key|鎖匙嘅名
roleid|Name of the role|角色嘅名
roles|Roles|角色
privs|Rights|權限
propagate|Also for what is below|下面嘅都算
users|Users|用戶
tokens|Keys|鎖匙
default|First choice|預設
tfa|Second step|第二步
base_dn|Where people are listed|人喺邊度列出
bind_dn|Signs in as|用邊個登入
user_attr|Field with the user name|用戶名欄位
server1|Server|伺服器
server2|Second server|第二部伺服器
verify|Check the certificate|檢查證書
issuer-url|Address of the sign-in service|登入服務地址
client-id|Client ID|Client ID
client-key|Client secret|Client secret
autocreate|Make users by themselves|自動開用戶
zone|Zone|區域
vnet|Name of the network|網絡嘅名
subnet|Addresses, like 192.0.2.0/24|地址範圍，例如 192.0.2.0/24
alias|Long name|全名
vlanaware|Knows VLANs|識 VLAN
isolate-ports|Machines cannot see each other|機之間見唔到對方
snat|May reach the outside|出得去外面
dhcp-range|Addresses to hand out|派嘅地址
dhcp-dns-server|DNS to hand out|派嘅 DNS
dhcp|Hands out addresses|派地址
ipam|Who keeps the addresses|邊個管地址
dns|DNS|DNS
controller|Controller|控制器
peers|Other servers|其他伺服器
vrf-vxlan|VXLAN number|VXLAN 號碼
exitnodes|Servers to the outside|出口伺服器
asn|AS number|AS 號碼
sid|Machine|機
state|Should be|應該係
max_restart|Tries to start again|重開幾多次
max_relocate|Tries elsewhere|去其他伺服器試幾多次
failback|Goes back when it can|得返就返去
resources|Machines|機
strict|Never elsewhere|唔去第二度
restricted|Only on these servers|淨係呢啲伺服器
guest|Machine|機
remove_job|Taking the job away|移除工作
policy_in|What comes in|入嚟嘅
policy_out|What goes out|出去嘅
policy_forward|What passes through|經過嘅
ipfilter|Only its own addresses|淨係用自己嘅地址
macfilter|Only its own hardware address|淨係用自己嘅硬件地址
nomatch|Everything but this|除咗呢個
log_level_in|Write down what comes in|記低入嚟嘅
log_level_out|Write down what goes out|記低出去嘅
ndp|Neighbour discovery|鄰居探索
radv|Router messages|路由器訊息
author|Sender name|寄件人名
method|Method|方式
header|Headers|標頭
body|Body|內文
secret|Secrets|密碼值
match-severity|How serious|有幾嚴重
match-field|Which events|邊啲事
match-calendar|At which times|咩時間
invert-match|The other way round|反轉
dns1|First DNS server|第一部 DNS
dns2|Second DNS server|第二部 DNS
dns3|Third DNS server|第三部 DNS
search|Search domain|搜尋網域
data|Text|文字
contact|Email|電郵
directory|Issuer|發證機構
tos_url|Terms you agreed to|你同意咗嘅條款
api|DNS service|DNS 服務
certificates|Certificate|證書
key|Key|鎖匙
checksum|Checksum|校驗碼
checksum-algorithm|Kind of checksum|校驗碼種類
filename|File name|檔案名
verify-certificates|Check its certificate|檢查佢嘅證書
reference|Image, like docker.io/library/alpine|映像，例如 docker.io/library/alpine
command|Order|指令
notes|Note|備註
devices|Disks|磁碟
raidlevel|How they work together|點樣夾埋
filesystem|File system|檔案系統
ashift|Sector size (2 to the power)|磁區大細（2 嘅次方）
compression|Squeeze|壓縮
add_storage|Add as storage|加做儲存
add_storages|Add as storage|加做儲存
dev|Disk|磁碟
encrypted|Encrypt it|加密
pg_num|Placement groups|放置組
min_size|Fewest copies to go on|最少幾多份先繼續
crush_rule|Where copies go|副本放邊
application|Used for|用嚟做咩
purge|Also out of jobs and rules|連工作同規則入面都移除
destroy-unreferenced-disks|Also disks nobody uses|連冇人用嘅磁碟
cleanup-disks|Erase the disks too|連磁碟都清
cleanup-config|Take its storage away too|連儲存設定都移除
remove_storages|Take its storages away too|連儲存設定都移除
cleanup|Erase the disk too|連磁碟都清
forceStop|Pull the plug when it takes too long|太耐就截電
skiplock|Ignore the lock|唔理把鎖
todisk|Keep the memory on disk|記憶體存落磁碟
delete|Delete the old one|刪除舊嗰份
digest|Only if nobody changed it|冇人改過先做
index|Place|第幾
handle|Update source|更新來源
notify|Tell me by mail|電郵話我知
lock|Lock|鎖
console-type|Kind|種類
mac_prefix|Start of hardware addresses|硬件地址開頭
http_proxy|Proxy for downloads|下載用嘅代理
migration|How machines move|機點樣搬
max_workers|How many at once|一次做幾多個
language|Language|語言
next-id|Numbers for new machines|新機用嘅號碼
clustername|Name of the cluster|叢集嘅名
votes|Votes|票數
nodeid|Number|號碼
link|Network link|網絡連線
interval|Seconds between|隔幾多秒
live-migration-capable|Can move while running|行緊都搬得
maintenance-mode|Maintenance|維護
affinity-group|Group|群組
bucket|Bucket|Bucket
organization|Organization|組織
graphite|Graphite|Graphite
smtp-mode|Security|保安`;
const W = new Map(T.split('\n').map((l) => { const [k, en, yue] = l.split('|'); return [k, [en, yue] as [string, string]]; }));
const NUMBERED: Record<string, [string, string]> = { net: ['Network card', '網卡'], scsi: ['Disk (SCSI)', '磁碟（SCSI）'], virtio: ['Disk (VirtIO)', '磁碟（VirtIO）'], sata: ['Disk (SATA)', '磁碟（SATA）'], ide: ['Disk or disc drive (IDE)', '磁碟或者光碟機（IDE）'], mp: ['Folder or disk', '資料夾或者磁碟'], unused: ['Unused disk', '冇用緊嘅磁碟'], usb: ['USB device', 'USB 裝置'], hostpci: ['PCI card', 'PCI 卡'], serial: ['Serial port', '序列埠'], parallel: ['Parallel port', '並列埠'], ipconfig: ['Addresses of card', '網卡地址'], numa: ['NUMA part', 'NUMA 部分'], virtiofs: ['Shared folder', '共用資料夾'], dev: ['Device', '裝置'], link: ['Network link', '網絡連線'], acmedomain: ['Name for the certificate', '證書用嘅名'] };
/** The words for a field, or nothing where there are none. */
export function wordsFor(n: string): string | undefined {
  const m = /^([a-z]+)(?:\[n\]|(\d+))$/.exec(n); if (m && NUMBERED[m[1]]) { const [en, yue] = NUMBERED[m[1]]; return tp(m[2] ? `${en} ${m[2]}` : en, m[2] ? `${yue} ${m[2]}` : yue); }
  const w = W.get(n); return w && tp(...w);
}
export const label = (n: string, title?: string): string => wordsFor(n) ?? title ?? n;
/** A name with the server's own word beside it, where the two differ. */
export const named = (n: string, title?: string): TemplateResult => { const w = label(n, title); return html`<span>${w}</span>${w === n ? '' : html` <code class="pv-own" data-user-text>${n}</code>`}`; };
