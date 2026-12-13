# Sound library (ElevenLabs, generated for this project; Creator plan → commercial use allowed)

Flow: "Redline SFX library" (JgAj33YaEsfxNn1sABR4). Models: eleven_text_to_sound_v3 (SFX), eleven_music_v2_5 (beds, instrumental).

| file | what | use |
|---|---|---|
| road_loop | highway tire/engine hum, loop 10s | auto ambience, mph ≥ 12 |
| idle_loop | idling engine, loop 8s | auto ambience, mph < 12 |
| siren_loop | US police siren, loop 6s | auto on shots with `police` |
| hazard_loop | hazard relay ticking, 3s | scene `sfx` |
| whoosh | short swish 1s | auto on every cut |
| hit | deep boom 2.5s | cold-open end, reveals |
| riser | tension swell 3s | cold-open start, before reveals |
| phone_ring | phone ringing/vibrating 4s | |
| screech | tire screech 2s | |
| thud | suitcase/heavy object on asphalt 1.5s | |
| pass_by | car passing fast 3s | |
| bed_tense | 60s dark suspense underscore | default bed |
| bed_night | 60s eerie night-drive ambient pads | calmer stories |

Mixing: render/build.mjs `mix()` — beds/loops ducked under the voice (sidechain), loudnorm −14 LUFS.
