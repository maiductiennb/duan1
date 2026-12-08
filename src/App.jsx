import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  AudioLines,
  Check,
  Clock3,
  ExternalLink,
  Heart,
  Headphones,
  Library,
  Moon,
  Pause,
  Play,
  Repeat,
  Search,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { sources } from "./data";
import {
  availableTracks,
  formatTime,
  hydrateTrackMetadata,
  makeDeadline,
  remainingSeconds,
  soundCloudUrl,
  watchDeadline,
} from "./player";

const read = (key, fallback, session = false) => {
  try {
    return (
      JSON.parse((session ? sessionStorage : localStorage).getItem(key)) ??
      fallback
    );
  } catch {
    return fallback;
  }
};
const save = (key, value, session = false) => {
  try {
    (session ? sessionStorage : localStorage).setItem(
      key,
      JSON.stringify(value),
    );
  } catch {
    /* Storage is optional. */
  }
};
const storedSources = (key) => {
  const value = read(key, []);
  return Array.isArray(value)
    ? value.filter(
        (item) =>
          item &&
          soundCloudUrl(item.url || "") &&
          typeof item.title === "string",
      )
    : [];
};
const IconButton = ({ label, children, className = "", ...props }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    className={`icon-button ${className}`}
    {...props}
  >
    {children}
  </button>
);
let sdkPromise;
function loadSoundCloud() {
  if (window.SC?.Widget) return Promise.resolve(window.SC);
  if (!sdkPromise)
    sdkPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://w.soundcloud.com/player/api.js";
      script.onload = () => {
        if (window.SC?.Widget) resolve(window.SC);
        else {
          sdkPromise = null;
          script.remove();
          reject(new Error("SoundCloud chưa sẵn sàng. Hãy thử lại."));
        }
      };
      script.onerror = () => {
        sdkPromise = null;
        script.remove();
        reject(new Error("Không kết nối được SoundCloud. Hãy thử tải lại."));
      };
      document.head.appendChild(script);
    });
  return sdkPromise;
}

export default function App() {
  const [source, setSource] = useState(sources[0]);
  const [standalone, setStandalone] = useState(null);
  const [urlInput, setUrlInput] = useState("");
  const [inputError, setInputError] = useState("");
  const [searchType, setSearchType] = useState("tracks");
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searchStatus, setSearchStatus] = useState("idle");
  const [searchError, setSearchError] = useState("");
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sound, setSound] = useState(null);
  const [recommendations, setRecommendations] = useState({
    url: "",
    results: [],
    status: "idle",
  });
  const [sounds, setSounds] = useState([]);
  const [soundIndex, setSoundIndex] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(() => {
    const value = Number(read("wc-volume", 0.65));
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.65;
  });
  const [loop, setLoop] = useState(false);
  const [saved, setSaved] = useState(() => storedSources("wc-sc-saved"));
  const [history, setHistory] = useState(() => storedSources("wc-sc-history"));
  const [view, setView] = useState("discover");
  const [choice, setChoice] = useState(30);
  const [custom, setCustom] = useState("");
  const [timer, setTimer] = useState(() => {
    const value = read("wc-sc-timer", null, true);
    return Number.isFinite(value?.deadline) && makeDeadline(value?.minutes)
      ? value
      : null;
  });
  const [remaining, setRemaining] = useState(() =>
    timer ? remainingSeconds(timer.deadline) : 0,
  );
  const [expired, setExpired] = useState(false);
  const [notice, setNotice] = useState("");
  const iframe = useRef(null);
  const widget = useRef(null);
  const timerRef = useRef(timer);
  const expiredRef = useRef(false);
  const volumeRef = useRef(volume);
  const mutedVolume = useRef(volume || 0.65);
  const nextSourceRef = useRef(null);
  const finishRef = useRef(null);
  const autoPlay = useRef(false);
  const seeking = useRef(false);
  const relatedRequest = useRef(null);
  const playbackAction = useRef(0);
  const searchRequest = useRef(null);
  const title = sound?.title || source.title;
  const artist = sound?.user?.username || source.artist;
  const cover =
    sound?.artwork_url?.replace("-large", "-t500x500") || source.cover;
  const isSaved = saved.some((item) => item.url === source.url);
  const playable = availableTracks(sounds);
  const currentTrackUrl =
    sound?.permalink_url || (source.url.includes("/sets/") ? "" : source.url);
  volumeRef.current = volume;

  const expire = useCallback(() => {
    expiredRef.current = true;
    timerRef.current = null;
    widget.current?.pause();
    setPlaying(false);
    setExpired(true);
    setTimer(null);
    setRemaining(0);
    setNotice("Đã hết giờ. Nhạc đã dừng — ngủ ngon nhé.");
  }, []);

  function playMusic() {
    playbackAction.current++;
    if (status !== "ready") {
      setNotice("Nhấn nút phát trong khung SoundCloud khi nhạc tải xong.");
      return;
    }
    expiredRef.current = false;
    setExpired(false);
    widget.current?.play();
  }
  const openSource = (entry, play = false) => {
    playbackAction.current++;
    if (play) {
      expiredRef.current = false;
      setExpired(false);
    }
    if (entry.url === source.url) {
      if (play) playMusic();
      return;
    }
    autoPlay.current = play;
    widget.current?.pause();
    setStandalone(null);
    setSource(entry);
    setUrlInput("");
    setInputError("");
  };
  nextSourceRef.current = async () => {
    const request = relatedRequest.current;
    const action = playbackAction.current;
    if (!request || request.url !== currentTrackUrl) return;
    const results = await request.promise;
    if (
      request.signal.aborted ||
      action !== playbackAction.current ||
      expiredRef.current
    )
      return;
    if (timerRef.current && timerRef.current.deadline <= Date.now()) {
      expire();
      return;
    }
    if (!results.length) {
      setNotice(
        "SoundCloud chưa trả gợi ý cho bài này. Bấm Thử lại gợi ý hoặc chọn bài khác.",
      );
      return;
    }
    // Pick from SoundCloud's own recommendations, never the search result list.
    openSource(results[Math.floor(Math.random() * results.length)], true);
  };
  function playPlaylistTrack(item) {
    playbackAction.current++;
    expiredRef.current = false;
    setExpired(false);
    // Keep the already-playing album widget for tracks it has loaded. This
    // preserves browser playback permission instead of creating a new frame.
    if (!standalone && item.duration > 0) {
      widget.current?.skip(item.widgetIndex);
      widget.current?.getCurrentSoundIndex((index) => {
        if (index !== item.widgetIndex) return;
        setSoundIndex(index);
        widget.current?.seekTo(0);
        widget.current?.play();
      });
      return;
    }
    if (standalone?.id === item.id) {
      widget.current?.seekTo(0);
      playMusic();
      return;
    }
    autoPlay.current = true;
    widget.current?.pause();
    setStandalone({ id: item.id, index: item.widgetIndex });
  }
  finishRef.current = () => {
    if (
      expiredRef.current ||
      (timerRef.current && timerRef.current.deadline <= Date.now())
    ) {
      expire();
      return;
    }
    // Advance explicitly: SoundCloud can stop at its last hydrated song even
    // when getSounds includes more ID-only, unplayable entries.
    const nextTrack = playable.find((item) => item.widgetIndex > soundIndex);
    if (nextTrack) {
      playPlaylistTrack(nextTrack);
      return;
    }
    if (loop) {
      if (playable[0]) playPlaylistTrack(playable[0]);
    } else nextSourceRef.current?.();
  };

  useEffect(() => {
    let disposed = false;
    let instance;
    setStatus("loading");
    setError("");
    setPlaying(false);
    setSound(null);
    if (!standalone) setSounds([]);
    setSoundIndex(standalone?.index || 0);
    setElapsed(0);
    setDuration(0);
    const timeout = setTimeout(() => {
      if (!disposed) {
        setStatus("error");
        setError(
          "SoundCloud tải hơi lâu. Kiểm tra mạng hoặc thử một link khác.",
        );
      }
    }, 20000);
    loadSoundCloud()
      .then((SC) => {
        if (disposed || !iframe.current) return;
        instance = SC.Widget(iframe.current);
        widget.current = instance;
        const targetUrl = standalone
          ? `https://api.soundcloud.com/tracks/${standalone.id}`
          : source.url;
        if (new URL(iframe.current.src).searchParams.get("url") !== targetUrl) {
          // Use the official in-place loader with autoplay requested at load
          // time; do not replace the iframe's browsing context between songs.
          instance.load(encodeURIComponent(targetUrl), {
            auto_play: autoPlay.current,
            visual: true,
            show_comments: false,
            show_reposts: false,
            show_user: true,
            download: false,
            buying: false,
          });
        }
        const update = () => {
          instance.getCurrentSound((value) => {
            if (!disposed) {
              setSound(value);
              setDuration((value?.duration || 0) / 1000);
            }
          });
          instance.getCurrentSoundIndex((value) => {
            if (disposed) return;
            const trackIndex = standalone?.index ?? value;
            setSoundIndex(trackIndex);
            // SoundCloud initially returns ID-only records after the first
            // few songs. Merge metadata as each song becomes available.
            instance.getCurrentSound((current) => {
              if (disposed || !current) return;
              setSounds((previous) =>
                previous.map((item, index) =>
                  index === trackIndex ? { ...item, ...current } : item,
                ),
              );
            });
          });
        };
        instance.bind(SC.Widget.Events.READY, () => {
          if (disposed) return;
          clearTimeout(timeout);
          setStatus("ready");
          setError("");
          instance.setVolume(volumeRef.current * 100);
          if (!standalone)
            instance.getSounds((value) => {
              if (disposed) return;
              const entries = Array.isArray(value) ? value : [];
              setSounds(entries);
            });
          update();
          if (autoPlay.current && !expiredRef.current) {
            autoPlay.current = false;
            instance.seekTo(0);
            instance.play();
          }
        });
        instance.bind(SC.Widget.Events.PLAY, () => {
          if (disposed) return;
          if (
            expiredRef.current ||
            (timerRef.current && timerRef.current.deadline <= Date.now())
          ) {
            expire();
            return;
          }
          setPlaying(true);
          playbackAction.current++;
          update();
        });
        instance.bind(
          SC.Widget.Events.PAUSE,
          () => !disposed && setPlaying(false),
        );
        instance.bind(
          SC.Widget.Events.PLAY_PROGRESS,
          (event) =>
            !disposed &&
            !seeking.current &&
            setElapsed(event.currentPosition / 1000),
        );
        instance.bind(
          SC.Widget.Events.FINISH,
          () => !disposed && finishRef.current?.(),
        );
        instance.bind(SC.Widget.Events.ERROR, () => {
          if (!disposed) {
            clearTimeout(timeout);
            setStatus("error");
            setPlaying(false);
            setError(
              "Bài này không phát được tại đây. Thử bài khác hoặc dán playlist công khai.",
            );
          }
        });
      })
      .catch((err) => {
        if (!disposed) {
          clearTimeout(timeout);
          setStatus("error");
          setError(err.message);
        }
      });
    return () => {
      disposed = true;
      clearTimeout(timeout);
      if (instance && window.SC)
        Object.values(window.SC.Widget.Events).forEach((event) => {
          try {
            instance.unbind(event);
          } catch {
            /* The removed frame already stopped audio. */
          }
        });
      widget.current = null;
    };
  }, [source.url, standalone?.id, reload, expire]);
  const collectionIds = sounds.map((item) => item.id).join(",");
  useEffect(() => {
    if (!collectionIds) return;
    const request = new AbortController();
    // Batch progress is independent of metadata success and each song's iframe.
    hydrateTrackMetadata(
      sounds.filter((item) => !item.title && item.id).map((item) => item.id),
      (tracks) => {
        setSounds((previous) =>
          previous.map((item) => {
            const resolved = tracks.find(
              (track) => track.id === item.id && track.title,
            );
            return resolved ? { ...item, ...resolved } : item;
          }),
        );
      },
      request.signal,
    );
    return () => request.abort();
  }, [source.url, collectionIds, reload]);
  const loadRecommendations = useCallback((url) => {
    relatedRequest.current?.abort();
    if (!url) {
      relatedRequest.current = null;
      setRecommendations({ url: "", results: [], status: "idle" });
      return;
    }
    const controller = new AbortController();
    setRecommendations({ url, results: [], status: "loading" });
    const promise = fetch(
      `/api/recommendations?${new URLSearchParams({ url })}`,
      { signal: controller.signal },
    )
      .then((response) => {
        if (!response.ok) throw new Error("Unavailable");
        return response.json();
      })
      .then((data) => {
        const results = Array.isArray(data.results)
          ? data.results.filter((item) => item.url !== url)
          : [];
        if (!controller.signal.aborted)
          setRecommendations({
            url,
            results,
            status: results.length ? "ready" : "empty",
          });
        return results;
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setRecommendations({ url, results: [], status: "error" });
        return [];
      });
    relatedRequest.current = {
      url,
      promise,
      signal: controller.signal,
      abort: () => controller.abort(),
    };
  }, []);
  useEffect(() => {
    loadRecommendations(currentTrackUrl);
    return () => relatedRequest.current?.abort();
  }, [currentTrackUrl, loadRecommendations]);
  useEffect(() => {
    save("wc-volume", volume);
    widget.current?.setVolume(volume * 100);
  }, [volume]);
  useEffect(() => save("wc-sc-saved", saved), [saved]);
  useEffect(() => save("wc-sc-history", history), [history]);
  useEffect(() => save("wc-sc-timer", timer, true), [timer]);
  useEffect(() => {
    setHistory((previous) =>
      [source, ...previous.filter((item) => item.url !== source.url)].slice(
        0,
        30,
      ),
    );
  }, [source]);
  useEffect(() => {
    if (timer) return watchDeadline(timer.deadline, setRemaining, expire);
  }, [timer, expire]);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(id);
  }, [notice]);

  const seek = (seconds) => {
    widget.current?.seekTo(seconds * 1000);
    setElapsed(seconds);
  };
  const next = () => {
    const nextTrack = playable.find((item) => item.widgetIndex > soundIndex);
    if (nextTrack) {
      playPlaylistTrack(nextTrack);
    } else nextSourceRef.current?.();
  };
  const previous = () => {
    if (elapsed > 3) seek(0);
    else if (playable.some((item) => item.widgetIndex < soundIndex)) {
      playPlaylistTrack(
        playable.filter((item) => item.widgetIndex < soundIndex).at(-1),
      );
    } else {
      const previousSource = history.find((item) => item.url !== source.url);
      if (previousSource) openSource(previousSource, true);
      else seek(0);
    }
  };
  const mute = () => {
    if (volume) {
      mutedVolume.current = volume;
      setVolume(0);
    } else setVolume(mutedVolume.current || 0.65);
  };
  const runSearch = async (term = urlInput, type = searchType) => {
    const query = term.trim();
    searchRequest.current?.abort();
    if (query.length < 2 || query.length > 120) {
      setSearchStatus("idle");
      setInputError("Nhập tên bài hoặc nghệ sĩ từ 2 đến 120 ký tự.");
      return;
    }
    const controller = new AbortController();
    searchRequest.current = controller;
    setSearchTerm(query);
    setSearchType(type);
    setSearchResults([]);
    setSearchStatus("loading");
    setSearchError("");
    setInputError("");
    try {
      const params = new URLSearchParams({ q: query, type });
      const response = await fetch(`/api/search?${params}`, {
        signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Không tìm được nhạc. Thử lại nhé.");
      if (controller.signal.aborted) return;
      setSearchResults(data.results);
      setSearchStatus("ready");
    } catch (error) {
      if (controller.signal.aborted) return;
      setSearchStatus("error");
      setSearchError(error.message || "Không kết nối được SoundCloud.");
    }
  };
  useEffect(() => () => searchRequest.current?.abort(), []);
  const submitUrl = (event) => {
    event.preventDefault();
    if (!/^https?:\/\//i.test(urlInput.trim())) {
      runSearch();
      return;
    }
    const url = soundCloudUrl(urlInput);
    if (!url) {
      setInputError(
        "Dán link bài hát hoặc playlist SoundCloud công khai (https://soundcloud.com/…).",
      );
      return;
    }
    openSource(
      {
        url,
        title: "Nhạc từ SoundCloud",
        artist: "SoundCloud",
        type: "Link của bạn",
        cover: "",
      },
      true,
      sources,
    );
    fetch(`/api/source?${new URLSearchParams({ url })}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((entry) => {
        if (!entry?.title) return;
        setSource((current) =>
          current.url === url ? { ...current, ...entry } : current,
        );
      })
      .catch(() => {});
  };
  const startTimer = (event) => {
    event.preventDefault();
    const minutes =
      choice === "custom" ? custom.trim().replace(",", ".") : choice;
    const deadline = makeDeadline(minutes);
    if (!deadline) return;
    const value = { deadline, minutes: Number(minutes) };
    timerRef.current = value;
    setTimer(value);
    setRemaining(Math.ceil(Number(minutes) * 60));
    expiredRef.current = false;
    setExpired(false);
    setNotice(
      `Đã hẹn dừng sau ${minutes} phút. Nhạc vẫn tự chuyển bài cho đến khi hết giờ.`,
    );
  };
  const cancelTimer = () => {
    timerRef.current = null;
    setTimer(null);
    setRemaining(0);
    setNotice("Đã hủy hẹn giờ. Nhạc tiếp tục phát bình thường.");
  };
  const toggleSave = () => {
    const entry = {
      ...source,
      title: source.title === "Nhạc từ SoundCloud" ? title : source.title,
      artist,
      cover,
    };
    setSaved((previous) =>
      isSaved
        ? previous.filter((item) => item.url !== source.url)
        : [entry, ...previous],
    );
  };
  const items =
    view === "saved" ? saved : view === "history" ? history : sources;
  const progress = duration ? Math.min(100, (elapsed / duration) * 100) : 0;
  const showTimer = () =>
    document
      .getElementById("sleep-timer")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  const openLibrary = (value) => {
    setView(value);
    requestAnimationFrame(() =>
      document
        .getElementById("music-library")
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a href="#" className="brand">
          <AudioLines size={27} />
          wavecloud<span>.</span>
        </a>
        <span className="sidebar-caption">KHÔNG GIAN ÂM NHẠC</span>
        <nav aria-label="Thư viện">
          <button
            className={view === "discover" ? "nav-item active" : "nav-item"}
            onClick={() => openLibrary("discover")}
          >
            <Headphones size={20} />
            Khám phá
            {view === "discover" && <ArrowRight size={15} />}
          </button>
          <button
            className={view === "saved" ? "nav-item active" : "nav-item"}
            onClick={() => openLibrary("saved")}
          >
            <Heart size={20} />
            Đã lưu<span>{saved.length}</span>
          </button>
          <button
            className={view === "history" ? "nav-item active" : "nav-item"}
            onClick={() => openLibrary("history")}
          >
            <Clock3 size={20} />
            Mở gần đây
          </button>
        </nav>
        <div className="sidebar-divider" />
        <div className="sidebar-caption library-heading">
          <Library size={15} />
          MỞ NHANH
        </div>
        <div className="quick-links">
          {sources.map((item) => (
            <button
              key={item.url}
              onClick={() => openSource(item, true, sources)}
              className={
                item.url === source.url ? "quick-link selected" : "quick-link"
              }
            >
              <img src={item.cover} alt="" />
              <span>
                <strong>{item.title}</strong>
                <small>{item.artist}</small>
              </span>
              {item.url === source.url && <AudioLines size={16} />}
            </button>
          ))}
        </div>
        <div className="sidebar-note">
          <Moon size={22} />
          <strong>
            Nhạc cứ chạy.
            <br />
            Đến giờ, tự nghỉ.
          </strong>
          <p>Thư giãn với nhạc SoundCloud, để Wavecloud lo giờ tắt.</p>
        </div>
        <a
          className="feedback-link"
          href="https://app.devin.ai/sessions/ba6e50e3b51c472c815c70d3e088fd62"
          target="_blank"
          rel="noreferrer"
        >
          Góp ý cho Wavecloud <ExternalLink size={12} />
        </a>
      </aside>
      <main className="workspace">
        <header className="topbar">
          <span className="mobile-brand">
            <AudioLines size={24} />
            wavecloud.
          </span>
          <span className="topbar-label">
            <i className="live-dot" />
            Âm nhạc từ SoundCloud
          </span>
          <button className="timer-shortcut" onClick={showTimer}>
            <Moon size={17} />
            {timer ? formatTime(remaining) : "Hẹn giờ tắt"}
          </button>
        </header>
        <div className="workspace-body">
          <section className="welcome">
            <div>
              <span className="eyebrow">YOUR MUSIC. YOUR SPACE.</span>
              <h1>
                Bật nhạc lên.
                <br className="mobile-break" /> Chậm lại một chút<span>.</span>
              </h1>
              <p>Nhạc trên SoundCloud. Không tải về, không đăng lại.</p>
            </div>
            <AudioLines className="welcome-mark" size={64} />
          </section>
          <form className="url-form" onSubmit={submitUrl} role="search">
            <Search size={20} />
            <input
              aria-label="Tìm bài hát, nghệ sĩ hoặc dán link SoundCloud"
              value={urlInput}
              onChange={(event) => {
                setUrlInput(event.target.value);
                setInputError("");
              }}
              placeholder="Tìm bài hát, nghệ sĩ hoặc dán link SoundCloud…"
            />
            <button type="submit">
              Tìm kiếm <ArrowRight size={17} />
            </button>
          </form>
          {inputError && (
            <p className="input-error" role="alert">
              {inputError}
            </p>
          )}
          {searchStatus !== "idle" && (
            <section
              className="search-panel"
              aria-label="Kết quả tìm kiếm"
              aria-busy={searchStatus === "loading"}
            >
              <div className="section-heading">
                <div>
                  <span className="eyebrow orange">TÌM TRÊN SOUNDCLOUD</span>
                  <h2>Kết quả cho “{searchTerm}”</h2>
                </div>
                <IconButton
                  label="Đóng tìm kiếm"
                  onClick={() => {
                    searchRequest.current?.abort();
                    setSearchStatus("idle");
                  }}
                >
                  <X size={18} />
                </IconButton>
              </div>
              <div className="search-filters" aria-label="Loại kết quả">
                <button
                  aria-pressed={searchType === "tracks"}
                  onClick={() => runSearch(searchTerm, "tracks")}
                >
                  Bài hát
                </button>
                <button
                  aria-pressed={searchType === "playlists"}
                  onClick={() => runSearch(searchTerm, "playlists")}
                >
                  Playlist
                </button>
                <span>Chọn một bài để nghe ngay</span>
              </div>
              {searchStatus === "loading" && (
                <p className="search-message" role="status">
                  Đang tìm nhạc trên SoundCloud…
                </p>
              )}
              {searchStatus === "error" && (
                <div className="search-message" role="alert">
                  <p>{searchError}</p>
                  <button
                    className="search-retry"
                    onClick={() => runSearch(searchTerm)}
                  >
                    Thử lại
                  </button>
                </div>
              )}
              {searchStatus === "ready" && !searchResults.length && (
                <p className="search-message" role="status">
                  Chưa tìm thấy kết quả. Thử tên bài hoặc nghệ sĩ khác nhé.
                </p>
              )}
              <div className="search-results">
                {searchResults.map((item, index) => (
                  <button
                    key={item.url}
                    className={`search-result ${source.url === item.url ? "selected" : ""}`}
                    onClick={() => openSource(item, true)}
                    aria-label={`Phát ${item.title}`}
                  >
                    <span className="result-number">
                      {source.url === item.url && playing ? (
                        <AudioLines size={17} />
                      ) : (
                        String(index + 1).padStart(2, "0")
                      )}
                    </span>
                    <span className="result-art">
                      {item.cover ? (
                        <img src={item.cover} alt="" loading="lazy" />
                      ) : (
                        <AudioLines size={23} />
                      )}
                    </span>
                    <span className="result-info">
                      <strong>{item.title}</strong>
                      <small>
                        {item.artist} · {item.type}
                      </small>
                    </span>
                    <span className="result-play">
                      <Play size={18} fill="currentColor" />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
          <div className="listening-layout">
            <div className="music-column">
              <section
                className="listening-panel"
                aria-label="Nghe nhạc SoundCloud"
              >
                <div className="section-heading">
                  <div>
                    <span className="eyebrow orange">
                      ĐANG MỞ TRÊN SOUNDCLOUD
                    </span>
                    <h2>{source.title}</h2>
                    <p>
                      {source.artist}
                      <span>
                        {" "}
                        ·{" "}
                        {playable.length > 1
                          ? `${playable.length} bài sẵn sàng`
                          : "Trình phát chính thức"}
                      </span>
                    </p>
                  </div>
                  <div className="heading-actions">
                    <IconButton
                      label={isSaved ? "Bỏ lưu" : "Lưu vào thư viện"}
                      className={isSaved ? "selected" : ""}
                      onClick={toggleSave}
                    >
                      <Heart
                        size={20}
                        fill={isSaved ? "currentColor" : "none"}
                      />
                    </IconButton>
                    <a
                      aria-label="Mở bản gốc trên SoundCloud"
                      title="Mở bản gốc trên SoundCloud"
                      className="icon-button"
                      href={source.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink size={18} />
                    </a>
                  </div>
                </div>
                <div className="embed-wrap">
                  <iframe
                    key={reload}
                    ref={iframe}
                    title="Trình phát nhạc SoundCloud"
                    allow="autoplay"
                    src={`https://w.soundcloud.com/player/?url=${encodeURIComponent(sources[0].url)}&color=%23ff743f&auto_play=false&visual=true&show_comments=false&show_reposts=false&show_user=true&download=false&buying=false`}
                  />
                  {expired && (
                    <div className="expired-overlay">
                      <span className="moon-disc">
                        <Moon size={36} />
                      </span>
                      <h3>Đến giờ nghỉ rồi.</h3>
                      <p>Wavecloud đã dừng nhạc theo hẹn giờ.</p>
                      <button className="primary-button" onClick={playMusic}>
                        <Play size={17} fill="currentColor" />
                        Tiếp tục nghe
                      </button>
                    </div>
                  )}
                </div>
                <div className="embed-status">
                  <i
                    className={`live-dot ${status === "ready" ? "" : "waiting"}`}
                  />
                  <span>
                    {error ||
                      (status === "loading"
                        ? "Đang kết nối SoundCloud…"
                        : playing
                          ? "Đang phát trực tiếp từ SoundCloud"
                          : "Nhấn phát trong khung SoundCloud để nghe nhạc")}
                  </span>
                  {status === "error" && (
                    <button onClick={() => setReload((value) => value + 1)}>
                      Thử lại
                    </button>
                  )}
                </div>
              </section>
              {playable.length > 1 && (
                <section className="tracklist">
                  <div className="section-heading compact">
                    <h2>Trong playlist này</h2>
                    <span>
                      {playable.length} bài sẵn sàng · Tự động phát tiếp
                    </span>
                  </div>
                  {playable.map((item, index) => (
                    <button
                      key={item.id || index}
                      className={`track-row ${item.widgetIndex === soundIndex ? "current" : ""}`}
                      aria-label={`Phát ${item.title || `bài ${index + 1}`}`}
                      onClick={() => {
                        playPlaylistTrack(item);
                      }}
                    >
                      <span className="track-number">
                        {item.widgetIndex === soundIndex && playing ? (
                          <AudioLines size={17} />
                        ) : (
                          index + 1
                        )}
                      </span>
                      <span className="track-title">
                        <strong>
                          {item.title ||
                            `Bài ${index + 1} · Chọn để tải thông tin`}
                        </strong>
                        <small>{item.user?.username || source.artist}</small>
                      </span>
                      <span>
                        {item.duration ? formatTime(item.duration / 1000) : "—"}
                      </span>
                      <Play size={15} />
                    </button>
                  ))}
                </section>
              )}
              <section
                className="tracklist"
                aria-label="Gợi ý phát tiếp từ SoundCloud"
              >
                <div className="section-heading compact">
                  <div>
                    <span className="eyebrow orange">SOUNDCLOUD RADIO</span>
                    <h2>Nghe tiếp theo gu này</h2>
                  </div>
                </div>
                <p className="search-message">
                  Hết bài hoặc playlist sẽ phát ngẫu nhiên từ gợi ý liên quan
                  của SoundCloud, không lấy kết quả tìm kiếm.
                </p>
                {recommendations.status === "loading" && (
                  <p className="search-message" role="status">
                    Đang lấy gợi ý từ SoundCloud…
                  </p>
                )}
                {["error", "empty"].includes(recommendations.status) && (
                  <div className="search-message" role="status">
                    <p>SoundCloud chưa trả gợi ý cho bài này.</p>
                    <button
                      className="search-retry"
                      onClick={() => loadRecommendations(currentTrackUrl)}
                    >
                      Thử lại gợi ý
                    </button>
                  </div>
                )}
                {recommendations.results.map((item, index) => (
                  <button
                    key={item.url}
                    className="search-result"
                    onClick={() => openSource(item, true)}
                    aria-label={`Phát gợi ý ${item.title}`}
                  >
                    <span className="result-number">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="result-art">
                      {item.cover ? (
                        <img src={item.cover} alt="" loading="lazy" />
                      ) : (
                        <AudioLines size={23} />
                      )}
                    </span>
                    <span className="result-info">
                      <strong>{item.title}</strong>
                      <small>{item.artist} · SoundCloud gợi ý</small>
                    </span>
                    <span className="result-play">
                      <Play size={18} fill="currentColor" />
                    </span>
                  </button>
                ))}
              </section>
            </div>
            <aside
              id="sleep-timer"
              className="sleep-panel"
              aria-label="Hẹn giờ tắt nhạc"
            >
              <div className="sleep-heading">
                <span className="moon-disc">
                  <Moon size={24} />
                </span>
                <span className="tiny-label">SLEEP TIMER</span>
              </div>
              <h2>
                {expired
                  ? "Ngủ ngon nhé."
                  : timer
                    ? "Cứ nghe, rồi nghỉ."
                    : "Nghe thêm một chút?"}
              </h2>
              <p>
                Hết bài này, nhạc tự chuyển bài khác. Chỉ dừng khi hết thời gian
                bạn hẹn.
              </p>
              {timer ? (
                <div className="countdown">
                  <span>CÒN LẠI</span>
                  <strong>{formatTime(remaining)}</strong>
                  <small>
                    Dừng lúc{" "}
                    {new Date(timer.deadline).toLocaleTimeString("vi-VN", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </small>
                </div>
              ) : (
                <div className="timer-illustration" aria-hidden="true">
                  <span />
                  <Moon size={46} />
                  <span />
                </div>
              )}
              {timer && (
                <button
                  id="cancel-timer"
                  className="cancel-timer"
                  onClick={cancelTimer}
                >
                  <X size={14} /> Hủy hẹn giờ
                </button>
              )}
              <form onSubmit={startTimer} noValidate>
                <div className="timer-options">
                  {[15, 30, 45, 60].map((minutes) => (
                    <button
                      key={minutes}
                      type="button"
                      aria-pressed={choice === minutes}
                      className={choice === minutes ? "selected" : ""}
                      onClick={() => setChoice(minutes)}
                    >
                      <strong>{minutes}</strong>
                      <span>phút</span>
                      {choice === minutes && <Check size={12} />}
                    </button>
                  ))}
                </div>
                <div
                  className={`custom-timer ${choice === "custom" ? "selected" : ""}`}
                >
                  <button
                    type="button"
                    aria-pressed={choice === "custom"}
                    onClick={() => setChoice("custom")}
                  >
                    <Clock3 size={16} />
                    Tùy chỉnh
                  </button>
                  <input
                    aria-label="Số phút tùy chỉnh"
                    type="text"
                    inputMode="decimal"
                    placeholder="0,1–180"
                    value={custom}
                    onClick={() => {
                      if (makeDeadline(custom)) setChoice("custom");
                    }}
                    onChange={(event) => {
                      setChoice("custom");
                      setCustom(event.target.value);
                    }}
                  />
                  <span>phút</span>
                </div>
                {choice === "custom" && !makeDeadline(custom) && (
                  <small className="validation">
                    Nhập từ 0,1 đến 180 phút.
                  </small>
                )}
                <button
                  type="submit"
                  className="timer-start"
                  disabled={choice === "custom" && !makeDeadline(custom)}
                >
                  <Moon size={17} />
                  {timer ? "Cập nhật hẹn giờ" : "Bắt đầu hẹn giờ"}
                </button>
              </form>
              <div className="timer-note">
                <Check size={14} />
                <span>Chuyển bài không làm mất hẹn giờ</span>
              </div>
              <small className="timer-caveat">
                Chỉ điều khiển nhạc trong Wavecloud. Giữ trình duyệt hoạt động
                để hẹn giờ chạy đúng.
              </small>
            </aside>
          </div>
          <section className="discovery" id="music-library">
            <div className="section-heading">
              <div>
                <span className="eyebrow">TỪ SOUNDCLOUD, DÀNH CHO BẠN</span>
                <h2>
                  {view === "saved"
                    ? "Thư viện đã lưu"
                    : view === "history"
                      ? "Mở gần đây"
                      : "Chọn một giai điệu"}
                </h2>
              </div>
              <span className="source-badge">
                <Headphones size={14} />
                SoundCloud
              </span>
            </div>
            <div className="mobile-library-tabs">
              <button
                onClick={() => setView("discover")}
                aria-pressed={view === "discover"}
              >
                Khám phá
              </button>
              <button
                onClick={() => setView("saved")}
                aria-pressed={view === "saved"}
              >
                Đã lưu
              </button>
              <button
                onClick={() => setView("history")}
                aria-pressed={view === "history"}
              >
                Gần đây
              </button>
            </div>
            <div className="source-grid">
              {items.map((item) => (
                <button
                  className={`source-card ${item.url === source.url ? "selected" : ""}`}
                  key={item.url}
                  onClick={() => openSource(item, true, items)}
                >
                  <div className="source-art">
                    {item.cover ? (
                      <img
                        src={item.cover}
                        alt={`Ảnh bìa ${item.title}`}
                        loading="lazy"
                      />
                    ) : (
                      <AudioLines size={45} />
                    )}
                    <span className="card-play">
                      <Play size={21} fill="currentColor" />
                    </span>
                  </div>
                  <strong>{item.title}</strong>
                  <span>{item.artist}</span>
                  <small>{item.type || "SoundCloud"}</small>
                </button>
              ))}
            </div>
            {!items.length && (
              <p className="empty-state">
                {view === "saved"
                  ? "Nhấn trái tim bên trình phát để lưu bài hát hoặc playlist của bạn."
                  : "Những bài hát và playlist bạn mở sẽ xuất hiện ở đây."}
              </p>
            )}
          </section>
          <footer className="page-footer">
            <span>
              <AudioLines size={15} />
              Powered by SoundCloud embeds
            </span>
            <span>Không tải nhạc. Chỉ kết nối với giai điệu.</span>
          </footer>
        </div>
      </main>
      <footer className="player-bar" aria-label="Điều khiển nhạc">
        <div className="now-playing">
          {cover ? (
            <img src={cover} alt="" />
          ) : (
            <span className="cover-placeholder">
              <AudioLines size={24} />
            </span>
          )}
          <div>
            <strong>{title}</strong>
            <span>{artist}</span>
          </div>
          <IconButton
            label={isSaved ? "Bỏ lưu bài đang mở" : "Lưu bài đang mở"}
            onClick={toggleSave}
            className={isSaved ? "selected" : ""}
          >
            <Heart size={18} fill={isSaved ? "currentColor" : "none"} />
          </IconButton>
        </div>
        <div className="player-center">
          <div className="transport">
            <IconButton
              label="Lặp lại bộ sưu tập"
              aria-pressed={loop}
              className={loop ? "selected" : ""}
              onClick={() => setLoop(!loop)}
            >
              <Repeat size={17} />
            </IconButton>
            <IconButton
              label="Bài trước"
              onClick={previous}
              disabled={status !== "ready"}
            >
              <SkipBack size={20} fill="currentColor" />
            </IconButton>
            <button
              className="main-play"
              aria-label={playing ? "Tạm dừng" : "Phát nhạc"}
              onClick={() => (playing ? widget.current?.pause() : playMusic())}
              disabled={status !== "ready"}
            >
              {playing ? (
                <Pause size={21} fill="currentColor" />
              ) : (
                <Play size={21} fill="currentColor" />
              )}
            </button>
            <IconButton
              label="Bài tiếp theo"
              onClick={next}
              disabled={status !== "ready"}
            >
              <SkipForward size={20} fill="currentColor" />
            </IconButton>
            <span className="streaming-label">SOUNDCLOUD</span>
          </div>
          <div className="progress-row">
            <span>{formatTime(elapsed)}</span>
            <input
              aria-label="Tua bài hát"
              type="range"
              min="0"
              max={duration || 1}
              step="0.1"
              value={Math.min(elapsed, duration || 1)}
              disabled={!duration}
              onPointerDown={() => {
                seeking.current = true;
              }}
              onPointerUp={() => {
                seeking.current = false;
              }}
              onPointerCancel={() => {
                seeking.current = false;
              }}
              onBlur={() => {
                seeking.current = false;
              }}
              onChange={(event) => seek(Number(event.target.value))}
              style={{ "--progress": `${progress}%` }}
            />
            <span>{formatTime(duration)}</span>
          </div>
        </div>
        <div className="player-tools">
          <IconButton label={volume ? "Tắt tiếng" : "Bật tiếng"} onClick={mute}>
            {volume ? <Volume2 size={19} /> : <VolumeX size={19} />}
          </IconButton>
          <input
            aria-label="Âm lượng"
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            onChange={(event) => setVolume(Number(event.target.value))}
            style={{ "--progress": `${volume * 100}%` }}
          />
          <button
            className={`player-timer ${timer ? "selected" : ""}`}
            aria-label="Mở hẹn giờ"
            onClick={showTimer}
          >
            <Moon size={19} />
            {timer && <span>{formatTime(remaining)}</span>}
          </button>
        </div>
      </footer>
      {notice && (
        <div className="toast" role="status">
          <Check size={17} />
          {notice}
          <button aria-label="Đóng thông báo" onClick={() => setNotice("")}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
