// What InboxPilot, its model and the whole PC use right now, for the live charts under App health. Measured only while
// that page is open: the first look starts the readings, and a few seconds after the last one they stop.
import os from 'node:os';
import { spawn } from 'node:child_process';
import { letOthersGoFirst, whereItRuns } from './ollama.mjs';
import { isCloudModel } from './cloud.mjs';

const IDLE_MS = 12000, EVERY_SECONDS = 3;
// Windows' own counters, read by one helper that stays open: the graphics chip, its memory, and what the model's programs
// use. The names of these classes are the same in every language of Windows.
const READER = `$ErrorActionPreference='Stop'
$card=$null; foreach($key in Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}' -ErrorAction SilentlyContinue){ $p=Get-ItemProperty $key.PSPath -ErrorAction SilentlyContinue; if($p.DriverDesc -and $p.DriverDesc -notmatch 'Basic|Remote|Virtual|Meta'){ $size=0; if($p.'HardwareInformation.qwMemorySize'){ $size=[double]$p.'HardwareInformation.qwMemorySize' }; if(-not $card -or $size -gt $card.size){ $card=@{name=[string]$p.DriverDesc;size=$size} } } }
$engines=New-Object System.Management.ManagementObjectSearcher 'root\\cimv2','select Name,UtilizationPercentage from Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine'
$adapters=New-Object System.Management.ManagementObjectSearcher 'root\\cimv2','select DedicatedUsage,SharedUsage from Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory'
while($true){
  $out=@{}
  try{ $cpu=0.0; $memory=0.0; foreach($p in Get-Process -Name 'ollama*','llama*','whisper*' -ErrorAction SilentlyContinue){ $memory+=$p.WorkingSet64; try{ $cpu+=$p.TotalProcessorTime.TotalMilliseconds }catch{} }; $out.modelCpu=$cpu; $out.modelMemory=$memory }catch{}
  if($card){ try{
    $sum=@{}; foreach($row in $engines.Get()){ if($row.UtilizationPercentage -gt 0){ $sum[([string]$row.Name -replace '^pid_\\d+_','')]+=[double]$row.UtilizationPercentage } }
    $top=0.0; foreach($value in $sum.Values){ if($value -gt $top){ $top=$value } }
    $own=0.0; $shared=0.0; foreach($row in $adapters.Get()){ if($row.DedicatedUsage -gt $own){ $own=[double]$row.DedicatedUsage }; if($row.SharedUsage -gt $shared){ $shared=[double]$row.SharedUsage } }
    $out.gpu=@{name=$card.name;size=$card.size;used=[Math]::Min(100,$top);own=$own;shared=$shared}
  }catch{} }
  [Console]::Out.WriteLine((ConvertTo-Json $out -Compress -Depth 4)); [Console]::Out.Flush()
  Start-Sleep -Seconds ${EVERY_SECONDS}
}`;

const cpuNow = () => { let idle = 0, total = 0; for (const { times } of os.cpus()) { idle += times.idle; total += times.user + times.nice + times.sys + times.irq + times.idle; } return { idle, total }; };
const share = value => Math.max(0, Math.min(100, Math.round(value * 10) / 10));

export class Metrics {
  constructor({ provider = null, spawnImpl = spawn, platform = process.platform, now = Date.now } = {}) {
    Object.assign(this, { provider, spawnImpl, platform, now });
    this.reader = null; this.outside = null; this.before = null; this.timer = null; this.loaded = null;
  }
  // Another model service after unlocking.
  attach(provider) { this.provider = provider; }
  open() {
    clearTimeout(this.timer); this.timer = setTimeout(() => this.close(), IDLE_MS); this.timer.unref?.();
    if (this.reader || this.platform !== 'win32') return;
    let child; try { child = this.spawnImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', READER], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return; }
    this.reader = child; letOthersGoFirst(child); let text = '';
    child.stdout.on('data', chunk => {
      text += chunk; const lines = text.split(/\r?\n/); text = lines.pop().slice(-20000);
      for (const line of lines) try { const next = JSON.parse(line), at = this.now(), last = this.outside; this.outside = { ...next, at, modelShare: last && next.modelCpu >= last.modelCpu ? share((next.modelCpu - last.modelCpu) / (at - last.at) / os.cpus().length * 100) : last?.modelShare || 0 }; } catch { /* Not a reading. */ }
    });
    child.once('error', () => { if (this.reader === child) this.reader = null; });
    child.once('exit', () => { if (this.reader === child) this.reader = null; });
  }
  close() { clearTimeout(this.timer); this.timer = null; this.reader?.kill(); this.reader = null; this.outside = null; this.before = null; }

  // One reading. `model` is the model you chose; an online one uses nothing here.
  async read(model = '') {
    this.open();
    const cpu = cpuNow(), own = process.cpuUsage(), at = this.now(), before = this.before; this.before = { cpu, own, at };
    const spent = before ? cpu.total - before.cpu.total : 0, used = spent > 0 ? share((1 - (cpu.idle - before.cpu.idle) / spent) * 100) : null, mine = before && at > before.at ? share((own.user - before.own.user + own.system - before.own.system) / 1000 / (at - before.at) / os.cpus().length * 100) : 0;
    const { outside } = this, gpu = outside?.gpu, runs = await this.running(model);
    // Built-in graphics have no memory of their own: they use a part of the PC's.
    const shared = !!gpu && gpu.own < 64 * 1024 ** 2 && gpu.shared > 0;
    return {
      at: new Date(at).toISOString(), every: EVERY_SECONDS,
      cpu: used === null ? null : { used, own: share(mine + (outside?.modelShare || 0)) },
      memory: { used: os.totalmem() - os.freemem(), total: os.totalmem(), own: process.memoryUsage().rss + (outside?.modelMemory || 0) },
      gpu: gpu ? { name: gpu.name, used: share(gpu.used), memory: shared ? gpu.shared : gpu.own, total: gpu.size || (shared ? os.totalmem() / 2 : 0), shared } : null,
      waiting: this.platform === 'win32' && !outside, ...runs,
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
