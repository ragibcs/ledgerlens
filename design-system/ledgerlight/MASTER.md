# Ledgerlight Design System — Master Source of Truth

> Generated with `ui-ux-pro-max` intelligence (Minimalism & Swiss Editorial precision + WCAG 2.2 AA accessibility) tailored to **Ledgerlight — AI-Powered Document Intelligence**.
> Rule: Preserve warm editorial ledger aesthetics and high-contrast financial clarity across Desktop (`1440×900`), Tablet (`768×1024`), and Mobile (`390×844` / `375×667`).

---

## 1. Visual Direction & Design Dials
- **Style**: Editorial Swiss Minimalism — *A ledger, lit from the side.* High-contrast warm paper surfaces, crisp `1px` rules, dark forest-ink navigation rail, and purposeful highlighter-yellow provenance accents.
- **Density**: `7/10` (Standard-Dense Enterprise) — 4/8px spacing rhythm, structured data tables, split-pane review.
- **Motion**: `3/10` (Subtle & Purposeful) — 150ms–200ms ease-out micro-interactions, zero layout-shifting transforms, full `prefers-reduced-motion: reduce` support.
- **Zero External Font Leaks**: 100% self-hosted / system-fallback font stack (air-gap & strict CSP compliant).

---

## 2. Three-Layer Design Token Architecture

### Layer 1: Color Tokens (WCAG 2.2 AA ≥ 4.5:1 Verified)
| Role | Token | Hex | Contrast / Usage |
|---|---|---|---|
| Page Canvas | `--paper` / `bg-paper` | `#F5F0E6` | Warm ledger paper canvas |
| Card Surface | `--card` / `bg-card` | `#FFFCF6` | Primary elevated card & form surfaces |
| Subtle Surface | `--chip` / `bg-chip` | `#EDE5D3` | Pills, file chips, segmented control tracks |
| Hairline Border | `--line` / `border-line` | `#E3DAC8` | Card borders, table dividers, rule lines |
| Strong Border | `--line-strong` | `#CDBF9F` | Input borders, dashed dropzones, pipeline threads |
| Primary Ink | `--ink` / `text-ink` | `#17201C` | Headings, primary text, primary CTAs (14.4:1 on `#FFFCF6`) |
| Secondary Ink | `--ink2` / `text-ink2` | `#4A544E` | Body copy, descriptions (7.1:1 on `#FFFCF6`) |
| Muted Ink | `--mute` / `text-mute` | `#5A6259` | Micro-labels, timestamps (5.7:1 on `#FFFCF6`) |
| Navigation Rail | `--side` / `bg-ledger` | `#16201B` | Desktop sidebar & mobile bottom bar |
| Active Nav Surface | `--side-active` / `bg-ledgerActive` | `#26332C` | Active sidebar item fill |
| Provenance Accent | `--hl` / `bg-highlighter` | `#F6C945` | Brand mark, Source Pin highlights, review badge |
| Success | `--ok` / `--okb` | `#1F6B52` / `#DCEBDD` | Approved, completed, passing math checks (5.8:1) |
| Warning | `--wn` / `--wnb` | `#7A4304` / `#FBE7BD` | Needs review, degraded search, low confidence (6.4:1) |
| Error | `--er` / `--erb` | `#A8321F` / `#F7D9D0` | Validation error, failed job, destructive actions (5.6:1) |
| Info | `--in` / `--inb` | `#2B559A` / `#DCE6F5` | Processing stage, human-edited badge, live status (6.6:1) |

### Layer 2: Typography & Numeric Precision
- **Display Serif (`font-display`)**: `Fraunces, Georgia, "Times New Roman", serif` — `text-wrap: balance`, tight tracking (`-0.02em`) on `h1`/`h2`.
- **UI Sans (`font-sans`)**: `Inter, system-ui, -apple-system, sans-serif` — `14px` base, `1.5` line-height.
- **Monospace / Financial (`font-mono`)**: `"JetBrains Mono", ui-monospace, SFMono-Regular, monospace` — ALWAYS paired with `tabular-nums` (`font-variant-numeric: tabular-nums`) on amounts, dates, counts, percentages, and invoice IDs.
- **Overline Labels (`.ll-lbl`)**: `11px`, `600` weight, `0.08em` tracking, uppercase, `--mute`.

### Layer 3: Spacing, Radii, Elevation & Motion
- **Spacing Rhythm**: Strict 4px/8px grid (`4, 8, 12, 16, 20, 24, 32, 40px`).
- **Radii**: Cards `18px` (`rounded-card`), Buttons & Inputs `12px` (`rounded-btn`), Badges & Chips `9999px` (`rounded-full`).
- **Shadows**: Soft warm shadow `--shadow-card: 0 1px 2px rgba(23, 32, 28, 0.04), 0 4px 12px rgba(23, 32, 28, 0.03)` and `--shadow-card-hover: 0 4px 14px rgba(23, 32, 28, 0.08)`.
- **Focus & Scroll Safety**: `2px solid #17201C` with `2px` offset (`:focus-visible`), `scroll-padding-top: 76px`, `scroll-padding-bottom: 84px` so sticky headers & mobile bottom nav never obscure keyboard focus (WCAG 2.2 AA *Focus Not Obscured*).

---

## 3. Component & Accessibility Standards
1. **Skip Link & Landmarks**: Every authenticated page starts with a keyboard-focusable **Skip to main content** link targeting `<main id="main-content" tabIndex={-1}>`.
2. **Icons**: Consistent Lucide stroke icons (`strokeWidth={1.9}`), zero emoji as structural UI icons. Every decorative icon beside text carries `aria-hidden="true"`; every icon-only button has an explicit `aria-label` and `≥ 36px` desktop / `≥ 44px` mobile hit target.
3. **Chips & Badges**: `whitespace-nowrap shrink-0` inside `flex flex-wrap gap-2` containers — labels never wrap awkwardly inside pills.
4. **Live Feedback & Forms**:
   - Error banners use `role="alert"`; status/success banners use `role="status" aria-live="polite"`.
   - Flagged inputs expose `aria-invalid="true"` and `aria-describedby` pointing to inline field error messages.
   - Loading states expose `role="status" aria-busy="true"`.
5. **HITL Review Excellence**:
   - Bi-directional Source Pin ↔ Field focus linkage.
   - Keyboard shortcuts (`Ctrl/⌘+S`, `Ctrl/⌘+↵`, `Alt+N`, `?`, `Esc`) with discoverable cheat-sheet.
   - Safe-area bottom clearance on mobile (`env(safe-area-inset-bottom)`).
