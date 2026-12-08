import { load } from "cheerio";
import { soundCloudUrl } from "../src/player.js";

// Read one public search page per user query, not private/undocumented APIs.
// The no-JavaScript page exposes the same public track/playlist links.
export function parseSearch(html, type = "tracks") {
  const $ = load(html, { scriptingEnabled: false });
  const results = [];
  $("noscript h2 a[href]").each((_, element) => {
    const link = $(element);
    const href = link.attr("href");
    let url;
    try {
      url = soundCloudUrl(new URL(href, "https://soundcloud.com").href);
    } catch {
      return;
    }
    if (!url || results.some((item) => item.url === url)) return;
    const playlist = new URL(url).pathname.includes("/sets/");
    if (
      ["search", "discover", "charts", "you"].includes(
        new URL(url).pathname.split("/")[1],
      )
    )
      return;
    if (playlist !== (type === "playlists")) return;
    const title = link.text().trim().slice(0, 240);
    if (title && results.length < 8)
      results.push({
        url,
        title,
        artist: "SoundCloud",
        cover: "",
        type: playlist ? "Playlist" : "Bài hát",
      });
  });
  return results;
}

const cache = new Map();
const artworkCache = new Map();
function remember(map, key, value, limit) {
  if (map.size >= limit) map.delete(map.keys().next().value);
  map.set(key, { value, until: Date.now() + 300_000 });
}
async function metadata(item) {
  const cached = artworkCache.get(item.url);
  if (cached?.until > Date.now()) return { ...item, ...cached.value };
  try {
    const endpoint = new URL("https://soundcloud.com/oembed");
    endpoint.searchParams.set("format", "json");
    endpoint.searchParams.set("url", item.url);
    const response = await fetch(endpoint, {
      signal: AbortSignal.timeout(3500),
      headers: { accept: "application/json" },
    });
    if (!response.ok) return item;
    const data = await response.json();
    const cover =
      typeof data.thumbnail_url === "string" &&
      /^https:\/\/i\d\.sndcdn\.com\//.test(data.thumbnail_url)
        ? data.thumbnail_url
        : "";
    const author =
      typeof data.author_name === "string"
        ? data.author_name.slice(0, 150)
        : "SoundCloud";
    const rawTitle = typeof data.title === "string" ? data.title : item.title;
    const suffix = ` by ${author}`;
    const value = {
      title: (rawTitle.endsWith(suffix)
        ? rawTitle.slice(0, -suffix.length)
        : rawTitle
      ).slice(0, 240),
      artist: author,
      cover,
    };
    remember(artworkCache, item.url, value, 200);
    return { ...item, ...value };
  } catch {
    return item;
  } // Search links remain usable without artwork.
}

export async function searchSoundCloud(query, type = "tracks") {
  const key = `${type}:${query.toLocaleLowerCase()}`;
  const cached = cache.get(key);
  if (cached?.until > Date.now()) return cached.value;
  const upstream = new URL(
    `https://soundcloud.com/search/${type === "playlists" ? "sets" : "sounds"}`,
  );
  // SoundCloud's public HTML search mishandles some accented Vietnamese queries.
  // Its accent-insensitive index returns clean, relevant matches for plain text.
  upstream.searchParams.set("q", normalizeSearchQuery(query));
  const response = await fetch(upstream, {
    signal: AbortSignal.timeout(10000),
    headers: { accept: "text/html", "user-agent": "Wavecloud/1.0" },
  });
  if (!response.ok) throw new Error("SoundCloud search unavailable");
  const items = parseSearch(await response.text(), type);
  const results = await Promise.all(items.map(metadata));
  remember(cache, key, results, 50);
  return results;
}

export function normalizeSearchQuery(query) {
  return query.replace(/\p{Script=Latin}\p{M}*/gu, (part) =>
    part
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D"),
  );
}

export async function recommendedSoundCloud(source) {
  const page = new URL(source);
  const key = `recommended:${page.origin}${page.pathname}`;
  const cached = cache.get(key);
  if (cached?.until > Date.now()) return cached.value;
  page.pathname = `${page.pathname.replace(/\/$/, "")}/recommended`;
  page.search = "";
  page.hash = "";
  const response = await fetch(page, {
    signal: AbortSignal.timeout(10000),
    headers: { accept: "text/html", "user-agent": "Wavecloud/1.0" },
  });
  if (!response.ok) throw new Error("Recommendations unavailable");
  const results = await Promise.all(
    parseSearch(await response.text())
      .filter((item) => item.url !== source)
      .map(metadata),
  );
  remember(cache, key, results, 50);
  return results;
}

export async function searchMiddleware(req, res, next) {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/api/recommendations") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    const source = soundCloudUrl(url.searchParams.get("url") || "");
    if (
      req.method !== "GET" ||
      !source ||
      !["soundcloud.com", "www.soundcloud.com"].includes(
        new URL(source).hostname,
      ) ||
      new URL(source).pathname.split("/").filter(Boolean).length !== 2
    ) {
      res.writeHead(400);
      res.end(
        JSON.stringify({ error: "Cần link bài hát SoundCloud công khai." }),
      );
      return true;
    }
    try {
      res.end(JSON.stringify({ results: await recommendedSoundCloud(source) }));
    } catch {
      res.writeHead(502);
      res.end(
        JSON.stringify({
          error: "Chưa tải được gợi ý SoundCloud. Bấm thử lại nhé.",
        }),
      );
    }
    return true;
  }
  if (url.pathname === "/api/source") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    const source = soundCloudUrl(url.searchParams.get("url") || "");
    if (req.method !== "GET" || !source) {
      res.writeHead(400);
      res.end("{}");
      return true;
    }
    const entry = await metadata({
      url: source,
      title: "",
      artist: "SoundCloud",
      cover: "",
    });
    if (!entry.title) {
      res.writeHead(502);
      res.end("{}");
      return true;
    }
    res.end(JSON.stringify(entry));
    return true;
  }
  if (url.pathname === "/api/tracks") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    if (req.method !== "GET") {
      res.writeHead(405);
      res.end("{}");
      return true;
    }
    const ids = (url.searchParams.get("ids") || "").split(",");
    if (ids.length > 50 || ids.some((id) => !/^\d{1,16}$/.test(id))) {
      res.writeHead(400);
      res.end("{}");
      return true;
    }
    const tracks = await Promise.all(
      ids.map(async (id) => {
        const entry = await metadata({
          url: `https://api.soundcloud.com/tracks/${id}`,
          title: "",
          artist: "SoundCloud",
          cover: "",
        });
        return {
          id: Number(id),
          title: entry.title,
          artwork_url: entry.cover,
          user: { username: entry.artist },
        };
      }),
    );
    res.end(JSON.stringify({ tracks }));
    return true;
  }
  if (url.pathname !== "/api/search") {
    next?.();
    return false;
  }
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.writeHead(405, { Allow: "GET" });
    res.end(JSON.stringify({ error: "Chỉ hỗ trợ GET." }));
    return true;
  }
  const query = (url.searchParams.get("q") || "").trim();
  if (query.length < 2 || query.length > 120) {
    res.writeHead(400);
    res.end(
      JSON.stringify({
        error: "Nhập tên bài hoặc nghệ sĩ từ 2 đến 120 ký tự.",
      }),
    );
    return true;
  }
  const type =
    url.searchParams.get("type") === "playlists" ? "playlists" : "tracks";
  try {
    const results = await searchSoundCloud(query, type);
    res.end(JSON.stringify({ results, query, type }));
  } catch {
    res.writeHead(502);
    res.end(
      JSON.stringify({
        error: "Chưa tìm được nhạc từ SoundCloud. Thử lại sau một lát nhé.",
      }),
    );
  }
  return true;
}
