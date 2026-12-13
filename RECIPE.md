# Phosphor

An amber CRT cockpit for Herdr: a near-black tube washed in warm phosphor light, thin scanlines, and every bar, list and pane edge drawn in amber. No rounded cards, no blue-gray panels — just a terminal that happens to hold your spaces, agents and tabs.

![Phosphor](preview.png)

## What you see

The window is a single column: a status bar on top, a sidebar and workspace in the middle, a key strip at the bottom. The CRT texture (`mods/phosphor/bg.png`) sits behind everything; the bars are slightly translucent so the glow and scanlines read through them.

- **Top bar (30px)** — a blinking amber block and `PHOSPHOR / HERDR` (click it for the command palette), then the active space and tab, running and blocked agent counts, live **CPU** and **RAM sparklines** (16 cells ≈ 2 minutes of history, red past 85%), the date and a large clock.
- **Sidebar (248px)** — the shipped **Spaces** list, an amber **Agents** monitor grouped by urgency (`NEEDS YOU`, `DONE`, `WORKING`, `IDLE`), with live job and folder per row, age, a status glyph and a small terminal animation. Sub-agents nest under their parent with tree lines. Click a row to focus it, right-click to peek, and the focused agent gets an accent bar. A one-line footer shows `user@local`, the branch and a status LED.
- **Tabs (34px)** — the shipped tab strip, with the active tab lit in accent amber, Files and Changes at its right edge, and an **RSS** button after them.
- **Panes** — square corners, a 1px `#4a3208` frame that turns bright amber on focus, and the shipped pane header (26px) on top.
- **Bottom strip (26px)** — real bindings read from `keys.json` (`[CMD-P] PALETTE`, `[CMD-SHIFT-L] LAYOUT`, `[CMD-,] SETTINGS`), the branch and machine, terminal count and a pulsing `READY`.

**Tech wire.** The **RSS** button opens a panel beside Files and Changes (same width, same per-space memory): feed chips across the top, one article at a time below them, and `← PREV` / `→ NEXT` to move through the reel. Click a chip to read only that feed; `Aa` opens a larger reading page, `OPEN ↗` goes to the story, and `R` toggles read mode from the panel. Five tech feeds come on first run (r/technology, Hacker News, Ars Technica, The Verge, Engadget); `+` adds any RSS or Atom URL or an `r/name` shorthand and the `×` on a chip removes one. Reddit's own RSS is tried first; when it blocks feed readers, the reader falls back to the Arctic Shift archive for the same posts. The list lives in the mod's `localStorage`, so it sticks.

Clicking and dragging work like the default layout: draggable window bars, resizable sidebar, movable panes.

## Install

Copy the two pieces into your Herdr home, then pick **Phosphor** with `Cmd-Shift-L`:

```sh
cp layouts/phosphor.json ~/.config/herdr-app/layouts/
cp -R mods/phosphor mods/phosphor-rss ~/.config/herdr-app/mods/
```

`HERDR_APP_HOME` replaces `~/.config/herdr-app` if you set it.

## Files

| Path | What it is |
| --- | --- |
| `layouts/phosphor.json` | the layout tree, the amber palette (`colors`), the background image, font and pane frame |
| `mods/phosphor/main.js` | the four bar roles: `bar`, `foot`, `side`, `agents` |
| `mods/phosphor/stats.sh` | one CPU/RAM sample for the sparklines |
| `mods/phosphor/bg.png` | the CRT backdrop (1600×1000, `cover`) |
| `mods/phosphor-rss/main.js` | the RSS button, the panel (feed chips, article reel, reading page) |
| `mods/phosphor-rss/feed.js` | RSS/Atom parsing and the Reddit archive fallback, kept separate so it runs under Node |
| `mods/phosphor-rss/mod.json` | opens from the palette as “Tech wire (RSS)” |
| `tools/generate-art.py` | regenerates `bg.png` (Python + Pillow) |

The palette is declared as theme color overrides in the layout, so the bars, the shipped mods and the terminals all follow it. Colors are amber on purpose: `#ffb000` foreground, `#ffd166` accent, `#c98a1a` muted, `#8a5c10` dim, `#9dff7a` done, `#ff5f3d` needs you, over `#080502` glass.

Terminals use **JetBrains Mono** at 16px (it ships with Herdr); the bars use it too, at 11–17px.

## CPU / RAM sparklines

`stats.sh` prints two numbers, `CPU% RAM%`:

```sh
sh mods/phosphor/stats.sh    # e.g. "27 41"
```

On macOS CPU comes from `iostat`'s live interval and RAM from `vm_stat` (active + wired + compressed). On Linux it falls back to `/proc/stat` and `MemTotal - MemAvailable`. Running `top` every few seconds cost most of a core and inflated its own reading, which is why the probe uses `iostat` instead. The mod samples every 8 seconds and keeps 16 values per gauge.

## Tech wire (RSS)

`mods/phosphor-rss` holds the tab-bar button and the panel body. The button selects and shows the `rss` child of the layout's `panel-body` stack, so it grows and shrinks with the same panel as Files and Changes and the tabs mod remembers it per space. It fetches the feed URLs directly (no proxy), parses RSS `<item>` and Atom `<entry>` blocks, and keeps the item body from `content:encoded`, `content` or `description`. The panel is a reel: one article at a time, `←` / `→` (or the arrow keys) to move, and `Aa` / `R` for a larger reading page. That preference is remembered in `phosphor.rss.read`. The feed list lives in the mod's `localStorage` (`phosphor.rss.feeds`); nothing is written to your home folder. Add a feed with its URL or an `r/name` shorthand. Reddit often blocks feed readers, so `reddit:technology` first tries `reddit.com/r/technology/.rss` and then the public Arctic Shift archive, which carries the same posts. The palette entry **Tech wire (RSS)** opens the same view as its own tab.

## License

The layout and mod code are MIT (see `LICENSE`). The CRT backdrop is generated by the included script, so it carries the same license.
