import Hls from "hls.js";

// Keep this HTMLAudioElement for the lifetime of the page. In particular,
// Safari's initial play() must run in the selected row's actual click stack,
// not in a React effect after an iframe navigation or metadata request.
export function createAudioPlayer(
  audio,
  { fetcher = fetch, HlsClass = Hls } = {},
) {
  const listeners = new Map();
  const emit = (event, value) =>
    listeners.get(event)?.forEach((fn) => fn(value));
  let tracks = [];
  let index = 0;
  let generation = 0;
  let request;
  let wantsPlay = false;
  let failed = false;
  let pendingSeek = null;
  let hls;
  const nativeHls =
    audio.canPlayType("application/vnd.apple.mpegurl") &&
    (!HlsClass.isSupported() ||
      "ManagedMediaSource" in globalThis ||
      (/AppleWebKit/.test(globalThis.navigator?.userAgent || "") &&
        !/(Chrome|Chromium|Edg)\//.test(
          globalThis.navigator?.userAgent || "",
        )));
  const fail = (message) => {
    if (failed) return;
    failed = true;
    wantsPlay = false;
    audio.pause();
    emit(
      "ERROR",
      message ||
        "Chưa phát được bài này. Thử bài khác hoặc mở bản gốc trên SoundCloud.",
    );
  };
  const play = () => {
    wantsPlay = true;
    const action = generation;
    // Called synchronously from user input on Safari, with a source already set.
    const promise = audio.play();
    promise?.catch((error) => {
      if (generation !== action || !wantsPlay || error.name === "AbortError")
        return;
      if (hls && error.name === "NotSupportedError") return; // MSE is attaching.
      fail(
        error.name === "NotAllowedError"
          ? "Trình duyệt chặn phát nhạc. Nhấn Phát để tiếp tục."
          : undefined,
      );
    });
    return promise;
  };
  if (!nativeHls && HlsClass.isSupported()) {
    hls = new HlsClass({ enableWorker: true, maxBufferLength: 30 });
    hls.on(HlsClass.Events.MANIFEST_PARSED, () => {
      if (wantsPlay) play();
    });
    hls.on(HlsClass.Events.ERROR, (_event, data) => {
      if (data.fatal) fail();
    });
  }

  const listen = (name, callback) => {
    audio.addEventListener(name, callback);
    return () => audio.removeEventListener(name, callback);
  };
  const remove = [
    listen("playing", () => {
      if (!wantsPlay) {
        audio.pause();
        return;
      }
      emit("PLAY");
    }),
    listen("pause", () => emit("PAUSE")),
    listen("ended", () => {
      wantsPlay = false;
      emit("PAUSE");
      emit("FINISH");
    }),
    listen("timeupdate", () =>
      emit("PLAY_PROGRESS", { currentPosition: audio.currentTime * 1000 }),
    ),
    listen("loadedmetadata", () => {
      if (pendingSeek !== null) {
        audio.currentTime = pendingSeek;
        pendingSeek = null;
      }
    }),
    listen("error", () => {
      if (audio.error) fail();
    }),
  ];

  const loadTrack = (source, autoPlay, keepQueue = false) => {
    const action = ++generation;
    request?.abort();
    request = new AbortController();
    wantsPlay = false;
    audio.pause();
    failed = false;
    pendingSeek = null;
    if (!keepQueue) {
      index = 0;
      tracks = [];
    }
    emit("LOADING");
    const params = new URLSearchParams({ url: source });
    const src = `/api/audio?${params}`;
    if (hls) {
      hls.stopLoad();
      hls.detachMedia();
      hls.attachMedia(audio);
    } else {
      audio.src = src;
      audio.load();
    }
    if (autoPlay) play(); // Do not move this below await/fetch/useEffect.
    fetcher(`/api/playback?${params}`, { signal: request.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Không tải được nhạc SoundCloud.");
        if (generation !== action) return;
        if (keepQueue) tracks[index] = { ...tracks[index], ...data.tracks[0] };
        else tracks = data.tracks || [];
        if (hls) {
          if (data.protocol === "progressive") {
            // A full audio file is not an HLS playlist. Keep the same element
            // but detach MSE before assigning the original redirect source.
            hls.detachMedia();
            audio.src = src;
            audio.load();
            if (wantsPlay) play();
          } else hls.loadSource(src);
        }
        if (!failed) emit("READY");
      })
      .catch((error) => {
        if (generation === action && error.name !== "AbortError")
          fail(error.message);
      });
  };

  return {
    bind(event, callback) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(callback);
    },
    load(source, { auto_play = false } = {}) {
      loadTrack(source, auto_play);
    },
    play,
    pause() {
      wantsPlay = false;
      audio.pause();
    },
    skip(value) {
      const track = tracks[value];
      if (!track) return;
      index = value;
      loadTrack(
        track.permalink_url || `https://api.soundcloud.com/tracks/${track.id}`,
        true,
        true,
      );
    },
    seekTo(milliseconds) {
      const seconds = Math.max(0, milliseconds / 1000);
      if (!audio.readyState) pendingSeek = seconds;
      else audio.currentTime = seconds;
    },
    setVolume(value) {
      audio.volume = Math.max(0, Math.min(1, value / 100));
    },
    getCurrentSound(callback) {
      const track = tracks[index];
      callback(
        track
          ? {
              ...track,
              duration:
                Number.isFinite(audio.duration) && audio.duration > 0
                  ? audio.duration * 1000
                  : track.duration,
            }
          : null,
      );
    },
    getCurrentSoundIndex(callback) {
      callback(index);
    },
    getSounds(callback) {
      callback([...tracks]);
    },
    destroy() {
      generation++;
      request?.abort();
      wantsPlay = false;
      remove.forEach((fn) => fn());
      listeners.clear();
      hls?.destroy();
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    },
  };
}
