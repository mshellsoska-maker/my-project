"""Build the dashboard file (stats_dashboard.csv) from data/published_videos.csv.
Only real numbers from the owner's screenshots; N/A -> empty cell. Run, then upload with upload_asset
and update datasets/videos in the "Статистика роликов" dashboard (see automation/publish_buffer.md)."""
import csv, re, sys
src = csv.DictReader(open('data/published_videos.csv'))
cols = ['video_id', 'title', 'hook_type', 'publish_et', 'platform', 'views', 'avg_watch_s', 'completion_pct', 'followers_gained']
out = csv.writer(open(sys.argv[1] if len(sys.argv) > 1 else 'stats_dashboard.csv', 'w', newline=''))
out.writerow(cols)
na = lambda v: '' if v in (None, '', 'N/A') else v
def when(v):  # publish time; for FAILED rows the re-post time (last date in the note)
    m = re.findall(r'20\d\d-\d\d-\d\d \d\d:\d\d', v)
    return '' if not m else (m[-1] if v.startswith('FAILED') else m[0])
def best(r, k):  # latest window that has a real value
    for w in ('7d', '72h', '24h'):
        if na(r.get(f'{k}_{w}')): return r[f'{k}_{w}']
    return ''
for r in src:
    out.writerow([r['video_id'], r['title'], r['hook_type'], when(r['publish_datetime_et']), 'YouTube' if r['video_id'].endswith('-YT') else 'TikTok',
                  best(r, 'views'), best(r, 'avg_watch_s'), best(r, 'completion_pct'), best(r, 'followers_gained')])
