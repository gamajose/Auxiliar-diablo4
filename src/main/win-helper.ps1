#
# D4 Build HUD - native helper (Windows PowerShell 5.1)
# Line protocol on stdin/stdout:
#   FG                          -> RES:hwnd|process|cursorX|cursorY|left|top|right|bottom|title
#   SCAN x y w h scale [png]    -> RES:{json}  OCR of a screen rectangle (physical pixels)
#   FOCUS hwnd                  -> RES:OK|FAIL
#   EXIT
#
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -ReferencedAssemblies System.Drawing @"
using System;
using System.Text;
using System.Drawing;
using System.Drawing.Imaging;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;

public class D4Win {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }

  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder sb, int n);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);

  static uint lastPid = 0;
  static string lastProc = "";

  public static void Init() { try { SetProcessDPIAware(); } catch {} }

  public static string Fg() {
    IntPtr h = GetForegroundWindow();
    uint pid = 0;
    GetWindowThreadProcessId(h, out pid);
    if (pid != lastPid) {
      lastPid = pid;
      try { lastProc = Process.GetProcessById((int)pid).ProcessName; } catch { lastProc = ""; }
    }
    var sb = new StringBuilder(256);
    GetWindowText(h, sb, 256);
    POINT p; GetCursorPos(out p);
    RECT r; GetWindowRect(h, out r);
    string title = sb.ToString().Replace("\r", " ").Replace("\n", " ").Replace("|", "/");
    return h.ToInt64() + "|" + lastProc + "|" + p.X + "|" + p.Y + "|" + r.L + "|" + r.T + "|" + r.R + "|" + r.B + "|" + title;
  }

  public static string Focus(long hwnd) {
    if (hwnd == 0) return "FAIL";
    return SetForegroundWindow(new IntPtr(hwnd)) ? "OK" : "FAIL";
  }

  public static Bitmap Capture(int x, int y, int w, int h) {
    var bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb);
    using (var g = Graphics.FromImage(bmp)) {
      g.CopyFromScreen(x, y, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
    }
    return bmp;
  }

  public static Bitmap Scale(Bitmap src, double s) {
    int w = (int)Math.Round(src.Width * s), h = (int)Math.Round(src.Height * s);
    var dst = new Bitmap(w, h, PixelFormat.Format32bppArgb);
    using (var g = Graphics.FromImage(dst)) {
      g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
      g.DrawImage(src, 0, 0, w, h);
    }
    return dst;
  }

  /** Raw BGRA bytes (stride = width * 4), ready for SoftwareBitmap.CreateCopyFromBuffer. */
  public static byte[] Bgra(Bitmap bmp) {
    var rect = new Rectangle(0, 0, bmp.Width, bmp.Height);
    var data = bmp.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
    try {
      int rowBytes = bmp.Width * 4;
      var bytes = new byte[rowBytes * bmp.Height];
      for (int row = 0; row < bmp.Height; row++) {
        Marshal.Copy(IntPtr.Add(data.Scan0, row * data.Stride), bytes, row * rowBytes, rowBytes);
      }
      return bytes;
    } finally {
      bmp.UnlockBits(data);
    }
  }

  /**
   * Colour hints for one text box (coordinates in the captured bitmap):
   *  text   = mean colour of the bright pixels inside the box (the glyphs)
   *  bullet = mean colour + count of bright pixels just left of the box (affix bullet icon)
   */
  public static string Colors(byte[] px, int width, int height, int x, int y, int w, int h) {
    long tr = 0, tg = 0, tb = 0, tn = 0;
    for (int yy = Math.Max(0, y); yy < Math.Min(height, y + h); yy++) {
      for (int xx = Math.Max(0, x); xx < Math.Min(width, x + w); xx++) {
        int i = (yy * width + xx) * 4;
        int b = px[i], g = px[i + 1], r = px[i + 2];
        int mx = Math.Max(r, Math.Max(g, b));
        if (mx < 110) continue;
        tr += r; tg += g; tb += b; tn++;
      }
    }
    long br = 0, bg = 0, bb = 0, bn = 0;
    int bx0 = x - (int)(h * 1.9), bx1 = x - 2;
    int by0 = y + (int)(h * 0.1), by1 = y + h - (int)(h * 0.1);
    for (int yy = Math.Max(0, by0); yy < Math.Min(height, by1); yy++) {
      for (int xx = Math.Max(0, bx0); xx < Math.Min(width, bx1); xx++) {
        int i = (yy * width + xx) * 4;
        int b = px[i], g = px[i + 1], r = px[i + 2];
        int mx = Math.Max(r, Math.Max(g, b));
        if (mx < 90) continue;
        br += r; bg += g; bb += b; bn++;
      }
    }
    var sb = new StringBuilder();
    sb.Append("\"c\":[");
    if (tn > 0) sb.Append(tr / tn).Append(',').Append(tg / tn).Append(',').Append(tb / tn).Append(',').Append(tn);
    sb.Append("],\"b\":[");
    if (bn > 0) sb.Append(br / bn).Append(',').Append(bg / bn).Append(',').Append(bb / bn).Append(',').Append(bn);
    sb.Append(']');
    return sb.ToString();
  }

  public static string Json(string s) {
    var sb = new StringBuilder("\"");
    foreach (char ch in s ?? "") {
      if (ch == '"') sb.Append("\\\"");
      else if (ch == '\\') sb.Append("\\\\");
      else if (ch < 32) sb.Append(' ');
      else sb.Append(ch);
    }
    return sb.Append('"').ToString();
  }
}
"@

[D4Win]::Init()

$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]
$asTaskOcr = $asTaskGeneric.MakeGenericMethod([Windows.Media.Ocr.OcrResult])

function New-OcrEngine {
  foreach ($tag in @($env:D4HUD_OCR_LANG, 'pt-BR', 'en-US')) {
    if (-not $tag) { continue }
    try {
      $e = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language $tag))
      if ($e) { return $e }
    } catch {}
  }
  return [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
}

$engine = New-OcrEngine
$ci = [System.Globalization.CultureInfo]::InvariantCulture

function Invoke-Scan([int]$x, [int]$y, [int]$w, [int]$h, [double]$scale, [string]$savePath) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $bmp = [D4Win]::Capture($x, $y, $w, $h)
  $raw = [D4Win]::Bgra($bmp)
  if ($savePath -and $savePath -ne '-') {
    try { $bmp.Save($savePath, [System.Drawing.Imaging.ImageFormat]::Png) } catch {}
  }
  $ocrBmp = $bmp
  if ($scale -gt 1.01) { $ocrBmp = [D4Win]::Scale($bmp, $scale) }
  # Plain assignment: an `if` expression would unroll the byte[] into object[] (very slow).
  $ocrBytes = $raw
  if ($scale -gt 1.01) { $ocrBytes = [D4Win]::Bgra($ocrBmp) }
  $buf = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::AsBuffer($ocrBytes)
  $sbmp = [Windows.Graphics.Imaging.SoftwareBitmap]::CreateCopyFromBuffer($buf, [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, $ocrBmp.Width, $ocrBmp.Height)
  $task = $asTaskOcr.Invoke($null, @($engine.RecognizeAsync($sbmp)))
  $null = $task.Wait(5000)
  $res = $task.Result
  $tOcr = $sw.ElapsedMilliseconds

  $parts = New-Object System.Collections.Generic.List[string]
  foreach ($line in $res.Lines) {
    # Split a line where the gap between words is large: two tooltips side by side can
    # land on the same OCR line.
    $seg = New-Object System.Collections.Generic.List[object]
    $prevRight = $null
    $words = @($line.Words)
    $lineH = 0
    foreach ($wd in $words) { if ($wd.BoundingRect.Height -gt $lineH) { $lineH = $wd.BoundingRect.Height } }
    $gapMax = [Math]::Max(28 * $scale, 2.2 * $lineH)
    $segments = New-Object System.Collections.Generic.List[object]
    foreach ($wd in $words) {
      $r = $wd.BoundingRect
      if ($null -ne $prevRight -and ($r.X - $prevRight) -gt $gapMax) {
        $segments.Add($seg); $seg = New-Object System.Collections.Generic.List[object]
      }
      $seg.Add($wd); $prevRight = $r.X + $r.Width
    }
    if ($seg.Count -gt 0) { $segments.Add($seg) }

    foreach ($s in $segments) {
      $x0 = [double]::MaxValue; $y0 = [double]::MaxValue; $x1 = 0.0; $y1 = 0.0
      $texts = New-Object System.Collections.Generic.List[string]
      foreach ($wd in $s) {
        $r = $wd.BoundingRect
        if ($r.X -lt $x0) { $x0 = $r.X }; if ($r.Y -lt $y0) { $y0 = $r.Y }
        if (($r.X + $r.Width) -gt $x1) { $x1 = $r.X + $r.Width }; if (($r.Y + $r.Height) -gt $y1) { $y1 = $r.Y + $r.Height }
        $texts.Add($wd.Text)
      }
      $bx = [int][Math]::Round($x0 / $scale); $by = [int][Math]::Round($y0 / $scale)
      $bw = [int][Math]::Round(($x1 - $x0) / $scale); $bh = [int][Math]::Max(1, [Math]::Round(($y1 - $y0) / $scale))
      $colors = [D4Win]::Colors($raw, $bmp.Width, $bmp.Height, $bx, $by, $bw, $bh)
      $parts.Add('{"t":' + [D4Win]::Json(($texts -join ' ')) + ',"x":' + ($bx + $x) + ',"y":' + ($by + $y) + ',"w":' + $bw + ',"h":' + $bh + ',' + $colors + '}')
    }
  }
  $ocrW = $ocrBmp.Width
  if ($ocrBmp -ne $bmp) { $ocrBmp.Dispose() }
  $bmp.Dispose()
  return '{"x":' + $x + ',"y":' + $y + ',"w":' + $w + ',"h":' + $h + ',"ocrMs":' + $tOcr + ',"ms":' + $sw.ElapsedMilliseconds + ',"lang":"' + $engine.RecognizerLanguage.LanguageTag + '","lines":[' + ($parts -join ',') + ']}'
}

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
Write-Output "READY"
[Console]::Out.Flush()

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $cmd = $line.Trim()
  try {
    if ($cmd -eq 'FG') {
      Write-Output ('RES:' + [D4Win]::Fg())
    } elseif ($cmd.StartsWith('SCAN ')) {
      $a = $cmd.Substring(5).Trim().Split(' ', 6)
      $save = if ($a.Count -ge 6) { $a[5] } else { '-' }
      Write-Output ('RES:' + (Invoke-Scan ([int]$a[0]) ([int]$a[1]) ([int]$a[2]) ([int]$a[3]) ([double]::Parse($a[4], $ci)) $save))
    } elseif ($cmd.StartsWith('FOCUS ')) {
      $hw = 0L; [long]::TryParse($cmd.Substring(6).Trim(), [ref]$hw) | Out-Null
      Write-Output ('RES:' + [D4Win]::Focus($hw))
    } elseif ($cmd -eq 'EXIT') {
      break
    } else {
      Write-Output 'RES:UNKNOWN'
    }
  } catch {
    Write-Output ('RES:ERR ' + ($_.Exception.Message -replace '[\r\n]', ' '))
  }
  [Console]::Out.Flush()
}
