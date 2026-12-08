import { load } from "cheerio";
import { soundCloudUrl } from "../src/player.js";

// Unofficial anonymous web-player integration. Only JSON/HTML is fetched here;
// audio and HLS manifests are redirected to SoundCloud, never proxied/stored.
const pages = new Map();
let client;
let clientRequest;
const headers = {
  "user-agent": "Wavecloud/1.0",
  accept: "text/html,application/json",
};
async function get(url, redirects = 0) {
  if (redirects > 4)
    throw new Error("Link SoundCloud chuyển hướng quá nhiều lần.");
  const response = await fetch(url, {
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  });
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    const target = new URL(response.headers.get("location"), url);
    if (
      target.protocol !== "https:" ||
      !["soundcloud.com", "www.soundcloud.com"].includes(target.hostname)
    )
      throw new Error("Chỉ hỗ trợ link SoundCloud công khai.");
    return get(target.href, redirects + 1);
  }
  if (!response.ok) throw new Error("SoundCloud chưa trả nội dung phát được.");
  return response;
}

export function parseHydration(html) {
  const $ = load(html);
  for (const element of $("script").toArray()) {
    const text = $(element).html() || "";
    const match = text.match(/window\.__sc_hydration\s*=\s*(\[[\s\S]*\]);/);
    if (match) return JSON.parse(match[1]);
  }
  throw new Error("SoundCloud đã đổi trang phát nhạc. Thử mở bản gốc.");
}

async function publicClient(html) {
  if (client?.until > Date.now()) return client.value;
  if (clientRequest) return clientRequest;
  clientRequest = (async () => {
    const page = html || (await (await get("https://soundcloud.com")).text());
    const $ = load(page);
    const scripts = $("script[src]")
      .toArray()
      .map((node) => $(node).attr("src"))
      .filter((url) =>
        /^https:\/\/a-v2\.sndcdn\.com\/assets\/[\w-]+\.js$/.test(url),
      )
      .slice(-5)
      .reverse();
    for (const script of scripts) {
      // A public application identifier shipped in SoundCloud's web bundle,
      // not a user's key, account cookie, client_secret, or OAuth credential.
      const js = await (await get(script)).text();
      const id = js.match(/client_id\s*[:=]\s*["']([A-Za-z0-9]{32})/);
      if (id) {
        client = { value: id[1], until: Date.now() + 3600000 };
        return id[1];
      }
    }
    throw new Error("Chưa kết nối được trình phát web SoundCloud.");
  })().finally(() => {
    clientRequest = null;
  });
  return clientRequest;
}

export function playbackSource(value) {
  const normal = soundCloudUrl(value);
  if (normal) {
    if (
      [...new URL(normal).searchParams.keys()].some((name) =>
        /token|authorization|secret|password/i.test(name),
      )
    )
      return null;
    return normal;
  }
  return /^https:\/\/api\.soundcloud\.com\/tracks\/\d{1,16}$/.test(value)
    ? value
    : null;
}

async function resource(source) {
  const hit = pages.get(source);
  if (hit?.until > Date.now()) return hit.promise;
  const promise = (async () => {
    const id = source.match(/^https:\/\/api\.soundcloud\.com\/tracks\/(\d+)$/);
    if (id) {
      const url = new URL(`https://api-v2.soundcloud.com/tracks/${id[1]}`);
      url.searchParams.set("client_id", await publicClient());
      return { track: await (await get(url)).json() };
    }
    const response = await get(source);
    if (
      !["soundcloud.com", "www.soundcloud.com"].includes(
        new URL(response.url).hostname,
      )
    )
      throw new Error("Chỉ hỗ trợ nhạc SoundCloud công khai.");
    const html = await response.text();
    const hydration = parseHydration(html);
    const data = hydration.find((item) =>
      ["sound", "playlist"].includes(item.hydratable),
    )?.data;
    if (!data || (data.kind === "playlist" && !data.tracks?.length))
      throw new Error(
        "Không tìm thấy bài hát hoặc playlist công khai có nhạc.",
      );
    return {
      track: data.kind === "playlist" ? data.tracks?.[0] : data,
      tracks: data.kind === "playlist" ? data.tracks : [data],
      html,
    };
  })();
  if (pages.size >= 100) pages.delete(pages.keys().next().value);
  pages.set(source, { promise, until: Date.now() + 300000 });
  promise.catch(() => pages.delete(source));
  return promise;
}

export function publicTrack(track) {
  if (!track.title) return { id: track.id };
  return {
    id: track.id,
    title: track.title || "",
    duration: track.duration || 0,
    permalink_url: track.permalink_url,
    artwork_url: track.artwork_url,
    user: { username: track.user?.username || "SoundCloud" },
  };
}

export function selectTranscoding(track) {
  if (
    !track?.public ||
    !track.streamable ||
    track.policy === "BLOCK" ||
    track.policy === "SNIP"
  )
    throw new Error(
      "Bài này cần tài khoản hoặc không cho phép phát công khai. Mở trên SoundCloud.",
    );
  const playable = (track.media?.transcodings || []).filter(
    (item) => !item.snipped,
  );
  // SoundCloud's current anonymous web player exposes clear AAC HLS. Legacy
  // MP3 resolver URLs can return 404 even when still listed in public metadata.
  const selected =
    playable.find(
      (item) =>
        item.format?.protocol === "hls" &&
        item.format.mime_type?.startsWith("audio/mp4"),
    ) ||
    playable.find(
      (item) =>
        item.format?.protocol === "hls" &&
        item.format.mime_type === "audio/mpegurl",
    ) ||
    playable.find((item) => item.format?.protocol === "progressive");
  if (
    !selected ||
    !/^https:\/\/api(?:-widget|-v2)?\.soundcloud\.com\/media\//.test(
      selected.url,
    )
  )
    throw new Error(
      "SoundCloud không cung cấp stream công khai phù hợp cho bài này.",
    );
  return selected;
}

export async function playbackInfo(source) {
  const data = await resource(source);
  let protocol;
  try {
    const track = data.track?.media
      ? data.track
      : (await resource(`https://api.soundcloud.com/tracks/${data.track.id}`))
          .track;
    protocol = selectTranscoding(track).format.protocol;
  } catch {
    // Keep a playlist browsable even when its first track is unavailable.
    // The audio endpoint reports the actual stream error separately.
  }
  return { tracks: (data.tracks || [data.track]).map(publicTrack), protocol };
}

export async function streamLocation(source) {
  const data = await resource(source);
  const track = data.track?.media
    ? data.track
    : (await resource(`https://api.soundcloud.com/tracks/${data.track.id}`))
        .track;
  const transcoding = selectTranscoding(track);
  for (let attempt = 0; attempt < 2; attempt++) {
    const endpoint = new URL(transcoding.url);
    endpoint.searchParams.set("client_id", await publicClient(data.html));
    if (track.track_authorization)
      endpoint.searchParams.set(
        "track_authorization",
        track.track_authorization,
      );
    const response = await fetch(endpoint, {
      headers,
      signal: AbortSignal.timeout(12000),
    });
    if (response.status === 401 && !attempt) {
      client = null;
      continue;
    }
    if (!response.ok)
      throw new Error(
        "SoundCloud chưa cho phát bài này. Thử bài khác hoặc mở bản gốc.",
      );
    const result = await response.json();
    const url = new URL(result.url);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      !(
        url.hostname.endsWith(".sndcdn.com") ||
        url.hostname.endsWith(".soundcloud.cloud")
      )
    )
      throw new Error("Địa chỉ phát không thuộc SoundCloud.");
    return url.href;
  }
}

export async function playbackMiddleware(req, res, next) {
  const url = new URL(req.url, "http://localhost");
  if (!["/api/playback", "/api/audio"].includes(url.pathname)) {
    next?.();
    return false;
  }
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  const source = playbackSource(url.searchParams.get("url") || "");
  if (req.method !== "GET" || !source) {
    res.writeHead(400);
    res.end(JSON.stringify({ error: "Cần link SoundCloud công khai hợp lệ." }));
    return true;
  }
  try {
    if (url.pathname === "/api/audio") {
      res.writeHead(302, { Location: await streamLocation(source) });
      res.end();
    } else res.end(JSON.stringify(await playbackInfo(source)));
  } catch (error) {
    res.writeHead(502);
    res.end(JSON.stringify({ error: error.message }));
  }
  return true;
}
