// The one small window of the online installer. Opening the file is the whole job: it looks up the newest
// version, fetches it, checks it, installs it for this person and starts the app. It asks nothing.
// Drawn to the board "Online installer" in design/: Google's Material 3, solid tones, light or dark as Windows is.
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using Microsoft.Win32;

[assembly: AssemblyTitle("Material Storage online installer")]
[assembly: AssemblyProduct("Material Storage")]
[assembly: AssemblyCompany("Ding-Ding-Projects")]

namespace MaterialStorage.Online {
  static class Look {
    public static readonly bool Dark = Night();
    static bool Night() { try { return Convert.ToInt32(Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1)) == 0; } catch { return false; } }
    static Brush B(string light, string dark) { var b = new SolidColorBrush((Color)ColorConverter.ConvertFromString(Dark ? dark : light)); b.Freeze(); return b; }
    public static readonly Brush Page = B("#F4F3FA", "#1E1F25"), Ink = B("#1A1B21", "#E3E2E9"), Soft = B("#44464F", "#C5C6D0"), Main = B("#2559BC", "#B0C6FF"), OnMain = B("#FFFFFF", "#002D6E"),
      Tone = B("#D9E2FF", "#2C4678"), OnTone = B("#001945", "#D9E2FF"), Track = B("#DAD9E0", "#44464F"), Row = B("#E9E7EF", "#292A2F"), Bad = B("#FFDAD6", "#93000A"), OnBad = B("#410002", "#FFDAD6");
    public static readonly FontFamily Font = new FontFamily("Google Sans, Segoe UI Variable Text, Segoe UI, Microsoft JhengHei UI");
    public static readonly bool Moves = SystemParameters.ClientAreaAnimation && !SystemParameters.HighContrast;
  }

  static class Say {
    static readonly bool Yue = CultureInfo.CurrentUICulture.Name.StartsWith("zh", StringComparison.OrdinalIgnoreCase) && !CultureInfo.CurrentUICulture.Name.StartsWith("zh-CN", StringComparison.OrdinalIgnoreCase) && !CultureInfo.CurrentUICulture.Name.StartsWith("zh-Hans", StringComparison.OrdinalIgnoreCase);
    public static string T(string en, string yue) { return Yue ? yue : en; }
    public static string Size(double b) { return b >= 1e9 ? (b / 1e9).ToString("0.0") + " GB" : Math.Round(b / 1e6).ToString("0") + " MB"; }
    public static string Time(double s) { if (s < 1) s = 1; var n = Math.Ceiling(s); if (n < 90) return T(n == 1 ? "1 second left" : n + " seconds left", "仲有 " + n + " 秒"); n = Math.Ceiling(s / 60); return T(n + " minutes left", "仲有 " + n + " 分鐘"); }
  }

  /// <summary>A line that is a wave while work is under way, as everywhere else in the app.</summary>
  class Wave : FrameworkElement {
    double done, shift; bool live; readonly Stopwatch clock = Stopwatch.StartNew();
    public Wave() { Height = 14; Focusable = false; Loaded += (s, e) => CompositionTarget.Rendering += Tick; Unloaded += (s, e) => CompositionTarget.Rendering -= Tick; }
    void Tick(object s, EventArgs e) { if (!live || !Look.Moves) return; shift = clock.Elapsed.TotalSeconds * 26; InvalidateVisual(); }
    public void Set(double part, bool moving) { done = Math.Max(0, Math.Min(1, part)); live = moving; AutomationProperties.SetName(this, Say.T("Progress", "進度") + " " + Math.Round(done * 100) + "%"); InvalidateVisual(); }
    protected override void OnRender(DrawingContext d) {
      double w = ActualWidth, y = ActualHeight / 2, x = w * done;
      var ink = new Pen(Look.Main, 4) { StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round, LineJoin = PenLineJoin.Round }; var rest = new Pen(Look.Track, 4) { StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round };
      if (x + 8 < w - 2) d.DrawLine(rest, new Point(Math.Max(2, x + 8), y), new Point(w - 2, y));
      if (x < 4) return;
      if (!live || !Look.Moves) { d.DrawLine(ink, new Point(2, y), new Point(Math.Max(2, x - 2), y)); return; }
      var g = new StreamGeometry();
      using (var c = g.Open()) { c.BeginFigure(new Point(2, y + 3 * Math.Sin((2 - shift) / 5)), false, false); for (double i = 4; i <= x - 2; i += 2) c.LineTo(new Point(i, y + 3 * Math.Sin((i - shift) / 5)), true, true); }
      g.Freeze(); d.DrawGeometry(null, ink, g);
    }
  }

  class Panel : Window {
    readonly TextBlock sub = Text(13, Look.Soft), title = Text(24, Look.Ink), body = Text(14, Look.Soft), more = Text(13, Look.Soft); readonly Wave line = new Wave(); readonly StackPanel buttons = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Bottom }; readonly StackPanel extra = new StackPanel { Margin = new Thickness(0, 14, 0, 0) };
    readonly string work = Place.Usual + "-online"; readonly Place place = new Place(Place.Usual); readonly Fetcher fetcher; CancellationTokenSource stop; Task under; bool installing; public int Code = 2;

    static TextBlock Text(double size, Brush ink) { return new TextBlock { FontSize = size, Foreground = ink, TextWrapping = TextWrapping.Wrap, FontFamily = Look.Font }; }
    const string Shape = "<ControlTemplate xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml' TargetType='Button'><Border x:Name='b' CornerRadius='20' Background='{TemplateBinding Background}' BorderThickness='2' BorderBrush='Transparent' Padding='{TemplateBinding Padding}'><ContentPresenter HorizontalAlignment='Center' VerticalAlignment='Center'/></Border><ControlTemplate.Triggers><Trigger Property='IsMouseOver' Value='True'><Setter TargetName='b' Property='Opacity' Value='.88'/></Trigger><Trigger Property='IsPressed' Value='True'><Setter TargetName='b' Property='CornerRadius' Value='12'/></Trigger><Trigger Property='IsKeyboardFocused' Value='True'><Setter TargetName='b' Property='BorderBrush' Value='{Binding Foreground, RelativeSource={RelativeSource TemplatedParent}}'/></Trigger></ControlTemplate.Triggers></ControlTemplate>";
    static Button Press(string words, Action act, Brush back, Brush ink) {
      var b = new Button { Content = words, Background = back, Foreground = ink, FontFamily = Look.Font, FontSize = 14, FontWeight = FontWeights.Medium, MinHeight = 44, Padding = new Thickness(20, 0, 20, 1), Margin = new Thickness(8, 0, 0, 0), Cursor = Cursors.Hand, FocusVisualStyle = null, Template = (ControlTemplate)XamlReader.Parse(Shape) };
      b.Click += (s, e) => act(); return b;
    }

    public Panel() {
      fetcher = new Fetcher(work);
      Title = Say.T("Material Storage online installer", "Material Storage 網上安裝"); Width = 460; Height = 420; WindowStyle = WindowStyle.None; AllowsTransparency = true; Background = Brushes.Transparent; ResizeMode = ResizeMode.CanMinimize; WindowStartupLocation = WindowStartupLocation.CenterScreen; FontFamily = Look.Font; UseLayoutRounding = true;
      var picture = new BitmapImage(); picture.BeginInit(); picture.StreamSource = Assembly.GetExecutingAssembly().GetManifestResourceStream("logo.png"); picture.DecodePixelWidth = 132; picture.EndInit(); Icon = picture;
      var logo = new Image { Source = picture, Width = 44, Height = 44 }; AutomationProperties.SetName(logo, "Material Storage");
      var close = Press("\u2715", End, Brushes.Transparent, Look.Soft); close.Width = 44; close.Padding = new Thickness(0); close.ToolTip = Say.T("Close", "閂"); AutomationProperties.SetName(close, Say.T("Close", "閂"));
      sub.Text = "Material Storage"; sub.VerticalAlignment = VerticalAlignment.Center; sub.Margin = new Thickness(12, 0, 0, 0);
      var top = new DockPanel(); DockPanel.SetDock(logo, Dock.Left); DockPanel.SetDock(close, Dock.Right); top.Children.Add(logo); top.Children.Add(close); top.Children.Add(sub);
      title.Margin = new Thickness(0, 18, 0, 6); body.LineHeight = 21; line.Margin = new Thickness(0, 18, 0, 6); 
      var stack = new StackPanel(); foreach (var x in new UIElement[] { top, title, body, line, more, extra }) stack.Children.Add(x);
      var grid = new Grid(); grid.Children.Add(stack); grid.Children.Add(buttons);
      var card = new Border { CornerRadius = new CornerRadius(28), Background = Look.Page, Padding = new Thickness(28), Margin = new Thickness(20), Child = grid };
      // The shadow is a sheet of its own behind the card, so the words on the card stay sharp.
      var shade = new Border { CornerRadius = new CornerRadius(28), Background = Look.Page, Margin = new Thickness(20), Effect = new DropShadowEffect { BlurRadius = 20, ShadowDepth = 3, Opacity = .28, Direction = 270 } };
      var whole = new Grid(); whole.Children.Add(shade); whole.Children.Add(card); Content = whole; card.MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) DragMove(); };
      KeyDown += (s, e) => { if (e.Key == Key.Escape) End(); }; Loaded += (s, e) => Begin();
      Closing += (s, e) => { if (installing) e.Cancel = true; else if (stop != null) stop.Cancel(); };
    }
    void End() { if (!installing) Close(); }

    void Show(string head, string words, double part = -1, bool live = false, string small = "") {
      title.Text = head; body.Text = words; more.Text = small; line.Visibility = part < 0 ? Visibility.Collapsed : Visibility.Visible; more.Visibility = small == "" ? Visibility.Collapsed : Visibility.Visible; if (part >= 0) line.Set(part, live); buttons.Children.Clear(); extra.Children.Clear();
    }
    void Buttons(params Button[] all) { foreach (var b in all) buttons.Children.Add(b); if (all.Length > 0) all[all.Length - 1].Focus(); }
    Button Quiet(string words, Action act) { return Press(words, act, Brushes.Transparent, Look.Main); }
    Button Strong(string words, Action act) { return Press(words, act, Look.Main, Look.OnMain); }
    void Facts(params string[] pairs) {
      for (int i = 0; i < pairs.Length; i += 2) {
        var s = new StackPanel(); var a = Text(13, Look.Ink); a.Text = pairs[i]; a.FontWeight = FontWeights.SemiBold; var b = Text(12, Look.Soft); b.Text = pairs[i + 1]; s.Children.Add(a); s.Children.Add(b);
        extra.Children.Add(new Border { Background = Look.Row, CornerRadius = new CornerRadius(i == 0 ? 14 : 4, i == 0 ? 14 : 4, i + 2 >= pairs.Length ? 14 : 4, i + 2 >= pairs.Length ? 14 : 4), Padding = new Thickness(14, 8, 14, 9), Margin = new Thickness(0, 0, 0, 2), Child = s });
      }
    }
    void Do(Action a) { Dispatcher.Invoke(a); }
    Task<T> Under<T>(Func<T> work) { var t = Task.Run(work); under = t; return t; }
    /// <summary>After the window was closed: lets what was under way end, and leaves nothing behind when it was cancelled.</summary>
    public void Tidy() { if (Code != 2) return; try { if (under != null) under.Wait(8000); } catch (AggregateException) { } fetcher.Clean(); }

    async void Begin(bool again = false) {
      stop = new CancellationTokenSource(); var t = stop.Token; Code = 2;
      Show(Say.T("Looking for the newest version", "搵緊最新版本"), Say.T("It is installed for you alone and needs no administrator.", "淨係幫你一個人裝，唔使管理員。"), 0, true); Buttons(Press(Say.T("Cancel", "取消"), End, Look.Tone, Look.OnTone));
      try {
        var r = await Under(() => fetcher.Newest(t)); sub.Text = "Material Storage " + r.Version;
        var here = place.Installed();
        if (here != null && here > r.Version) { Code = 0; Show(Say.T("You have a newer one", "你部機嘅仲新"), Say.T("Version " + here + " is already here. An older one is never put over it.", "已經有 " + here + " 版，唔會用舊嘅冚咗佢。")); Buttons(Quiet(Say.T("Close", "閂"), End), Strong(Say.T("Start the app", "開 App"), Open)); return; }
        if (here != null && here == r.Version && !again) { Code = 0; Show(Say.T("It is already here", "已經裝咗"), Say.T("Version " + here + " is the newest. Installing it again mends it when something is broken.", here + " 版已經係最新。如果有嘢壞咗，再裝一次可以整返好。")); Buttons(Quiet(Say.T("Install again", "再裝一次"), () => Begin(true)), Strong(Say.T("Start the app", "開 App"), Open)); return; }
        fetcher.Room(r, Place.Usual);
        Show(Say.T("Getting the app", "下載緊 App"), "", 0, true, " "); Buttons(Press(Say.T("Cancel", "取消"), End, Look.Tone, Look.OnTone));
        var part = await Under(() => fetcher.Download(r, (done, all, speed) => Do(() => {
          body.Text = Say.T("Downloading, " + Say.Size(done) + " of " + Say.Size(all), "下載緊，" + Say.Size(done) + " / " + Say.Size(all)); line.Set((double)done / all, true);
          more.Text = speed <= 0 ? " " : Say.T(Say.Size(speed) + " a second, ", "每秒 " + Say.Size(speed) + "，") + Say.Time((all - done) / speed);
        }), t));
        Show(Say.T("Checking it", "檢查緊"), Say.T("The size and the fingerprint must match what the release says.", "大細同指紋要同發佈嗰個一樣。"), 1); Facts(Say.T("Size", "大細"), r.Size.ToString("N0") + Say.T(" bytes", " bytes"), Say.T("Fingerprint", "指紋"), r.Sha256.Substring(0, 32) + "…");
        var package = await Under(() => fetcher.Verify(r, part, t)); t.ThrowIfCancellationRequested();
        installing = true; Show(Say.T("Installing", "安裝緊"), Say.T("This takes a moment. The app starts by itself.", "好快就得，App 會自己開。"), 1, true);
        await Task.Run(() => { place.Install(package, r.Version); fetcher.Clean(); });
        installing = false; Code = 0; Show(Say.T("Ready", "搞掂"), Say.T("It is installed for you and starts by itself. Later versions come from inside the app.", "已經幫你裝好，會自己開。之後嘅新版本喺 App 入面更新。"), 1); Buttons(Strong(Say.T("Close", "閂"), End));
        await Task.Delay(6000); Close();
      }
      catch (OperationCanceledException) { fetcher.Clean(); Code = 2; }
      catch (Trouble e) { installing = false; Code = 1; if (!t.IsCancellationRequested) Fail(e); else fetcher.Clean(); }
      catch (Exception e) { installing = false; Code = 1; Fail(new Trouble(e is IOException || e is UnauthorizedAccessException ? "disk" : "install", e.Message, e)); }
    }
    void Open() { try { place.Start(); } catch (Trouble) { } Close(); }

    void Fail(Trouble e) {
      string head, words; var none = Say.T(" Nothing was changed on this PC.", " 部電腦乜都冇改到。");
      switch (e.Kind) {
        case "offline": head = Say.T("No internet", "冇網絡"); words = Say.T("The app could not be reached.", "連唔到去攞個 App。") + none; break;
        case "busy": head = Say.T("The download place is busy", "下載嗰邊太忙"); words = Say.T("GitHub cannot give the app right now. Try again in a few minutes.", "GitHub 而家畀唔到個 App，過幾分鐘再試。") + none; break;
        case "missing": head = Say.T("There is nothing to install", "冇嘢可以裝"); words = Say.T("The newest release has no package for Windows, or it is just being made.", "最新嘅發佈冇 Windows 嘅檔案，或者啱啱整緊。") + none; break;
        case "blocked": head = Say.T("The download was blocked", "下載畀人攔住咗"); words = Say.T("Something between this PC and GitHub does not let it through, such as a company network.", "部電腦同 GitHub 之間有嘢唔畀過，例如公司網絡。") + none; break;
        case "space": long need; long.TryParse(e.Message, out need); head = Say.T("There is not enough room", "唔夠位"); words = need > 0 ? Say.T("Free about " + Say.Size(need) + " more on this drive, then try again.", "喺呢隻碟再清大約 " + Say.Size(need) + " 出嚟，然後再試。") + none : Say.T("This drive is full. Free some room, then try again.", "隻碟滿咗，清啲位再試。") + none; break;
        case "mismatch": head = Say.T("Something does not match", "有嘢唔對路"); words = Say.T("What arrived is not what the release published, so it was thrown away. Nothing was installed.", "收到嘅同發佈嗰個唔同，所以掉咗，乜都冇裝到。"); break;
        case "disk": head = Say.T("The file could not be written", "寫唔到個檔案"); words = Say.T("Windows did not let it write to this drive.", "Windows 唔畀寫入呢隻碟。") + none; break;
        default: head = Say.T("It could not be installed", "裝唔到"); words = Say.T("The download was fine, but the installation stopped. Close the app if it is open, then try again.", "下載冇問題，但係安裝停咗。如果 App 開緊就閂咗佢，再試過。"); break;
      }
      Show(head, words); Facts(Say.T("Offline installer", "離線安裝"), Say.T("One larger file that works without internet", "一個大啲嘅檔案，冇網絡都裝到"));
      var small = Text(11.5, Look.Soft); small.Text = e.Kind == "space" ? "" : e.Message; small.Margin = new Thickness(2, 8, 0, 0); extra.Children.Add(small);
      Buttons(Quiet(Say.T("Close", "閂"), End), Press(Say.T("Offline installer", "離線安裝"), () => { try { Process.Start(new ProcessStartInfo(fetcher.Offline) { UseShellExecute = true }).Dispose(); } catch { } }, Look.Tone, Look.OnTone), Strong(Say.T("Try again", "再試"), () => Begin()));
    }
  }

  static class Start {
    [STAThread] static int Main() {
      bool first; using (var one = new Mutex(true, "MaterialStorage.OnlineInstaller", out first)) {
        if (!first) return 0;
        var w = new Panel(); new Application { ShutdownMode = ShutdownMode.OnMainWindowClose }.Run(w); w.Tidy(); return w.Code;
      }
    }
  }
}
