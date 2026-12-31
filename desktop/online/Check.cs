// The online installer with no window, for desktop/test/online.test.mjs. It is never released.
// One line for each thing that happens; the last one says how it ended.
using System;
using System.IO;
using System.Threading;

namespace MaterialStorage.Online {
  static class Check {
    static int Main(string[] a) {
      var stop = new CancellationTokenSource(); var f = new Fetcher(a[1], a[0]); var p = new Place(a[2]); long until = a.Length > 3 ? long.Parse(a[3]) : long.MaxValue;
      try {
        var r = f.Newest(stop.Token); Console.WriteLine("newest " + r.Version + " " + r.Size);
        var here = p.Installed(); if (here != null) Console.WriteLine("here " + here);
        if (here != null && here > r.Version) { Console.WriteLine("end newer"); return 0; }
        f.Room(r, a[2]);
        var part = f.Download(r, (done, all, speed) => { Console.WriteLine("got " + done); if (done >= until) stop.Cancel(); }, stop.Token);
        var package = f.Verify(r, part, stop.Token); Console.WriteLine("checked"); p.Install(package, r.Version); f.Clean(); Console.WriteLine("end installed " + p.Installed()); return 0;
      } catch (OperationCanceledException) { f.Clean(); Console.WriteLine("end cancelled"); return 2; }
      catch (Trouble e) { Console.WriteLine("end " + e.Kind + " " + e.Message); return 1; }
    }
  }
}
