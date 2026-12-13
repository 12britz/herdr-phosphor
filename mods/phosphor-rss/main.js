// Phosphor Wire: tech RSS in the right-hand panel, beside Files and Changes.
//
// Two roles, from the layout:
//   button  the small [RSS] tab after the tab strip; opens the panel on this feed
//   panel   the feed list and reading page in the panel stack
//
// Four tech feeds ship on first run: Hacker News, Ars Technica, The Verge and
// Engadget. The list is kept in localStorage, so adding or removing a feed
// sticks. Fetching and parsing happen in the mod; no server in between.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { checking, layout, props, run, setShared, shared, theme, window } from "herdr";
import { DEFAULTS, ago, host, parse } from "./feed.js";

const STORE = "phosphor.rss.feeds";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class Wire extends View {
  init(_props, cx) {
    this.role = props()?.role ?? "panel";
    this.feeds = this.loadFeeds();
    this.items = [];
    this.titles = {};
    this.errors = {};
    this.loading = false;
    this.synced = null;
    this.filter = null;
    this.reading = null;
    this.adding = false;
    this.input = InputState.new({ placeholder: "Feed URL (RSS or Atom)" });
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
    try {
      const raw = localStorage.getItem(STORE);
      if (raw === null) return [...DEFAULTS];
      const list = JSON.parse(raw);
      return Array.isArray(list) ? list.filter((x) => typeof x === "string" && x) : [...DEFAULTS];
    } catch {
      return [...DEFAULTS];
    }
  }

  saveFeeds() {
    localStorage.setItem(STORE, JSON.stringify(this.feeds));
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
            const r = await fetch(url);
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return { url, ...parse(await r.text(), url) };
          } catch (e) {
            return { url, title: host(url), items: [], error: String(e?.message ?? e) };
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
      this.synced = new Date();
      this.loading = false;
      cx.notify();
    });
  }

  addFeed(cx) {
    let url = (this.input.value() ?? "").trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    try {
      new URL(url);
    } catch {
      return;
    }
    if (!this.feeds.includes(url)) {
      this.feeds = [...this.feeds, url];
      this.saveFeeds();
    }
    this.input.set_value("");
    this.adding = false;
    this.filter = null;
    this.refresh(cx);
  }

  removeFeed(url, cx) {
    this.feeds = this.feeds.filter((f) => f !== url);
    this.saveFeeds();
    if (this.filter === url) this.filter = null;
    delete this.errors[url];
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
    return this.titles[url] || host(url);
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
      .on_click(action)
      .child(div().truncate().child(label))
      .when(Boolean(extra), (el) => el.child(extra));
  }

  small(t, label, action) {
    return div()
      .id(`ph-rss-${label}`)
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
      .on_click(action)
      .child(label);
  }

  panel(t, cx) {
    const shown = this.filter ? this.items.filter((i) => i.feed === this.filter) : this.items;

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
      .when(this.loading, (el) => el.child(div().text_size(9.5).text_color(t.working).frames(["SYNC   ", "SYNC.  ", "SYNC.. ", "SYNC..."], 400)))
      .when(!this.loading && Boolean(this.synced), (el) => el.child(div().text_size(9.5).text_color(t.dim).child(clockOf(this.synced))))
      .child(this.small(t, "SYNC", () => this.refresh(cx)))
      .child(
        this.small(t, "+", () => {
          this.adding = !this.adding;
          if (this.adding) {
            this.input.focus();
            cx.notify();
          } else cx.notify();
        }),
      );

    const chips = h_flex()
      .id("ph-rss-chips")
      .flex_none()
      .h(29)
      .px(8)
      .gap(5)
      .items_center()
      .overflow_x_scrollbar()
      .border_b(1)
      .border_color(t.border)
      .child(this.chip(t, `ALL ${this.items.length}`, () => {
        this.filter = null;
        this.reading = null;
        cx.notify();
      }, !this.filter))
      .children(
        this.feeds.map((url) =>
          this.chip(
            t,
            this.label(url),
            () => {
              this.filter = url;
              this.reading = null;
              cx.notify();
            },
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
          .h(32)
          .px(8)
          .gap(6)
          .items_center()
          .bg(t.surface)
          .border_b(1)
          .border_color(t.border)
          .child(
            h_flex()
              .flex_1()
              .h(22)
              .px(6)
              .items_center()
              .border(1)
              .border_color(t.accent)
              .bg(t.background)
              .child(Input.new(this.input).h_full().text_size(10.5).text_color(t.foreground)),
          )
          .child(this.small(t, "ADD", () => this.addFeed(cx)))
      : null;

    const row = (item, i) =>
      h_flex()
        .id(`ph-rss-item-${i}`)
        .flex_none()
        .px(8)
        .py(6)
        .gap(8)
        .items_start()
        .border_b(1)
        .border_color("#4a320866")
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          this.reading = item;
          cx.notify();
        })
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(1)
            .child(
              h_flex()
                .gap(6)
                .items_center()
                .child(div().text_size(9).text_color(t.muted).truncate().child(item.feedTitle.toUpperCase()))
                .child(div().flex_1())
                .child(div().text_size(9).text_color(t.dim).child(ago(item.time))),
            )
            .child(div().text_size(12).text_color(t.foreground).child(item.title))
            .when(Boolean(item.summary), (el) => el.child(div().text_size(10).text_color(t.dim).truncate().child(item.summary))),
        );

    const list = v_flex()
      .id("ph-rss-list")
      .flex_1()
      .min_h(0)
      .overflow_y_scrollbar()
      .when(this.loading && shown.length === 0, (el) =>
        el.child(
          h_flex()
            .w_full()
            .p(14)
            .gap(8)
            .items_center()
            .child(div().text_size(11).text_color(t.working).frames(["|", "/", "-", "\\"], 200))
            .child(div().text_size(10).text_color(t.dim).child("TUNING THE WIRE...")),
        ),
      )
      .when(!this.loading && shown.length === 0, (el) =>
        el.child(
          v_flex()
            .w_full()
            .p(16)
            .gap(4)
            .items_center()
            .child(div().text_color(t.muted).child("NO SIGNAL"))
            .child(div().text_size(10).text_color(t.dim).child("Add a feed with + above")),
        ),
      )
      .children(shown.map(row));

    const article = this.reading
      ? v_flex()
          .id("ph-rss-read")
          .flex_1()
          .min_h(0)
          .child(
            h_flex()
              .flex_none()
              .h(26)
              .px(8)
              .gap(8)
              .items_center()
              .border_b(1)
              .border_color(t.border)
              .child(
                this.small(t, "BACK", () => {
                  this.reading = null;
                  cx.notify();
                }),
              )
              .child(div().flex_1())
              .when(Boolean(this.reading.link), (el) =>
                el.child(
                  div()
                    .id("ph-rss-open")
                    .flex_none()
                    .h(18)
                    .px(5)
                    .flex()
                    .items_center()
                    .border(1)
                    .border_color(t.accent)
                    .text_size(9.5)
                    .text_color(t.accent)
                    .cursor_pointer()
                    .hover((s) => s.bg(t.hover))
                    .on_click((_e, cx) => cx.open_url(this.reading.link))
                    .child("OPEN ↗"),
                ),
              ),
          )
          .child(
            v_flex()
              .id("ph-rss-body")
              .flex_1()
              .min_h(0)
              .overflow_y_scrollbar()
              .px(10)
              .py(9)
              .gap(7)
              .child(
                h_flex()
                  .gap(8)
                  .items_center()
                  .child(div().text_size(9).text_color(t.muted).child(this.reading.feedTitle.toUpperCase()))
                  .child(div().text_size(9).text_color(t.dim).child(ago(this.reading.time))),
              )
              .child(div().text_size(13.5).font_semibold().text_color(t.foreground).child(this.reading.title))
              .children(
                (this.reading.content || this.reading.summary || "")
                  .split(/\n{2,}/)
                  .filter(Boolean)
                  .slice(0, 40)
                  .map((p) => div().text_size(11.5).text_color(t.muted).child(p)),
              )
              .when(!this.reading.content && !this.reading.summary, (el) => el.child(div().text_size(10).text_color(t.dim).italic().child("This feed carries no body; open it in the browser."))),
          )
      : null;

    return v_flex()
      .id("ph-rss-panel")
      .size_full()
      .min_h(0)
      .bg(t.background)
      .text_color(t.foreground)
      .child(header)
      .child(chips)
      .when(Boolean(addRow), (el) => el.child(addRow))
      .child(article ?? list)
      .child(
        h_flex()
          .flex_none()
          .h(20)
          .px(8)
          .gap(8)
          .items_center()
          .border_t(1)
          .border_color(t.border)
          .child(div().text_size(9).text_color(t.dim).child(`${shown.length} ITEMS · ${this.feeds.length} FEEDS`))
          .child(div().flex_1())
          .child(div().text_size(9).text_color(t.dim).child("CLICK TO READ")),
      );
  }
}

function clockOf(d) {
  return d ? `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : "";
}
