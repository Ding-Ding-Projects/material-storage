// Virtual disks through the same part of Windows that Disk Management uses, VirtDisk.dll. It is on
// every edition, takes any path, and only attaching and partitioning ask for permission. The calls
// run in a PowerShell of their own, so a refused one can never harm the app.
import { quoted } from './disks.mjs';
import { problem } from './problem.mjs';

const CODE = String.raw`
using System; using System.ComponentModel; using System.Runtime.InteropServices; using System.Collections; using Microsoft.Win32.SafeHandles;
public static class Vd {
 [StructLayout(LayoutKind.Sequential)] public struct T { public int Id; public Guid Vendor; }
 const string D="virtdisk.dll";
 [DllImport(D,CharSet=CharSet.Unicode)] static extern int OpenVirtualDisk(ref T t,string p,int a,int f,IntPtr q,out SafeFileHandle h);
 [DllImport(D,CharSet=CharSet.Unicode)] static extern int CreateVirtualDisk(ref T t,string p,int a,IntPtr sd,int f,int pf,IntPtr q,IntPtr o,out SafeFileHandle h);
 [DllImport(D)] static extern int GetVirtualDiskInformation(SafeFileHandle h,ref int size,IntPtr q,ref int used);
 [DllImport(D)] static extern int SetVirtualDiskInformation(SafeFileHandle h,IntPtr q);
 [DllImport(D)] static extern int ExpandVirtualDisk(SafeFileHandle h,int f,IntPtr q,IntPtr o);
 [DllImport(D)] static extern int ResizeVirtualDisk(SafeFileHandle h,int f,IntPtr q,IntPtr o);
 [DllImport(D)] static extern int CompactVirtualDisk(SafeFileHandle h,int f,IntPtr q,IntPtr o);
 [DllImport(D)] static extern int MergeVirtualDisk(SafeFileHandle h,int f,IntPtr q,IntPtr o);
 [DllImport(D)] static extern int TakeSnapshotVhdSet(SafeFileHandle h,IntPtr q,int f);
 [DllImport(D)] static extern int ApplySnapshotVhdSet(SafeFileHandle h,IntPtr q,int f);
 [DllImport(D)] static extern int DeleteSnapshotVhdSet(SafeFileHandle h,IntPtr q,int f);
 static T Kind(string p){ string x=(System.IO.Path.GetExtension(p)??"").ToLowerInvariant(); T t; t.Id=x==".iso"?1:x==".vhd"||x==".avhd"?2:x==".vhds"?4:3; t.Vendor=new Guid("EC984AEC-A0F9-47e9-901F-71415A66345B"); return t; }
 static void Ok(int r){ if(r!=0) throw new Exception("0x"+r.ToString("X8")+" "+new Win32Exception(r).Message); }
 static IntPtr Mem(){ IntPtr m=Marshal.AllocHGlobal(4096); Marshal.Copy(new byte[4096],0,m,4096); return m; }
 static void G(IntPtr m,int at,Guid g){ Marshal.Copy(g.ToByteArray(),0,m+at,16); }
 static Guid G(IntPtr m,int at){ byte[] b=new byte[16]; Marshal.Copy(m+at,b,0,16); return new Guid(b); }
 static SafeFileHandle Open(string p,bool write,int flags){ T t=Kind(p); IntPtr m=Mem(); Marshal.WriteInt32(m,0,2); Marshal.WriteInt32(m,4,write?0:1); Marshal.WriteInt32(m,8,write?0:1); SafeFileHandle h; Ok(OpenVirtualDisk(ref t,p,0,flags,m,out h)); return h; }
 delegate object R(IntPtr m);
 static void Read(Hashtable o,SafeFileHandle h,string n,int v,R r){ IntPtr m=Mem(); int s=4096,u=0; Marshal.WriteInt32(m,0,v); if(GetVirtualDiskInformation(h,ref s,m,ref u)==0) o[n]=r(m); }
 public static Hashtable Info(string p){ Hashtable o=new Hashtable(); SafeFileHandle h; bool broken=false; try{ h=Open(p,false,0);}catch(Exception e){ o["chain"]=e.Message; broken=true; h=Open(p,false,1);} using(h){
  Read(o,h,"size",1,m=>Marshal.ReadInt64(m,8)); Read(o,h,"used",1,m=>Marshal.ReadInt64(m,16)); Read(o,h,"block",1,m=>Marshal.ReadInt32(m,24)); Read(o,h,"sector",1,m=>Marshal.ReadInt32(m,28));
  Read(o,h,"id",2,m=>G(m,8).ToString()); Read(o,h,"diskId",14,m=>G(m,8).ToString()); Read(o,h,"type",7,m=>Marshal.ReadInt32(m,8)); Read(o,h,"aligned",8,m=>Marshal.ReadInt32(m,8)!=0);
  Read(o,h,"physicalSector",10,m=>Marshal.ReadInt32(m,8)); Read(o,h,"smallest",11,m=>Marshal.ReadInt64(m,8)); Read(o,h,"fragments",12,m=>Marshal.ReadInt32(m,8)); Read(o,h,"loaded",13,m=>Marshal.ReadInt32(m,8)!=0);
  Read(o,h,"tracking",15,m=>Marshal.ReadInt32(m,8)!=0);
  if(o["type"]!=null&&(int)o["type"]==4) Read(o,h,"parent",3,m=>Marshal.PtrToStringUni(m+12)); o["whole"]=!broken; } return o; }
 public static void Create(string p,long size,int block,int sector,string parent,string source,int flags){ T t=Kind(p); IntPtr m=Mem(); Marshal.WriteInt32(m,0,2); G(m,8,Guid.NewGuid()); Marshal.WriteInt64(m,24,size); Marshal.WriteInt32(m,32,block); Marshal.WriteInt32(m,36,sector);
  if(!String.IsNullOrEmpty(parent)){ Marshal.WriteIntPtr(m,48,Marshal.StringToHGlobalUni(parent)); Marshal.StructureToPtr(Kind(parent),m+68,false);} if(!String.IsNullOrEmpty(source)){ Marshal.WriteIntPtr(m,56,Marshal.StringToHGlobalUni(source)); Marshal.StructureToPtr(Kind(source),m+88,false);}
  SafeFileHandle h; Ok(CreateVirtualDisk(ref t,p,0,IntPtr.Zero,flags,0,m,IntPtr.Zero,out h)); h.Dispose(); }
 public static void Size(string p,long size,int flags){ using(SafeFileHandle h=Open(p,true,0)){ IntPtr m=Mem(); Marshal.WriteInt32(m,0,1); Marshal.WriteInt64(m,8,size); Ok(Kind(p).Id==2?ExpandVirtualDisk(h,0,m,IntPtr.Zero):ResizeVirtualDisk(h,flags,m,IntPtr.Zero)); } }
 public static void Compact(string p){ using(SafeFileHandle h=Open(p,true,0)){ IntPtr m=Mem(); Marshal.WriteInt32(m,0,1); Ok(CompactVirtualDisk(h,0,m,IntPtr.Zero)); } }
 public static void Merge(string p){ T t=Kind(p); IntPtr q=Mem(); Marshal.WriteInt32(q,0,1); Marshal.WriteInt32(q,4,2); SafeFileHandle h; Ok(OpenVirtualDisk(ref t,p,0x00280000,0,q,out h)); using(h){ IntPtr m=Mem(); Marshal.WriteInt32(m,0,1); Marshal.WriteInt32(m,4,1); Ok(MergeVirtualDisk(h,0,m,IntPtr.Zero)); } }
 public static void Parent(string p,string parent){ using(SafeFileHandle h=Open(p,true,1)){ IntPtr m=Mem(); Marshal.WriteInt32(m,0,3); Marshal.WriteInt32(m,8,1); Marshal.WriteIntPtr(m,16,Marshal.StringToHGlobalUni(parent)); Ok(SetVirtualDiskInformation(h,m)); } }
 public static void NewId(string p){ using(SafeFileHandle h=Open(p,true,0)){ IntPtr m=Mem(); Marshal.WriteInt32(m,0,Kind(p).Id==2?2:5); G(m,8,Guid.NewGuid()); Ok(SetVirtualDiskInformation(h,m)); } }
 public static void Track(string p,bool on){ using(SafeFileHandle h=Open(p,true,0)){ IntPtr m=Mem(); Marshal.WriteInt32(m,0,6); Marshal.WriteInt32(m,8,on?1:0); Ok(SetVirtualDiskInformation(h,m)); } }
 public static void Point(string p,string id,string what){ using(SafeFileHandle h=Open(p,true,0)){ IntPtr m=Mem(); Marshal.WriteInt32(m,0,1); G(m,4,new Guid(id)); Ok(what=="take"?TakeSnapshotVhdSet(h,m,0):what=="apply"?ApplySnapshotVhdSet(h,m,0):DeleteSnapshotVhdSet(h,m,0)); } }
}`.trim();

const encoded = (script) => Buffer.from(script, 'utf16le').toString('base64');
const value = (v) => (typeof v === 'string' ? quoted(v) : typeof v === 'boolean' ? (v ? '$true' : '$false') : `([long]${Math.round(v)})`);

/** Known answers of Windows, in words. The code stays, for looking it up. */
const SAID = [
  [/C03A0027/i, 'It cannot get smaller: a partition reaches its end. Make the last partition smaller first.', '細唔到落去：有分區去到盡頭。先縮細最後嗰個分區。'],
  [/C03A000E|C03A0010|C03A0012/i, 'A parent disk this one builds on is missing or was changed. Show it where the parent is.', '佢靠嘅母碟唔見咗或者改過。話返佢知母碟喺邊。'],
  [/00000020|00000021/, 'Another program, or Windows itself, has this disk open. Detach it first.', '有第個程式或者 Windows 自己開住佢，要先卸載。'],
  [/00000070/, 'There is not enough room on the drive.', '磁碟唔夠位。'],
  [/00000050|000000B7/, 'A file with that name is already there.', '嗰度已經有個同名檔案。'],
  [/00000005/, 'Windows does not let this account write there.', 'Windows 唔俾呢個帳戶喺嗰度寫。'],
];

/** One call. Numbers and texts are passed as values, never as part of the script's own words. */
export async function call(run, name, args, { timeoutMs = 10 * 60 * 60_000 } = {}) {
  const script = `$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -TypeDefinition @'\n${CODE}\n'@; try { $r = [Vd]::${name}(${args.map(value).join(', ')}); if ($null -eq $r) { '{}' } else { $r | ConvertTo-Json -Compress } } catch { $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }; [Console]::Error.WriteLine('said:' + $e.Message); exit 7 }`;
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded(script)], { timeoutMs });
  if (r.ok) { try { return JSON.parse(r.output.trim() || '{}'); } catch { throw problem('Windows answered in a way that could not be read.', 'Windows 答咗啲讀唔明嘅嘢。'); } }
  const said = /said:([^\r\n]*)/.exec(r.error ?? '')?.[1] ?? '', known = SAID.find(([x]) => x.test(said));
  throw known ? problem(`${known[1]} (${said.split(' ')[0]})`, `${known[2]}（${said.split(' ')[0]}）`) : problem(said || r.error || 'Windows did not do it.', said || 'Windows 做唔成。');
}
