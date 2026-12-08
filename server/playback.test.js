import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseHydration,
  playbackSource,
  publicTrack,
  selectTranscoding,
} from "./playback.js";

test("playback accepts only public SoundCloud sources, not arbitrary proxy URLs or account tokens", () => {
  assert.equal(
    playbackSource("https://soundcloud.com/artist/song"),
    "https://soundcloud.com/artist/song",
  );
  assert.equal(
    playbackSource("https://api.soundcloud.com/tracks/293"),
    "https://api.soundcloud.com/tracks/293",
  );
  for (const url of [
    "http://127.0.0.1/a",
    "https://soundcloud.com.evil.test/a/b",
    "https://u:p@soundcloud.com/a/b",
    "https://api.soundcloud.com/tracks/293?client_secret=bad",
    "https://soundcloud.com/a/b?secret_token=private",
    "https://soundcloud.com/a/b?oauth_token=private",
  ])
    assert.equal(playbackSource(url), null);
});

test("public hydration parses JSON without executing scripts, including description punctuation", () => {
  const value = [
    { hydratable: "sound", data: { title: "safe ]; title", id: 1 } },
  ];
  assert.deepEqual(
    parseHydration(
      `<script>window.__sc_hydration = ${JSON.stringify(value)};</script>`,
    ),
    value,
  );
  assert.throws(() => parseHydration("<script>globalThis.pwned=true</script>"));
});

test("selects full public AAC HLS without falling back to previews or private sources", () => {
  const rendition = {
    url: "https://api-widget.soundcloud.com/media/test/stream/hls",
    snipped: false,
    format: { protocol: "hls", mime_type: 'audio/mp4; codecs="mp4a.40.2"' },
  };
  const track = {
    public: true,
    streamable: true,
    policy: "MONETIZE",
    media: { transcodings: [rendition] },
  };
  assert.equal(selectTranscoding(track), rendition);
  for (const changes of [
    { public: false },
    { policy: "SNIP" },
    { policy: "BLOCK" },
    { streamable: false },
    { media: { transcodings: [{ ...rendition, snipped: true }] } },
    {
      media: {
        transcodings: [{ ...rendition, url: "https://evil.test/media/foo" }],
      },
    },
  ])
    assert.throws(() => selectTranscoding({ ...track, ...changes }));
});

test("browser metadata never leaks resolver tokens, account fields, or media configuration", () => {
  const result = publicTrack({
    id: 1,
    title: "Song",
    duration: 1000,
    track_authorization: "public-but-unneeded",
    secret_token: "never-return",
    media: { transcodings: [] },
    user: { username: "Artist", email: "private@example.test" },
  });
  assert.deepEqual(result.user, { username: "Artist" });
  assert.ok(!("track_authorization" in result));
  assert.ok(!("secret_token" in result));
  assert.ok(!("media" in result));
  assert.deepEqual(publicTrack({ id: 6 }), { id: 6 });
});
