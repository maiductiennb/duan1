import test from "node:test";
import assert from "node:assert/strict";
import {
  formatTime,
  makeDeadline,
  remainingSeconds,
  soundCloudUrl,
  shuffledQueue,
  watchDeadline,
} from "./player.js";

test("shuffle builds a complete queue with the current track first and no repeats", () => {
  const ids = ["1", "2", "3", "4", "5", "6"];
  const shuffled = shuffledQueue(ids, "2", () => 0);
  assert.equal(shuffled[0], "2");
  assert.deepEqual([...shuffled].sort(), ids);
  assert.equal(new Set(shuffled).size, ids.length);
  assert.deepEqual(ids, ["1", "2", "3", "4", "5", "6"]);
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

test("SoundCloud accepts public HTTPS track links, not unrelated hosts or playlists", () => {
  assert.equal(
    soundCloudUrl(" https://soundcloud.com/artist/track "),
    "https://soundcloud.com/artist/track",
  );
  assert.equal(
    soundCloudUrl("https://on.soundcloud.com/example"),
    "https://on.soundcloud.com/example",
  );
  for (const input of [
    "javascript:alert(1)",
    "https://evil.test/track",
    "https://soundcloud.com.evil.test/a/b",
    "http://soundcloud.com/a/b",
    "https://soundcloud.com/artist",
    "https://soundcloud.com/a/sets/list",
  ])
    assert.equal(soundCloudUrl(input), null);
});

test("time labels handle unknown durations and negative values", () => {
  assert.equal(formatTime(64.8), "1:04");
  assert.equal(formatTime(NaN), "0:00");
  assert.equal(formatTime(-20), "0:00");
});
