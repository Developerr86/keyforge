# KeyForge GUI — Design System

The visual language for the KeyForge desktop app (`gui/`, Tauri v2 + React + Vite).
This is the source of truth for *look and feel*. If you are building or restyling a
screen, follow this doc so the result stays consistent. The original creative brief
is in [`GUI.md`](./GUI.md); `reference-macbook.PNG` is the mood reference.

> **One-line identity:** anodized lime-green aluminum (Apple "MacBook Air Green"
> colorway) with bold, white, gently-shadowed SF-Pro type. It should look like a
> physical metal surface catching light — not a flat dark dashboard.

---

## 1. Core principles (read these first)

1. **Gradients only — never textures or images.** The metal look is built entirely
   from CSS gradients and box-shadows. Do **not** add `repeating-linear-gradient`
   hatching, noise PNGs, or SVG textures. An early brushed-line attempt was rejected
   as looking like "green cardboard."
2. **Light comes from the top-left.** Every surface should be lighter toward the
   top-left and sink into a deeper, slightly desaturated version of the *same hue*
   toward the bottom-right. This is one hue (~74°) moving in lightness/saturation,
   not a multi-color gradient.
3. **One hue family.** Lime green `hsl(74, …)` for surfaces; a deeper grass green
   `hsl(104–110, …)` only for primary actions. Avoid introducing unrelated hues.
4. **White, bold, shadowed type.** Text is white and heavy by default, lifted off the
   green with a *gentle* drop shadow (~28% black, soft blur). The shadow is for
   legibility, not drama — keep it subtle.
5. **Dark text only where the surface is near-white.** Inputs, code boxes, badges and
   inline messages use light backgrounds; on those, use the dark `--ink` color and
   disable the text shadow, or white text disappears.
6. **Frameless window.** The OS titlebar is disabled; we draw our own. Keep the
   custom titlebar and the rounded-corner behavior intact.

---

## 2. Design tokens

All tokens live in `:root` in `gui/src/styles.css`. **Always reference the CSS
variable**, never hard-code a raw value in a component or new rule.

### 2.1 Surface gradients

| Token | Value | Use |
|---|---|---|
| `--hi` | `hsl(74, 72%, 58%)` | top-left highlight stop |
| `--base` | `hsl(74, 62%, 48%)` | mid-surface stop |
| `--lo` | `hsl(74, 50%, 33%)` | shadowed-edge stop |
| `--anodized` | `linear-gradient(180deg, rgba(255,255,255,.08), rgba(20,30,0,.1)), radial-gradient(ellipse at 30% 25%, var(--hi) 0%, var(--base) 45%, var(--lo) 100%)` | the app "desk" background (window frame) |
| `--plate` | `linear-gradient(162deg, hsl(74,66%,76%) 0%, hsl(74,58%,65%) 55%, hsl(74,52%,55%) 100%)` | raised panels (cards, modals, unlock) |
| `--plate-rail` | `linear-gradient(180deg, hsl(74,56%,53%), hsl(74,50%,43%))` | left nav rail |
| `--plate-bar` | `linear-gradient(180deg, hsl(74,66%,62%), hsl(74,56%,49%))` | titlebar strip |

### 2.2 Solid colors

| Token | Value | Use |
|---|---|---|
| `--bg` | `hsl(74,62%,48%)` | fallback background color |
| `--surface` | `hsl(74,58%,65%)` | plate solid equivalent |
| `--surface-2` | `hsl(74,52%,58%)` | secondary surface |
| `--border` | `rgba(28,40,4,.4)` | dark hairline edges between metal parts |
| `--edge-hi` | `rgba(255,255,255,.5)` | top bevel highlight |
| `--text` | `#ffffff` | **default text** |
| `--muted` | `rgba(255,255,255,.82)` | secondary/label text (still white) |
| `--ink` | `hsl(82,60%,11%)` | **dark text for near-white surfaces only** |
| `--accent` | `hsl(104,60%,30%)` | primary action (deep grass green) |
| `--accent-hover` | `hsl(104,58%,36%)` | primary hover |
| `--accent-deep` | `hsl(110,60%,18%)` | primary border / pressed |
| `--good` | `hsl(120,55%,26%)` | success |
| `--bad` | `hsl(4,68%,42%)` | error/destructive |
| `--warn` | `hsl(36,80%,36%)` | warning / favorite star |

### 2.3 Type, shadow, geometry

| Token | Value | Use |
|---|---|---|
| `--font` | `'SF Pro Display','SF Pro Text', -apple-system, BlinkMacSystemFont, 'Inter','Segoe UI', Roboto, Helvetica, Arial, sans-serif` | all text |
| `--text-shadow` | `0 1px 4px rgba(0,0,0,.28)` | default gentle lift for white text (set on `body`) |
| `--text-shadow-strong` | `0 2px 5px rgba(0,0,0,.3)` | h1 + big stat numbers |
| `--radius` | `10px` | default control radius (cards use `12px`, window `14px`) |
| `--titlebar-h` | `38px` | custom titlebar height |

> **Fonts:** Real `SF Pro` is preferred first in the stack (Apple devices use it).
> On Windows it can't be bundled (licensing), so **Inter** is bundled as the visual
> stand-in via `@fontsource/inter` (weights 400/500/600/700/800, imported in
> `src/main.tsx`). When adding weights, import the matching `@fontsource/inter/<w>.css`.

---

## 3. Typography scale

Default body is `600 15px/1.5`. Type is intentionally **bold and large**.

| Element | Size / weight | Color | Shadow |
|---|---|---|---|
| `h1` (page title) | `28px / 800` | white | `--text-shadow-strong` |
| `h2` (card heading) | `18px / 700` | white | `--text-shadow` |
| `.stat-n` (dashboard number) | `38px / 800` | white | `--text-shadow-strong` |
| `.stat-l` (stat label) | `12px / 700`, uppercase, `0.06em` tracking | `rgba(255,255,255,.88)` | inherited |
| `.nav-brand` | `20px / 800` | white | `--text-shadow` |
| `.nav-item` | `15px / 700` | `--muted` (white on active) | inherited |
| `.tb-title` (titlebar wordmark) | `12px / 800`, `0.18em` tracking | white | `--text-shadow` |
| body / paragraphs | `15px / 600` | white / `--muted` | `--text-shadow` (global) |
| `.mono`, `.value`, code | `'SF Mono','Cascadia Code',Consolas,monospace` `12px` | context-dependent | — |

Rule of thumb: when adding a heading, make it white + bold and let the global body
shadow carry it; only override the shadow for the largest text (`--text-shadow-strong`).

---

## 4. Elevation & material recipes

Reusable shadow stacks. Copy these rather than inventing new ones.

**Raised plate** (cards, modals, unlock card, active nav item):
```css
box-shadow:
  inset 0 1px 0 rgba(255,255,255,.55),   /* top bevel highlight */
  inset 0 -2px 4px rgba(20,30,0,.16),    /* bottom inner shadow */
  0 8px 20px rgba(20,30,0,.26);          /* drop shadow onto the desk */
border: 1px solid rgba(20,30,0,.38);
```

**Convex control** (buttons, tabs, select, titlebar buttons):
```css
box-shadow:
  inset 0 1px 0 rgba(255,255,255,.5),
  inset 0 -1px 0 rgba(20,30,0,.18),
  0 2px 4px rgba(20,30,0,.22);
/* on :active, collapse to a pressed inset: */
box-shadow: inset 0 2px 5px rgba(20,30,0,.35);
```

**Recessed input** (text fields, code/JSON boxes):
```css
background: linear-gradient(180deg, hsl(74,36%,93%), hsl(74,38%,86%)); /* near-white */
color: var(--ink);
text-shadow: none;
box-shadow: inset 0 2px 4px rgba(20,30,0,.22);
```

**Corner rivets** (the four screws on `.card`) — a layered set of radial gradients in
the card `background` (before `--plate`). One corner:
```css
radial-gradient(circle at 15px 15px,
  hsl(82,35%,30%) 0 1.6px,            /* recessed hole */
  rgba(255,255,255,.55) 2.2px 3px,    /* lit rim */
  transparent 3.6px)
```
Repeat at `calc(100% - 15px) 15px`, `15px calc(100% - 15px)`, and bottom-right.

---

## 5. Component catalog

Existing classes (in `styles.css`) and how they should look. **Reuse these classes**;
add new ones only when nothing fits.

- **`.window-frame`** — the rounded (`14px`) anodized desk; full-height flex column.
  Squares its corners when `:root[data-maximized='true']`.
- **`.window-body`** — flex:1 scroll container under the titlebar.
- **`.titlebar` / `.titlebar-brand` / `.titlebar-controls` / `.tb-btn`** — custom
  chrome (see §6). `.tb-btn.close:hover` turns red.
- **`.shell`** — `210px` nav + `1fr` content grid.
- **`.nav` / `.nav-brand` / `.nav-item(.active)` / `.nav-status` / `.dot(.good/.bad)`** —
  left rail. Active item is a raised plate. `.dot.good` glows green.
- **`.content`** — scrollable page area, `28px 32px` padding.
- **`.page` / `.page-head` / `.head-actions`** — page wrapper (max-width 960) + header row.
- **`.card`** (variants `.no-pad`, `.center`) — raised plate with rivets. Primary container.
- **`.btn`** (variants `.primary`, `.danger`, `.sm`, `.full`) — convex metal. Default
  is light-green metal with white text; `.primary` is deep grass-green with `#f1ffe6`
  text; `.danger` is red.
- **`.link` / `.link.sm`** — text button in `--accent`.
- **`.field`** + `.field::placeholder` / `select` — recessed near-white input (dark ink).
- **`.stat-row` / `.stat-n` / `.stat-l`** — dashboard metrics.
- **`.banner`** — clipboard/notice strip; left accent border.
- **`.tabs` / `.tab(.active)` / `.tab-count`** — pill tabs; active is grass-green.
- **`.vault-grid` / `.vault-table` (th/td, tbody tr:hover, .selected) / `.star`** — vault list.
- **`.detail-head` / `.fld` / `.detail-actions` / `.two-col` / `.classify-note`** — detail panel.
- **`.masked` / `.revealed` / `.value`** — secret value display (monospace).
- **`.badge`** (`.good`, `.bad`, `.neutral`) — translucent pill; **dark text** (`--ink`).
- **`.inline-error(.sm)` / `.inline-ok`** — light tinted message blocks; **dark text**.
- **`.modal-backdrop` / `.modal`** — centered raised plate over a blurred scrim.
- **`.unlock-wrap` / `.unlock-card` / `.unlock-logo`** — first-run/unlock screen.
- **`.stepper` / `.stepper-item(.active)` / `.stepper-dot`** — clone wizard steps;
  inactive dots use dark ink, active dot is grass-green.
- **`.placeholder-card` / `.placeholder-icon`** — empty states (dashed border).
- **`.spinner`** — green top-border spinner.
- **`.json-box` / `.error-box`** — recessed near-white code blocks (dark ink, monospace).

### Near-white surfaces (use `--ink`, `text-shadow:none`)
`.field`, `select` options, `.json-box`, `.error-box`, `.badge` (+ variants),
`.inline-error`, `.inline-ok`, `.stepper-dot` (inactive). Everywhere else: white text.

---

## 6. Window chrome (frameless)

The native titlebar is **off**; we render our own. Don't re-enable OS decorations.

- **`gui/src-tauri/tauri.conf.json`** → window has `"decorations": false` and
  `"transparent": true` (transparency is what lets the rounded corners show).
- **`gui/src-tauri/capabilities/default.json`** must grant:
  `core:window:allow-minimize`, `…allow-toggle-maximize`, `…allow-close`,
  `…allow-start-dragging`, `…allow-is-maximized`.
- **`gui/src/components/TitleBar.tsx`** renders the strip:
  - The whole strip is the drag region via `data-tauri-drag-region`.
  - Min / maximize-or-restore / close buttons call `getCurrentWindow().minimize()`,
    `.toggleMaximize()`, `.close()`.
  - It tracks `isMaximized()` (via `onResized`) and writes
    `document.documentElement.dataset.maximized`, which drives the corner radius.
- **Rounded corners:** `14px` on `.window-frame`, set to `0` when maximized. Keep both
  the unlock state and the main shell wrapped in `.window-frame` + `<TitleBar/>`
  (see `App.tsx`) so chrome is always present.

---

## 7. File map

| Path | Role |
|---|---|
| `gui/src/styles.css` | the entire skin + tokens (single stylesheet) |
| `gui/src/main.tsx` | imports Inter weights + `styles.css` |
| `gui/src/App.tsx` | wraps unlock + shell in `.window-frame` + `<TitleBar/>`, applies `data-theme` |
| `gui/src/components/TitleBar.tsx` | custom window chrome |
| `gui/src/pages/*` | Dashboard, CloneWizard, VaultManager, Profiles, Settings |
| `gui/src/components/*` | UnlockScreen, ClipboardBanner, MaskedValue, ValidityBadge |
| `gui/src-tauri/tauri.conf.json` | frameless/transparent window config |
| `gui/src-tauri/capabilities/default.json` | window permissions |
| `gui/vite.config.ts` | dev server (note the `src-tauri` watch-ignore, §9) |

There are **two themes** via `:root[data-theme='light']` (a brighter anodized variant);
`App.tsx` sets `data-theme` from settings (`system`/`light`/`dark`). Both themes are
green — keep it that way; don't add a non-green theme.

---

## 8. Do / Don't

**Do**
- Reference tokens (`var(--…)`); keep the top-left light direction; keep type white,
  bold, gently shadowed; reuse the elevation recipes in §4; test text contrast against
  the *brightest* part of a plate (top-left), the worst case.

**Don't**
- Add textures/noise/background images; introduce new hues outside lime / grass-green;
  use white text on a near-white surface (use `--ink`); hard-code colors; re-enable the
  OS titlebar; make the drop shadow heavy/dark (keep ~28%).

---

## 9. Running it (for verification)

```bash
cd gui
npm install        # if deps not present (includes @fontsource/inter)
npm run tauri dev  # builds the Rust shell + opens the native window
```

CSS/React edits **hot-reload** instantly. Changes to `tauri.conf.json`,
`capabilities/`, or Rust (`src-tauri/`) require the dev process to rebuild.

> **Windows gotcha:** `vite.config.ts` sets `server.watch.ignored: ['**/src-tauri/**']`.
> Without it, Vite's watcher races Cargo's writes to `target/` and crashes `tauri dev`
> with `EBUSY`. Keep that ignore in place.

Because it's a native window, screenshots/automation aren't available from a headless
agent — visual sign-off needs a human looking at the window.
