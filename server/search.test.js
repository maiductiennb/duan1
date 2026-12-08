import test from "node:test";
import assert from "node:assert/strict";
import {
  parseSearch,
  searchMiddleware,
  normalizeSearchQuery,
} from "./search.js";

test("search normalizes Vietnamese accents without removing Japanese voicing", () => {
  assert.equal(normalizeSearchQuery("Sơn Tùng"), "Son Tung");
  assert.equal(normalizeSearchQuery("ジブリ"), "ジブリ");
});

test("public search parser keeps real music links, decoded titles and separates playlists", () => {
  const html = `<noscript><h2><a href="/artist/track">Chill &amp; Relax</a></h2><h2><a href="/artist/track">Duplicate</a></h2><h2><a href="https://evil.test/a/b">Bad</a></h2><h2><a href="/search/sounds">Navigation</a></h2><h2><a href="/artist/sets/album">Album</a></h2></noscript>`;
  const page = `<html><head></head><body>${html}</body></html>`;
  const tracks = parseSearch(page);
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].title, "Chill & Relax");
  assert.equal(tracks[0].url, "https://soundcloud.com/artist/track");
  assert.deepEqual(
    parseSearch(page, "playlists").map((item) => item.url),
    ["https://soundcloud.com/artist/sets/album"],
  );
});

test("empty and oversized queries are rejected before any upstream request", async () => {
  for (const query of ["", "a", "x".repeat(121)]) {
    let status;
    const res = {
      setHeader() {},
      writeHead(code) {
        status = code;
      },
      end(body) {
        assert.ok(JSON.parse(body).error);
      },
    };
    assert.equal(
      await searchMiddleware(
        { url: `/api/search?q=${query}`, method: "GET" },
        res,
      ),
      true,
    );
    assert.equal(status, 400);
  }
});

test("recommendations parse SoundCloud's public related-track section, not the seed or author", () => {
  const html = `<html><head></head><body><noscript><article><h1><a href="/forss/journeyman">Journeyman</a></h1><section><h2>Recommended tracks</h2><article><h2><a itemprop="url" href="/yimino/firen">Firen</a> by <a href="/yimino">Yimino</a></h2></article></section></article></noscript></body></html>`;
  assert.deepEqual(
    parseSearch(html).map((item) => item.url),
    ["https://soundcloud.com/yimino/firen"],
  );
});

test("recommendation requests reject non-track or foreign URLs before contacting SoundCloud", async () => {
  for (const source of [
    "https://example.com/a/b",
    "https://soundcloud.com/forss/sets/soulhack",
    "https://on.soundcloud.com/abc",
  ]) {
    let status;
    await searchMiddleware(
      {
        method: "GET",
        url: `/api/recommendations?${new URLSearchParams({ url: source })}`,
      },
      {
        setHeader() {},
        writeHead(code) {
          status = code;
        },
        end() {},
      },
    );
    assert.equal(status, 400);
  }
});
