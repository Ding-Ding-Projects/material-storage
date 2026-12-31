// Every word on the page, in English and in Hong Kong Cantonese.
export const LANGS = [
  { id: 'en', tag: 'en', name: 'English', also: 'English', path: '' },
  { id: 'yue', tag: 'yue-Hant-HK', name: '廣東話', also: 'Hong Kong Cantonese', path: 'yue/' },
];
const en = {
  title: 'Material Storage, a locked drive in the cloud',
  description: 'Keep your own files at GitHub, Docker Hub or Radicle. They are locked on your device first, so only you can open them.',
  skip: 'Skip to the page', name: 'Material Storage', menu: 'Menu', options: 'Page options', close: 'Close',
  navTry: 'Try it', navFree: 'What free means', navWhat: 'Screens', navGet: 'Get it', navDesigns: 'Designs', navGuides: 'Guides', navAsk: 'Questions',
  h1: 'Store files in public. Keep them private.',
  lead: 'Material Storage locks your files on your own device and keeps the locked copies at places that cost nothing within their limits. To you it is a drive in the cloud. To everyone else it is noise.',
  dlWin: 'Download for Windows', dlLinux: 'Download for Linux', dlPhone: 'Download for Android', dlSoon: 'See what is coming', tryIt: 'Try it on this page', allDl: 'All downloads',
  meta: 'Version {v}, {size}, from {date}',
  soon: 'Being built in the open. There is no app to download yet.', soonLink: 'Watch it on GitHub',
  boundary: 'This page shows and explains the app. It does not store your files.',
  phone: 'Send yourself this page to open it on another device.', share: 'Send this page', copied: 'Copied',

  seam: { label: 'How much of the window shows what you see', you: 'You', them: 'Everyone else', find: 'Search your files', locked: 'Locked with your key', nav: ['My files', 'Shared', 'Recent', 'Starred', 'Bin'], add: 'New', at: ['My files', 'Holidays'],
    folders: ['Japan 2026', 'Family', 'Tickets'], files: ['Lake at dawn.jpg', 'Packing list.md', 'Budget.xlsx', 'Street music.m4a', 'Train window.mp4', 'Boarding passes.pdf', 'Evening hills.jpg', 'Old phone.7z'],
    place: 'What a public place shows', facts: [['Names', 'random'], ['Folders', 'not visible'], ['Kinds', 'not visible'], ['Sizes', 'rounded up']], drag: 'Drag the line. Left of it is what you see. The other side is what the storage place and its visitors see.', note: 'Drawn one for one. A real block can hold several files, or a part of one.' },

  works: 'Works and is tested', planned: 'Not built yet', partly: 'Tested without a real place', behind: 'Works, its screen is being built',
  areaH: 'Try the ideas', areaP: 'The first box runs the app’s own locking code, here in your browser. The others are small models with example names and numbers. Each says how far the real thing is.', seeDesign: 'See the design: {n}',
  lockH: 'Lock something for real', lockP: 'Type a line. This page makes a new key, locks your words the way the app does and shows what a storage place would get. Nothing is sent.', lockIn: 'Your words', lockEx: 'The spare key is under the blue flower pot.', lockGo: 'Lock it', lockAgain: 'Lock it again', lockOpen: 'Open it with the key', lockBad: 'Try a wrong key', lockName: 'Name', lockSize: 'Size', lockHead: 'The first bytes', lockWait: 'Fetching the locking code, about {n}', lockDone: 'Locked. {a} of yours became {b} there, because sizes are rounded up.', lockOpened: 'Opened with the key: “{x}”', lockShut: 'That key does not open it. Nothing comes out, not even a part.', lockFail: 'The locking code could not start in this browser.', lockIdle: 'Press the button to see it.', bytes: '{n} bytes',
  copyH: 'Lose a place, keep the files', copyP: 'Every file is kept at two places. Switch one off and see what happens.', copyOn: '{n} is there', copyOff: '{n} is gone', copy2: 'Every file is in {n} places.', copy1: 'One copy left. The app would copy it to another place now.', copyFix: 'Copying to {n}', copyNow: 'Two copies again.', copy1no: 'One copy left, and no other place to copy to. Add one.', copy0: 'No place has your files any more. Only what is still on your devices is left.', copyOwn: 'Your own machine',
  sizeH: 'How long does the first copy take?', sizeP: 'GitHub takes about 500 new items an hour, so very large vaults fill up at a steady pace.', sizeAll: 'All your files', sizeNet: 'Your upload speed, in Mbit/s', sizeParts: '{n} parts of up to 64 MiB', sizeSay: 'About {t} for one copy. {why}', sizeWhyNet: 'Your connection sets the pace.', sizeWhyHub: 'GitHub’s hourly limit sets the pace.', sizeNote: 'One copy of large files. Many tiny files share a part.', hour: '{n} hours', hour1: 'an hour', min: '{n} minutes', day: '{n} days',
  drvH: 'A real drive on your computer', drvP: 'A letter on Windows, a folder on Linux. Any program can open files from it.', drvOs: 'Computer', drvFile: 'Open a file of', drvWinOk: 'Opens from the drive.', drvWinSet: 'Opens after one Windows setting is raised. Until then Windows stops at 50 MB for each file.', drvWinNo: 'Too big for the drive: Windows stops at 4 GB. Open it in the app or export it.', drvLinux: 'Opens from the folder. There is no limit on the size.', drvName: 'Clip.mp4',
  expH: 'Take it all with you', expP: 'Export files or whole folders, packed the way you like or as they are.', expFmt: 'Format', expFind: 'Find a format', expSay: 'You get {n}.', expLock: 'It asks for the password you chose.', expOpen: 'An export is unlocked. Anyone who has the file can read it.',
  formats: [['Zip', '.zip, opens everywhere'], ['Zip with a password', '.zip, AES-256'], ['7z', '.7z, small'], ['7z with a password', '.7z, names hidden too'], ['Tar and gzip', '.tar.gz'], ['Tar and xz', '.tar.xz'], ['Tar and bzip2', '.tar.bz2'], ['Tar and Zstandard', '.tar.zst, fast and small'], ['Tar and Brotli', '.tar.br'], ['Tar and LZ4', '.tar.lz4, fastest'], ['Tar', '.tar, not squeezed'], ['Gzip', '.gz, for one file'], ['As they are', 'files and folders, not packed']],
  recH: 'One key for a bad day', recP: 'You get a recovery key at the start. It is the only way in without the password, and nobody can make you a second one.', recGo: 'Show an example', recSay: 'An example. It opens nothing.',
  shrH: 'Send one file, not the vault', shrP: 'A shared link opens one thing. Its key sits after the #, a part that browsers do not send to the server.', shrAs: 'Look at the link as', shrWho: ['Your friend', 'The storage place'], shrSay: ['Opens this one file and nothing else.', 'Sees that a block is fetched, not what is in it.'],
  accH: 'Your account, where you want it', accP: 'One email address and one password bring everything back on a new device. You choose who keeps the locked record.', acc: [
    { i: 'cloud', t: 'Material Storage', s: 'Free, nothing to set up', a: 'Keeps your email address and one locked record.', b: 'Never gets the password or a key.' },
    { i: 'home', t: 'Your own machine', s: 'The web version hosts accounts', a: 'You keep the record, for yourself or for a family.', b: 'You look after the machine.' },
    { i: 'phone', t: 'Only this device', s: 'No account at all', a: 'Nothing leaves the device but locked files.', b: 'Another device needs the recovery key.' }],

  freeH: 'What free means here', freeP: 'You use your own accounts at these places. They cost nothing within limits that they set and can change. These were read on 30 December 2026.',
  goodFor: 'Good for', limits: 'Limits', deleting: 'Deleting', source: 'Read the rules',
  places: [
    { id: 'gh', n: 'GitHub', g: 'The main place, big files included', l: 'About 500 new items an hour. Under 2 GiB for one item. Heavy traffic can be slowed down, or the account suspended.', d: 'You can delete your blocks.', u: 'https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies' },
    { id: 'dh', n: 'Docker Hub', g: 'The second copy', l: '200 downloads in 6 hours when signed in, 100 when not. Large use can be slowed down or charged. Its rules do not speak about files that are not images.', d: 'You can delete your blocks.', u: 'https://docs.docker.com/docker-hub/usage/' },
    { id: 'ra', n: 'Radicle', g: 'A few small files you starred', l: 'At most 500 MiB in one fetch. Phones can read from it, computers write to it. Its public servers are run by the Radicle project.', d: 'Nothing can ever be deleted.', u: 'https://radicle.dev/guides/user' },
    { id: 'own', n: 'Your own machine', g: 'Whatever you like', l: 'The size of its disk, and it has to be on.', d: 'Yours to delete.', u: '' }],
  truthH: 'Before you trust it with anything',
  truths: [['Public means public', 'Anyone can download your locked blocks and keep them, even after you delete yours. They stay locked with a random key, not with your password, so nobody can guess at the password with them.'], ['Nobody can let you back in', 'Without the password and the recovery key the files are gone. There is no reset.'], ['Some things still show', 'A place sees how many blocks there are, their rounded sizes and when they came.']],

  tourH: 'Walk through the screens', whatP: 'These are the designs the app is being built from. They work: open a list, press a switch, follow a link.', openDesign: 'Open this design',
  features: [
    { id: 'Main', icon: 'folder', t: 'My files', d: 'Folders, search, previews, versions and a bin. The side panel says where each file is kept and what others can see of it.' },
    { id: 'SignIn', icon: 'user2', t: 'One form to start', d: 'An email address and a password, or let the app make one for you. Where the account lives is one list on the same form.' },
    { id: 'Sheet', icon: 'key', t: 'The recovery key', d: 'Shown once. Save it as a file with one press, or print it.' },
    { id: 'Connect', icon: 'plus', t: 'Add free storage', d: 'GitHub needs one approval with a code. Docker Hub needs one token to paste. Radicle needs no account.' },
    { id: 'Places', icon: 'cloud', t: 'Storage places', d: 'How many copies there are, what each place allows, and what deleting can and cannot do.' },
    { id: 'Drive', icon: 'data', t: 'As a drive', d: 'Mount the vault as a letter on Windows or a folder on Linux.' },
    { id: 'Export', icon: 'down', t: 'Export', d: 'Every format in a list you can search.' },
    { id: 'Share', icon: 'link', t: 'Share a link', d: 'A link with its own key that ends when you say so.' },
    { id: 'Back', icon: 'restore', t: 'On a new device', d: 'The same email address and password bring back files, places and settings. A code from another device works too.' },
    { id: 'Host', icon: 'home', t: 'Your own host', d: 'The web version runs in a container on your own machine and can keep accounts for a family.' },
    { id: 'PhoneFiles', icon: 'phone', t: 'On the phone', d: 'The same files on Android and iPhone, with photos that go out locked by themselves.' },
    { id: 'Plain', icon: 'speed', t: 'The plain look', d: 'Ordinary controls for people who want them. Nothing is missing.' }],

  getH: 'Get it', getP: 'Every file will come from the project’s releases on GitHub, built there by GitHub Actions. This list fills in by itself with the first release.', getPnow: 'Every file comes from the project’s releases on GitHub, built there by GitHub Actions.',
  version: 'Version', newest: 'Newest', findVersion: 'Find a version', noVersion: 'No version yet',
  files: {
    setup: { t: 'Windows, installer', d: 'Installs the app and its drive.', icon: 'down' }, online: { t: 'Windows, small installer', d: 'One small file that fetches the newest version.', icon: 'down' }, portable: { t: 'Windows, portable', d: 'One file that installs nothing.', icon: 'box' },
    deb: { t: 'Debian and Ubuntu', d: 'A .deb package.', icon: 'cube' }, appimage: { t: 'Any Linux', d: 'An AppImage: mark it as executable and open it.', icon: 'rocket' }, tar: { t: 'Linux, portable', d: 'Unpack it and run it.', icon: 'folder' },
    apk: { t: 'Android', d: 'An .apk file.', icon: 'phone' }, ios: { t: 'iPhone', d: 'Planned. How it can be installed outside Apple’s store is not settled.', icon: 'phone' }, web: { t: 'Web version', d: 'A container for your own machine.', icon: 'home' } },
  download: 'Download', coming: 'Coming', notInVersion: 'Not in this version', sums: 'Checksums', releases: 'All releases on GitHub', offline: 'GitHub did not answer, so a new version may be missing here.',
  tellH: 'Be told when it is out', tellP: 'On GitHub press Watch, choose Custom and tick Releases. You then get a message with each new version.', tellGo: 'Open it on GitHub',
  standH: 'Where it stands', standP: 'Straight from the project’s roadmap. A tick means it is finished and passed its tests.', standN: '{a} of {b} done',

  desH: 'Every screen, as a design', desP: 'All {n} designs are kept on this page. Open one and use it. Names, sizes and numbers inside are examples.',
  desSearch: 'Search the designs', desGroup: 'Group', allGroups: 'All groups', findGroup: 'Find a group', desMore: 'Show more', desCount: '{n} designs', desCount1: '1 design', desNone: 'No design matches. Try another word or group.',
  regex: 'Use a pattern', badRegex: 'This pattern is not finished yet', matches: '{n} choices', matches1: '1 choice', noMatch: 'Nothing matches', prev: 'Previous design', next: 'Next design', wide: 'Wide', narrow: 'Narrow', width: 'Width of the design', design: 'Design',
  takeOne: 'Download: {n}', takeIt: 'Download', takeHtml: 'As a page (HTML)', takeSvg: 'As a picture (SVG)', takeAll: 'All designs, {size}', takeP: 'Take any of them with you, as a page that works by itself or as a picture. They are under the licence of the project:', takeLic: 'MIT with additional terms', takeWait: 'Putting {n} together', takeFail: 'That did not work. Try again in a moment.',

  guideH: 'Guides', guideP: 'Short to read, and here on this page. Those about the app describe what is planned.', guideBack: 'All guides', guideNext: 'Read next', guideOn: 'Guides of Material Storage', home: 'Start page',
  askH: 'Questions', asks: [
    { q: 'Can I use it today?', a: 'Not yet. The part that locks, sorts and restores files works and is tested, and a second program reads its format. The apps are being built. The list under “Where it stands” is always current.', now: 'Yes. Pick your computer or phone under “Get it”. The list under “Where it stands” says what was tested for real.' },
    { q: 'Is it really free?', a: 'The app is free and open. The places give away storage within their own limits, and each can slow down heavy use, change its rules or close an account. That is why two copies are the default.' },
    { q: 'Can GitHub or Docker Hub read my files?', a: 'No. They get blocks with random names and rounded sizes. The key never leaves your devices unlocked.' },
    { q: 'What if I forget the password?', a: 'Use the recovery key from the start. Without both, nobody can open the files, and that includes the people who make this app.' },
    { q: 'Why not use Git itself, or Git LFS?', a: 'Git keeps every old version for ever and slows down with large files. Files attached to a release have no limit on their total size and can be removed again.' },
    { q: 'Is my private file safe on a public page?', a: 'It is locked with a 256-bit random key before it leaves. Nobody can promise what is possible in fifty years, and a copy that someone took stays with them. Keep what must never come out on your own machine only.' },
    { q: 'Do the makers get anything from me?', a: 'With the standard account, your email address and one locked record. With your own machine or no account, nothing.' }],
  footP: 'Independent of GitHub, Docker, Radicle and Google.', source2: 'Source code', licence: 'Licence', report: 'Report a problem', privacy: 'This page sets no cookies. It asks GitHub for the newest version and, near the Codex meter, codex-reset.com. One visit in ten also fetches a picture of a dish from GitHub.',

  theme: 'Colours', system: 'As the system', light: 'Light', dark: 'Dark', language: 'Language', findLang: 'Find a language',
  plain: 'Plain look', plainD: 'Ordinary controls, no pictures and no movement. Uses less memory.', dim: 'Dim sum surprise', dimD: 'One visit in ten, a dish says hello.', dimNo: 'It cannot be switched off. Enjoy your dumplings.',
  started: 'Your download is starting', startedD: '{file}, {size}', tour: 'Take a tour', palette: 'Find anything', paletteD: 'Ctrl + Shift + F',
  cCopyText: 'Copy', cOpen: 'Open in a new tab', cCopyLink: 'Copy the link', cPart: 'Copy a link to this part', cFind: 'Search the designs', toDark: 'Dark colours', toLight: 'Light colours', top: 'Back to the top',

  palHint: 'Search parts, designs, guides and settings', palNone: 'Nothing here has that.', palKinds: { part: 'Part of the page', design: 'Design', guide: 'Guide', do: 'Action' },
  now: 'What this page is doing', nowRun: 'Right now', nowIdle: 'Nothing is running.', nowLog: 'What happened', nowNone: 'Nothing yet.', nowBad: 'What went wrong', nowFine: 'Nothing went wrong.', nowHelp: 'If something looks stuck', nowHelpT: ['Reload the page. Your look and language are kept.', 'No internet? The designs you opened, the demos and the guides you opened stay.', 'Still wrong? Report it, and say what this list shows.'], nowClear: 'Clear the list', nowApp: 'In the app, this tab will show uploads, copies and repairs in the same way.',
  job: { rel: 'Asking GitHub for the newest version', meter: 'Reading codex-reset.com', lock: 'Fetching the locking code', take: 'Putting a design together', share: 'Fetching the locked file', dish: 'Fetching a dish' }, jobOk: 'done', jobBad: 'no answer', took: '{n} s',
  tourSteps: [['seam', 'Start with the line', 'Drag it. Left of it is your drive. The other side is what everyone else sees.'], ['try-lock', 'Lock your own words', 'This one is real: it runs the app’s own code, and nothing leaves your browser.'], ['free', 'What free means', 'The limits of each place, before you rely on it.'], ['what', 'The screens', 'Every design works. Press things.'], ['get', 'Downloads', 'They appear here with the first release.'], ['options', 'Make the page yours', 'Colours, language and the plain look are in here.']], tourAt: 'Step {a} of {b}', tourNext: 'Next', tourBack: 'Back', tourSkip: 'Skip the tour', tourDone: 'Done',

  mTitle: 'Codex reset meter', mFive: 'Your 5 hours', mWeek: 'Your week', mType: 'Full again at', mHint: 'Like 3 h 20 min, tomorrow 9:00 or fri 2:30 pm', mKeep: 'Keep', mClear: 'Clear', mStart: 'My 5 hours start now', mBad: 'Write it like 3 h 20 min or fri 2:30 pm.', mLeft: 'Full again in {t}', mOver: 'It should be full again.', mNone: 'Type the time Codex shows you. It stays in this browser.', mNews: 'Updates', mNewsNone: 'No updates were read yet.', mRead: 'Read codex-reset.com', mReadD: 'At most every five minutes, and only near this part. That site then sees your internet address.', mSource: 'Source', mAll: 'Everything', mFind: 'Search the updates',
};
const yue = {
  title: 'Material Storage，上咗鎖嘅雲端硬碟', description: '將自己嘅檔案放喺 GitHub、Docker Hub 或者 Radicle。喺你部機先上鎖，淨係你開到。',
  skip: '跳去內容', name: 'Material Storage', menu: '選單', options: '版面選項', close: '關閉',
  navTry: '試下', navFree: '免費即係點', navWhat: '畫面', navGet: '下載', navDesigns: '設計圖', navGuides: '教學', navAsk: '問題',
  h1: '放喺公眾地方，得你睇到。', lead: 'Material Storage 喺你自己部機將檔案上鎖，再將鎖咗嘅副本放喺上限之內唔使錢嘅地方。對你嚟講係個雲端硬碟，對其他人嚟講係一堆雜訊。',
  dlWin: '下載 Windows 版', dlLinux: '下載 Linux 版', dlPhone: '下載 Android 版', dlSoon: '睇下有咩就嚟', tryIt: '喺呢版試下', allDl: '所有下載', meta: '版本 {v}，{size}，{date}',
  soon: '公開咁整緊，暫時未有程式下載。', soonLink: '喺 GitHub 跟進', boundary: '呢版淨係介紹個程式，唔會儲存你嘅檔案。', phone: '將呢版傳俾自己，喺第二部機打開。', share: '傳送呢版', copied: '複製咗',
  seam: { label: '視窗有幾多顯示你見到嘅嘢', you: '你', them: '其他人', find: '搵你嘅檔案', locked: '用你條鎖匙鎖住', nav: ['我的檔案', '分享咗', '最近', '加星', '回收桶'], add: '新增', at: ['我的檔案', '旅行'],
    folders: ['日本 2026', '屋企人', '飛'], files: ['清晨嘅湖.jpg', '執行李.md', '預算.xlsx', '街頭音樂.m4a', '火車窗外.mp4', '登機證.pdf', '黃昏山景.jpg', '舊電話.7z'],
    place: '公眾地方顯示嘅嘢', facts: [['名', '隨機'], ['資料夾', '睇唔到'], ['種類', '睇唔到'], ['大細', '向上取整']], drag: '拉條線。左邊係你見到嘅，另一邊係儲存地方同訪客見到嘅。', note: '呢度一對一咁畫。真嘅一嚿可以裝幾個檔案，或者一個檔案嘅一部分。' },
  works: '用得，測試過', planned: '未整', partly: '未喺真地方試過', behind: '用得，畫面整緊',
  areaH: '試下啲諗法', areaP: '第一格真係行緊個程式嘅上鎖碼，就喺你個瀏覽器。其他係細模型，名同數字都係例子。每格都有寫真嘢做到邊。', seeDesign: '睇設計圖：{n}',
  lockH: '真係鎖一樣嘢', lockP: '打一句。呢版會整條新鎖匙，用程式嘅方法鎖住你句說話，再俾你睇儲存地方會收到乜。乜都唔會傳出去。', lockIn: '你句說話', lockEx: '後備鎖匙喺藍色花盆下面。', lockGo: '鎖住', lockAgain: '再鎖一次', lockOpen: '用鎖匙開', lockBad: '試條錯鎖匙', lockName: '名', lockSize: '大細', lockHead: '頭幾個位元組', lockWait: '攞緊上鎖碼，大約 {n}', lockDone: '鎖好。你嘅 {a} 喺嗰邊變成 {b}，因為大細會向上取整。', lockOpened: '用鎖匙開咗：「{x}」', lockShut: '呢條鎖匙開唔到，一啲都攞唔到出嚟。', lockFail: '上鎖碼喺呢個瀏覽器開唔到。', lockIdle: '撳個掣睇下。', bytes: '{n} 位元組',
  copyH: '冇咗一個地方，檔案仲喺度', copyP: '每個檔案放喺兩個地方。熄咗一個，睇下會點。', copyOn: '{n} 喺度', copyOff: '{n} 冇咗', copy2: '每個檔案喺 {n} 個地方。', copy1: '淨返一份。程式而家會抄去另一個地方。', copyFix: '抄緊去 {n}', copyNow: '又有兩份喇。', copy1no: '淨返一份，又冇第二個地方抄去。加返一個啦。', copy0: '冇地方有你嘅檔案喇，淨係得返你部機上面嗰啲。', copyOwn: '你自己部機',
  sizeH: '第一份要幾耐？', sizeP: 'GitHub 每個鐘大約收 500 件新嘢，所以好大嘅倉要慢慢入。', sizeAll: '你全部檔案', sizeNet: '上載速度（Mbit/s）', sizeParts: '{n} 份，每份最多 64 MiB', sizeSay: '一份副本大約要{t}。{why}', sizeWhyNet: '快慢睇你條線。', sizeWhyHub: '快慢睇 GitHub 每個鐘嘅上限。', sizeNote: '以大檔案一份副本計。好多細檔案會共用一份。', hour: ' {n} 個鐘', hour1: '一個鐘', min: ' {n} 分鐘', day: ' {n} 日',
  drvH: '電腦上面一個真硬碟', drvP: 'Windows 係一個磁碟代號，Linux 係一個資料夾。乜程式都開到入面嘅檔案。', drvOs: '電腦', drvFile: '開一個咁大嘅檔案', drvWinOk: '喺硬碟直接開。', drvWinSet: '調高一個 Windows 設定之後就開到。之前 Windows 每個檔案最多 50 MB。', drvWinNo: '大過硬碟嘅上限：Windows 最多 4 GB。喺程式度開，或者匯出。', drvLinux: '喺資料夾直接開，大細冇上限。', drvName: '片段.mp4',
  expH: '全部攞走都得', expP: '檔案或者成個資料夾，想點包都得，唔包都得。', expFmt: '格式', expFind: '搵格式', expSay: '你會攞到 {n}。', expLock: '開嗰陣會問你揀嘅密碼。', expOpen: '匯出嘅檔案冇鎖，有份檔案嘅人都睇到。',
  recH: '最壞打算嘅鎖匙', recP: '一開始你會攞到一條復原鎖匙。冇密碼嘅話，佢係唯一入到去嘅方法，冇人可以幫你整多條。', recGo: '睇個例子', recSay: '呢個係例子，乜都開唔到。',
  shrH: '傳一個檔案，唔係成個倉', shrP: '分享連結淨係開到一樣嘢。條鎖匙喺 # 後面，瀏覽器唔會將嗰部分傳去伺服器。', shrAs: '用邊個嘅眼睇', shrWho: ['你朋友', '儲存地方'], shrSay: ['開到呢個檔案，第二樣開唔到。', '淨係見到有人攞咗一嚿，唔知入面係乜。'],
  accH: '帳戶放邊，你話事', accP: '一個電郵地址加一個密碼，喺新機就攞返晒所有嘢。邊個保管嗰份鎖住嘅紀錄，由你揀。', acc: [
    { t: 'Material Storage', s: '免費，唔使設定', a: '保管你嘅電郵地址同一份鎖住嘅紀錄。', b: '永遠攞唔到密碼或者鎖匙。' },
    { t: '你自己部機', s: '用網頁版管帳戶', a: '紀錄你自己保管，自己用或者成家人用。', b: '部機要你自己打理。' },
    { t: '淨係呢部機', s: '完全冇帳戶', a: '除咗鎖住嘅檔案，乜都唔會離開部機。', b: '喺第二部機要用復原鎖匙。' }],
  freeH: '呢度講嘅免費', freeP: '你用自己喺呢啲地方嘅帳戶。佢哋喺自己定嘅上限入面唔收錢，而上限可以改。以下係 2026 年 12 月 30 日讀到嘅。', goodFor: '適合', limits: '上限', deleting: '刪除', source: '睇規則',
  places: [
    { g: '主要地方，大檔案都得', l: '每個鐘大約 500 件新嘢，每件細過 2 GiB。流量太大可能會減慢，甚至暫停帳戶。', d: '你可以刪走自己嘅嘢。' }, { g: '第二份副本', l: '登入咗 6 個鐘 200 次下載，冇登入 100 次。用得多可能會減慢或者收費。佢嘅規則冇講過唔係映像嘅檔案。', d: '你可以刪走自己嘅嘢。' },
    { g: '幾個加咗星嘅細檔案', l: '每次最多攞 500 MiB。手機可以讀，電腦可以寫。公開伺服器由 Radicle 項目自己行。', d: '永遠刪唔走。' }, { n: '你自己部機', g: '你鍾意點都得', l: '睇硬碟幾大，同埋部機要開住。', d: '你話刪就刪。' }],
  truthH: '交嘢俾佢之前要知', truths: [['公開就係公開', '任何人都可以下載你鎖住嘅嘢然後留低，就算你刪咗自己嗰份。佢哋係用隨機鎖匙鎖，唔係用你個密碼，所以冇人可以靠佢哋估你個密碼。'], ['冇人可以幫你入返去', '冇咗密碼又冇咗復原鎖匙，檔案就冇咗。冇得重設。'], ['有啲嘢始終見到', '儲存地方見到有幾多嚿、取整咗嘅大細，同埋幾時嚟。']],
  tourH: '逐個畫面睇', whatP: '個程式就係照住呢啲設計圖整。佢哋真係郁得：開清單、撳開關、跟連結。', openDesign: '打開呢張設計圖',
  features: [{ t: '我的檔案', d: '資料夾、搜尋、預覽、版本同回收桶。旁邊會話你知每個檔案放喺邊，其他人見到啲乜。' }, { t: '一張表格就開始', d: '電郵地址同密碼，或者叫程式幫你整一個。帳戶放邊，喺同一張表格揀。' }, { t: '復原鎖匙', d: '淨係顯示一次。撳一下存做檔案，或者印出嚟。' }, { t: '加免費儲存', d: 'GitHub 要用個碼批准一次。Docker Hub 要貼一個 token。Radicle 唔使帳戶。' }, { t: '儲存地方', d: '有幾多份副本、每個地方容許啲乜，同埋刪除做到同做唔到啲乜。' }, { t: '當硬碟用', d: '喺 Windows 係一個磁碟代號，喺 Linux 係一個資料夾。' }, { t: '匯出', d: '所有格式喺一個清單，可以搜尋。' }, { t: '分享連結', d: '有自己鎖匙嘅連結，你話幾時完就幾時完。' }, { t: '喺新機', d: '同一個電郵地址同密碼就攞返檔案、地方同設定。用另一部機嘅碼都得。' }, { t: '你自己嘅主機', d: '網頁版喺你部機嘅容器行，可以幫成家人管帳戶。' }, { t: '喺手機', d: 'Android 同 iPhone 都係同一批檔案，相會自己上鎖再送出去。' }, { t: '樸素外觀', d: '普通控制項，俾鍾意簡單嘅人。功能冇少。' }],
  getH: '下載', getP: '每個檔案都會嚟自 GitHub 上面嘅發佈，由 GitHub Actions 整。第一個版本出咗，呢個清單會自己填好。', getPnow: '每個檔案都嚟自 GitHub 上面嘅發佈，由 GitHub Actions 整。', version: '版本', newest: '最新', findVersion: '搵版本', noVersion: '未有版本',
  files: { setup: { t: 'Windows 安裝檔', d: '安裝程式同硬碟。' }, online: { t: 'Windows 細安裝檔', d: '一個細檔案，自己攞最新版本。' }, portable: { t: 'Windows 免安裝版', d: '一個檔案，唔使安裝。' }, deb: { t: 'Debian 同 Ubuntu', d: '.deb 套件。' }, appimage: { t: '任何 Linux', d: 'AppImage：設定做可執行再打開。' }, tar: { t: 'Linux 免安裝版', d: '解壓就用得。' }, apk: { t: 'Android', d: '.apk 檔案。' }, ios: { t: 'iPhone', d: '計劃中。喺 Apple 商店以外點安裝，仲未定。' }, web: { t: '網頁版', d: '喺你自己部機行嘅容器。' } },
  download: '下載', coming: '就嚟', notInVersion: '呢個版本冇', sums: '核對碼', releases: 'GitHub 上面所有發佈', offline: 'GitHub 冇回應，呢度可能少咗新版本。', tellH: '出咗話你知', tellP: '喺 GitHub 撳 Watch，揀 Custom，再剔 Releases。之後每個新版本都會有訊息。', tellGo: '喺 GitHub 打開', standH: '做到邊', standP: '直接由項目嘅路線圖嚟。有剔即係做好咗，亦都過咗測試。', standN: '{b} 項完成咗 {a} 項',
  desH: '每個畫面都有設計圖', desP: '全部 {n} 張設計圖都放喺呢版。打開一張，慢慢撳。入面嘅名、大細同數字都係例子。', desSearch: '搵設計圖', desGroup: '組別', allGroups: '所有組別', findGroup: '搵組別', desMore: '睇多啲', desCount: '{n} 張設計圖', desCount1: '1 張設計圖', desNone: '搵唔到。試下第二個字或者組別。',
  regex: '用規則式', badRegex: '呢條規則式未完成', matches: '{n} 個選擇', matches1: '1 個選擇', noMatch: '搵唔到', prev: '上一張', next: '下一張', wide: '闊', narrow: '窄', width: '設計圖闊度', design: '設計圖',
  takeOne: '下載：{n}', takeIt: '下載', takeHtml: '網頁（HTML）', takeSvg: '圖片（SVG）', takeAll: '全部設計圖，{size}', takeP: '每張都可以攞走，做自己行得嘅網頁或者圖片。用返成個項目嘅授權：', takeLic: 'MIT 加附加條款', takeWait: '砌緊 {n}', takeFail: '搞唔掂，等陣再試。',
  guideH: '教學', guideP: '好短，就喺呢版睇。講程式嗰啲，講嘅係計劃。教學暫時得英文。', guideBack: '所有教學', guideNext: '跟住睇', guideOn: 'Material Storage 教學', home: '首頁',
  askH: '問題', asks: [
    { q: '今日用得未？', a: '未得。上鎖、執拾同還原檔案嗰部分用得，亦都測試過，仲有第二個程式讀到佢嘅格式。程式本身整緊。「做到邊」嗰個清單永遠係最新。', now: '用得。喺「下載」揀你部電腦或者手機。「做到邊」會話你知邊啲真係試過。' }, { q: '真係免費？', a: '程式免費又開放。啲地方喺自己嘅上限入面送儲存空間，但係可以減慢、改規則或者閂帳戶。所以預設放兩份。' }, { q: 'GitHub 或者 Docker Hub 睇唔睇到我嘅檔案？', a: '睇唔到。佢哋收到嘅係隨機名、大細取整咗嘅一嚿嚿嘢。條鎖匙唔會冇鎖咁離開你部機。' }, { q: '唔記得密碼點算？', a: '用一開始攞到嘅復原鎖匙。兩樣都冇，就冇人開到，包括整呢個程式嘅人。' }, { q: '點解唔直接用 Git 或者 Git LFS？', a: 'Git 會永遠留住每個舊版本，大檔案會越嚟越慢。附喺發佈嘅檔案總大細冇上限，仲可以攞走。' }, { q: '私人檔案放喺公開版面安全嗎？', a: '離開之前已經用 256 位元隨機鎖匙鎖住。五十年後得唔得，冇人敢包，而人哋抄走咗嘅就留喺人哋度。絕對唔可以流出嘅嘢，淨係放喺自己部機。' }, { q: '你哋會攞到我啲乜？', a: '用標準帳戶嘅話，係你嘅電郵地址同一份鎖住嘅紀錄。用自己部機或者唔開帳戶，就乜都冇。' }],
  footP: '同 GitHub、Docker、Radicle 同 Google 都冇關係。', source2: '原始碼', licence: '授權條款', report: '報告問題', privacy: '呢版唔用 cookie。佢會問 GitHub 邊個版本最新，去到 Codex 重置計附近會問 codex-reset.com。十次有一次會喺 GitHub 攞張點心相。',
  theme: '顏色', system: '跟系統', light: '淺色', dark: '深色', language: '語言', findLang: '搵語言', plain: '樸素外觀', plainD: '普通控制項，冇圖，冇動畫，用少啲記憶體。', dim: '點心驚喜', dimD: '十次有一次，有碟點心同你打招呼。', dimNo: '熄唔到㗎。慢慢嘆點心。',
  started: '開始下載喇', startedD: '{file}，{size}', tour: '帶我睇一轉', palette: '乜都搵到', paletteD: 'Ctrl + Shift + F', cCopyText: '複製', cOpen: '喺新分頁打開', cCopyLink: '複製連結', cPart: '複製呢部分嘅連結', cFind: '搵設計圖', toDark: '深色', toLight: '淺色', top: '返去最頂',
  palHint: '搵版面、設計圖、教學同設定', palNone: '搵唔到。', palKinds: { part: '版面部分', design: '設計圖', guide: '教學', do: '動作' },
  now: '呢版做緊乜', nowRun: '而家', nowIdle: '冇嘢行緊。', nowLog: '發生過嘅嘢', nowNone: '暫時冇。', nowBad: '出咗咩錯', nowFine: '冇出錯。', nowHelp: '好似卡住咗？', nowHelpT: ['重新載入呢版，外觀同語言會留低。', '冇網絡？開過嘅設計圖同教學、同埋啲示範仲用得。', '都係唔得？報告俾我哋知，講埋呢個清單顯示乜。'], nowClear: '清空清單', nowApp: '喺程式入面，呢個分頁會用同一個方法顯示上載、副本同修復。',
  job: { rel: '問緊 GitHub 最新版本', meter: '讀緊 codex-reset.com', lock: '攞緊上鎖碼', take: '砌緊設計圖', dish: '攞緊一碟點心' }, jobOk: '搞掂', jobBad: '冇回應', took: '{n} 秒',
  tourSteps: [['seam', '由條線開始', '拉下佢。左邊係你嘅硬碟，另一邊係其他人見到嘅。'], ['try-lock', '鎖你自己嘅說話', '呢個係真嘅：行緊程式自己嘅碼，乜都唔會離開瀏覽器。'], ['free', '免費即係點', '倚賴佢之前，睇咗每個地方嘅上限先。'], ['what', '畫面', '每張設計圖都郁得，撳下。'], ['get', '下載', '第一個版本出咗就會喺度。'], ['options', '變做你嘅版面', '顏色、語言同樸素外觀都喺入面。']], tourAt: '第 {a} 步，共 {b} 步', tourNext: '下一步', tourBack: '上一步', tourSkip: '唔睇喇', tourDone: '搞掂',
  mTitle: 'Codex 重置計', mFive: '你嘅 5 小時', mWeek: '你嘅一星期', mType: '幾時再滿', mHint: '例如 3 個鐘 20 分鐘、聽日 9:00、星期五 14:30', mKeep: '留低', mClear: '清除', mStart: '我嘅 5 小時而家開始', mBad: '好似咁打：3 個鐘 20 分鐘，或者 星期五 14:30。', mLeft: '仲有 {t} 就滿', mOver: '應該滿返喇。', mNone: '打 Codex 顯示嘅時間。淨係留喺呢個瀏覽器。', mNews: '最新消息', mNewsNone: '仲未讀到消息。', mRead: '讀取 codex-reset.com', mReadD: '最多五分鐘一次，而且去到呢部分先讀。嗰個網站會見到你嘅網絡地址。', mSource: '出處', mAll: '全部', mFind: '搵消息',
};
const over = (a, b) => (Array.isArray(a) ? (typeof a[0] === 'object' && !Array.isArray(a[0]) ? a.map((x, i) => ({ ...x, ...b?.[i] })) : b ?? a) : a && typeof a === 'object' ? Object.fromEntries(Object.keys(a).map((k) => [k, b && k in b ? over(a[k], b[k]) : a[k]])) : b ?? a);
export const T = { en, yue: over(en, yue) };
export const same = Object.keys(en).filter((k) => !(k in yue)); // left in English on purpose: the names of formats
export const fill = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
export const GROUPS = { app: { en: 'The app', yue: '程式' }, phone: { en: 'On the phone', yue: '手機' }, page: { en: 'This page', yue: '呢個網頁' } };
export const ROAD_YUE = { Core: '核心', Accounts: '帳戶', 'Storage places': '儲存地方', Apps: '程式', 'Vault format, written down, with an example that a second program reads': '倉庫格式有文件，仲有第二個程式讀到嘅例子', 'Locking, folders, versions, bin, merging of changes from several devices': '上鎖、資料夾、版本、回收桶，合併幾部機嘅改動', 'Several storage places, copies made again when one is lost, tested with places in memory': '幾個儲存地方，冇咗一個會補返副本，用記憶體入面嘅地方測試', 'A host people run themselves: accounts, invitations, room for each person, locked files; tested over real connections on one computer': '自己行嘅主機：帳戶、邀請、每人嘅空間、鎖咗嘅檔案；喺一部電腦上用真連線試過', 'Firebase, with its rules, tested on Firebase\'s own emulator': 'Firebase 連規則，喺佢自己嘅模擬器試過', 'Recovery key, at both kinds of host': '復原鎖匙，兩種主機都得', 'Adding a device by QR code': '用 QR 碼加裝置', 'GitHub, against a stand-in: sign-in with a code, parts in releases, broken uploads, pauses': 'GitHub，用替身試：用碼登入、release 入面嘅部分、斷咗嘅上載、暫停', 'Docker Hub, against the registry program it is made from': 'Docker Hub，用佢自己用嘅 registry 程式試', 'Firebase, for real': '真嘅 Firebase', 'Radicle, between two nodes on one computer': 'Radicle，一部電腦上兩個節點', 'Each of them for real': '每個都真係試過', 'The part behind the screens: files in and out, work that can be paused, places, shared links': '畫面背後嗰部分：檔案出入、可以暫停嘅工作、儲存地方、分享連結', 'Export as it is, Zip, 7z, Tar with gzip, xz, bzip2, Zstandard, Brotli or LZ4, and Gzip': '匯出：原樣、Zip、7z、Tar 配 gzip、xz、bzip2、Zstandard、Brotli 或者 LZ4，同 Gzip', 'Windows and Linux: explorer and drive': 'Windows 同 Linux：檔案總管同硬碟', 'Web version as a container': '網頁版容器', 'Android and iPhone, with sharing': 'Android 同 iPhone，連分享', 'Releases built by GitHub Actions': '由 GitHub Actions 整嘅發佈' };
