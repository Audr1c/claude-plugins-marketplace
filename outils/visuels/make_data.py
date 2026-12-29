"""Synthetic tracker reading (no real data): same shape as app/data/latest.json."""
import json, random, datetime as dt

random.seed(7)
NOW = dt.datetime(2026, 12, 10, 15, 20, tzinfo=dt.timezone.utc)  # Wednesday afternoon
PRICE = {"claude-opus-5-6": (4, 20, 0.2), "claude-sonnet-5-6": (2, 10, 0.1), "claude-fable-5-2": (8, 40, 0.2), "claude-haiku-5-5": (0.1, 0.5, 0.01)}
RATE = {"claude-opus-5-6": 9.0, "claude-sonnet-5-6": 5.5, "claude-fable-5-2": 16.0, "claude-haiku-5-5": 2.0}  # $ per weekly point


def usd(m, a):
    i, o, r = PRICE[m]
    w = a[3]
    return (a[0] * i + a[1] * o + a[2] * r + w * i * 1.25) / 1e6


days = []
cc_days = []
for k in range(14, 0, -1):
    day = (NOW - dt.timedelta(days=k - 1)).date().isoformat()
    weekend = (NOW - dt.timedelta(days=k - 1)).weekday() >= 5
    scale = random.uniform(0.25, 0.5) if weekend else random.uniform(0.7, 1.3)
    models = {}
    pts = 0.0
    for m, share in (("claude-opus-5-6", 0.55), ("claude-sonnet-5-6", 0.35), ("claude-fable-5-2", 0.07 if k % 4 == 0 else 0), ("claude-haiku-5-5", 0.03)):
        if share == 0:
            continue
        s = 2.4 * scale * share * random.uniform(0.6, 1.4)
        a = [int(40_000 * s), int(900_000 * s), int(38_000_000 * s), int(1_600_000 * s), int(220 * s), int(150_000 * s), int(400_000 * s)]
        models[m] = a
        pts += usd(m, a) / RATE[m]
    pts *= random.uniform(0.95, 1.08)
    tot = [sum(a[j] for a in models.values()) for j in range(7)]
    days.append({
        "day": day, "input": tot[0], "output": tot[1], "cache_read": tot[2], "cache_write": tot[3], "messages": tot[4],
        "thinking": tot[5], "cache_write_1h": tot[6], "cache_hit": 96.8, "d7": round(pts, 1), "tokens_per_pct": None, "models": models,
    })
    cc_days.append({"day": day, "pts": round(pts, 1)})

week = {k: sum(d[k] for d in days[-7:]) for k in ("input", "output", "cache_read", "cache_write", "messages", "thinking", "cache_write_1h")}
week.update(cache_hit=97.1, tokens_per_pct=1_850_000, sub_share=0.31)

hourly = []
for h in range(48, 0, -1):
    t = NOW - dt.timedelta(hours=h - 1)
    lh = (t.hour + 1) % 24
    v = 0 if lh < 8 or lh > 22 else round(random.uniform(2, 9) * (1.4 if 14 <= lh <= 17 else 1), 1)
    hourly.append([t.strftime("%Y-%m-%dT%H:00:00Z"), v])

ratio_daily = [{"day": (NOW - dt.timedelta(days=k)).date().isoformat(), "d5": 60.0, "d7": 5.4, "ratio": round(random.uniform(8.5, 12.5), 2), "cum": 10.6} for k in range(21, 0, -1)]

latest = {
    "fetched_at": (NOW - dt.timedelta(minutes=4)).isoformat().replace("+00:00", "Z"),
    "ratio_estimate": 10.6,
    "ratio_daily": ratio_daily,
    "hourly_5h": hourly,
    "token_expires_at": (NOW + dt.timedelta(hours=6)).isoformat().replace("+00:00", "Z"),
    "tokens": {"week": week, "days": days},
    "breakdown": {"as_of": NOW.isoformat(), "rows": [
        {"key": "claude_code", "name": "Claude Code", "pct": 78.0, "days": cc_days[-7:]},
        {"key": "cowork", "name": "Cowork", "pct": 15.0, "days": []},
        {"key": "chat", "name": "Chat", "pct": 7.0, "days": []},
    ]},
    "error": None,
}
json.dump(latest, open("latest.json", "w"), indent=1)

now_ms = int(NOW.timestamp() * 1000)
usage = {
    "startedAt": now_ms - 3_600_000,
    # A 1M window with an auto-compact window of 400k, as `usage({ breakdown: 'summary' })` gives it.
    "context": {"window": 1_000_000, "tokens": 230_000, "percent": 23,
                "breakdown": {"rawMaxTokens": 400_000, "autoCompactThreshold": 367_000, "isAutoCompactEnabled": True}},
    "rateLimits": [
        {"kind": "five_hour", "percentUsed": 62, "resetsAt": (NOW + dt.timedelta(hours=2, minutes=35)).isoformat()},
        {"kind": "seven_day", "percentUsed": 44, "resetsAt": (NOW + dt.timedelta(days=3, hours=4)).isoformat()},
    ],
}
json.dump({"now": now_ms, "usage": usage}, open("base.json", "w"))
print("ok", now_ms)
