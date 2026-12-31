// The small online installer of the drive: node drive/online/make.mjs <out folder> [version]. The window and the
// download are those of the main app (desktop/online/); what differs for the drive is put in here, and a part that is
// not there any more stops the build. Windows' own C# compiler does the rest, see drive-release.yml.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const [out = 'drive/build/online', version = '0.0.0'] = process.argv.slice(2), from = new URL('../../desktop/online/', import.meta.url);
const read = (f) => readFileSync(new URL(f, from), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
const swap = (code, ...pairs) => { for (let i = 0; i < pairs.length; i += 2) { const next = code.replace(pairs[i], () => pairs[i + 1]); if (next === code) throw new Error(`desktop/online changed: ${pairs[i]} is not there any more`); code = next; } return code; };
const between = (code, a, b, to) => { const i = code.indexOf(a), j = b ? code.indexOf(b, i) : code.length; if (i < 0 || j < 0) throw new Error(`desktop/online changed: ${a} is not there any more`); return code.slice(0, i) + to + code.slice(j); };

let fetcher = read('Fetch.cs');
fetcher = between(fetcher, '    public Release Newest(', '    static Dictionary<string, string> Sums(', `    /// <summary>Every app of ours publishes in one list, so the newest one of the drive is looked for in it.</summary>
    public Release Newest(CancellationToken stop) {
      Release best = null;
      for (int page = 1; page <= 5 && best == null; page++) {
        var j = new System.Web.Script.Serialization.JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        var all = j.DeserializeObject(Encoding.UTF8.GetString(Small(List + "?per_page=100&page=" + page, stop))) as object[]; if (all == null || all.Length == 0) break;
        foreach (Dictionary<string, object> r in all) {
          var m = Regex.Match(r["tag_name"] as string ?? "", @"^drive-v(\\d+\\.\\d+\\.\\d+)-[A-Za-z0-9.-]+$"); if (!m.Success || true.Equals(r["draft"]) || true.Equals(r["prerelease"])) continue;
          var v = new Version(m.Groups[1].Value); if (best != null && best.Version >= v) continue;
          foreach (Dictionary<string, object> a in (object[])r["assets"]) if ((string)a["name"] == "Material-Storage-Drive-" + v + "-Setup.exe") best = new Release { Tag = m.Value, Version = v, Package = (string)a["name"], Size = Convert.ToInt64(a["size"]) };
        }
      }
      if (best == null) throw new Trouble("missing", "There is no release of the drive to install.");
      string want; if (!Sums(Encoding.UTF8.GetString(Small(home + "/releases/download/" + best.Tag + "/SHA256SUMS.txt", stop))).TryGetValue(best.Package, out want)) throw new Trouble("mismatch", "The release does not say what its installer must be.");
      best.Sha256 = want; return best;
    }
    const string List = "https://api.github.com/repos/Ding-Ding-Projects/material-storage/releases";

`);
fetcher = between(fetcher, '  /// <summary>The app on this computer', '', `  /// <summary>The drive on this computer. Its own Setup puts it there, and asks what a person may want to choose.</summary>
  public class Place {
    readonly string root;
    public Place(string root) { this.root = root; }
    public static string Usual { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Material Storage Drive"); } }
    const string Key = @"HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Material Storage Drive";
    static string Value(string name) { return Microsoft.Win32.Registry.GetValue(Key, name, null) as string ?? ""; }
    public Version Installed() { Version v; return File.Exists(Value("DisplayIcon")) && Version.TryParse(Value("DisplayVersion"), out v) ? v : null; }
    public void Install(string package, Version version) {
      var words = "";
#if TEST
      words = "/S";
#endif
      using (var p = Go(package, words)) { p.WaitForExit(); }
    }
    public void Start() { Go(Value("DisplayIcon"), "").Dispose(); }
    static Process Go(string file, string words) { try { return Process.Start(new ProcessStartInfo(file, words) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(file) }); } catch (System.ComponentModel.Win32Exception e) { throw new Trouble("install", e.Message, e); } }
  }
}
`);
fetcher = swap(fetcher, '(u.Host == "github.com"', '(u.GetLeftPart(UriPartial.Path) == List || u.Host == "github.com"', 'm.Length > 1000000', 'm.Length > 20000000', '"/releases/latest"', '"/releases?q=drive-v&expanded=true"', 'r.Size * 5', 'r.Size * 3', ' && Hex(b.Hash) == r.Sha1', '', / File\.WriteAllBytes\(Path\.Combine\(work, "RELEASES"\), r\.List\);/, '', '/// <summary>Room for the package, the copy Squirrel keeps, and the app unpacked from it.</summary>', '/// <summary>Room for the installer and the drive it puts in place.</summary>');
const window = swap(read('Window.cs'), /Material Storage online installer/g, 'Material Storage Drive online installer', 'Material Storage 網上安裝', 'Material Storage Drive 網上安裝', 'AssemblyProduct("Material Storage")', 'AssemblyProduct("Material Storage Drive")', 'sub.Text = "Material Storage";', 'sub.Text = "Material Storage Drive";', 'sub.Text = "Material Storage " + r.Version', 'sub.Text = "Material Storage Drive " + r.Version', '"MaterialStorage.OnlineInstaller"', '"MaterialStorage.Drive.OnlineInstaller"',
  '"Getting the app", "下載緊 App"', '"Getting the newest drive", "下載緊最新嘅磁碟"',
  // Setup has a window of its own, with the choices in it. This one steps aside and is gone when Setup is.
  'await Task.Run(() => { place.Install(package, r.Version); fetcher.Clean(); });', 'Hide(); await Task.Run(() => { place.Install(package, r.Version); fetcher.Clean(); }); installing = false; Code = place.Installed() == null ? 2 : 0; Close(); if (Code != 9) return;', 'void Fail(Trouble e) {', 'void Fail(Trouble e) { if (!IsVisible) base.Show();');
mkdirSync(out, { recursive: true });
const put = (f, s) => writeFileSync(`${out}/${f}`, `\uFEFF${s}`); put('Fetch.cs', fetcher); put('Window.cs', window); put('Check.cs', read('Check.cs')); put('app.manifest', read('app.manifest').replace('MaterialStorage.OnlineInstaller', 'MaterialStorage.Drive.OnlineInstaller'));
put('Version.cs', `[assembly: System.Reflection.AssemblyVersion("${version}.0")]\n[assembly: System.Reflection.AssemblyFileVersion("${version}.0")]\n`);
