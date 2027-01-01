// The parts of a server that are not one machine, in the order a person meets them.
export interface Area { id: string; icon: string; title: [string, string]; about: [string, string] }
export const AREAS: Area[] = [
  { id: 'new', icon: 'add_circle', title: ['New machine', '新機'], about: ['A virtual machine or a container', '虛擬機或者容器'] },
  { id: 'storage', icon: 'hard_drive', title: ['Storage', '儲存'], about: ['Where disks, images and backups lie', '磁碟、映像同備份放喺邊'] },
  { id: 'backups', icon: 'inventory_2', title: ['Backups', '備份'], about: ['What is saved, when, and for how long', '幾時備份、備份啲乜、留幾耐'] },
  { id: 'firewall', icon: 'shield', title: ['Firewall', '防火牆'], about: ['Who may reach what', '邊個連得到邊度'] },
  { id: 'sdn', icon: 'lan', title: ['Networks of the cluster', '叢集網絡'], about: ['Networks that reach over all servers', '橫跨所有伺服器嘅網絡'] },
  { id: 'people', icon: 'group', title: ['People and rights', '人同權限'], about: ['Who may do what', '邊個做得乜'] },
  { id: 'up', icon: 'health_and_safety', title: ['Stays up', '唔會停'], about: ['What happens when a server fails', '伺服器壞咗點算'] },
  { id: 'pools', icon: 'workspaces', title: ['Pools', '資源池'], about: ['Machines and storages that belong together', '夾埋一齊嘅機同儲存'] },
  { id: 'devices', icon: 'memory', title: ['Devices and processors', '裝置同處理器'], about: ['Shared names for cards, sticks and folders', '卡、手指同資料夾嘅共用名'] },
  { id: 'notify', icon: 'notifications', title: ['Notifications', '通知'], about: ['Who hears about what', '邊個收到咩消息'] },
  { id: 'cluster', icon: 'hub', title: ['Cluster', '叢集'], about: ['Its servers, settings and certificates', '佢嘅伺服器、設定同證書'] },
  { id: 'tasks', icon: 'receipt_long', title: ['Tasks and logs', '工作同紀錄'], about: ['What ran, and how it ended', '做過啲乜，結果點'] },
  { id: 'commands', icon: 'terminal', title: ['Every command', '所有指令'], about: ['Everything this server can be asked', '呢部伺服器識做嘅所有嘢'] },
];
