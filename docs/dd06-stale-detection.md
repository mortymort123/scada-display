### Deep Dive 6: Stale Data Detection and Visual Indicators

An operator staring at "24.3°C" has no idea whether that reading is 2 seconds old or 2 hours old if the sensor stopped publishing. This is one of the most critical UX features in any real-time monitoring system.

**How it works:**

Each tag binding has a `max_age_seconds` field. The server attaches a `timestamp` to every value update sent over WebSocket. The frontend runs a lightweight interval (every 5 seconds) that checks `now - lastUpdate > maxAge` for every visible tag.

```ts
// Server: attach timestamp to every update
wsServer.broadcastTagUpdate(tagId, {
  value: transformedValue,
  timestamp: Date.now(),
  quality: 'good',  // 'good' | 'stale' | 'error'
});

// Server: the StaleDetector runs alongside both the poller and LISTEN/NOTIFY handler
// If no new value arrives within max_age, proactively push a stale quality update
class StaleDetector {
  private timers: Map<string, NodeJS.Timer> = new Map();

  resetTimer(tagId: string, maxAgeMs: number) {
    if (this.timers.has(tagId)) clearTimeout(this.timers.get(tagId)!);

    this.timers.set(tagId, setTimeout(() => {
      this.wsServer.broadcastTagUpdate(tagId, {
        value: null, // Keep last value on client, but mark as stale
        timestamp: Date.now(),
        quality: 'stale',
      });
    }, maxAgeMs));
  }
}
```

**Frontend rendering:**

```tsx
function DataTag({ tag, liveData, maxAge }) {
  const isStale = liveData.quality === 'stale' ||
    (maxAge && Date.now() - liveData.timestamp > maxAge * 1000);

  return (
    <div className={cn(
      'tag',
      isStale && 'opacity-50 animate-pulse border-dashed border-yellow-500'
    )}>
      <span className="value">{formatValue(liveData.value, tag)}</span>
      {isStale && <ClockIcon className="w-3 h-3 text-yellow-500 ml-1" />}
      {isStale && (
        <span className="text-[10px] text-yellow-600">
          {formatAge(Date.now() - liveData.timestamp)}
        </span>
      )}
    </div>
  );
}
```

**Default max_age values:**

- Timer-based polling (`poll_interval > 0`): `max_age_seconds = null` → defaults to `2 × poll_interval`. If the poller runs every 5 seconds, data is stale after 10 seconds without an update.
- LISTEN/NOTIFY mode (`poll_interval = 0`): `max_age_seconds = null` → defaults to `30` seconds. NOTIFY-driven tags don't have a predictable interval, so 30s is a safe conservative default. Adjust per tag if the source writes more or less frequently.
- Explicit `0` = disable stale detection (useful for manually-updated values or low-frequency reference data).
