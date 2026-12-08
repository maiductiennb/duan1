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
  Link2,
  Moon,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { sources } from "./data";
import {
  formatTime,
  makeDeadline,
  soundCloudUrl,
  watchDeadline,
} from "./player";

const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const save = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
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
  const [urlInput, setUrlInput] = useState("");
  const [inputError, setInputError] = useState("");
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sound, setSound] = useState(null);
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
  const [timer, setTimer] = useState(null);
  const [remaining, setRemaining] = useState(0);
  const [expired, setExpired] = useState(false);
  const [notice, setNotice] = useState("");
  const iframe = useRef(null);
  const widget = useRef(null);
  const timerRef = useRef(null);
  const expiredRef = useRef(false);
  const volumeRef = useRef(volume);
  const mutedVolume = useRef(volume || 0.65);
  const nextSourceRef = useRef(null);
  const finishRef = useRef(null);
  const autoPlay = useRef(false);
  const title = sound?.title || source.title;
  const artist = sound?.user?.username || source.artist;
  const cover =
    sound?.artwork_url?.replace("-large", "-t500x500") || source.cover;
  const isSaved = saved.some((item) => item.url === source.url);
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
    if (status !== "ready") {
      setNotice("Nhấn nút phát trong khung SoundCloud khi nhạc tải xong.");
      return;
    }
    expiredRef.current = false;
    setExpired(false);
    widget.current?.play();
  }
  const openSource = (entry, play = false) => {
    if (entry.url === source.url) {
      if (play) playMusic();
      return;
    }
    autoPlay.current = play;
    widget.current?.pause();
    setSource(entry);
    setUrlInput("");
    setInputError("");
  };
  nextSourceRef.current = () => {
    const index = sources.findIndex((item) => item.url === source.url);
    openSource(sources[(index + 1) % sources.length], true);
  };
  finishRef.current = () => {
    if (
      expiredRef.current ||
      (timerRef.current && timerRef.current.deadline <= Date.now())
    ) {
      expire();
      return;
    }
    // Multi-track widgets advance automatically. Continue with another real
    // SoundCloud source when the collection ends; never reset the deadline.
    if (sounds.length > 1 && soundIndex < sounds.length - 1) return;
    if (loop) {
      widget.current?.skip(0);
      widget.current?.play();
    } else nextSourceRef.current?.();
  };

  useEffect(() => {
    let disposed = false;
    let instance;
    setStatus("loading");
    setError("");
    setPlaying(false);
    setSound(null);
    setSounds([]);
    setSoundIndex(0);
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
        const update = () => {
          instance.getCurrentSound((value) => {
            if (!disposed) {
              setSound(value);
              setDuration((value?.duration || 0) / 1000);
            }
          });
          instance.getCurrentSoundIndex(
            (value) => !disposed && setSoundIndex(value),
          );
        };
        instance.bind(SC.Widget.Events.READY, () => {
          if (disposed) return;
          clearTimeout(timeout);
          setStatus("ready");
          setError("");
          instance.setVolume(volumeRef.current * 100);
          instance.getSounds(
            (value) =>
              !disposed && setSounds(Array.isArray(value) ? value : []),
          );
          update();
          if (autoPlay.current && !expiredRef.current) {
            autoPlay.current = false;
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
          update();
        });
        instance.bind(
          SC.Widget.Events.PAUSE,
          () => !disposed && setPlaying(false),
        );
        instance.bind(
          SC.Widget.Events.PLAY_PROGRESS,
          (event) => !disposed && setElapsed(event.currentPosition / 1000),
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
  }, [source.url, reload, expire]);
  useEffect(() => {
    save("wc-volume", volume);
    widget.current?.setVolume(volume * 100);
  }, [volume]);
  useEffect(() => save("wc-sc-saved", saved), [saved]);
  useEffect(() => save("wc-sc-history", history), [history]);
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
    if (sounds.length && soundIndex < sounds.length - 1) {
      widget.current?.next();
      widget.current?.play();
    } else nextSourceRef.current?.();
  };
  const previous = () => {
    if (elapsed > 3) seek(0);
    else if (soundIndex > 0) {
      widget.current?.prev();
      widget.current?.play();
    } else {
      const index = sources.findIndex((item) => item.url === source.url);
      openSource(sources[(index - 1 + sources.length) % sources.length], true);
    }
  };
  const mute = () => {
    if (volume) {
      mutedVolume.current = volume;
      setVolume(0);
    } else setVolume(mutedVolume.current || 0.65);
  };
  const submitUrl = (event) => {
    event.preventDefault();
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
    );
  };
  const startTimer = (event) => {
    event.preventDefault();
    const minutes = choice === "custom" ? custom : choice;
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
      ?.scrollIntoView({ behavior: "smooth", block: "center" });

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
            onClick={() => setView("discover")}
          >
            <Headphones size={20} />
            Khám phá
            <ArrowRight size={15} />
          </button>
          <button
            className={view === "saved" ? "nav-item active" : "nav-item"}
            onClick={() => setView("saved")}
          >
            <Heart size={20} />
            Đã lưu<span>{saved.length}</span>
          </button>
          <button
            className={view === "history" ? "nav-item active" : "nav-item"}
            onClick={() => setView("history")}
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
              onClick={() => openSource(item, true)}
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
          <form className="url-form" onSubmit={submitUrl}>
            <Link2 size={20} />
            <input
              aria-label="Link bài hát hoặc playlist SoundCloud"
              value={urlInput}
              onChange={(event) => {
                setUrlInput(event.target.value);
                setInputError("");
              }}
              placeholder="Dán link bài hát hoặc playlist SoundCloud…"
              inputMode="url"
            />
            <button type="submit">
              Mở nhạc <ArrowRight size={17} />
            </button>
          </form>
          {inputError && (
            <p className="input-error" role="alert">
              {inputError}
            </p>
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
                        {sounds.length > 1
                          ? `${sounds.length} bài hát`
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
                    key={`${source.url}:${reload}`}
                    ref={iframe}
                    title="Trình phát nhạc SoundCloud"
                    allow="autoplay"
                    src={`https://w.soundcloud.com/player/?url=${encodeURIComponent(source.url)}&color=%23ff743f&auto_play=false&visual=true&show_comments=false&show_reposts=false&show_user=true&download=false&buying=false`}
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
              {sounds.length > 1 && (
                <section className="tracklist">
                  <div className="section-heading compact">
                    <h2>Trong playlist này</h2>
                    <span>{sounds.length} bài · Tự động phát tiếp</span>
                  </div>
                  {sounds.map((item, index) => (
                    <button
                      key={item.id || index}
                      className={`track-row ${index === soundIndex ? "current" : ""}`}
                      aria-label={`Phát ${item.title}`}
                      onClick={() => {
                        expiredRef.current = false;
                        setExpired(false);
                        widget.current?.skip(index);
                        widget.current?.play();
                      }}
                    >
                      <span className="track-number">
                        {index === soundIndex && playing ? (
                          <AudioLines size={17} />
                        ) : (
                          index + 1
                        )}
                      </span>
                      <span className="track-title">
                        <strong>{item.title}</strong>
                        <small>{item.user?.username}</small>
                      </span>
                      <span>{formatTime(item.duration / 1000)}</span>
                      <Play size={15} />
                    </button>
                  ))}
                </section>
              )}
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
                    type="number"
                    min="0.1"
                    max="180"
                    step="any"
                    placeholder="1–180"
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
              {timer && (
                <button className="cancel-timer" onClick={cancelTimer}>
                  <X size={14} />
                  Hủy hẹn giờ
                </button>
              )}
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
          <section className="discovery">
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
                  onClick={() => openSource(item, true)}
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
