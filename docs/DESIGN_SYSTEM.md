# Design system: Modern Isometric Life

Stylised isometric graphics of a life sim / city builder, under a premium **Dark Glass** interface.
The world comes first: it fills 75–85% of the main screen, and the UI floats over it as translucent glass.
The live reference is the in-app **Asset catalog** (More → Settings → Art & asset catalog). It renders the
palette, the type and every 3D asset with the same code as the game.

## Principles
1. **It is a game, not a website.** The city is always visible and alive. No full-page text lists on the
   main screen, no admin-style tables, no clicker buttons.
2. **Glass over the world.** Panels are translucent and blurred so the city shows through them. Object cards
   float above the dock and leave the world tappable around them.
3. **Compact numbers.** Values sit in pill chips with an icon (coins, energy), in tabular figures.
4. **One light, one style.** Every model is low-poly and flat-shaded, lit by the same sun/sky rig and
   coloured from shared palettes.
5. **Performance beats decoration.** Each effect has a cost and a quality tier (see PERFORMANCE.md).

## Colour tokens (`apps/web/src/index.css`, Tailwind v4 `@theme`)
| Token | Hex | Use |
|---|---|---|
| `bg` | `#10141E` | App background, splash |
| `surface` / `surface2` | `#1C2333` / `#252E42` | Cards, sheets, inputs |
| `primary` (alias `accent`) | `#6366F1` | Main actions, active tab/dock item, own name tag |
| `primary-deep` | `#4F46E5` | Gradient end, pressed state |
| `cyan` | `#22D3EE` | Highlights, section titles, XP gradient end, night icons |
| `success` (alias `mint`) | `#34D399` | Energy, positive states, "you are here" |
| `reward` (alias `gold`) | `#FBBF24` | Coins, level badge, rewards, collect buttons |
| `danger` (alias `coral`) | `#FB7185` | Errors, destructive actions, unread badges |
| `text` | `#F1F5F9` | Body text |
| `muted` | `#94A3B8` | Secondary text, inactive icons |

Glass: `.glass` = vertical gradient rgba(37,46,66,.72) → rgba(28,35,51,.66), `blur(18px) saturate(140%)`,
1px hairline `rgba(255,255,255,.08)`, inner top highlight and a soft drop shadow. `.glass-strong` (sheets) is
94% opaque. On the **Low** quality tier the blur is turned off (`.q-low`) and panels become opaque.

## Typography
- **Manrope** (variable, OFL): all UI text. It includes Cyrillic.
- **Space Grotesk** (variable, OFL): headings and the wordmark (`h1–h3`, `.font-display`). It has no Cyrillic,
  so the font stack falls back to Manrope for Russian glyphs.
- Both are self-hosted via `@fontsource-variable/*` (no CDN). Only the needed unicode subsets download.
- Sizes: sheet title 20, card title 17, body 14–15, labels 12–13, chips 12, dock labels 10.5. Numbers use
  `.num` (tabular).

## Shape, depth, motion
- Radii: panels 22, sheets 26 (top), cards 16, buttons 14, segmented items 10, chips full.
- Buttons: vertical gradients (primary/gold/mint/danger) with a coloured glow, and `scale(.97)` on press.
- Motion: sheets slide up in 240 ms, object cards pop in 220 ms, toasts drop in 200 ms. All motion is off
  with `prefers-reduced-motion`.

## Layout
- **HUD (top)**: avatar tile with a level badge, then name, an XP bar (primary→cyan) and coin/energy chips; a
  separate time/weather pill and a notifications button. About 56 px plus the safe area.
- **Dock (bottom)**: 5 items. The active item gets a glowing primary pill around its icon. About 58 px.
- The world takes everything between them: about 83–85% of a 19.5:9 phone screen.
- **Object card** (`<Sheet floating>`): building, plot, player and territory. Compact, above the dock, at most
  52% of the height, with no backdrop, so the world stays interactive.
- **Sheet** (`<Sheet>`): menus and screens. Strong glass, 88% height (`tall`) or up to 78%.

## Components (`apps/web/src/ui/kit.tsx`)
`Sheet` (+`floating`, `icon`), `Btn` (primary · gold · mint · danger · ghost; `small`), `Card`, `Row`, `Bar`
(glowing gradient), `Tabs` (segmented control), `Num`, `Input`, `ItemIcon` (glossy item token), `Avatar` (3D
portrait), `Empty`, `Spinner`, chips (`.chip`, `.chip-ico`).

## World art direction
- **Projection:** true isometric orthographic camera (elevation 35.26°, azimuth 45°); zoom is the visible
  height of 7–56 tiles.
- **Light:** one sun (direction, colour and intensity follow the game clock), hemisphere sky/ground fill, ACES
  tone mapping, distance haze in the sky colour.
- **Night:** a random, slowly changing share of windows glows warm (most in the evening, few after midnight);
  signs, awning valances and lamp heads glow in their own colours; warm additive light pools lie under street
  lamps and in front of shops and doors (not on Low); cars switch on headlights and red tail lights. Golden hour
  has a low orange sun and warm ground bounce.
- **Weather:** rain/storm (lightning flash), snow, fog (scene fog pulled in), cloudy (sun dimmed, sky greyed).
- **Seasons** (from server time, visual only):
  - spring: fresh grass, pink blossom trees, drifting petals;
  - summer: deep greens;
  - autumn: ochre grass, orange and red trees, falling leaves;
  - winter: snow ground, snow on roofs and pines, frosted trees.
- **Palettes:** building wall palettes come from the catalogue (`palette` per type). Roofs come from a shared
  set of 7 colours and cars from 8. Ground colours are in `TILE_COLORS`.
- **Scale:** 1 tile = 1 unit, floor = 0.42, person ≈ 0.55, car ≈ 0.68 long.
