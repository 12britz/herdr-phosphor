// Phosphor: the amber CRT bars for the Phosphor layout.
// Roles come from the layout:
//   bar   the top status bar: wordmark, space/tab, agent counts, date and clock
//   foot  the bottom key strip: real Herdr bindings, machine, branch, READY
//   side  a one-line sidebar footer: user, machine, terminal count
//
// The palette lives in layouts/phosphor.json as theme color overrides, so
// these bars read theme() and follow the layout instead of hardcoding amber.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, home, keys, props, run, spaces, terminals, theme, window } from "herdr";

const MAC = () => window()?.platform === "macos";

function pad(n) {
  return String(n).padStart(2, "0");
}

function clock(d) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function dateStamp(d) {
  const days = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  return `${days[d.getDay()]} ${pad(d.getDate())} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

// Show the binding the person actually has, not a hardcoded one.
function binding(action) {
  const k = keys().find((x) => x.action === action);
  return k?.keys ?? "";
}

function pretty(stroke) {
  if (!stroke) return "";
  return stroke
    .split("-")
    .map((part) => {
      const p = part.toLowerCase();
      if (p === "cmd" || p === "platform" || p === "super") return MAC() ? "CMD" : "SUPER";
      if (p === "ctrl" || p === "control") return MAC() ? "CTRL" : "CTRL";
      if (p === "alt" || p === "option") return MAC() ? "OPT" : "ALT";
      if (p === "shift") return "SHIFT";
      if (p.length === 1) return p.toUpperCase();
      return part.toUpperCase();
    })
    .join("-");
}

// A control on a window-drag bar: its own press, not the window's.
function own(el) {
  return el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
}

export default class Phosphor extends View {
  init(_props, cx) {
    this.role = props()?.role ?? "bar";
    this.now = new Date();
    const tick = (cx) => {
      this.now = new Date();
      cx.notify();
    };
    // Land the first tick on the minute, then keep time with no drift.
    cx.timer.after(60000 - (Date.now() % 60000) + 50, (cx) => {
      tick(cx);
      cx.timer.every(60000, tick);
    });
  }

  render() {
    const t = theme();
    switch (this.role) {
      case "foot":
        return this.foot(t);
      case "side":
        return this.side(t);
      default:
        return this.bar(t);
    }
  }

  bar(t) {
    const s = spaces().find((x) => x.active);
    const tab = s?.tabs.find((x) => x.active);
    const list = agents();
    const working = list.filter((a) => a.status === "working").length;
    const blocked = list.filter((a) => a.status === "blocked").length;
    const sev = (color) => div().flex_none().size(7).bg(color);

    const crumb = (label, value, color) =>
      h_flex().flex_none().gap(6).items_center().child(div().text_color(t.dim).child(label)).child(div().text_color(color ?? t.foreground).child(value));

    return h_flex()
      .id("phosphor-bar")
      .size_full()
      .items_center()
      .gap(14)
      .pl(MAC() ? 86 : 14)
      .pr(14)
      .bg(t.chrome)
      .border_b(1)
      .border_color("#5a3c0866")
      .text_size(15)
      .text_color(t.foreground)
      .child(
        own(h_flex())
          .id("ph-brand")
          .flex_none()
          .gap(7)
          .items_center()
          .cursor_pointer()
          .tooltip("Command palette")
          .on_click(() => run("app.palette"))
          .child(div().size(9).bg(t.accent).loop("opacity", { from: 1, to: 0.12, period: 1100 }))
          .child(div().font_weight(500).text_color(t.accent).child("PHOSPHOR"))
          .child(div().text_color(t.dim).child("/ HERDR")),
      )
      .child(div().flex_none().w(1).h(14).bg(t.border))
      .when(Boolean(s), (el) =>
        el.child(crumb("SPACE", (s.machine ? `${s.machine} / ` : "") + s.name, t.foreground)).when(Boolean(tab), (el) =>
          el.child(div().text_color(t.dim).child("/")).child(crumb("TAB", tab.name, t.muted)),
        ),
      )
      .child(div().flex_1())
      .when(working > 0, (el) => el.child(h_flex().flex_none().gap(6).items_center().child(sev(t.working)).child(div().text_color(t.working).child(`${working} RUN`))))
      .when(blocked > 0, (el) =>
        el.child(
          h_flex()
            .flex_none()
            .gap(6)
            .items_center()
            .child(div().size(7).bg(t.blocked).loop("opacity", { from: 1, to: 0.2, period: 700 }))
            .child(div().text_color(t.blocked).child(`${blocked} NEED`)),
        ),
      )
      .child(div().flex_none().w(1).h(14).bg(t.border))
      .child(div().flex_none().text_color(t.dim).child(dateStamp(this.now)))
      .child(div().flex_none().text_size(17).text_color(t.accent).child(clock(this.now)));
  }

  foot(t) {
    const s = spaces().find((x) => x.active);
    const hint = (action, label, fallback) => {
      const k = pretty(binding(action)) || fallback;
      return h_flex()
        .flex_none()
        .gap(6)
        .items_center()
        .child(div().text_color(t.accent).child(`[${k}]`))
        .child(div().text_color(t.muted).child(label));
    };
    const leds = (label, color) =>
      h_flex().flex_none().gap(6).items_center().child(div().size(7).bg(color)).child(div().text_color(t.muted).child(label));

    return h_flex()
      .id("phosphor-foot")
      .size_full()
      .items_center()
      .gap(16)
      .px(14)
      .bg(t.chrome)
      .border_t(1)
      .border_color("#5a3c0866")
      .text_size(13)
      .text_color(t.muted)
      .child(hint("app.palette", "PALETTE", "CMD-P"))
      .child(hint("layout.switch", "LAYOUT", "CMD-SHIFT-L"))
      .child(hint("app.settings", "SETTINGS", "CMD-,"))
      .child(div().flex_1())
      .when(Boolean(s?.branch), (el) => el.child(leds(s.branch, t.working)))
      .when(Boolean(s?.machine), (el) => el.child(leds(s.machine, t.done)))
      .child(leds(`${terminals().length} TTY`, t.dim))
      .child(
        h_flex()
          .flex_none()
          .gap(7)
          .items_center()
          .child(div().text_color(t.done).child("READY"))
          .child(div().size(8).bg(t.done).loop("opacity", { from: 1, to: 0.15, period: 1400 })),
      );
  }

  side(t) {
    const s = spaces().find((x) => x.active);
    const user = (home() ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "user";
    return h_flex()
      .id("phosphor-side")
      .size_full()
      .items_center()
      .gap(8)
      .px(12)
      .bg(t.chrome)
      .border_t(1)
      .border_color("#5a3c0866")
      .text_size(12.5)
      .text_color(t.dim)
      .child(div().text_color(t.muted).child(`${user}@local`))
      .child(div().flex_1())
      .when(Boolean(s?.branch), (el) => el.child(div().text_color(t.muted).truncate().child(s.branch)))
      .child(div().size(6).bg(t.done));
  }
}
