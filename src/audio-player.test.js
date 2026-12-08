import { test } from "node:test";
import assert from "node:assert/strict";
import { createAudioPlayer } from "./audio-player.js";

class Audio extends EventTarget {
  src = "";
  currentTime = 0;
  duration = NaN;
  readyState = 0;
  paused = true;
  plays = 0;
  canPlayType() {
    return "probably";
  }
  load() {
    this.currentTime = 0;
  }
  play() {
    this.plays++;
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  removeAttribute() {
    this.src = "";
  }
}
const Native = { isSupported: () => false };
const flush = () => new Promise((resolve) => setImmediate(resolve));
const response = (tracks) => ({ ok: true, json: async () => ({ tracks }) });
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
const first = "https://soundcloud.com/test/first";

test("the original selection click calls play before any metadata request resolves", async () => {
  const audio = new Audio();
  const pending = deferred();
  const player = createAudioPlayer(audio, {
    HlsClass: Native,
    fetcher: () => {
      assert.equal(audio.plays, 1);
      assert.ok(audio.src.startsWith("/api/audio?"));
      return pending.promise;
    },
  });
  player.load(first, { auto_play: true });
  assert.equal(audio.plays, 1);
  assert.equal(audio.paused, false);
  pending.resolve(response([{ id: 1, title: "First" }]));
  await flush();
  player.destroy();
});

test("a late response cannot replace the newly selected track", async () => {
  const a = deferred();
  const b = deferred();
  let calls = 0;
  const player = createAudioPlayer(new Audio(), {
    HlsClass: Native,
    fetcher: () => (++calls === 1 ? a.promise : b.promise),
  });
  player.load(first);
  player.load("https://soundcloud.com/test/second");
  b.resolve(response([{ id: 2, title: "Second" }]));
  await flush();
  a.resolve(response([{ id: 1, title: "First" }]));
  await flush();
  player.getCurrentSound((track) => assert.equal(track.id, 2));
  player.destroy();
});

test("ID-only playlist rows use the same audio element and retain the whole collection", async () => {
  const audio = new Audio();
  let calls = 0;
  const player = createAudioPlayer(audio, {
    HlsClass: Native,
    fetcher: async () =>
      response(
        ++calls === 1
          ? Array.from({ length: 11 }, (_, i) => ({ id: i + 1 }))
          : [{ id: 6, title: "Sixth", duration: 60000 }],
      ),
  });
  player.load("https://soundcloud.com/test/sets/album", { auto_play: true });
  await flush();
  player.skip(5);
  assert.ok(
    decodeURIComponent(audio.src).endsWith(
      "https://api.soundcloud.com/tracks/6",
    ),
  );
  await flush();
  player.getCurrentSoundIndex((index) => assert.equal(index, 5));
  player.getCurrentSound((track) => assert.equal(track.title, "Sixth"));
  player.getSounds((tracks) => assert.equal(tracks.length, 11));
  assert.equal(audio.plays, 2);
  player.destroy();
});

test("timer pause prevents late HLS readiness or playing events from restarting audio", async () => {
  let engine;
  class FakeHls {
    static isSupported() {
      return true;
    }
    static Events = { MANIFEST_PARSED: "manifest", ERROR: "error" };
    handlers = {};
    constructor() {
      engine = this;
    }
    on(name, fn) {
      this.handlers[name] = fn;
    }
    attachMedia() {}
    detachMedia() {}
    stopLoad() {}
    loadSource() {}
    destroy() {}
  }
  const audio = new Audio();
  audio.canPlayType = () => "";
  const player = createAudioPlayer(audio, {
    HlsClass: FakeHls,
    fetcher: async () => response([{ id: 1 }]),
  });
  let played = 0;
  player.bind("PLAY", () => played++);
  player.load(first, { auto_play: true });
  player.pause();
  await flush();
  engine.handlers.manifest();
  audio.dispatchEvent(new Event("playing"));
  assert.equal(audio.plays, 1);
  assert.equal(audio.paused, true);
  assert.equal(played, 0);
  await flush();
  player.destroy();
});

test("a progressive-only rendition uses native audio, then the next HLS track still works", async () => {
  let engine;
  class FakeHls {
    static isSupported() {
      return true;
    }
    static Events = { MANIFEST_PARSED: "manifest", ERROR: "error" };
    handlers = {};
    sources = [];
    constructor() {
      engine = this;
    }
    on(name, fn) {
      this.handlers[name] = fn;
    }
    attachMedia(audio) {
      audio.src = "blob:test-media-source";
    }
    detachMedia() {}
    stopLoad() {}
    loadSource(src) {
      this.sources.push(src);
    }
    destroy() {}
  }
  const audio = new Audio();
  audio.canPlayType = () => "";
  let calls = 0;
  const player = createAudioPlayer(audio, {
    HlsClass: FakeHls,
    fetcher: async () => ({
      ok: true,
      json: async () => ({
        tracks: [{ id: ++calls }],
        protocol: calls === 1 ? "progressive" : "hls",
      }),
    }),
  });
  player.load(first, { auto_play: true });
  await flush();
  assert.deepEqual(
    engine.sources,
    [],
    "an audio file must not be parsed as an HLS manifest",
  );
  assert.ok(audio.src.startsWith("/api/audio?"));
  assert.equal(audio.paused, false);
  player.load("https://soundcloud.com/test/next-hls", { auto_play: true });
  await flush();
  assert.equal(engine.sources.length, 1);
  assert.equal(audio.src, "blob:test-media-source");
  engine.handlers.manifest();
  assert.equal(audio.paused, false);
  player.destroy();
});

test("a rejected play remains an error even when metadata arrives afterward", async () => {
  const audio = new Audio();
  audio.play = () =>
    Promise.reject(new DOMException("blocked", "NotAllowedError"));
  const pending = deferred();
  const player = createAudioPlayer(audio, {
    HlsClass: Native,
    fetcher: () => pending.promise,
  });
  let errors = 0;
  let ready = 0;
  player.bind("ERROR", () => errors++);
  player.bind("READY", () => ready++);
  player.load(first, { auto_play: true });
  await flush();
  pending.resolve(response([{ id: 1 }]));
  await flush();
  assert.equal(errors, 1);
  assert.equal(ready, 0);
  player.destroy();
});
