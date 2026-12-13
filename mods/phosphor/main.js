// Phosphor: the amber CRT bars for the Phosphor layout.
// Roles come from the layout:
//   bar     the top status bar: wordmark, space/tab, agent counts, date and clock
//   foot    the bottom key strip: real Herdr bindings, machine, branch, READY
//   side    a one-line sidebar footer: user, machine, terminal count
//   agents  the sidebar agent monitor: grouped by what they need, each with its
//           live job, folder and age, live sub-agents nested, and a small
//           vintage animation per state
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

  // The sidebar agent monitor: a little console of who is where and what they
  // are doing. Agents are grouped by what they need from you, each row carries
  // the live job, the folder and how long it has been that way, and live
  // sub-agents hang under their parent. Click goes there; right-click peeks.
  agentsPane(t) {
    const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
    const SECTION = [
      { id: "blocked", label: "NEEDS YOU", color: t.blocked, rune: "!" },
      { id: "done", label: "DONE", color: t.done, rune: "✓" },
      { id: "working", label: "WORKING", color: t.working, rune: "▶" },
      { id: "idle", label: "IDLE", color: t.muted, rune: "·" },
    ];
    const all = terminals();
    const now = Date.now();
    const spacesNow = spaces();
    const currentSpace = spacesNow.find((s) => s.active)?.id;
    const tabs = new Map(spacesNow.flatMap((s) => s.tabs.map((tab) => [tab.id, tab])));
    const tty = new Map(all.map((x) => [x.address, x]));
    const listed = new Map(agents().map((a) => [a.address, a]));
    const list = [...listed.values()].sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        (RANK[b.status] ?? 0) - (RANK[a.status] ?? 0) ||
        (a.since ?? 0) - (b.since ?? 0) ||
        b.seq - a.seq,
    );
    // Live sub-agents of a parent, depth first, each with the tree lines in front.
    const kidsOf = (addr, lead = []) => {
      const kids = all.filter((k) => k.parent === addr && k.state === "live");
      return kids.flatMap((k, i) => {
        const last = i === kids.length - 1;
        return [
          { k, lines: [...lead, last ? "└" : "├"] },
          ...kidsOf(k.address, [...lead, last ? "  " : "│ "]),
        ];
      });
    };
    // A kept sub-agent is in agents() too: where a parent's tree shows it, it
    // must not get a second row of its own (pinned ones always keep their row).
    const nested = new Set(list.flatMap((a) => kidsOf(a.address).map((s) => s.k.address)));
    const top = list.filter((a) => a.pinned || !nested.has(a.address));
    setAgentOrder(top.map((a) => a.address));

    // A helper's word is its own; an error counts as blocked and done as idle.
    const kidStatus = (k) => {
      const own = listed.get(k.address)?.status;
      if (own) return own;
      const s = k.status;
      return s === "error" ? "blocked" : s === "done" ? "idle" : s ?? "idle";
    };

    // A vintage terminal ticker: a spinning line while it works, a blinking
    // bang when it needs you, a settled dot when it finished, a dim centre dot
    // when it rests. No timer: .frames animates without redrawing.
    const glyph = (status, size = 12) => {
      const cell = div().flex_none().w(size + 2).text_center().text_size(size);
      if (status === "working") return cell.font_semibold().text_color(t.working).frames(["|", "/", "-", "\\"], 240);
      if (status === "blocked") return cell.font_bold().text_color(t.blocked).frames(["!", " "], 700);
      if (status === "done") return cell.text_color(t.done).child("▪");
      return cell.text_color(t.idle ?? t.dim).child("·");
    };

    const icon = (a, size = 12) => {
      const p = a.program;
      if (!p?.icon) return null;
      return p.tint ? svg(p.icon).size(size).flex_none().text_color(t.muted) : image(p.icon).w(size).h(size).flex_none();
    };

    // The agent's own title, with the program's generic word taken off it.
    const jobOf = (a, term) => {
      let s = String(term?.title || a.title || "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
      if (!s || /^[~/]/.test(s)) return "";
      if (s.toLowerCase() === (a.program?.name ?? "").toLowerCase()) return "";
      if (s.toLowerCase() === (a.app ?? "").toLowerCase()) return "";
      if (a.app === "opencode") s = s.replace(/^OC\s*\|\s*/i, "");
      return s;
    };

    const placeOf = (a) => {
      const tab = tabs.get(a.tab);
      const repo = (tty.get(a.address)?.cwd ?? "").split("/").filter(Boolean).pop() ?? "";
      const where = a.space === currentSpace ? (tab?.named ? tab.name : "") : a.space_name;
      return [where, repo].filter(Boolean).join(" · ");
    };

    const repoOf = (a) => (tty.get(a.address)?.cwd ?? "").split("/").filter(Boolean).pop() ?? "";

    const tip = (a) => {
      const wait = a.since ? ` for ${age(now - a.since)}` : "";
      const tab = tabs.get(a.tab);
      return [
        `${a.program?.name ?? a.app ?? "agent"} — ${a.status.toUpperCase()}${wait}`,
        `${a.space_name}${tab?.named ? ` · ${tab.name}` : ""}`,
        tty.get(a.address)?.cwd ?? "",
        "Click to focus · Right-click to peek",
      ].filter(Boolean).join("\n");
    };

    const row = (a, subs) => {
      const name = a.pane_name ?? a.program?.name ?? a.app ?? tabs.get(a.tab)?.name ?? "agent";
      const job = jobOf(a, tty.get(a.address));
      const repo = repoOf(a);
      const note = job ? (repo && !job.toLowerCase().includes(repo.toLowerCase()) ? `${job} · ${repo}` : job) : placeOf(a);
      const wait = a.since ? age(now - a.since) : "";
      const color = a.status === "blocked" ? t.blocked : a.status === "done" ? t.done : a.status === "working" ? t.working : t.idle ?? t.dim;
      const kidTop = subs.reduce((m, s) => Math.max(m, RANK[kidStatus(s.k)] ?? 0), 0);
      const kidColor = kidTop === 4 ? t.blocked : kidTop === 3 ? t.done : kidTop === 2 ? t.working : t.dim;
      const pic = icon(a);
      return h_flex()
        .id(`ph-ag-${a.address}`)
        .flex_none()
        .px(6)
        .py(5)
        .gap(6)
        .items_start()
        .border_l(2)
        .border_color(a.focused ? t.accent : a.status === "blocked" ? t.blocked : "#00000000")
        .when(a.focused, (el) => el.bg(t.selected))
        .when(a.status === "blocked", (el) => el.bg(t.blocked + "12"))
        .hover((s) => s.bg(t.hover))
        .cursor_pointer()
        .tooltip(tip(a))
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .on_mouse_down("right", () => run("terminal.peek", { terminal: a.address }))
        .child(div().flex_none().mt(1).child(glyph(a.status)))
        .when(Boolean(pic), (el) => el.child(div().flex_none().mt(2).child(pic)))
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(1)
            .child(
              h_flex()
                .gap(4)
                .items_center()
                .child(div().min_w(0).overflow_hidden().truncate().text_size(11.5).font_semibold().text_color(a.status === "idle" ? t.muted : t.foreground).child(name))
                .when(a.pinned, (el) => el.child(div().text_size(9).text_color(t.accent).child("*")))
                .when(subs.length > 0, (el) => el.child(div().flex_none().text_size(8.5).text_color(kidColor).child(`+${subs.length}`)))
                .child(div().flex_1())
                .child(div().flex_none().text_size(9).text_color(a.status === "blocked" ? t.blocked : t.dim).child(wait)),
            )
            .child(div().min_w(0).overflow_hidden().truncate().text_size(9.5).line_height("12px").text_color(a.status === "idle" ? t.dim : t.muted).child(note || " ")),
        );
    };

    // A live sub-agent, indented under its parent with the tree's elbow lines.
    const subRow = (s) => {
      const k = s.k;
      const st = kidStatus(k);
      const own = listed.get(k.address);
      const name = k.name || k.template || k.program?.name || k.address;
      const pic = icon(k, 10);
      const since = k.status_ms ? age(now - k.status_ms) : "";
      return h_flex()
        .id(`ph-ag-kid-${k.address}`)
        .flex_none()
        .h(22)
        .pl(6)
        .pr(6)
        .gap(4)
        .items_center()
        .hover((el) => el.bg(t.hover))
        .cursor_pointer()
        .tooltip(`${name}\n${st.toUpperCase()}${since ? ` for ${since}` : ""}\n${k.cwd ?? ""}\nClick to ${own ? "focus" : "peek"}`)
        .on_click(() => (own ? run("pane.focus", { pane: own.pane }) : run("terminal.peek", { terminal: k.address })))
        .on_mouse_down("right", () => run("terminal.peek", { terminal: k.address }))
        .child(div().flex_none().text_size(10).text_color("#5a3c08").child(s.lines.map((l) => (l ? `${l} ` : "  ")).join("")))
        .child(glyph(st, 9))
        .when(Boolean(pic), (el) => el.child(pic))
        .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(st === "idle" ? t.dim : t.muted).child(name))
        .child(div().flex_none().text_size(8.5).text_color(t.dim).child(since));
    };

    // A section rule: the state, a line the width of the panel, and its count.
    const head = (sec, count) =>
      h_flex()
        .flex_none()
        .h(18)
        .px(8)
        .gap(6)
        .items_center()
        .child(div().text_size(8.5).font_semibold().text_color(sec.color).child(`${sec.rune} ${sec.label}`))
        .child(div().flex_1().h(1).bg(sec.color + "2e"))
        .child(div().text_size(8.5).text_color(sec.color).child(String(count)));

    const block = (sec) => {
      const items = top.filter((a) => a.status === sec.id);
      if (!items.length) return [];
      return [
        head(sec, items.length),
        ...items.flatMap((a) => {
          const subs = kidsOf(a.address);
          return [row(a, subs), ...subs.map(subRow)];
        }),
      ];
    };

    const counts = Object.fromEntries(SECTION.map((s) => [s.id, top.filter((a) => a.status === s.id).length]));
    const summary = SECTION.filter((s) => counts[s.id] > 0);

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
          .gap(7)
          .items_center()
          .child(div().text_size(10).text_color(t.dim).child("AGENTS"))
          .child(div().flex_1())
          .children(
            summary.map((s) =>
              h_flex()
                .flex_none()
                .gap(3)
                .items_center()
                .child(div().text_size(9).text_color(s.color).child(s.rune))
                .child(div().text_size(9).text_color(s.color).child(String(counts[s.id]))),
            ),
          )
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
          .children(SECTION.flatMap(block)),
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
