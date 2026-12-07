# MyAmbagan logo guidelines

## The idea

A **coin dropping into an alkansya** (the Filipino coin bank). It is also, deliberately, a **person**: the coin is the head, the jar is the body. One shape, two readings: *ambag* is both the money you put in and the person who puts it in.

- The coin is a **yellow face with a thin amber rim** (`#e69500`, 6 units on a 36-unit radius). The rim is what keeps the coin readable: yellow, lime and white are all about the same lightness, so a yellow coin on lime is 1.01:1 and on the light tile 1.3:1. The same coin is used on light and on dark, and in the app icons, so every colour version matches. The one-colour versions (`black`, `white`) have no yellow, so they use a knocked-out ring instead.
- The slot is 60 x 10 units on a 256 grid. Any narrower and it vanishes at 32 px, and the slot is what makes it a bank.

## Files

All in `docs/brand/assets/`. Every SVG is outlines only (no live text, no strokes, no raster) with real knockouts, so it works on any background.

| File | Use |
| --- | --- |
| `mark-*.svg` | The symbol alone. Square canvas. |
| `lockup-h-*.svg` | Symbol + "MyAmbagan", side by side. Headers, login, email. |
| `lockup-v-*.svg` | Symbol over the name. Square spaces, share previews, splash. |
| `wordmark-*.svg` | The name alone. |
| `appicon-white.svg`, `appicon-ink.svg` | App icon tiles (the light tile `#f2f4ee` is the default, ink is the alternate). |
| `favicon-white.svg`, `favicon.ico` | Browser tab. Uses the **small-size cut** (plain coin, fatter slot). |
| `apple-icon.png`, `icon-192.png`, `icon-512.png` | Home-screen and PWA icons, from `appicon-white.svg`. |

Variants (the `*` above): `black`, `white`, `color-light` (for light backgrounds), `color-dark` (for dark backgrounds).

The app copies of the favicon set live in `src/app/` (`favicon.ico`, `icon.svg`, `apple-icon.png`), which Next serves by file convention. In the UI the mark is the inline `Mark` component in `src/app/ui.tsx`, coloured by CSS (`--mark-body`), so it flips with dark mode.

## Colour

Dark colours carry the shape, yellow is the coin face, lime is the body on dark, amber is the coin rim on the app-icon tile.

| Role | Hex |
| --- | --- |
| Deep green (body, rim and name on white) | `#163300` |
| Ink (in-app mark on light, text) | `#0e0f0c` |
| Coin yellow (the face, always) | `#ffd11a` |
| Lime (body on dark) | `#9fe870` |
| Amber (coin rim on the light app-icon tile) | `#e69500` |
| Soft off-white (light app-icon tile) | `#f2f4ee` |
| Text on dark | `#f2f4ee` |

Contrast (WCAG ratios): ink on lime 13.1, deep green on white 13.9, deep green on lime 9.5, yellow on ink 13.2. Amber on the light tile is only about 2.2:1, so on the app icon the deep green body carries the shape and the amber rim is an accent. Never put yellow, lime or white directly against each other for anything that must be seen.

- On **light** (`color-light`): deep green body and name, yellow face, amber rim.
- On **dark** (`color-dark`): lime body, text `#f2f4ee`, same yellow face and amber rim.
- **App icon** (`appicon-white`): deep green body (same as `color-light`), yellow face with an amber rim (`#e69500`), on a soft off-white tile (`#f2f4ee`, not pure white, which is harsh on screen). Lime was dropped as a tile because yellow on lime is 1.01:1. `appicon-ink`: the same coin (yellow face, amber rim) on an ink tile, with a lime body, because deep green on ink is only 1.4:1 and vanishes. 
- In the app's navigation (sidebar and phone title bar) the mark is one colour, ink on light and white on dark (`<Mark mono />`, the one-colour version). Elsewhere in the UI the `Mark` component uses the same coin, with a deep green body on light and lime on dark. The login band follows the theme too: soft grey with a deep green wordmark on light, ink with lime on dark.
- One-colour (stamps, fax, embroidery, single-ink print): `black` or `white`. Never recolour the one-colour version into a brand colour other than ink.
- Yellow alone on white is faint. Keep the ink body next to it, or use the one-colour version.

## Typeface

"MyAmbagan" is **Manrope ExtraBold (800)**, the same face as the app's headings, converted to outlines with the font's own kerning. Manrope is open-licence (OFL), so logo use is permitted. Do not retype the name in another font. If you need new lockup sizes, regenerate from the font, not from live text.

## Clear space

Keep clear space on every side equal to **half the coin's diameter**. That is 36 units on the 256 grid, and about a sixth of the symbol's height. Nothing (text, edges, other logos) enters it.

## Minimum sizes

| Item | Minimum |
| --- | --- |
| Symbol (full) | 24 px high |
| Symbol, small-size cut (`favicon-white.svg`) | 16 px high |
| Horizontal lockup | 24 px high (about 112 px wide) |
| Stacked lockup | 96 px wide (name caps 11 px, symbol 32 px). The name is wider than the symbol, so below this it gets unreadable. |

Below 24 px high, use the small-size cut. Do not shrink the full mark: the rim ring and slot clog.

## Don't

- Don't use the ink body on a dark background, or the lime body on white (it disappears). Use `color-dark` / `color-light`.
- Don't stretch, rotate, outline, add shadows or gradients.
- Don't move the coin off-centre, change the gap to the jar, or widen the slot.
- Don't put the full mark in the favicon or a 16 px slot.
- Don't recolour the coin face or the amber rim to match a background, and don't remove the rim: a yellow coin with no edge disappears on light, white and lime backgrounds.
- Don't pair it with a lowercase "m", a rounded green lowercase wordmark, or other devices that echo other Philippine payment brands.

## Group variants

For illustration, onboarding and empty states, not as the logo. The same figure repeated: **trio** (equal sizes, equals equal share), **duo** (housemates). A bigger centre figure reads as a leader, so avoid it where "everyone pays the same" matters. These explorations are in `.scratch/logo/` (gitignored); the master path is the only approved geometry.

## Open items

- **Trademark.** Nothing here has been cleared. Run a search with the Philippine IP Office (IPOPHL), covering both the mark and the name, before launch. A coin-headed person over a jar is a common kind of icon (person over a body, piggy and coin banks), so distinctiveness rests on the coin ring and slot together.
- **Wordmark.** It is stock Manrope. A custom letter or detail would make the name itself ownable.
- **Not wired yet.** There is no web app manifest (`icon-192.png` and `icon-512.png` are ready for one), no Open Graph image, and no email header.
- **App icon reads as a user avatar** at small sizes in one colour. The yellow coin with its amber rim is what keeps it from looking like a profile placeholder.
