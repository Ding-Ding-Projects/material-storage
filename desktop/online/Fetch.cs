// The online installer, without its window: finds the newest release, fetches the very package the offline
// installer carries, checks it against what the release says, and hands it to the Squirrel program inside it.
// Written for the C# compiler that comes with every Windows, so it stays at C# 5.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace MaterialStorage.Online {
  /// <summary>Something a person can be told about. Kind says which words to use.</summary>
  public class Trouble : Exception {
    public readonly string Kind;
    public Trouble(string kind, string detail, Exception inner = null) : base(detail, inner) { Kind = kind; }
  }

  public class Release { public string Tag, Package, Sha1, Sha256; public Version Version; public long Size; public byte[] List; }

  /// <summary>Bytes done, bytes in all, bytes a second.</summary>
  public delegate void Progress(long done, long total, double speed);

  public class Fetcher {
    public const string Home = "https://github.com/Ding-Ding-Projects/material-storage";
    readonly string home, work;
    public Fetcher(string work, string home = Home) { this.work = work; this.home = home.TrimEnd('/'); ServicePointManager.SecurityProtocol = Secure(); ServicePointManager.DefaultConnectionLimit = 4; }
    static SecurityProtocolType Secure() { try { return (SecurityProtocolType)(3072 | 12288); } catch { return (SecurityProtocolType)3072; } }
    public string Offline { get { return home + "/releases/latest"; } }

    /// <summary>Only the app's own release page and the place GitHub keeps its files, and only over HTTPS.</summary>
    bool Allowed(Uri u) {
#if TEST
      if (home.StartsWith("http://127.0.0.1:") && u.Host == "127.0.0.1") return true;
#endif
      return u.Scheme == "https" && u.IsDefaultPort && (u.Host == "github.com" && u.AbsoluteUri.StartsWith(home + "/", StringComparison.Ordinal) || u.Host.EndsWith(".githubusercontent.com", StringComparison.Ordinal));
    }

    HttpWebResponse Ask(string address, long from, CancellationToken stop, bool follow = true) {
      var u = new Uri(address);
      for (int hop = 0; hop < 6; hop++) {
        if (!Allowed(u)) throw new Trouble("blocked", "The download was sent to another address: " + u.Host);
        var q = (HttpWebRequest)WebRequest.Create(u);
        q.AllowAutoRedirect = false; q.UserAgent = "material-storage-online-installer"; q.Timeout = 30000; q.ReadWriteTimeout = 30000; q.KeepAlive = false;
        if (q.Proxy != null) q.Proxy.Credentials = CredentialCache.DefaultCredentials;
        if (from > 0) q.AddRange(from);
        HttpWebResponse r;
        using (stop.Register(q.Abort)) {
          try { r = (HttpWebResponse)q.GetResponse(); }
          catch (WebException e) { stop.ThrowIfCancellationRequested(); throw Meaning(e); }
        }
        int code = (int)r.StatusCode;
        if (code >= 300 && code < 400 && r.Headers["Location"] != null) {
          if (!follow) return r;
          var next = new Uri(u, r.Headers["Location"]); r.Close(); u = next; continue;
        }
        return r;
      }
      throw new Trouble("blocked", "The download was sent on too many times.");
    }

    static Trouble Meaning(WebException e) {
      var r = e.Response as HttpWebResponse;
      if (r != null) {
        int code = (int)r.StatusCode; r.Close();
        if (code == 404 || code == 410) return new Trouble("missing", "The address answered " + code + ".", e);
        if (code == 416) return new Trouble("again", "The address answered 416.", e);
        if (code == 429 || code >= 500) return new Trouble("busy", "The address answered " + code + ".", e);
        return new Trouble("blocked", "The address answered " + code + ".", e);
      }
      if (e.Status == WebExceptionStatus.TrustFailure || e.Status == WebExceptionStatus.SecureChannelFailure) return new Trouble("blocked", "The secure connection was not accepted: " + e.Status, e);
      return new Trouble("offline", "No connection: " + e.Status, e);
    }

    byte[] Small(string address, CancellationToken stop) {
      using (var r = Ask(address, 0, stop)) using (var s = r.GetResponseStream()) using (var m = new MemoryStream()) {
        var b = new byte[8192]; int n;
        try { while ((n = s.Read(b, 0, b.Length)) > 0) { m.Write(b, 0, n); if (m.Length > 1000000) throw new Trouble("mismatch", "A list of the release is far too long."); } }
        catch (IOException e) { throw new Trouble("offline", "The connection ended early.", e); } catch (WebException e) { throw new Trouble("offline", "The connection ended early.", e); }
        return m.ToArray();
      }
    }

    public Release Newest(CancellationToken stop) {
      string tag;
      using (var r = Ask(home + "/releases/latest", 0, stop, false)) {
        var m = Regex.Match(r.Headers["Location"] ?? "", @"/releases/tag/(desktop-v(\d+\.\d+\.\d+)-[A-Za-z0-9.-]+)$");
        if (!m.Success) throw new Trouble("missing", "There is no release of the app to install.");
        tag = m.Groups[1].Value;
      }
      var at = home + "/releases/download/" + tag + "/";
      var list = Small(at + "RELEASES", stop); var sums = Sums(Encoding.UTF8.GetString(Small(at + "SHA256SUMS.txt", stop)));
      string want;
      if (!sums.TryGetValue("RELEASES", out want) || want != Hex(SHA256.Create().ComputeHash(list))) throw new Trouble("mismatch", "The list of the release is not the published one.");
      var version = Regex.Match(tag, @"^desktop-v(\d+\.\d+\.\d+)-").Groups[1].Value;
      foreach (Match m in Regex.Matches(Encoding.UTF8.GetString(list).TrimStart('\uFEFF'), @"^([0-9A-Fa-f]{40}) ([A-Za-z0-9._-]+-full\.nupkg) (\d+)\s*$", RegexOptions.Multiline)) {
        var name = m.Groups[2].Value;
        if (!name.EndsWith("-" + version + "-full.nupkg", StringComparison.Ordinal)) continue;
        if (!sums.TryGetValue(name, out want)) throw new Trouble("mismatch", "The release does not say what its package must be.");
        return new Release { Tag = tag, Version = new Version(version), Package = name, Sha1 = m.Groups[1].Value.ToLowerInvariant(), Sha256 = want, Size = long.Parse(m.Groups[3].Value), List = list };
      }
      throw new Trouble("missing", "The release has no package for Windows.");
    }

    static Dictionary<string, string> Sums(string text) {
      var d = new Dictionary<string, string>();
      foreach (Match m in Regex.Matches(text.TrimStart('\uFEFF'), @"^([0-9a-f]{64}) [ *](\S+)\s*$", RegexOptions.Multiline)) d[m.Groups[2].Value] = m.Groups[1].Value;
      return d;
    }
    static string Hex(byte[] b) { return BitConverter.ToString(b).Replace("-", "").ToLowerInvariant(); }

    string Part(Release r) { return Path.Combine(work, r.Package + ".part"); }
    static long Length(string file) { return File.Exists(file) ? new FileInfo(file).Length : 0; }

    /// <summary>Room for the package, the copy Squirrel keeps, and the app unpacked from it.</summary>
    public void Room(Release r, string target) {
      long free = new DriveInfo(Path.GetPathRoot(Path.GetFullPath(target))).AvailableFreeSpace;
#if TEST
      var pretend = Environment.GetEnvironmentVariable("ONLINE_FREE"); if (pretend != null) free = long.Parse(pretend);
#endif
      long need = r.Size * 5 - Length(Part(r));
      if (free < need) throw new Trouble("space", (need - free).ToString());
    }

    /// <summary>Fetches the package. What is already here from an earlier try is kept and gone on from.</summary>
    public string Download(Release r, Progress tell, CancellationToken stop) {
      Directory.CreateDirectory(work); var part = Part(r);
      foreach (var old in Directory.GetFiles(work).Where(f => f != part)) File.Delete(old); // from an earlier version
      if (Length(part) > r.Size) File.Delete(part);
      for (int turn = 0; Length(part) < r.Size; turn++) {
        long before = Length(part);
        try { Piece(r, part, tell, stop); if (Length(part) < r.Size) throw new Trouble("offline", "The connection ended early."); }
        catch (Trouble e) {
          if (e.Kind == "again") { File.Delete(part); if (turn < 5) continue; }
          if (Length(part) > before) turn = 0;
          if (e.Kind != "offline" && e.Kind != "busy" || turn >= Tries) throw;
          if (stop.WaitHandle.WaitOne(Pause << Math.Min(turn, 4))) stop.ThrowIfCancellationRequested();
        }
      }
      return part;
    }
#if TEST
    const int Tries = 2, Pause = 50;
#else
    const int Tries = 5, Pause = 1000;
#endif

    void Piece(Release r, string part, Progress tell, CancellationToken stop) {
      long from = Length(part);
      using (var a = Ask(home + "/releases/download/" + r.Tag + "/" + r.Package, from, stop)) {
        if (from > 0 && (a.StatusCode != HttpStatusCode.PartialContent || !(a.Headers["Content-Range"] ?? "").StartsWith("bytes " + from + "-", StringComparison.Ordinal))) { if (a.StatusCode == HttpStatusCode.PartialContent) throw new Trouble("again", "Another piece arrived."); from = 0; }
        if (a.ContentLength >= 0 && a.ContentLength + from != r.Size) { a.Close(); File.Delete(part); throw new Trouble("mismatch", "The package has another size than the release says."); }
        var clock = Stopwatch.StartNew(); long done = from, seen = from; double speed = 0; var last = TimeSpan.Zero;
        using (stop.Register(a.Close)) using (var s = a.GetResponseStream()) using (var f = new FileStream(part, from > 0 ? FileMode.Append : FileMode.Create, FileAccess.Write, FileShare.Read)) {
          var b = new byte[131072];
          tell(done, r.Size, 0);
          while (true) {
            int n;
            try { n = s.Read(b, 0, b.Length); }
            catch (Exception e) { stop.ThrowIfCancellationRequested(); if (e is IOException || e is WebException || e is ObjectDisposedException) throw new Trouble("offline", "The connection ended early.", e); throw; }
            stop.ThrowIfCancellationRequested();
            if (n == 0) break;
            if (done + n > r.Size) { f.Close(); File.Delete(part); throw new Trouble("mismatch", "The package is longer than the release says."); }
            try { f.Write(b, 0, n); } catch (IOException e) { throw Disk(e); }
            done += n;
            var t = clock.Elapsed;
            if ((t - last).TotalMilliseconds > 250) { double now = (done - seen) / (t - last).TotalSeconds; speed = speed == 0 ? now : speed * .7 + now * .3; seen = done; last = t; tell(done, r.Size, speed); }
          }
          try { f.Flush(true); } catch (IOException e) { throw Disk(e); }
          tell(done, r.Size, speed);
        }
      }
    }
    static Trouble Disk(IOException e) { int code = e.HResult & 0xFFFF; return code == 112 || code == 39 ? new Trouble("space", "0", e) : new Trouble("disk", e.Message, e); }

    /// <summary>Nothing is installed unless size and both fingerprints are the published ones. Anything else is thrown away.</summary>
    public string Verify(Release r, string part, CancellationToken stop) {
      bool good;
      using (var f = File.OpenRead(part)) using (var a = SHA256.Create()) using (var b = SHA1.Create()) {
        var d = new byte[1048576]; int n;
        while ((n = f.Read(d, 0, d.Length)) > 0) { stop.ThrowIfCancellationRequested(); a.TransformBlock(d, 0, n, d, 0); b.TransformBlock(d, 0, n, d, 0); }
        a.TransformFinalBlock(d, 0, 0); b.TransformFinalBlock(d, 0, 0);
        good = f.Length == r.Size && Hex(a.Hash) == r.Sha256 && Hex(b.Hash) == r.Sha1;
      }
      if (!good) { File.Delete(part); throw new Trouble("mismatch", "The package is not the published one."); }
      var package = Path.Combine(work, r.Package); if (File.Exists(package)) File.Delete(package);
      File.Move(part, package); File.WriteAllBytes(Path.Combine(work, "RELEASES"), r.List);
      return package;
    }

    public void Clean() { try { if (Directory.Exists(work)) Directory.Delete(work, true); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
  }

  /// <summary>The app on this computer, as Squirrel keeps it.</summary>
  public class Place {
    public const string Program = "Material Storage.exe";
    readonly string root;
    public Place(string root) { this.root = root; }
    public static string Usual { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MaterialStorage"); } }
    string Updater { get { return Path.Combine(root, "Update.exe"); } }

    public Version Installed() {
      if (!Directory.Exists(root) || !File.Exists(Updater)) return null;
      return Directory.GetDirectories(root, "app-*").Where(d => File.Exists(Path.Combine(d, Program))).Select(d => { Version v; return Version.TryParse(Path.GetFileName(d).Substring(4), out v) ? v : null; }).Where(v => v != null).OrderByDescending(v => v).FirstOrDefault();
    }

    /// <summary>
    /// A first installation is done just as the offline installer does it. Over an older version the updater that is
    /// already there does the work, so that version stays whole until the new one is.
    /// </summary>
    public void Install(string package, Version version) {
      var from = Path.GetDirectoryName(package); var was = Installed(); int code;
      // Squirrel puts the app beside the folder its own program runs from, so that folder has to be a neighbour of the app's.
      if (Path.GetDirectoryName(Path.GetFullPath(from)) != Path.GetDirectoryName(Path.GetFullPath(root))) throw new Trouble("install", "The download is in the wrong place.");
      if (was != null && was < version) code = Run(Updater, "--update \"" + from + "\"");
      else {
        var own = Path.Combine(from, "Update.exe");
        using (var z = ZipFile.OpenRead(package)) {
          var e = z.Entries.FirstOrDefault(x => x.FullName.StartsWith("lib/", StringComparison.OrdinalIgnoreCase) && x.Name.Equals("squirrel.exe", StringComparison.OrdinalIgnoreCase));
          if (e == null) throw new Trouble("install", "The package holds no installer.");
          using (var i = e.Open()) using (var o = File.Create(own)) i.CopyTo(o);
        }
        code = Run(own, "--install \"" + from + "\"");
      }
      if (code != 0 || Installed() == null || Installed() < version) throw new Trouble("install", "The installer ended with " + code + ".");
      if (was != null && was < version) Start();
    }
    public void Start() { Go(Updater, "--processStart \"" + Program + "\"").Dispose(); }

    static Process Go(string file, string words) {
      var i = new ProcessStartInfo(file, words) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(file) };
#if TEST
      var with = Environment.GetEnvironmentVariable("ONLINE_RUN_WITH"); if (!string.IsNullOrEmpty(with)) { i.FileName = with; i.Arguments = "\"" + file + "\" " + words; }
#endif
      try { return Process.Start(i); } catch (System.ComponentModel.Win32Exception e) { throw new Trouble("install", e.Message, e); }
    }
    static int Run(string file, string words) { using (var p = Go(file, words)) { p.WaitForExit(); return p.ExitCode; } }
  }
}
