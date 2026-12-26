// Quiet hours: mail is still read and sorted, but notifications and automatic sends wait until they end.
const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export function clockIn(now, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now)).map(part => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}`, seconds: Number(parts.second) };
}
// When the quiet hours that hold at `now` end, or 0 outside them.
export function quietUntil(now, settings) {
  const quiet = settings.quietHours;
  if (!quiet?.on || quiet.from === quiet.to) return 0;
  const clock = clockIn(now, settings.timezone), at = minutes(clock.time), from = minutes(quiet.from), to = minutes(quiet.to);
  const inside = from < to ? at >= from && at < to : at >= from || at < to;
  if (!inside) return 0;
  return now - (now % 1000) + (((to - at + 1440) % 1440) * 60 - clock.seconds) * 1000;
}
export const sameDay = (a, b, timeZone) => clockIn(a, timeZone).date === clockIn(b, timeZone).date;
