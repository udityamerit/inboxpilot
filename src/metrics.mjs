// What InboxPilot itself uses right now, for the live charts under App health: its window, its service and its voice
// engine, and the AI model that works for it. Nothing about other programs or the whole PC is shown. Measured only while
// that page is open: the first look starts the readings, and a few seconds after the last one they stop.
import { spawn } from 'node:child_process';
import { letOthersGoFirst, whereItRuns } from './ollama.mjs';
import { isCloudModel } from './cloud.mjs';

const IDLE_MS = 12000, EVERY_SECONDS = 3;
// Windows' own counters, read by one helper that stays open. InboxPilot's programs are the window (InboxPilot.exe), the
// service (this process) and all they started; Ollama's programs are the model. The names of these classes are the same
// in every language of Windows.
const reader = me => `$ErrorActionPreference='Stop'
$me=${me}; $cores=[Environment]::ProcessorCount
$card=$null; foreach($key in Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}' -ErrorAction SilentlyContinue){ $p=Get-ItemProperty $key.PSPath -ErrorAction SilentlyContinue; if($p.DriverDesc -and $p.DriverDesc -notmatch 'Basic|Remote|Virtual|Meta'){ $size=0; if($p.'HardwareInformation.qwMemorySize'){ $size=[double]$p.'HardwareInformation.qwMemorySize' }; if(-not $card -or $size -gt $card.size){ $card=@{name=[string]$p.DriverDesc;size=$size} } } }
$programs=New-Object System.Management.ManagementObjectSearcher 'root\\cimv2','select IDProcess,CreatingProcessID,Name,ElapsedTime,WorkingSet,WorkingSetPrivate,PercentProcessorTime,Timestamp_Sys100NS from Win32_PerfRawData_PerfProc_Process'
$engines=New-Object System.Management.ManagementObjectSearcher 'root\\cimv2','select Name,UtilizationPercentage from Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine'
$chips=New-Object System.Management.ManagementObjectSearcher 'root\\cimv2','select Name,DedicatedUsage,SharedUsage from Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory'
$before=@{}; $clock=0.0
while($true){
  $out=@{}
  $all=@{}; foreach($row in $programs.Get()){ $id=[int]$row.IDProcess; if($id -gt 0){ $all[$id]=@{up=[int]$row.CreatingProcessID;name=([string]$row.Name -replace '[#:_]\\d+$','');born=[double]$row.ElapsedTime;set=[double]$row.WorkingSet;own=[double]$row.WorkingSetPrivate;cpu=[double]$row.PercentProcessorTime;at=[double]$row.Timestamp_Sys100NS} } }
  $side=@{}; $root=$me; if($all[$me]){ $up=$all[$all[$me].up]; if($up -and $up.name -like 'InboxPilot*'){ $root=$all[$me].up } }
  foreach($id in $all.Keys){ if($all[$id].name -match '^ollama'){ $side[$id]='model' } }
  if($all[$root] -and -not $side[$root]){ $side[$root]='app' }
  if($root -eq $me){ foreach($id in $all.Keys){ if($all[$id].name -like 'InboxPilot*'){ $side[$id]='app' } } }
  do{ $more=$false; foreach($id in @($all.Keys)){ $item=$all[$id]; if(-not $side[$id] -and $side[$item.up] -and $all[$item.up] -and $all[$item.up].born -le $item.born){ $side[$id]=$side[$item.up]; $more=$true } } }while($more)
  $now=0.0; $spent=@{app=0.0;model=0.0}; $memory=@{app=0.0;model=0.0}; $next=@{}
  foreach($id in $side.Keys){ $item=$all[$id]; if(-not $item){ continue }; $s=$side[$id]; $now=$item.at; $next[$id]=$item.cpu; $last=$before[$id]; if($last -eq $null){ $last=0.0; if($item.born -lt $clock){ $last=$item.cpu } }; if($item.cpu -gt $last){ $spent[$s]+=$item.cpu-$last }; if($s -eq 'model'){ $memory[$s]+=$item.set }else{ $memory[$s]+=$item.own } }
  if($clock -gt 0 -and $now -gt $clock){ $out.cpu=@{app=$spent.app/($now-$clock)/$cores*100;model=$spent.model/($now-$clock)/$cores*100} }
  $before=$next; $clock=$now; $out.memory=$memory; $out.count=$side.Count
  if($card){ try{
    $sum=@{app=@{};model=@{};both=@{}}; foreach($row in $engines.Get()){ if($row.UtilizationPercentage -gt 0 -and [string]$row.Name -match '^pid_(\\d+)_(.+)$'){ $s=$side[[int]$matches[1]]; if($s){ $sum[$s][$matches[2]]+=[double]$row.UtilizationPercentage; $sum.both[$matches[2]]+=[double]$row.UtilizationPercentage } } }
    $top=@{}; foreach($s in 'app','model','both'){ $best=0.0; foreach($value in $sum[$s].Values){ if($value -gt $best){ $best=$value } }; $top[$s]=[Math]::Min(100,$best) }
    $held=@{app=0.0;model=0.0;chip=0.0;pc=0.0}; foreach($row in $chips.Get()){ if([string]$row.Name -match '^pid_(\\d+)_'){ $s=$side[[int]$matches[1]]; if($s){ $held[$s]+=[double]$row.DedicatedUsage+[double]$row.SharedUsage; $held.chip+=[double]$row.DedicatedUsage; $held.pc+=[double]$row.SharedUsage } } }
    $out.gpu=@{name=$card.name;size=$card.size;used=$top;memory=$held}
  }catch{} }
  [Console]::Out.WriteLine((ConvertTo-Json $out -Compress -Depth 5)); [Console]::Out.Flush()
  Start-Sleep -Milliseconds $(if($out.cpu){${EVERY_SECONDS * 1000}}else{700})
}`;

const share = value => Math.max(0, Math.min(100, Math.round((Number(value) || 0) * 10) / 10)), bytes = value => Math.max(0, Math.round(Number(value) || 0));

export class Metrics {
  constructor({ provider = null, spawnImpl = spawn, platform = process.platform, now = Date.now } = {}) {
    Object.assign(this, { provider, spawnImpl, platform, now });
    this.reader = null; this.last = null; this.timer = null; this.loaded = null;
  }
  // Another model service after unlocking.
  attach(provider) { this.provider = provider; }
  open() {
    clearTimeout(this.timer); this.timer = setTimeout(() => this.close(), IDLE_MS); this.timer.unref?.();
    if (this.reader || this.platform !== 'win32') return;
    let child; try { child = this.spawnImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', reader(process.pid)], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return; }
    this.reader = child; letOthersGoFirst(child); let text = '';
    child.stdout.on('data', chunk => {
      text += chunk; const lines = text.split(/\r?\n/); text = lines.pop().slice(-20000);
      for (const line of lines) try { this.last = JSON.parse(line); } catch { /* Not a reading. */ }
    });
    child.once('error', () => { if (this.reader === child) this.reader = null; });
    child.once('exit', () => { if (this.reader === child) this.reader = null; });
  }
  close() { clearTimeout(this.timer); this.timer = null; this.reader?.kill(); this.reader = null; this.last = null; }

  // One reading: the total, and its two parts. `model` is the model you chose; an online one uses nothing here.
  async read(model = '') {
    this.open();
    const runs = await this.running(model), { last } = this, gpu = last?.gpu;
    return {
      at: new Date(this.now()).toISOString(), every: EVERY_SECONDS,
      cpu: last?.cpu ? { used: share(Number(last.cpu.app) + Number(last.cpu.model)), app: share(last.cpu.app), model: share(last.cpu.model) } : null,
      memory: last?.memory ? { used: bytes(last.memory.app + last.memory.model), app: bytes(last.memory.app), model: bytes(last.memory.model) } : { used: process.memoryUsage().rss, app: process.memoryUsage().rss, model: 0 },
      gpu: gpu ? { name: gpu.name, size: bytes(gpu.size), used: share(gpu.used.both), app: share(gpu.used.app), model: share(gpu.used.model) } : null,
      video: gpu ? { used: bytes(gpu.memory.app + gpu.memory.model), app: bytes(gpu.memory.app), model: bytes(gpu.memory.model), shared: gpu.memory.pc > gpu.memory.chip } : null,
      waiting: this.platform === 'win32' && !last?.cpu, ...runs,
    };
  }
  async running(model) {
    if (isCloudModel(model)) return { model: { online: true }, ollama: '' };
    if (this.loaded && this.now() - this.loaded.at < 5000 && this.loaded.model === model) return this.loaded.value;
    const local = this.provider?.local || this.provider, ask = path => local.request(path, undefined, { timeout: 1500 }).then(response => response.json()).catch(() => null);
    const [loaded, version, tags] = local?.request ? await Promise.all([ask('/api/ps'), ask('/api/version'), ask('/api/tags')]) : [];
    const named = tags?.models?.find(item => (item.name || item.model) === model), value = { model: model ? { online: false, runsOn: whereItRuns(loaded, model), family: named?.details?.family || '', parameterSize: named?.details?.parameter_size || '', quantization: named?.details?.quantization_level || '' } : null, ollama: version?.version || '' };
    this.loaded = { at: this.now(), model, value }; return value;
  }
}
