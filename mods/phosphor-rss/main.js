// Phosphor Wire: tech RSS as a reel in the right-hand panel.
//
// Two roles, from the layout:
//   button  the small [RSS] tab after the tab strip; opens the panel on this feed
//   panel   one article at a time, with ← / → arrows and a larger read mode
//
// Five tech feeds ship on first run: Hacker News, Ars Technica, The Verge,
// Engadget and r/technology. The list is kept in localStorage, so adding or
// removing a feed sticks. Fetching and parsing happen in the mod; no server in
// between. Reddit goes through its own RSS when the network allows it and the
// Arctic Shift archive when Reddit blocks feed readers.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { checking, layout, props, run, setShared, shared, theme, window } from "herdr";
import { DEFAULTS, ago, feedLabel, host, parse, parseReddit, redditApi, redditSub } from "./feed.js";

const STORE = "phosphor.rss.feeds";
const SEEN = "phosphor.rss.defaults";
const READ = "phosphor.rss.read";

const wait = (cx, ms) => new Promise((done) => cx.timer.after(ms, done));

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// A link, or the title when a feed gives none; the reel remembers this.
function keyOf(item) {
  return item?.link || item?.title || "";
}

function clockOf(d) {
  return d ? `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : "";
}

export default class Wire extends View {
  init(_props, cx) {
    this.role = props()?.role ?? "panel";
    this.feeds = this.loadFeeds();
    this.items = [];
    this.titles = {};
    this.errors = {};
    this.cache = {};
    this.loading = false;
    this.synced = null;
    this.filter = null;
    this.current = null;
    this.adding = false;
    this.read = localStorage.getItem(READ) === "1";
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Feed URL, or r/technology" });
    this.input.on("submit", (_e, cx) => this.addFeed(cx));
    // The tab mod remembers the panel per space only for the ids it is told
    // about; teach it "rss" so switching spaces brings this panel back too.
    if (this.role === "button" && !checking()) {
      const enabled = shared("workspace.panels");
      const list = Array.isArray(enabled) ? enabled : ["files", "changes"];
      if (!list.includes("rss")) setShared("workspace.panels", [...list, "rss"]);
    }
    if (checking()) return;
    this.refresh(cx);
    // Feeds move slowly; a quarter of an hour is plenty while the window is up.
    cx.timer.every(900000, (cx) => {
      if (window()?.visible) this.refresh(cx);
    });
  }

  loadFeeds() {
    let list;
    try {
      const raw = localStorage.getItem(STORE);
      if (raw === null) list = [...DEFAULTS];
      else {
        const saved = JSON.parse(raw);
        list = Array.isArray(saved) ? saved.filter((x) => typeof x === "string" && x) : [...DEFAULTS];
      }
    } catch {
      list = [...DEFAULTS];
    }
    // Feeds that shipped after a saved list arrive once; removing one keeps it gone.
    let seen = [];
    try {
      const raw = localStorage.getItem(SEEN);
      seen = raw ? JSON.parse(raw) : [];
    } catch {}
    if (!Array.isArray(seen)) seen = [];
    const fresh = DEFAULTS.filter((url) => !seen.includes(url) && !list.includes(url));
    if (fresh.length) list = [...fresh, ...list];
    if (!checking() && (fresh.length || localStorage.getItem(SEEN) === null)) {
      localStorage.setItem(STORE, JSON.stringify(list));
      localStorage.setItem(SEEN, JSON.stringify(DEFAULTS));
    }
    return list;
  }

  saveFeeds() {
    localStorage.setItem(STORE, JSON.stringify(this.feeds));
  }

  // The feed filter, newest first.
  shown() {
    return this.filter ? this.items.filter((i) => i.feed === this.filter) : this.items;
  }

  // Where the current article sits in that list (-1 when it went away).
  at() {
    const list = this.shown();
    const i = list.findIndex((x) => keyOf(x) === this.current);
    return i >= 0 ? i : 0;
  }

  step(by, cx) {
    const list = this.shown();
    if (!list.length) return;
    const next = (this.at() + by + list.length) % list.length;
    this.current = keyOf(list[next]);
    this.scroll.scroll_to_item(0);
    cx.notify();
  }

  focus(cx) {
    this.handle.focus();
    cx.notify();
  }

  toggleRead(cx) {
    this.read = !this.read;
    localStorage.setItem(READ, this.read ? "1" : "0");
    cx.notify();
  }

  jump(feed, cx) {
    this.filter = feed;
    this.current = keyOf(this.shown()[0]);
    this.scroll.scroll_to_item(0);
    cx.notify();
  }

  // One feed. Reddit tries its own RSS first, then the Arctic Shift archive:
  // Reddit often answers feed readers with a block page while the posts are public.
  async loadFeed(url, pause) {
    const sub = redditSub(url);
    if (!sub) {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return parse(await r.text(), url);
    }
    const key = `reddit:${sub}`;
    let last = null;
    try {
      const r = await fetch(`https://www.reddit.com/r/${sub}/.rss`, {
        headers: {
          "User-Agent": "herdr-phosphor/1.0 (RSS reader)",
          Accept: "application/atom+xml, application/rss+xml;q=0.9, */*;q=0.8",
        },
      });
      if (r.ok) {
        const feed = parse(await r.text(), key);
        if (feed.items.length) {
          feed.title = `r/${sub}`;
          for (const item of feed.items) item.feedTitle = feed.title;
          return feed;
        }
      }
      last = new Error(`HTTP ${r.status}`);
    } catch (e) {
      last = e;
    }
    for (let i = 0; i < 3; i += 1) {
      try {
        const r = await fetch(redditApi(sub), { headers: { Accept: "application/json" } });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const feed = parseReddit(await r.json(), sub, key);
        if (feed.items.length) return feed;
        throw new Error("No posts");
      } catch (e) {
        last = e;
        await pause(800 + i * 700);
      }
    }
    throw last ?? new Error("Reddit feed unavailable");
  }

  refresh(cx) {
    if (this.loading) return;
    if (!this.feeds.length) {
      this.items = [];
      this.errors = {};
      this.synced = new Date();
      cx.notify();
      return;
    }
    this.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const results = await Promise.all(
        this.feeds.map(async (url) => {
          try {
            const feed = await this.loadFeed(url, (ms) => wait(cx, ms));
            this.cache[url] = { title: feed.title, items: feed.items };
            return { url, ...feed };
          } catch (e) {
            // A feed that fails once should not empty the panel: keep the last
            // good copy and let the error mark in the header say it is stale.
            const old = this.cache[url];
            return {
              url,
              title: old?.title ?? feedLabel(url),
              items: old?.items ?? [],
              error: String(e?.message ?? e),
            };
          }
        }),
      );
      const items = [];
      const errors = {};
      const titles = {};
      for (const r of results) {
        if (r.error) errors[r.url] = r.error;
        titles[r.url] = r.title;
        items.push(...r.items);
      }
      items.sort((a, b) => b.time - a.time);
      this.items = items;
      this.errors = errors;
      this.titles = titles;
      // Keep the article on screen if the feed still carries it.
      const list = this.filter ? items.filter((i) => i.feed === this.filter) : items;
      if (!list.some((i) => keyOf(i) === this.current)) this.current = keyOf(list[0]);
      this.synced = new Date();
      this.loading = false;
      cx.notify();
    });
  }

  addFeed(cx) {
    const raw = (this.input.value() ?? "").trim();
    if (!raw) return;
    let url = raw;
    const sub =
      /^reddit:([a-z0-9_]+)$/i.exec(raw)?.[1] ??
      /^r\/([a-z0-9_]+)$/i.exec(raw)?.[1] ??
      /reddit\.com\/r\/([a-z0-9_]+)/i.exec(raw)?.[1];
    if (sub) url = `reddit:${sub.toLowerCase()}`;
    else {
      if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
      try {
        new URL(url);
      } catch {
        return;
      }
    }
    if (!this.feeds.includes(url)) {
      this.feeds = [...this.feeds, url];
      this.saveFeeds();
    }
    this.input.set_value("");
    this.adding = false;
    this.filter = null;
    this.current = null;
    this.refresh(cx);
  }

  removeFeed(url, cx) {
    this.feeds = this.feeds.filter((f) => f !== url);
    this.saveFeeds();
    if (this.filter === url) this.filter = null;
    delete this.errors[url];
    if (!this.items.some((i) => i.feed === url && keyOf(i) === this.current)) this.current = null;
    this.refresh(cx);
  }

  togglePanel() {
    const panel = find(layout(), "panel");
    const body = find(layout(), "panel-body");
    if (panel && !panel.hidden && body?.active === "rss") run("layout.hide", { id: "panel" });
    else {
      run("layout.select", { stack: "panel-body", child: "rss" });
      run("layout.show", { id: "panel" });
    }
  }

  render(cx) {
    const t = theme();
    return this.role === "button" ? this.button(t) : this.panel(t, cx);
  }

  button(t) {
    const panel = find(layout(), "panel");
    const body = find(layout(), "panel-body");
    const on = Boolean(panel && !panel.hidden && body?.active === "rss");
    return h_flex()
      .id("ph-rss")
      .size_full()
      .items_center()
      .justify_center()
      .gap(6)
      .bg(on ? t.selected : t.chrome)
      .border_l(1)
      .border_color(t.border)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip("Tech wire: RSS beside Files and Changes")
      .on_click(() => this.togglePanel())
      .child(div().text_size(10).text_color(on ? t.accent : t.dim).child("RSS"))
      .child(div().text_size(10).text_color(t.accent).frames(["●", " "], 1200));
  }

  label(url) {
    return this.titles[url] || feedLabel(url);
  }

  chip(t, label, action, active, extra = null) {
    return h_flex()
      .id(`ph-rss-chip-${label}`)
      .flex_none()
      .h(21)
      .px(6)
      .gap(5)
      .items_center()
      .border(1)
      .border_color(active ? t.accent : t.border)
      .bg(active ? t.selected : t.surface)
      .text_size(10)
      .text_color(active ? t.foreground : t.muted)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        this.focus(cx);
        action(cx);
      })
      .child(div().truncate().child(label))
      .when(Boolean(extra), (el) => el.child(extra));
  }

  small(t, label, action, on = false) {
    return div()
      .id(`ph-rss-${label}`)
      .flex_none()
      .h(18)
      .px(5)
      .flex()
      .items_center()
      .border(1)
      .border_color(on ? t.accent : t.border)
      .text_size(9.5)
      .text_color(on ? t.accent : t.muted)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action(cx);
      })
      .child(label);
  }

  // A reel arrow: big enough to hit, labelled with the word as well as the rune.
  arrow(t, label, rune, action, hint) {
    return h_flex()
      .id(`ph-rss-${label}`)
      .flex_none()
      .h(26)
      .px(8)
      .gap(6)
      .items_center()
      .border(1)
      .border_color(t.border)
      .text_size(10.5)
      .text_color(t.muted)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(hint)
      .on_click((_e, cx) => {
        this.focus(cx);
        action(cx);
      })
      .child(div().text_size(12).text_color(t.accent).child(rune))
      .child(label);
  }

  // The words a feed gives us, with tag fragments and "Comments" left out.
  prose(item) {
    const pick = item.content && item.content.length > 60 ? item.content : item.summary;
    return String(pick ?? "")
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter((p) => p && !/^(comments?|read the full story.*)$/i.test(p));
  }

  panel(t, cx) {
    const list = this.shown();
    const at = this.at();
    const item = list[at] ?? null;
    const read = this.read;
    const pad = read ? 14 : 10;
    const broken = Object.keys(this.errors).length;

    const header = h_flex()
      .flex_none()
      .h(24)
      .px(8)
      .gap(6)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .child(div().text_size(10).text_color(t.dim).child("WIRE"))
      .child(div().text_size(10).text_color(t.accent).frames(["●", " "], 1200))
      .child(div().flex_1())
      .when(broken > 0, (el) =>
        el.child(
          div()
            .flex_none()
            .text_size(9.5)
            .text_color(t.blocked)
            .tooltip(Object.entries(this.errors).map(([u, e]) => `${feedLabel(u)}: ${e}`).join("\n"))
            .child(`${broken}!`),
        ),
      )
      .when(this.loading, (el) => el.child(div().text_size(9.5).text_color(t.working).frames(["SYNC   ", "SYNC.  ", "SYNC.. ", "SYNC..."], 400)))
      .when(!this.loading && Boolean(this.synced), (el) => el.child(div().text_size(9.5).text_color(t.dim).child(clockOf(this.synced))))
      .child(this.small(t, "Aa", (cx) => this.toggleRead(cx), read))
      .child(this.small(t, "SYNC", (cx) => this.refresh(cx)))
      .child(
        this.small(t, "+", (cx) => {
          this.adding = !this.adding;
          if (this.adding) this.input.focus();
          cx.notify();
        }),
      );

    const chips = read
      ? null
      : h_flex()
          .id("ph-rss-chips")
          .flex_none()
          .h(28)
          .px(8)
          .gap(5)
          .items_center()
          .overflow_x_scrollbar()
          .border_b(1)
          .border_color(t.border)
          .child(this.chip(t, `ALL ${this.items.length}`, (cx) => this.jump(null, cx), !this.filter))
          .children(
            this.feeds.map((url) =>
              this.chip(
                t,
                this.label(url),
                (cx) => this.jump(url, cx),
                this.filter === url,
                div()
                  .id(`ph-rss-x-${url}`)
                  .text_size(10)
                  .text_color(this.errors[url] ? t.blocked : t.dim)
                  .cursor_pointer()
                  .tooltip(this.errors[url] ? `Failed: ${this.errors[url]}` : "Remove feed")
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    this.removeFeed(url, cx);
                  })
                  .child("×"),
              ),
            ),
          );

    const addRow = this.adding
      ? h_flex()
          .flex_none()
          .h(34)
          .px(8)
          .gap(6)
          .items_center()
          .bg(t.surface)
          .border_b(1)
          .border_color(t.border)
          .child(
            h_flex()
              .flex_1()
              .h(23)
              .px(6)
              .items_center()
              .border(1)
              .border_color(t.accent)
              .bg(t.background)
              .child(Input.new(this.input).h_full().text_size(10.5).text_color(t.foreground)),
          )
          .child(this.small(t, "ADD", (cx) => this.addFeed(cx)))
      : null;

    // One article, filling the panel. The reading page is the reel.
    const article = item
      ? v_flex()
          .id("ph-rss-article")
          .w_full()
          .px(pad)
          .pt(read ? 16 : 11)
          .pb(20)
          .gap(read ? 11 : 8)
          .child(
            h_flex()
              .gap(7)
              .items_center()
              .child(div().text_size(9.5).text_color(t.accent).truncate().child(item.feedTitle.toUpperCase()))
              .child(div().text_size(9.5).text_color(t.dim).child(ago(item.time)))
              .child(div().flex_1())
              .when(Boolean(item.link), (el) =>
                el.child(
                  div()
                    .id("ph-rss-open")
                    .flex_none()
                    .h(18)
                    .px(5)
                    .flex()
                    .items_center()
                    .border(1)
                    .border_color(t.border)
                    .text_size(9.5)
                    .text_color(t.muted)
                    .cursor_pointer()
                    .hover((s) => s.bg(t.hover).text_color(t.foreground))
                    .tooltip("Open the full story in your browser")
                    .on_click((_e, cx) => cx.open_url(item.link))
                    .child("OPEN ↗"),
                ),
              ),
          )
          .child(
            div()
              .text_size(read ? 17.5 : 15)
              .font_semibold()
              .line_height(read ? "23px" : "20px")
              .text_color(t.foreground)
              .child(item.title),
          )
          .when(read, (el) => el.child(div().flex_none().h(1).w_full().bg("#5a3c0866")))
          .children(
            this.prose(item).map((p) =>
              div()
                .text_size(read ? 13.5 : 12.5)
                .line_height(read ? "21px" : "19px")
                .text_color(read ? t.foreground : t.muted)
                .child(p),
            ),
          )
          .when(this.prose(item).length === 0, (el) =>
            el.child(
              div()
                .text_size(read ? 13 : 11.5)
                .line_height(read ? "20px" : "18px")
                .text_color(t.dim)
                .italic()
                .child(
                  item.link
                    ? "This feed carries a headline only. OPEN ↗ reads the story on the site."
                    : "This feed carries a headline only.",
                ),
            ),
          )
          .when(Boolean(item.link), (el) =>
            el.child(
              h_flex()
                .pt(4)
                .child(
                  div()
                    .id("ph-rss-read-on")
                    .flex_none()
                    .h(24)
                    .px(8)
                    .flex()
                    .items_center()
                    .gap(6)
                    .border(1)
                    .border_color(t.border)
                    .text_size(10)
                    .text_color(t.muted)
                    .cursor_pointer()
                    .hover((s) => s.bg(t.hover).text_color(t.foreground))
                    .on_click((_e, cx) => cx.open_url(item.link))
                    .child("READ ON")
                    .child(div().text_size(9.5).text_color(t.dim).truncate().child(host(item.link).toUpperCase())),
                ),
            ),
          )
      : null;

    const empty = this.loading
      ? h_flex()
          .w_full()
          .p(16)
          .gap(8)
          .items_center()
          .child(div().text_size(11).text_color(t.working).frames(["|", "/", "-", "\\"], 200))
          .child(div().text_size(10).text_color(t.dim).child("TUNING THE WIRE..."))
      : v_flex()
          .w_full()
          .p(18)
          .gap(5)
          .items_center()
          .child(div().text_color(t.muted).loop("opacity", { from: 1, to: 0.35, period: 2400 }).child("NO SIGNAL"))
          .child(div().text_size(10).text_color(t.dim).child(this.feeds.length ? "SYNC to try again, or + adds a feed" : "Add a feed with + above"));

    const body = v_flex()
      .id("ph-rss-page")
      .flex_1()
      .min_h(0)
      .overflow_y_scrollbar()
      .track_scroll(this.scroll)
      .on_mouse_down("left", (_e, cx) => this.focus(cx))
      .child(article ?? empty);

    const footer = h_flex()
      .flex_none()
      .h(30)
      .px(8)
      .gap(6)
      .items_center()
      .border_t(1)
      .border_color(t.border)
      .child(this.arrow(t, "PREV", "←", (cx) => this.step(-1, cx), "Previous article (left arrow)"))
      .child(div().flex_1())
      .child(div().text_size(9.5).text_color(t.dim).child(list.length ? `${at + 1} / ${list.length}` : "0 / 0"))
      .child(div().flex_1())
      .child(this.arrow(t, "NEXT", "→", (cx) => this.step(1, cx), "Next article (right arrow)"));

    return v_flex()
      .id("ph-rss-panel")
      .size_full()
      .min_h(0)
      .bg(t.background)
      .text_color(t.foreground)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "left" || k === "j" || k === "p") this.step(-1, cx);
        else if (k === "right" || k === "k" || k === "n") this.step(1, cx);
        else if (k === "o") {
          const it = this.shown()[this.at()];
          if (it?.link) cx.open_url(it.link);
        } else if (k === "r") this.toggleRead(cx);
        else if (k === "escape") {
          run("layout.hide", { id: "panel" });
          cx.notify();
        } else return;
        cx.stop_propagation();
      })
      .child(header)
      .when(Boolean(chips), (el) => el.child(chips))
      .when(Boolean(addRow), (el) => el.child(addRow))
      .child(body)
      .child(footer)
      .child(
        h_flex()
          .flex_none()
          .h(17)
          .px(8)
          .gap(8)
          .items_center()
          .border_t(1)
          .border_color("#3a260833")
          .child(div().text_size(8.5).text_color(t.dim).child(read ? "READ MODE · R NORMAL · ESC CLOSES" : "← → BROWSE · R READS · O OPENS"))
          .child(div().flex_1())
          .child(div().text_size(8.5).text_color(t.dim).child(`${this.feeds.length} FEEDS`)),
      );
  }
}
