// Signs what was built with a certificate that is on this computer already. The private key never leaves
// Windows: the app names the certificate, and Windows signs and says afterwards what it thinks of the result.
import { quoted } from './disks.mjs';
import { problem } from './problem.mjs';

// Started from a newer PowerShell, the one of Windows would look for its modules in the wrong place and have no certificates.
const ask = (run, script, timeoutMs = 60_000) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(`$ErrorActionPreference='Stop'; $env:PSModulePath="$PSHOME\\Modules"; Import-Module Microsoft.PowerShell.Security; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`, 'utf16le').toString('base64')], { timeoutMs });
const THUMB = /^[0-9A-F]{40}$/;
export const STAMP = 'http://timestamp.digicert.com';

/** The certificates of this account that may sign programs and have their private key. */
export async function certificates(run) {
  const r = await ask(run, `ConvertTo-Json -Compress -InputObject @(Get-ChildItem Cert:\\CurrentUser\\My -CodeSigningCert | Where-Object { $_.HasPrivateKey -and $_.NotAfter -gt (Get-Date) } | ForEach-Object { [pscustomobject]@{ id = $_.Thumbprint; name = $_.GetNameInfo('SimpleName', $false); until = $_.NotAfter.ToString('yyyy-MM-dd') } })`);
  if (!r.ok) throw problem('Windows did not list its certificates.', 'Windows 冇列出佢嘅證書。');
  const list = JSON.parse(r.output.trim() || '[]');
  return list.filter((c) => THUMB.test(c.id)).map((c) => ({ id: c.id, name: String(c.name), until: String(c.until) }));
}

/** Who a certificate says it belongs to, letter for letter. A package has to name the same. */
export async function subjectOf(run, { id }) {
  if (!THUMB.test(id ?? '')) throw problem('Choose a certificate.', '揀一張證書。');
  const r = await ask(run, `(Get-Item ${quoted(`Cert:\\CurrentUser\\My\\${id}`)}).Subject`);
  if (!r.ok || !r.output.trim()) throw problem('Windows did not list its certificates.', 'Windows 冇列出佢嘅證書。');
  return r.output.trim();
}

// The signing command of PowerShell does not know app packages. Windows itself does, through the call its own documentation
// gives for them (SignerSignEx2), which also takes the time stamp: a package cannot get one afterwards.
const PACKAGE = `using System; using System.Runtime.InteropServices; public static class AppPackage {
[StructLayout(LayoutKind.Sequential)] struct FileInfo { public int size; [MarshalAs(UnmanagedType.LPWStr)] public string name; public IntPtr handle; }
[StructLayout(LayoutKind.Sequential)] struct Subject { public int size; public IntPtr index; public int choice; public IntPtr file; }
[StructLayout(LayoutKind.Sequential)] struct Store { public int size; public IntPtr cert; public int policy; public IntPtr store; }
[StructLayout(LayoutKind.Sequential)] struct Cert { public int size; public int choice; public IntPtr store; public IntPtr window; }
[StructLayout(LayoutKind.Sequential)] struct Signature { public int size; public int hash; public int choice; public IntPtr attr, yes, no; }
[StructLayout(LayoutKind.Sequential)] struct All { public int flags; public IntPtr subject, cert, signature, provider; public int stampFlags; public IntPtr oid, url, attrs, sip, context, policy, reserved; }
[StructLayout(LayoutKind.Sequential)] struct Sip { public IntPtr all, state; }
[DllImport("Mssign32.dll")] static extern int SignerSignEx2(int flags, IntPtr subject, IntPtr cert, IntPtr signature, IntPtr provider, int stampFlags, IntPtr oid, IntPtr url, IntPtr attrs, IntPtr sip, IntPtr context, IntPtr policy, IntPtr reserved);
static IntPtr Put(object o) { IntPtr p = Marshal.AllocHGlobal(Marshal.SizeOf(o)); Marshal.StructureToPtr(o, p, false); return p; }
public static int Sign(string file, IntPtr cert, string stamp) {
var a = new All();
a.subject = Put(new Subject { size = Marshal.SizeOf(typeof(Subject)), index = Put(0), choice = 1, file = Put(new FileInfo { size = Marshal.SizeOf(typeof(FileInfo)), name = file }) });
a.cert = Put(new Cert { size = Marshal.SizeOf(typeof(Cert)), choice = 2, store = Put(new Store { size = Marshal.SizeOf(typeof(Store)), cert = cert, policy = 8 }) });
a.signature = Put(new Signature { size = Marshal.SizeOf(typeof(Signature)), hash = 0x800c });
if (stamp != "") { a.stampFlags = 2; a.oid = Marshal.StringToHGlobalAnsi("2.16.840.1.101.3.4.2.1"); a.url = Marshal.StringToHGlobalUni(stamp); }
int n = Marshal.SizeOf(typeof(All)); IntPtr all = Marshal.AllocHGlobal(n); a.sip = Put(new Sip { all = all }); Marshal.StructureToPtr(a, all, false);
int r = SignerSignEx2(a.flags, a.subject, a.cert, a.signature, a.provider, a.stampFlags, a.oid, a.url, a.attrs, a.sip, a.context, a.policy, a.reserved);
IntPtr state = Marshal.ReadIntPtr(a.sip, IntPtr.Size); if (state != IntPtr.Zero) Marshal.Release(state);
return r; } }`;

/** Signs one file and answers with what Windows itself says about it then. */
export async function sign(run, file, { id, stamp }) {
  if (!THUMB.test(id ?? '')) throw problem('Choose a certificate.', '揀一張證書。');
  const doing = /\.msix$/i.test(file)
    ? `Add-Type -IgnoreWarnings -TypeDefinition ${quoted(PACKAGE)}; $r = [AppPackage]::Sign(${quoted(file)}, $c.Handle, ${quoted(stamp ? STAMP : '')}); if ($r -ne 0) { throw (New-Object ComponentModel.Win32Exception $r).Message + (' (0x{0:X8})' -f $r) };`
    : `$s = Set-AuthenticodeSignature -LiteralPath ${quoted(file)} -Certificate $c -HashAlgorithm SHA256${stamp ? ` -TimestampServer ${quoted(STAMP)}` : ''};`;
  const r = await ask(run, `$c = Get-Item ${quoted(`Cert:\\CurrentUser\\My\\${id}`)}; ${doing} $s = Get-AuthenticodeSignature -LiteralPath ${quoted(file)}; ConvertTo-Json -Compress -InputObject ([pscustomobject]@{ status = [string]$s.Status; by = $s.SignerCertificate.Thumbprint; stamped = [bool]$s.TimeStamperCertificate; says = $s.StatusMessage })`, 180_000);
  let s; try { s = JSON.parse(r.output); } catch { /* told below */ }
  if (!r.ok || s?.by !== id || (stamp && !s.stamped)) throw problem(`It was built but could not be signed: ${(s?.says || r.error || 'Windows did not say why.').slice(0, 300)}`, `整好咗但係簽唔到名：${(s?.says || r.error || 'Windows 冇講點解。').slice(0, 300)}`);
  return s.status === 'Valid' ? 'valid' : 'untrusted';
}
