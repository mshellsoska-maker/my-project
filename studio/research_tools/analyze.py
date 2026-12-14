#!/usr/bin/env python3
"""Trend Research / YouTube Analytics agent: metric calculator.

Input : research/<date>/videos.tsv  (id|channelId|channelTitle|publishedAt|duration|views|likes|comments|title)
        research/<date>/channels.tsv (id|title|createdAt|subscribers|totalViews|videoCount)
Output: research/<date>/metrics.json and metrics.md

Metrics (only what the API actually returns; nothing is invented):
  age_days        - days since publish at analysis time
  views_per_day   - velocity
  like_rate       - likes / views (None if likes hidden)
  comment_rate    - comments / views
  outlier_x       - views / (channel lifetime views / channel video count).
                    Approximation of "how much better than the channel's usual video".
                    Marked as approximation: lifetime average includes this video itself.
  sub_ratio       - views / subscribers (virality beyond the existing audience)
Unavailable in public API: retention, impressions, CTR, shares, traffic sources.
"""
import json, re, sys
from datetime import datetime, timezone
from pathlib import Path

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}")


def iso_dur(s):
    m = re.match(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", s or "")
    if not m:
        return None
    h, mi, se = (int(x or 0) for x in m.groups())
    return h * 3600 + mi * 60 + se


def num(s):
    return int(s) if s and s.strip().isdigit() else None


def parse_videos(path):
    out = []
    for line in Path(path).read_text().splitlines():
        p = line.split("|")
        if len(p) < 9:
            continue
        i = next(k for k in range(2, len(p)) if DATE_RE.match(p[k]))
        out.append(dict(id=p[0], channel_id=p[1], channel="|".join(p[2:i]).strip(),
                        published=p[i], duration_s=iso_dur(p[i + 1]), views=num(p[i + 2]),
                        likes=num(p[i + 3]), comments=num(p[i + 4]), title="|".join(p[i + 5:]).strip()))
    return out


def parse_channels(path):
    out = {}
    if not Path(path).exists():
        return out
    for line in Path(path).read_text().splitlines():
        p = line.split("|")
        j = next(k for k in range(1, len(p)) if DATE_RE.match(p[k]))
        out[p[0]] = dict(title="|".join(p[1:j]).strip(), created=p[j], subs=num(p[j + 1]),
                         total_views=num(p[j + 2]), videos=num(p[j + 3]))
    return out


def analyze(day_dir, now=None):
    d = Path(day_dir)
    now = now or datetime.now(timezone.utc)
    vids, chans = parse_videos(d / "videos.tsv"), parse_channels(d / "channels.tsv")
    for v in vids:
        pub = datetime.fromisoformat(v["published"].replace("Z", "+00:00"))
        v["age_days"] = round(max((now - pub).total_seconds() / 86400, 0.25), 2)
        v["views_per_day"] = round(v["views"] / v["age_days"]) if v["views"] else None
        v["like_rate"] = round(v["likes"] / v["views"], 4) if v["likes"] and v["views"] else None
        v["comment_rate"] = round(v["comments"] / v["views"], 5) if v["comments"] is not None and v["views"] else None
        c = chans.get(v["channel_id"])
        v["outlier_x"] = v["sub_ratio"] = v["channel_subs"] = None
        if c and c["videos"] and c["total_views"] and v["views"]:
            avg = c["total_views"] / c["videos"]
            v["outlier_x"] = round(v["views"] / avg, 2)
            v["channel_subs"] = c["subs"]
            v["channel_age_days"] = (now - datetime.fromisoformat(c["created"][:10] + "T00:00:00+00:00")).days
            if c["subs"]:
                v["sub_ratio"] = round(v["views"] / c["subs"], 1)
    (d / "metrics.json").write_text(json.dumps(vids, ensure_ascii=False, indent=1))

    def table(rows, cols):
        hdr = "| " + " | ".join(c for c, _ in cols) + " |\n|" + "---|" * len(cols) + "\n"
        return hdr + "".join("| " + " | ".join(f(r) for _, f in cols) + " |\n" for r in rows)

    fmt = lambda x: "н/д" if x is None else (f"{x:,}".replace(",", " ") if isinstance(x, int) else str(x))
    cols = [("Видео", lambda r: f"[{r['title'][:55]}](https://youtube.com/shorts/{r['id']})"),
            ("Канал", lambda r: r["channel"][:22]), ("Просм.", lambda r: fmt(r["views"])),
            ("Просм./день", lambda r: fmt(r["views_per_day"])), ("×канал", lambda r: fmt(r["outlier_x"])),
            ("Подп.", lambda r: fmt(r["channel_subs"])), ("Лайк%", lambda r: "н/д" if r["like_rate"] is None else f"{r['like_rate']*100:.1f}"),
            ("Сек", lambda r: fmt(r["duration_s"]))]
    by_vel = sorted([v for v in vids if v["views_per_day"]], key=lambda v: -v["views_per_day"])
    outl = sorted([v for v in vids if v["outlier_x"]], key=lambda v: -v["outlier_x"])
    small = [v for v in by_vel if v.get("channel_subs") is not None and v["channel_subs"] < 5000 and v.get("channel_age_days", 999) < 90]
    durs = sorted(v["duration_s"] for v in by_vel[:30] if v["duration_s"])
    md = [f"# Метрики исследования {d.name}\n", f"Проанализировано видео: **{len(vids)}**, каналов: **{len(chans)}**. "
          f"Время расчёта: {now:%Y-%m-%d %H:%M} UTC.\n",
          "Недоступно через публичный API: удержание, CTR, показы, репосты. `×канал` — приближение (просмотры / средние просмотры канала за всё время).\n",
          f"Медианная длительность топ-30 по скорости: **{durs[len(durs)//2] if durs else 'н/д'} с**.\n",
          "\n## Топ-20 по скорости набора\n", table(by_vel[:20], cols),
          "\n## Топ-15 «выбросов» (видео сильно выше среднего по своему каналу)\n", table(outl[:15], cols),
          "\n## Быстрорастущие маленькие каналы (<5k подписчиков, канал моложе 90 дней)\n", table(small[:15], cols)]
    (d / "metrics.md").write_text("".join(md))
    return vids


if __name__ == "__main__":
    analyze(sys.argv[1])
    print(Path(sys.argv[1], "metrics.md").read_text())
