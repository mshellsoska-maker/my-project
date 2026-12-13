"""Build the dashboard file (stats_dashboard.csv) from data/published_videos.csv.
Only real numbers from the owner's screenshots; N/A -> empty cell. Run, then upload with upload_asset
and update datasets/videos in the "Статистика роликов" dashboard (see automation/publish_buffer.md)."""
import csv, sys
src = csv.DictReader(open('data/published_videos.csv'))
cols = ['video_id', 'title', 'hook_type', 'publish_et', 'platform', 'views', 'avg_watch_s', 'completion_pct', 'followers_gained']
out = csv.writer(open(sys.argv[1] if len(sys.argv) > 1 else 'stats_dashboard.csv', 'w', newline=''))
out.writerow(cols)
na = lambda v: '' if v in (None, '', 'N/A') else v
for r in src:
    out.writerow([r['video_id'], r['title'], r['hook_type'], r['publish_datetime_et'][:16], 'YouTube' if r['video_id'].endswith('-YT') else 'TikTok',
                  na(r.get('views_72h') or r.get('views_24h')), na(r.get('avg_watch_s_72h') or r.get('avg_watch_s_24h')),
                  na(r.get('completion_pct_72h') or r.get('completion_pct_24h')), na(r.get('followers_gained_72h') or r.get('followers_gained_24h'))])
