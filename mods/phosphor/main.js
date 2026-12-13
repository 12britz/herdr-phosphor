// Phosphor: the amber CRT bars for the Phosphor layout.
// Roles come from the layout:
//   bar     the top status bar: wordmark, space/tab, agent counts, date and clock
//   foot    the bottom key strip: real Herdr bindings, machine, branch, READY
//   side    a one-line sidebar footer: user, machine, terminal count
//   agents  the sidebar agent monitor: urgency order, status words, ages and a
//           small amber animation per state
//
// The palette lives in layouts/phosphor.json as theme color overrides, so
// these bars read theme() and follow the layout instead of hardcoding amber.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, appHome, checking, exec, home, keys, props, run, setAgentOrder, spaces, terminals, theme, window } from "herdr";

const MAC = () => window()?.platform === "macos";

// CPU / RAM come from stats.sh beside this file, so the probe is testable
// on its own and this module stays about rendering.
const STATS_SH = () => `${appHome()}/mods/phosphor/stats.sh`;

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

// How long an agent has been in its state, for the monitor's right column.
function age(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// A control on a window-drag bar: its own press, not the window's.
function own(el) {
  return el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
}

export default class Phosphor extends View {
  init(_props, cx) {
    this.role = props()?.role ?? "bar";
    this.now = new Date();
    this.cpu = 0;
    this.ram = 0;
    this.cpuHist = new Array(16).fill(0);
    this.ramHist = new Array(16).fill(0);
    this.busy = false;
    if (this.role === "bar") {
      // Redraw only when the shown minute changes; 5s is plenty to catch it.
      cx.timer.every(5000, (cx) => {
        const d = new Date();
        if (clock(d) !== clock(this.now)) {
          this.now = d;
          cx.notify();
        }
      });
      // Sample the machine now, then every 8s (16 cells ≈ 2 minutes of history).
      if (!checking()) {
        this.sample(cx);
        cx.timer.every(8000, (cx) => this.sample(cx));
      }
    }
    // The monitor only shows ages; live agent changes redraw it on their own.
    if (this.role === "agents") {
      cx.timer.every(15000, (cx) => {
        if (window()?.visible) cx.notify();
      });
    }
  }

  sample(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", [STATS_SH()], { timeout: 5000 });
        const [cpu, ram] = r.stdout.trim().split(/\s+/).map(Number);
        if (Number.isFinite(cpu)) {
          this.cpu = cpu;
          this.cpuHist = [...this.cpuHist.slice(1), cpu];
        }
        if (Number.isFinite(ram)) {
          this.ram = ram;
          this.ramHist = [...this.ramHist.slice(1), ram];
        }
      } catch {}
      this.busy = false;
      cx.notify();
    });
  }

  render() {
    const t = theme();
    switch (this.role) {
      case "foot":
        return this.foot(t);
      case "side":
        return this.side(t);
      case "agents":
        return this.agentsPane(t);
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
    const spark = (hist, color) =>
      h_flex()
        .flex_none()
        .items_end()
        .gap(2)
        .h(16)
        .children(
          hist.map((v) =>
            div()
              .w(3)
              .h(Math.max(2, Math.round((v / 100) * 16)))
              .bg(v >= 85 ? t.blocked : color),
          ),
        );
    const gauge = (label, value, hist, color, hint) =>
      h_flex()
        .flex_none()
        .gap(7)
        .items_center()
        .tooltip(hint)
        .text_size(13)
        .child(div().text_size(11).text_color(t.dim).child(label))
        .child(spark(hist, color))
        .child(div().w(32).text_color(value >= 85 ? t.blocked : color).child(`${value}%`));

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
      .child(gauge("CPU", Math.round(this.cpu), this.cpuHist, t.accent, "CPU busy (user + system), last 2 minutes"))
      .child(gauge("RAM", Math.round(this.ram), this.ramHist, t.muted, "Memory in use"))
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

  // The sidebar agent monitor. It keeps the shipped agents list's job (click to
  // focus, right-click to peek) but sorts by urgency and gives every state a
  // small amber animation instead of an icon.
  agentsPane(t) {
    const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
    const WORD = {
      blocked: ["NEED", t.blocked],
      done: ["DONE", t.done],
      working: ["WORK", t.working],
      idle: ["IDLE", t.idle ?? t.dim],
    };
    const list = [...agents()].sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        (RANK[b.status] ?? 0) - (RANK[a.status] ?? 0) ||
        (a.since ?? 0) - (b.since ?? 0) ||
        b.seq - a.seq,
    );
    // agent.next follows what the monitor shows.
    setAgentOrder(list.map((a) => a.address));
    const now = Date.now();
    const tabs = new Map(spaces().flatMap((s) => s.tabs.map((tab) => [tab.id, tab])));
    const blocked = list.filter((a) => a.status === "blocked").length;
    const working = list.filter((a) => a.status === "working").length;

    // A vintage terminal ticker: a spinning line while it works, a blinking
    // bang when it needs you, a settled dot when it finished, a dim centre dot
    // when it rests. No timer: .frames and .loop animate without redrawing.
    const glyph = (a) => {
      const cell = () => div().flex_none().w(12).text_center().text_size(12);
      if (a.status === "working") return cell().font_semibold().text_color(t.working).frames(["|", "/", "-", "\\"], 240);
      if (a.status === "blocked") return cell().font_bold().text_color(t.blocked).frames(["!", " "], 700);
      if (a.status === "done") return cell().text_color(t.done).child("▪");
      return cell().text_color(t.idle ?? t.dim).child("·");
    };

    const icon = (a) => {
      const p = a.program;
      if (!p?.icon) return null;
      return p.tint ? svg(p.icon).size(12).flex_none().text_color(t.muted) : image(p.icon).w(12).h(12).flex_none();
    };

    const row = (a) => {
      const [word, color] = WORD[a.status] ?? ["--", t.dim];
      const tab = tabs.get(a.tab);
      const name = tab?.named ? tab.name : a.pane_name ?? a.program?.name ?? a.app ?? "agent";
      const wait = a.since ? age(now - a.since) : "";
      const pic = icon(a);
      return h_flex()
        .id(`ph-ag-${a.address}`)
        .h(27)
        .flex_none()
        .px(8)
        .gap(7)
        .items_center()
        .when(a.focused, (el) => el.bg(t.selected))
        .when(a.status === "blocked", (el) => el.bg(t.blocked + "14"))
        .hover((s) => s.bg(t.hover))
        .cursor_pointer()
        .tooltip(`${a.space_name}${tab?.named ? ` · ${tab.name}` : ""}\n${a.status.toUpperCase()}${wait ? ` for ${wait}` : ""}\n${a.address}`)
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .on_mouse_down("right", () => run("terminal.peek", { terminal: a.address }))
        .child(glyph(a))
        .when(Boolean(pic), (el) => el.child(pic))
        .child(div().flex_1().min_w(0).truncate().text_color(a.status === "idle" ? t.muted : t.foreground).child(name))
        .child(div().flex_none().text_size(10).font_semibold().text_color(color).child(word))
        .child(div().flex_none().w(30).text_size(10).text_right().text_color(t.dim).child(wait));
    };

    return v_flex()
      .id("phosphor-agents")
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(12.5)
      .text_color(t.foreground)
      .child(
        h_flex()
          .flex_none()
          .h(24)
          .px(8)
          .gap(8)
          .items_center()
          .child(div().text_size(10).text_color(t.dim).child("AGENTS"))
          .child(div().flex_1())
          .when(blocked > 0, (el) => el.child(div().text_size(10).text_color(t.blocked).child(`! ${blocked}`)))
          .when(working > 0, (el) => el.child(div().text_size(10).text_color(t.working).child(`| ${working}`)))
          .child(div().text_size(10).text_color(t.dim).child(String(list.length)))
          .child(div().w(7).text_size(10).text_color(t.accent).frames(["▌", " "], 900)),
      )
      .child(div().flex_none().h(1).bg("#5a3c0866"))
      .child(
        v_flex()
          .id("ph-agents-list")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .when(list.length === 0, (el) =>
            el.child(
              v_flex()
                .w_full()
                .py(22)
                .gap(4)
                .items_center()
                .justify_center()
                .child(div().text_color(t.muted).loop("opacity", { from: 1, to: 0.3, period: 2600 }).child("NO SIGNAL"))
                .child(div().text_size(10).text_color(t.dim).child("waiting for agents")),
            ),
          )
          .children(list.map(row)),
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
