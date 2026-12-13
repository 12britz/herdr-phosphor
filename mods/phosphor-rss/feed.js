// Feed parsing for Phosphor Wire, kept apart from the view so it can be run
// against a real feed from a plain Node script (no app needed).

export const DEFAULTS = [
  "reddit:technology",
  "https://news.ycombinator.com/rss",
  "https://feeds.arstechnica.com/arstechnica/index",
  "https://www.theverge.com/rss/index.xml",
  "https://www.engadget.com/rss.xml",
];

// Reddit's own RSS endpoint blocks a lot of networks. These feeds are written
// as `reddit:<subreddit>` so the reader can try Reddit first and then the
// Arctic Shift archive, which carries the same posts and does not need a key.
export function redditSub(url) {
  const m =
    /^reddit:([a-z0-9_]+)$/i.exec(String(url)) ??
    /^r\/([a-z0-9_]+)$/i.exec(String(url)) ??
    /reddit\.com\/r\/([a-z0-9_]+)/i.exec(String(url));
  return m?.[1]?.toLowerCase() ?? null;
}

export function redditApi(sub) {
  return `https://arctic-shift.photon-reddit.com/api/posts/search?subreddit=${encodeURIComponent(sub)}&limit=25`;
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const CP = (n) => {
  try {
    return String.fromCodePoint(n);
  } catch {
    return "";
  }
};

function decode(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => CP(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => CP(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
}

// One line: a title, a source, an error.
export function text(s) {
  if (!s) return "";
  const x = String(s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ");
  return decode(x).replace(/\s+/g, " ").trim();
}

// Several lines, for the reading page. Paragraph tags become blank lines so the
// feed's own structure survives as paragraphs instead of one long run.
export function body(s) {
  if (!s) return "";
  const x = String(s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<\/(p|div|li|h[1-6]|blockquote|pre)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "");
  return decode(x).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function field(block, names) {
  for (const name of names) {
    const m = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(block);
    if (m) return m[1];
  }
  return "";
}

function itemLink(block) {
  const plain = text(field(block, ["link"]));
  if (/^https?:\/\//i.test(plain)) return plain;
  const m = /<link\b[^>]*\bhref=["']([^"']+)["']/i.exec(block);
  return m?.[1] ?? plain;
}

export function host(url) {
  return String(url).replace(/^https?:\/\//i, "").split("/")[0].replace(/^www\./, "");
}

export function feedLabel(url) {
  const sub = redditSub(url);
  return sub ? `r/${sub}` : host(url);
}

export function parse(xml, url) {
  const atom = /<feed\b/i.test(xml);
  const blocks = xml.match(atom ? /<entry\b[\s\S]*?<\/entry>/gi : /<item\b[\s\S]*?<\/item>/gi) ?? [];
  const head = xml.split(atom ? /<entry\b/i : /<item\b/i)[0];
  const feedTitle = text(field(head, ["title"])) || host(url);
  const items = blocks
    .map((block) => {
      const date = text(field(block, ["pubDate", "published", "updated", "dc:date"]));
      const summary = body(field(block, ["description", "summary"]));
      const content = body(field(block, ["content:encoded", "content"]));
      return {
        title: text(field(block, ["title"])) || "(untitled)",
        link: itemLink(block),
        time: Date.parse(date) || 0,
        summary: summary.slice(0, 280),
        content: content || summary,
        feed: url,
        feedTitle,
      };
    })
    .filter((i) => i.title)
    .slice(0, 25);
  return { title: feedTitle, items };
}

// Reddit posts from the archive API: newest first, with a self post's text as
// the reading page. Link posts point at the story; OPEN reads it on the site.
export function parseReddit(data, sub, url = `reddit:${sub}`) {
  const feedTitle = `r/${sub}`;
  const items = (Array.isArray(data?.data) ? data.data : [])
    .filter((p) => p && !p.over_18)
    .map((p) => {
      const raw = String(p.url ?? "").trim();
      const link = /^https?:\/\//i.test(raw) ? raw : raw ? `https://www.reddit.com${raw.startsWith("/") ? raw : `/${raw}`}` : `https://www.reddit.com/r/${sub}/`;
      const self = body(p.selftext ?? "");
      return {
        title: text(p.title) || "(untitled)",
        link,
        time: Number(p.created_utc ?? 0) * 1000,
        summary: self.slice(0, 280),
        content: self,
        feed: url,
        feedTitle,
      };
    })
    .filter((i) => i.title)
    .slice(0, 25);
  return { title: feedTitle, items };
}

export function ago(ms) {
  if (!ms) return "";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return d < 30 ? `${d}d` : `${Math.floor(d / 30)}mo`;
}
