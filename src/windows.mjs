import { powershell } from './store.mjs';
import { AppError } from './errors.mjs';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT=dirname(dirname(fileURLToPath(import.meta.url)));
// Used when InboxPilot runs without its desktop app; the desktop app shows notices itself.
export async function notifyWindows(title,body) {
  if(process.platform!=='win32')return;
  await powershell(`$ErrorActionPreference='Stop'; $p=[Console]::In.ReadToEnd()|ConvertFrom-Json; Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $n=New-Object System.Windows.Forms.NotifyIcon; $n.Icon=if($p.icon){New-Object System.Drawing.Icon $p.icon}else{[System.Drawing.SystemIcons]::Information}; $n.Text='InboxPilot'; $n.Visible=$true; $n.BalloonTipTitle=$p.title; $n.BalloonTipText=$p.body; $n.ShowBalloonTip(5000); [System.Media.SystemSounds]::Asterisk.Play(); Start-Sleep -Seconds 6; $n.Dispose()`,JSON.stringify({title,body,icon:[join(ROOT,'InboxPilot.ico'),join(ROOT,'scripts','installer','InboxPilot.ico')].find(existsSync)||''}));
}
// What Start with Windows runs: the desktop app in the background (a tray icon, no window) when this copy has one,
// otherwise the service itself (a source checkout).
export function startupCommand(root,hasDesktopApp=existsSync(join(root,'InboxPilot.exe'))) {
  if(hasDesktopApp)return {path:join(root,'InboxPilot.exe'),args:'--background',cwd:root};
  return {path:process.execPath,args:'"'+join(root,'src','server.mjs')+'"',cwd:root};
}
export async function setStartup(enabled) {
  if(process.platform!=='win32')throw new AppError('WINDOWS_REQUIRED','Start with Windows is available only on Windows.');
  const root=dirname(dirname(fileURLToPath(new URL('./server.mjs',import.meta.url))));
  const script=`$ErrorActionPreference='Stop'
$p=[Console]::In.ReadToEnd()|ConvertFrom-Json
$s=New-Object -ComObject Schedule.Service; $s.Connect(); $f=$s.GetFolder('\\')
if(-not $p.enabled){foreach($name in @('InboxPilot','Ollama Mail')){try{$f.DeleteTask($name,0)}catch{}};exit}
$t=$s.NewTask(0); $t.RegistrationInfo.Description='Run your local InboxPilot schedules after Windows sign-in'
$t.Settings.Enabled=$true; $t.Settings.StartWhenAvailable=$true
$t.Settings.DisallowStartIfOnBatteries=$false; $t.Settings.StopIfGoingOnBatteries=$false
$t.Settings.ExecutionTimeLimit='PT0S'; $t.Settings.MultipleInstances=2
$user=[System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$tr=$t.Triggers.Create(9); $tr.UserId=$user
$a=$t.Actions.Create(0); $a.Path=$p.path; $a.Arguments=$p.args; $a.WorkingDirectory=$p.cwd
$t.Principal.UserId=$user; $t.Principal.LogonType=3
$f.RegisterTaskDefinition('InboxPilot',$t,6,$user,$null,3)|Out-Null
# Remove the legacy task only after the replacement has registered successfully.
try{$f.DeleteTask('Ollama Mail',0)}catch{}`;
  await powershell(script,JSON.stringify({enabled,...startupCommand(root)}));
  return {enabled};
}
