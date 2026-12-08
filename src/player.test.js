import test from "node:test";
import assert from "node:assert/strict";
import {
  availableTracks,
  formatTime,
  hydrateTrackMetadata,
  makeDeadline,
  remainingSeconds,
  soundCloudUrl,
  watchDeadline,
} from "./player.js";

test("playlist metadata hydration retains every original widget index", () => {
  const before = [
    { id: 294, title: "Using Splashes", duration: 291406 },
    { id: 295 },
    { id: 296 },
  ];
  const after = before.map((item) =>
    item.id === 295 ? { ...item, title: "Journeyman" } : item,
  );
  assert.deepEqual(
    availableTracks(after).map((item) => [item.title, item.widgetIndex]),
    [
      ["Using Splashes", 0],
      ["Journeyman", 1],
      ["Bài 3", 2],
    ],
  );
  assert.equal(makeDeadline("0,1", 1000), 7000);
  assert.equal(makeDeadline("0.25", 1000), 16000);
});

test("playlist metadata continues after a failed batch without dropping playable IDs", async () => {
  const ids = Array.from({ length: 51 }, (_, index) => index + 1);
  const requested = [];
  const resolved = [];
  await hydrateTrackMetadata(
    ids,
    (tracks) => resolved.push(...tracks),
    new AbortController().signal,
    async (url) => {
      const batch = new URL(url, "http://localhost").searchParams
        .get("ids")
        .split(",");
      requested.push(batch);
      if (batch.length === 50) throw new Error("Upstream unavailable");
      return {
        ok: true,
        json: async () => ({ tracks: [{ id: 51, title: "Still playable" }] }),
      };
    },
  );
  assert.deepEqual(
    requested.map((batch) => batch.length),
    [50, 1],
  );
  assert.equal(resolved[0].id, 51);
  assert.equal(availableTracks(ids.map((id) => ({ id }))).length, 51);
});

test("sleep timer validates bounds and supports fractional minutes", () => {
  assert.equal(makeDeadline(30, 1000), 1801000);
  assert.equal(makeDeadline("0.1", 0), 6000);
  for (const input of ["", 0, -1, 181, Infinity, "oops"])
    assert.equal(makeDeadline(input, 0), null);
});

test("countdown derives remaining time from the deadline instead of interval ticks", () => {
  assert.equal(remainingSeconds(60000, 500), 60);
  assert.equal(remainingSeconds(60000, 59500), 1);
  assert.equal(remainingSeconds(60000, 70000), 0);
});

test("sleep timer expires exactly once after a throttled tab resumes and cleans listeners", () => {
  let now = 0;
  let tick;
  let expired = 0;
  let cleared = false;
  const listeners = new Map();
  const ticks = [];
  const runtime = {
    Date: { now: () => now },
    setInterval: (callback) => {
      tick = callback;
      return 7;
    },
    clearInterval: (id) => {
      assert.equal(id, 7);
      cleared = true;
    },
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name) => listeners.delete(name),
    document: {
      addEventListener: (name, callback) => listeners.set(name, callback),
      removeEventListener: (name) => listeners.delete(name),
    },
  };
  const cancel = watchDeadline(
    6000,
    (value) => ticks.push(value),
    () => expired++,
    runtime,
  );
  assert.deepEqual(ticks, [6]);
  now = 20000;
  listeners.get("visibilitychange")();
  tick();
  listeners.get("focus")();
  assert.equal(expired, 1);
  assert.deepEqual(ticks, [6, 0]);
  cancel();
  assert.equal(cleared, true);
  assert.equal(listeners.size, 0);
});

test("canceling or replacing a timer prevents the old expiration callback", () => {
  let tick;
  let now = 0;
  let expired = false;
  const cancel = watchDeadline(
    6000,
    () => {},
    () => {
      expired = true;
    },
    {
      Date: { now: () => now },
      setInterval: (callback) => {
        tick = callback;
      },
      clearInterval: () => {},
    },
  );
  cancel();
  now = 10000;
  tick();
  assert.equal(expired, false);
});

test("SoundCloud accepts public HTTPS tracks and playlists, not unrelated hosts", () => {
  assert.equal(
    soundCloudUrl(" https://soundcloud.com/artist/track "),
    "https://soundcloud.com/artist/track",
  );
  assert.equal(
    soundCloudUrl("https://on.soundcloud.com/example"),
    "https://on.soundcloud.com/example",
  );
  assert.equal(
    soundCloudUrl("https://soundcloud.com/forss/sets/soulhack"),
    "https://soundcloud.com/forss/sets/soulhack",
  );
  for (const input of [
    "javascript:alert(1)",
    "https://evil.test/track",
    "https://soundcloud.com.evil.test/a/b",
    "http://soundcloud.com/a/b",
    "https://soundcloud.com/artist",
    "https://soundcloud.com/a/sets",
    "https://user:pass@soundcloud.com/a/b",
  ])
    assert.equal(soundCloudUrl(input), null);
});

test("time labels handle unknown durations and negative values", () => {
  assert.equal(formatTime(64.8), "1:04");
  assert.equal(formatTime(NaN), "0:00");
  assert.equal(formatTime(-20), "0:00");
});
