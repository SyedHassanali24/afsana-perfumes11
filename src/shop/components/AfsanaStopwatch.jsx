import { useEffect, useState } from 'react';

const nextMidnight = (timestamp) => {
  const next = new Date(timestamp);
  next.setHours(24, 0, 0, 0);
  return next.getTime();
};

const resolveTarget = (endAt, dailyReset, now) => {
  const parsed = endAt ? Date.parse(endAt) : NaN;
  if (Number.isFinite(parsed) && parsed > now) return parsed;
  return dailyReset ? nextMidnight(now) : 0;
};

export default function AfsanaStopwatch({
  endAt,
  dailyReset = false,
  hideOnExpire = true,
  variant = 'standard',
  caption = 'TIME REMAINING',
  footer = 'THE ART OF SCENT · AFSANA',
}) {
  const [now, setNow] = useState(() => Date.now());
  const [target, setTarget] = useState(() => resolveTarget(endAt, dailyReset, Date.now()));

  useEffect(() => {
    setTarget(resolveTarget(endAt, dailyReset, Date.now()));
  }, [endAt, dailyReset]);

  // A storefront countdown only needs whole-second precision. Pause updates
  // while the tab is hidden so idle tabs do not keep repainting the page.
  useEffect(() => {
    let id = null;
    const syncVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (id !== null) window.clearInterval(id);
        id = null;
        return;
      }
      setNow(Date.now());
      if (id === null) id = window.setInterval(() => setNow(Date.now()), 1000);
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      if (id !== null) window.clearInterval(id);
      document.removeEventListener('visibilitychange', syncVisibility);
    };
  }, []);

  useEffect(() => {
    if (dailyReset && target && target <= now) setTarget(nextMidnight(now));
  }, [dailyReset, target, now]);

  const remaining = Math.max(0, target - now);
  if (!target || (hideOnExpire && remaining <= 0)) return null;

  const wholeSeconds = Math.floor(remaining / 1000);
  const days = Math.floor(wholeSeconds / 86400);
  const hours = Math.floor((wholeSeconds % 86400) / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const seconds = wholeSeconds % 60;
  const parts = days > 0
    ? [[days, 'DAYS'], [hours, 'HRS'], [minutes, 'MIN'], [seconds, 'SEC']]
    : hours > 0
      ? [[hours, 'HRS'], [minutes, 'MIN'], [seconds, 'SEC']]
      : [[minutes, 'MIN'], [seconds, 'SEC']];
  const progress = ((60000 - (remaining % 60000)) % 60000) / 60000;
  const dialStyle = { '--dial-progress': (progress * 360) + 'deg' };

  return <div className={'afsana-stopwatch afsana-stopwatch-' + variant} role="timer"
    aria-label={caption + ': ' + days + ' days, ' + hours + ' hours, ' + minutes + ' minutes, ' + seconds + ' seconds'}
    style={dialStyle}>
    <div className="afsana-stopwatch-brand"><span className="afsana-stopwatch-bolt">✦</span> AFSANA PRIVATE TIMEPIECE <span className="afsana-stopwatch-bolt">✦</span></div>
    <div className="afsana-stopwatch-stage">
      <div className="afsana-stopwatch-ticks" aria-hidden="true"/>
      <div className="afsana-stopwatch-orbit afsana-stopwatch-orbit-one" aria-hidden="true"/>
      <div className="afsana-stopwatch-orbit afsana-stopwatch-orbit-two" aria-hidden="true"/>
      <div className="afsana-stopwatch-face">
        <div className="afsana-stopwatch-caption">{caption}</div>
        <div className={'afsana-stopwatch-digits afsana-stopwatch-digits-' + parts.length}>
          {parts.map(([value, label], index) => <span className="afsana-stopwatch-digit-group" key={label}>
            <strong>{String(value).padStart(2, '0')}</strong>
            {index < parts.length - 1 && <i>:</i>}
            <small>{label}</small>
          </span>)}
        </div>
        <div className="afsana-stopwatch-sweep" aria-hidden="true"/>
        <div className="afsana-stopwatch-status"><span/> LIVE COUNTDOWN <span/></div>
      </div>
    </div>
    <div className="afsana-stopwatch-footer"><span>⚡</span> {footer} <span>⚡</span></div>
  </div>;
}
