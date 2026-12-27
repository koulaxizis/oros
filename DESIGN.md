# DESIGN.md — orOS

Design language for orOS (useoros.online): the shell, every app, the installers' screens and the download page. Source of truth: OROS_BIBLE.md (Part VII UI standards, rules R32/R33, Part III app registry). Where this file and the Bible differ, the Bible wins and this file gets fixed.

## Identity

- "A static operating system in your browser": Linux-desktop feel, offline-first, mobile-first, free and open for anyone.
- Logo: gold triangle in the skin gold `#d4af37` (decision of Christos, 2026-10-31: the logo follows the skin; the older logo gold `#c8a96e` is retired). The PNG icons are built from `icon.svg` by `node tools/brand-icons.js` (app, add-on and orOS Android launcher/splash icons) and `node tools/solo-icons.js` (single apps); never edit them by hand.
- Public product: nothing tied to Christos, Glarolykoi or his accounts unless he asks.

## Skins and theme

- Default: skin `oros`, theme dark (`<html data-skin="oros" data-theme="dark">`). Light theme always available.
- `oros` dark: `--bg #14120d`, `--bg-desktop #1a1712`, `--bar-bg rgba(20,18,13,.93)`, `--text #f0ead9`, `--text-dim #a89f8a`, `--accent #d4af37`, `--accent-hover #ecc75f`, `--accent-soft rgba(212,175,55,.20)`, `--panel-bg #1d1a13`, `--border #322d20`, `--shadow rgba(0,0,0,.50)`.
- `oros` light: `--bg #faf7ef`, `--text #241f14`, `--accent #b8860b`, `--panel-bg #ffffff`, `--border #ddd5c0`.
- Other skins (Adwaita, Lumo violet, Ubuntu, Fedora, Mint, Arch, Debian, elementary, Tux, Manjaro, openSUSE, NixOS, Gentoo, Pop!_OS) are full palettes. Apps never hard-code colours: they inherit the skin through `inheritPalette` / `watchPalette`.
- Manifest theme colour `#1b1a18`, background `#14120d` (the splash).

## Typography

- Nunito, self-hosted woff2 (400–800): Latin, Latin Extended, Cyrillic, Vietnamese. No web-font services.
- Nunito has no Greek, upstream either. Greek and polytonic Greek come from M PLUS Rounded 1c (OFL 1.1, rounded like Nunito), subset to U+0370–03FF and U+1F00–1FFF and declared under the family name "Nunito" with `unicode-range` and `size-adjust: 95%` at all five weights (600 reuses the Bold file, as the font has no SemiBold). `tests/fonts-cmap.test.js` checks the coverage of every file.
- Apps that offer user fonts (Atelier, Layout) use their own offline font sets; the shell font stays Nunito.

## Layout and components

- Shell: taskbar, start menu with Linux-style categories (Office, Creativity, Games, Sound, Accessories, Fun), CSS-gradient wallpapers, optional Dock.
- Popups centred (R32): native `<dialog>` with `margin: auto`, or a fixed overlay with a centred panel; long content scrolls inside. Context menus stay at the pointer.
- All dialogs and file handling go through `dialogs.js` / `orosDialog` (R33).
- Icons: inline SVG with viewBox and explicit size.
- Toasts bottom-right by default, max 5, undo toasts ≥ 8 s. Notifications (inbox, bell) are a different thing from toasts.
- Scrollbars 10px, pill thumb, hover in the accent.
- `[hidden]{display:none!important}` is the last rule of every app stylesheet.

## Mobile and input

- Touch targets ≥ 44px, safe-area insets, breakpoints 480/420/360; long-press 450ms mirrors right-click.
- Toolbars wider than the phone scroll sideways, never clip.
- Desktop ≥ 1024px may split views.

## Behaviour

- Autosave (debounced, no Save buttons for settings). Delete = danger styling plus an Undo toast rather than confirmations.
- Bilingual EN/EL in every release (help and What's new included), only these two; other languages only from volunteer packs (docs/translate); EL dates ηη/μμ/εεεε.
- Never key CSS or JS on localised text.

## Public pages (welcome, download, media kit, support)

Rules from the design exchange between the projects (2026-12-23); each project keeps its own colours.

- Picture first: before a visible change, render it at desktop and mobile in dark and light (four screenshots) and decide from the pictures (koulaxizis-8).
- Text never sits over a picture: picture and text side by side, or stacked on phones (split layout).
- Status is an icon plus a word (✓ Available, ◔ Beta, ◷ Coming soon), never colour alone (waymark-2).
- Known limits are said plainly in a `.note` (accent left edge, "Known limits:" / "Γνωστά όρια:"): what is unsigned, in testing or missing (soffitta-5).
- One highlighted phrase per page at most: a marker stroke in the accent under 2-3 words of the headline (`h1 mark`), plain underline in forced colours (soffitta-1).
- Downloads: the visitor's own system first with its file as the main button (`download/os-first.js`, reads only the browser's own platform), and a closed "First time opening it?" under each download with the clicks past the unsigned-app warning (soffitta-2, soffitta-3).
- Every language at its own address when it matters to search engines: `el/welcome/` is made from `welcome/index.html` by `tools/site-gen.js`, never edited by hand; `llms.txt` comes from `apps.json` and the guides the same way.
- Video only on a press: a button opens the one shared video dialog (`#tour-dlg` on `welcome/`), `preload="none"`, controls, captions burned in, never autoplay or a background video.

## Do / don't

- Do: warm dark gold desktop, clear app icons, calm motion that respects `prefers-reduced-motion`.
- Don't: external CDNs or trackers, Google dependencies, per-app colour schemes that ignore the skin, off-centre popups.
