# Publishing a video to TikTok via Buffer (Zapier)

Videos are NOT stored in the repo. Hosting = owner's Google Drive folder "Redline media"
(id `1cBn1StqEPOuL6fO7lqyChvp3lCVXtvgi`), shared publicly only until Buffer has ingested the file.

1. **Open an upload session** — Zapier `google_drive_make_api_mutating_request`:
   POST `https://www.googleapis.com/upload/drive/v3/files`, querystring `uploadType=resumable`,
   headers `Content-Type: application/json; charset=UTF-8`, `X-Upload-Content-Type: video/mp4`,
   body `{"name":"<ID>.mp4","parents":["1cBn1StqEPOuL6fO7lqyChvp3lCVXtvgi"]}`. Response header `location` = session URL.
2. **Upload bytes from the container:**
   `curl -s -X PUT -H "Content-Type: video/mp4" --data-binary @<file>.mp4 "<location>"` → JSON with file `id`.
3. **Share temporarily:** POST `https://www.googleapis.com/drive/v3/files/<id>/permissions` body `{"role":"reader","type":"anyone"}`.
4. **Buffer** — `buffer_add_to_queue`: organizationId `6b1ee0cb7bc56bb7867819b9`, channelId `6b1ee194ce80d47a49a08fae`,
   method `schedule`, dynamic_properties `{attachment:"video", video:"https://drive.google.com/uc?export=download&id=<id>",
   scheduling_type:"reminder", scheduled_at:"YYYY-MM-DDTHH:MM:00-05:00", text:<caption>}`.
   Check the response: `media.video.details.location` must be a buffer-media-uploads URL (Buffer copied the file).
5. **Unshare:** DELETE `https://www.googleapis.com/drive/v3/files/<id>/permissions/anyoneWithLink`.
6. Log in `data/published_videos.csv`; `send_later` reminders: stats ~48h later.

**Mode = notification ("reminder"), owner's decision 2026-12-13.** Buffer sends a push to the owner's iPad at the slot;
the owner publishes from the TikTok app and there uploads the profile cover (`production/_brand/covers/<ID>_cover.png`,
sent to him beforehand) and turns on the AI-generated label. Buffer cannot set a custom cover; TikTok allows it only at publish time.

Caption: hook + question → `Fictional story · AI voice · 3D animation` → 3D model credits (render/models/CREDITS.md) → 5–7 hashtags.
Slots (ET): lunch 12:30, evening 19:30; max 2/day. Buffer has no AI-label toggle → the owner turns it on in TikTok.
