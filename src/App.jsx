import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  AudioLines,
  Check,
  ChevronDown,
  Clock3,
  Compass,
  ExternalLink,
  Heart,
  Library,
  Link2,
  ListMusic,
  Menu,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Repeat,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { tracks, mixes } from "./data";
import {
  formatTime,
  makeDeadline,
  soundCloudUrl,
  shuffledQueue,
  watchDeadline,
} from "./player";

const read = (key, fallback) => {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
};
const save = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Playback works without storage. */
  }
};
const IconButton = ({ label, children, className = "", ...props }) => (
  <button
    type="button"
    className={`icon-button ${className}`}
    aria-label={label}
    title={label}
    {...props}
  >
    {children}
  </button>
);
const Wave = () => (
  <span className="wave-mark" aria-hidden="true">
    {[12, 23, 31, 23, 12].map((height, i) => (
      <i key={i} style={{ height }} />
    ))}
  </span>
);

function Modal({ title, children, onClose, className = "" }) {
  const ref = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    const element = ref.current;
    const focusable = () =>
      [...element.querySelectorAll("button, input, a[href]")].filter(
        (node) => !node.disabled,
      );
    focusable()[0]?.focus();
    const handle = (event) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab") {
        const items = focusable();
        if (event.shiftKey && document.activeElement === items[0]) {
          event.preventDefault();
          items.at(-1)?.focus();
        } else if (!event.shiftKey && document.activeElement === items.at(-1)) {
          event.preventDefault();
          items[0]?.focus();
        }
      }
    };
    document.addEventListener("keydown", handle);
    return () => {
      document.removeEventListener("keydown", handle);
      previous?.focus();
    };
  }, [onClose]);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <section
        ref={ref}
        className={`modal ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <IconButton className="modal-close" label="Đóng" onClick={onClose}>
          <X size={20} />
        </IconButton>
        {children}
      </section>
    </div>
  );
}

let sdkPromise;
function loadSoundCloud() {
  if (window.SC?.Widget) return Promise.resolve(window.SC);
  if (!sdkPromise)
    sdkPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://w.soundcloud.com/player/api.js";
      script.onload = () => resolve(window.SC);
      script.onerror = () => {
        sdkPromise = null;
        script.remove();
        reject(
          new Error("Không tải được SoundCloud. Kiểm tra kết nối và thử lại."),
        );
      };
      document.head.appendChild(script);
    });
  return sdkPromise;
}

export default function App() {
  const [current, setCurrent] = useState(tracks[0]);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(64);
  const [volume, setVolume] = useState(() =>
    Math.min(1, Math.max(0, Number(read("wc-volume", 0.65)) || 0)),
  );
  const [liked, setLiked] = useState(() => {
    const value = read("wc-liked", []);
    return Array.isArray(value) ? value : [];
  });
  const [history, setHistory] = useState(() => {
    const value = read("wc-history", []);
    return Array.isArray(value) ? value : [];
  });
  const [nav, setNav] = useState("home");
  const [filter, setFilter] = useState("Tất cả");
  const [query, setQuery] = useState("");
  const [queue, setQueue] = useState(tracks.map((track) => track.id));
  const [showQueue, setShowQueue] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState("all");
  const [modal, setModal] = useState(null);
  const [mobileNav, setMobileNav] = useState(false);
  const [timer, setTimer] = useState(null);
  const [remaining, setRemaining] = useState(0);
  const [timerChoice, setTimerChoice] = useState(30);
  const [customMinutes, setCustomMinutes] = useState("");
  const [scInput, setScInput] = useState("");
  const [scError, setScError] = useState("");
  const [scReady, setScReady] = useState(false);
  const [notice, setNotice] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const audio = useRef(null);
  const iframe = useRef(null);
  const widget = useRef(null);
  const autoPlay = useRef(false);
  const timerRef = useRef(timer);
  const endedRef = useRef(null);
  const mutedVolume = useRef(0.65);
  const searchRef = useRef(null);
  const isSC = current.kind === "soundcloud";
  timerRef.current = timer;

  const toast = (message) => setNotice(message);
  const pause = () => {
    audio.current?.pause();
    widget.current?.pause();
    setPlaying(false);
  };
  const expire = () => {
    pause();
    setTimer(null);
    toast("Đã dừng nhạc theo hẹn giờ. Chúc bạn ngủ ngon!");
  };
  const closeModal = useCallback(() => setModal(null), []);

  useEffect(() => {
    if (notice) {
      const id = setTimeout(() => setNotice(""), 4500);
      return () => clearTimeout(id);
    }
  }, [notice]);
  useEffect(() => {
    save("wc-liked", liked);
  }, [liked]);
  useEffect(() => {
    save("wc-volume", volume);
    if (audio.current) audio.current.volume = volume;
    widget.current?.setVolume(volume * 100);
  }, [volume]);
  useEffect(() => {
    if (!playing || isSC) return;
    setHistory((previous) => {
      const next = [
        current.id,
        ...previous.filter((id) => id !== current.id),
      ].slice(0, 6);
      save("wc-history", next);
      return next;
    });
  }, [current.id, playing, isSC]);

  useEffect(() => {
    if (isSC) {
      audio.current?.pause();
      return;
    }
    setElapsed(0);
    setDuration(current.duration);
    setPlaying(false);
    if (autoPlay.current) {
      audio.current?.play().catch((error) => {
        if (error.name !== "AbortError")
          toast("Nhấn phát để bắt đầu nghe nhạc.");
      });
      autoPlay.current = false;
    }
  }, [current.id, isSC]);

  useEffect(() => {
    if (!isSC || !iframe.current) return;
    let disposed = false;
    let instance;
    setScReady(false);
    setPlaying(false);
    setElapsed(0);
    setDuration(0);
    const timeout = setTimeout(() => {
      if (!disposed)
        toast(
          "SoundCloud tải hơi lâu. Bạn có thể dùng nút phát trong khung nhúng hoặc thử link khác.",
        );
    }, 15000);
    loadSoundCloud()
      .then((SC) => {
        if (disposed) return;
        instance = SC.Widget(iframe.current);
        widget.current = instance;
        instance.bind(SC.Widget.Events.READY, () => {
          if (disposed) return;
          clearTimeout(timeout);
          setScReady(true);
          instance.setVolume(volume * 100);
          instance.getDuration(
            (value) => !disposed && setDuration(value / 1000),
          );
          instance.getCurrentSound((sound) => {
            if (!disposed && sound)
              setCurrent((previous) => ({
                ...previous,
                title: sound.title || previous.title,
                artist: sound.user?.username || "SoundCloud",
                cover:
                  sound.artwork_url?.replace("-large", "-t500x500") ||
                  previous.cover,
              }));
          });
        });
        instance.bind(SC.Widget.Events.PLAY, () => {
          if (timerRef.current?.deadline <= Date.now()) {
            expire();
            return;
          }
          setPlaying(true);
        });
        instance.bind(SC.Widget.Events.PAUSE, () => setPlaying(false));
        instance.bind(SC.Widget.Events.PLAY_PROGRESS, (event) =>
          setElapsed(event.currentPosition / 1000),
        );
        instance.bind(SC.Widget.Events.FINISH, () => endedRef.current?.());
        instance.bind(SC.Widget.Events.ERROR, () => {
          setPlaying(false);
          toast(
            "Bài này không cho phép nhúng hoặc không khả dụng. Hãy thử bài công khai khác.",
          );
        });
      })
      .catch((error) => !disposed && toast(error.message));
    return () => {
      disposed = true;
      clearTimeout(timeout);
      if (instance && window.SC)
        Object.values(window.SC.Widget.Events).forEach((event) => {
          try {
            instance.unbind(event);
          } catch {
            // The SDK clears its callback before messaging the iframe, which
            // React may already have detached. Removing the frame stops audio.
          }
        });
      widget.current = null;
    };
  }, [current.id, isSC]);

  useEffect(() => {
    if (!timer?.deadline) return;
    return watchDeadline(timer.deadline, setRemaining, expire);
  }, [timer]);

  function chooseTrack(track, newQueue, forcePlay = false) {
    const sameTrack = track.id === current.id;
    const sameQueue =
      newQueue &&
      newQueue.length === queue.length &&
      newQueue.every((id) => queue.includes(id));
    if (newQueue && (!shuffle || !sameTrack || !sameQueue || forcePlay))
      setQueue(shuffle ? shuffledQueue(newQueue, track.id) : newQueue);
    if (sameTrack) {
      if (!forcePlay || !playing) togglePlay();
      return;
    }
    if (timerRef.current?.mode === "track" && track.id !== current.id) {
      setTimer(null);
      toast("Đã hủy hẹn giờ hết bài vì bạn chuyển bài.");
    }
    widget.current?.pause();
    autoPlay.current = true;
    setCurrent(track);
  }

  function togglePlay() {
    if (playing) {
      pause();
      return;
    }
    if (isSC) {
      if (scReady) widget.current?.play();
      else toast("Nhấn phát trong khung SoundCloud khi bài tải xong.");
    } else
      audio.current
        ?.play()
        .catch(() => toast("Không phát được âm thanh. Vui lòng thử lại."));
  }

  function nextTrack(direction = 1, ended = false) {
    if (ended && timerRef.current?.mode === "track") {
      expire();
      return;
    }
    if (ended && repeat === "one") {
      if (isSC) {
        widget.current?.seekTo(0);
        widget.current?.play();
      } else {
        audio.current.currentTime = 0;
        audio.current.play().catch(() => setPlaying(false));
      }
      return;
    }
    if (isSC) {
      if (ended) setPlaying(false);
      else
        chooseTrack(
          tracks[0],
          tracks.map((track) => track.id),
        );
      return;
    }
    const index = queue.indexOf(current.id);
    if (ended && repeat === "off" && index === queue.length - 1) {
      setPlaying(false);
      return;
    }
    const nextId = queue[(index + direction + queue.length) % queue.length];
    const track = tracks.find((item) => item.id === nextId);
    if (track?.id === current.id) {
      audio.current.currentTime = 0;
      audio.current.play().catch(() => setPlaying(false));
    } else if (track) chooseTrack(track);
  }
  endedRef.current = () => nextTrack(1, true);

  function toggleShuffle() {
    setQueue((previous) =>
      !shuffle
        ? shuffledQueue(previous, current.id)
        : tracks.map((track) => track.id).filter((id) => previous.includes(id)),
    );
    setShuffle(!shuffle);
  }

  useEffect(() => {
    const handle = (event) => {
      if (
        ["INPUT", "TEXTAREA", "BUTTON"].includes(event.target.tagName) ||
        modal
      )
        return;
      if (event.code === "Space") {
        event.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });

  const toggleLike = (id) =>
    setLiked((previous) =>
      previous.includes(id)
        ? previous.filter((item) => item !== id)
        : [...previous, id],
    );
  const seek = (value) => {
    setElapsed(value);
    if (isSC) widget.current?.seekTo(value * 1000);
    else audio.current.currentTime = value;
  };
  const openTimer = () => {
    setTimerChoice(30);
    setCustomMinutes("");
    setModal("timer");
  };
  const startTimer = () => {
    if (timerChoice === "track") {
      setTimer({ mode: "track", trackId: current.id });
      toast("Nhạc sẽ dừng khi hết bài hiện tại.");
    } else {
      const minutes = timerChoice === "custom" ? customMinutes : timerChoice;
      const deadline = makeDeadline(minutes);
      if (!deadline) return;
      setTimer({ mode: "time", deadline });
      toast(`Đã hẹn dừng nhạc sau ${minutes} phút.`);
    }
    setModal(null);
  };
  const openSoundCloud = (event) => {
    event.preventDefault();
    const url = soundCloudUrl(scInput);
    if (!url) {
      setScError(
        "Dán link HTTPS của một bài SoundCloud công khai, ví dụ soundcloud.com/nghe-si/ten-bai.",
      );
      return;
    }
    pause();
    setScError("");
    setTimer((previous) => (previous?.mode === "track" ? null : previous));
    setCurrent({
      id: `sc:${url}`,
      kind: "soundcloud",
      url,
      title: "Bài hát từ SoundCloud",
      artist: "SoundCloud",
      cover: "/art/sunset.jpg",
      duration: 0,
    });
    setModal(null);
    setExpanded(true);
    toast("Nhấn phát trong khung SoundCloud để nghe bài của bạn.");
  };

  let visibleTracks =
    nav === "liked"
      ? tracks.filter((track) => liked.includes(track.id))
      : nav === "recent"
        ? history
            .map((id) => tracks.find((track) => track.id === id))
            .filter(Boolean)
        : tracks;
  if (filter !== "Tất cả")
    visibleTracks = visibleTracks.filter((track) =>
      filter === "Thư giãn"
        ? ["Ambient", "Chill"].includes(track.genre)
        : track.genre === filter,
    );
  const normalizeSearch = (value) =>
    value
      .toLocaleLowerCase("vi")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d");
  if (query)
    visibleTracks = visibleTracks.filter((track) =>
      normalizeSearch(`${track.title} ${track.artist} ${track.genre}`).includes(
        normalizeSearch(query),
      ),
    );
  const pageTitle = {
    home: "Khám phá",
    liked: "Bài hát đã thích",
    recent: "Nghe gần đây",
    search: "Tìm kiếm",
  }[nav];
  const navigate = (value) => {
    setNav(value);
    setQuery("");
    setFilter("Tất cả");
    setMobileNav(false);
    if (value === "search") setTimeout(() => searchRef.current?.focus(), 0);
  };
  const filteredView = nav !== "home" || query || filter !== "Tất cả";
  const upcoming = queue
    .map((id) => tracks.find((track) => track.id === id))
    .filter(Boolean);
  const progress = duration ? Math.min(100, (elapsed / duration) * 100) : 0;

  return (
    <div className="app-shell">
      <audio
        ref={audio}
        src={isSC ? undefined : current.audio}
        preload="metadata"
        onPlay={() => {
          if (timerRef.current?.deadline <= Date.now()) expire();
          else setPlaying(true);
        }}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setElapsed(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onEnded={() => endedRef.current?.()}
        onError={() =>
          toast("Không tải được bài hát. Hãy chọn bài khác hoặc tải lại trang.")
        }
      />
      {mobileNav && (
        <div className="sidebar-backdrop" onClick={() => setMobileNav(false)} />
      )}
      <aside className={`sidebar ${mobileNav ? "mobile-open" : ""}`}>
        <button
          className="brand"
          onClick={() => navigate("home")}
          aria-label="Wavecloud trang chủ"
        >
          <Wave />
          <span>
            wavecloud<span className="brand-dot">.</span>
          </span>
        </button>
        <div className="nav-label">KHÔNG GIAN CỦA BẠN</div>
        <nav aria-label="Điều hướng chính">
          <button
            className={nav === "home" ? "active" : ""}
            onClick={() => navigate("home")}
          >
            <Compass size={21} />
            Khám phá
          </button>
          <button
            className={nav === "search" ? "active" : ""}
            onClick={() => navigate("search")}
          >
            <Search size={21} />
            Tìm kiếm
          </button>
          <button
            className={nav === "liked" ? "active" : ""}
            onClick={() => navigate("liked")}
          >
            <Heart size={21} />
            Bài hát đã thích
            {liked.length > 0 && (
              <span className="nav-count">{liked.length}</span>
            )}
          </button>
          <button
            className={nav === "recent" ? "active" : ""}
            onClick={() => navigate("recent")}
          >
            <Clock3 size={21} />
            Nghe gần đây
          </button>
        </nav>
        <div className="sidebar-divider" />
        <div className="library-label">
          <span>
            <Library size={18} /> BỘ SƯU TẬP
          </span>
          <IconButton
            label="Mở bài SoundCloud"
            onClick={() => {
              setScInput("");
              setScError("");
              setModal("soundcloud");
            }}
          >
            <Plus size={18} />
          </IconButton>
        </div>
        <div className="sidebar-mixes">
          {mixes.slice(0, 3).map((mix, i) => (
            <button
              key={mix.title}
              onClick={() =>
                chooseTrack(
                  tracks.find((track) => track.id === mix.ids[0]),
                  mix.ids,
                  true,
                )
              }
            >
              <img src={mix.image} alt="" />
              <span>
                <strong>{mix.title}</strong>
                <small>Playlist · Wavecloud</small>
              </span>
              {i === 0 && <span className="tiny-dot" />}
            </button>
          ))}
        </div>
        <button
          className={`sleep-card ${timer ? "timer-set" : ""}`}
          onClick={openTimer}
        >
          <span className="sleep-icon">
            <Moon size={22} />
          </span>
          <strong>{timer ? "Hẹn giờ đang bật" : "Nghe nhạc. Ngủ ngon."}</strong>
          <span>
            {timer
              ? timer.mode === "track"
                ? "Dừng khi hết bài hiện tại"
                : `Còn ${formatTime(remaining)} trước khi dừng`
              : "Để giai điệu ru bạn vào giấc ngủ."}
          </span>
          <b>
            {timer ? "Quản lý hẹn giờ" : "Hẹn giờ tắt"} <ArrowRight size={15} />
          </b>
          <span className="sleep-stars" aria-hidden="true">
            ✦
          </span>
        </button>
        <a
          className="request-changes"
          href="https://app.devin.ai/sessions/ba6e50e3b51c472c815c70d3e088fd62"
          target="_blank"
          rel="noreferrer"
        >
          Góp ý cho Wavecloud <ExternalLink size={12} />
        </a>
        <div className="profile">
          <span className="avatar">B</span>
          <span>
            <strong>Bạn yêu nhạc</strong>
            <small>Không gian của riêng bạn</small>
          </span>
          <AudioLines size={18} />
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="topbar-left">
            <IconButton
              label="Mở menu"
              className="mobile-menu"
              onClick={() => setMobileNav(true)}
            >
              <Menu size={22} />
            </IconButton>
            <span className="breadcrumb">
              Âm nhạc <span>/</span> <b>{pageTitle}</b>
            </span>
          </div>
          <div className="topbar-actions">
            <label className="search-box">
              <Search size={18} />
              <input
                ref={searchRef}
                aria-label="Tìm bài hát, nghệ sĩ"
                placeholder="Bạn muốn nghe gì hôm nay?"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <IconButton label="Xóa tìm kiếm" onClick={() => setQuery("")}>
                  <X size={14} />
                </IconButton>
              )}
            </label>
            <button
              className="soundcloud-button"
              onClick={() => {
                setScInput("");
                setScError("");
                setModal("soundcloud");
              }}
            >
              <Link2 size={16} />
              <span>Mở SoundCloud</span>
            </button>
            <span className="top-avatar">B</span>
          </div>
        </header>

        <div className="page-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">YOUR DAILY DOSE OF GOOD MUSIC</div>
              <h1>
                {pageTitle}
                <span className="orange">.</span>
              </h1>
            </div>
            <span className="date-note">
              <span className="online-dot" /> Giai điệu cho mọi cảm xúc
            </span>
          </div>
          <div className="filter-row" role="group" aria-label="Lọc thể loại">
            {[
              "Tất cả",
              "Chill",
              "Lo-fi",
              "Electronic",
              "Ambient",
              "Thư giãn",
            ].map((item) => (
              <button
                key={item}
                aria-pressed={filter === item}
                className={filter === item ? "selected" : ""}
                onClick={() => setFilter(item)}
              >
                {item === "Thư giãn" && <Moon size={14} />}
                {item}
              </button>
            ))}
          </div>

          {!filteredView && (
            <>
              <section className="hero" aria-label="Playlist nổi bật">
                <img
                  className="hero-image"
                  src="/art/hero.jpg"
                  alt="Ánh hoàng hôn màu cam trên hàng cây yên bình"
                />
                <div className="hero-shade" />
                <div className="hero-content">
                  <div className="hero-kicker">
                    <span /> WAVECLOUD SELECTS
                  </div>
                  <h2>
                    Chậm lại một chút.
                    <br />
                    Cảm nhận nhiều hơn.
                  </h2>
                  <p>
                    Gác lại những bộn bề, tìm một góc thật chill.
                    <br />
                    Phần còn lại, cứ để âm nhạc lo.
                  </p>
                  <div className="hero-actions">
                    <button
                      className="primary-button"
                      onClick={() =>
                        chooseTrack(tracks[0], ["1", "5", "3", "6"])
                      }
                    >
                      {playing && current.id === "1" ? (
                        <Pause size={17} fill="currentColor" />
                      ) : (
                        <Play size={17} fill="currentColor" />
                      )}{" "}
                      Nghe ngay
                    </button>
                    <button
                      className={`hero-save ${liked.includes("1") ? "is-liked" : ""}`}
                      aria-label={
                        liked.includes("1")
                          ? "Bỏ thích Chạm vào hoàng hôn"
                          : "Thích Chạm vào hoàng hôn"
                      }
                      onClick={() => toggleLike("1")}
                    >
                      <Heart
                        size={21}
                        fill={liked.includes("1") ? "currentColor" : "none"}
                      />
                    </button>
                    <span>6 bản demo · 6 phút bình yên</span>
                  </div>
                </div>
                <div className="hero-corner">
                  <AudioLines size={17} />
                  <span>
                    Âm thanh gốc
                    <br />
                    <strong>Wavecloud Studio</strong>
                  </span>
                </div>
                <span className="hero-counter">
                  01 <i>/ 01</i>
                </span>
              </section>

              <section className="mix-section">
                <div className="section-heading">
                  <div>
                    <h2>Dành cho bạn</h2>
                    <p>Một chút âm nhạc, đúng với tâm trạng.</p>
                  </div>
                  <button
                    className="text-button"
                    onClick={() => {
                      setShowAll(!showAll);
                    }}
                  >
                    {showAll ? "Thu gọn" : "Xem tất cả"}{" "}
                    <ArrowRight size={16} />
                  </button>
                </div>
                <div className={`mix-grid ${showAll ? "show-all" : ""}`}>
                  {mixes.map((mix) => (
                    <article className="mix-card" key={mix.title}>
                      <button
                        className="mix-art"
                        aria-label={`Nghe ${mix.title}`}
                        onClick={() =>
                          chooseTrack(
                            tracks.find((track) => track.id === mix.ids[0]),
                            mix.ids,
                            true,
                          )
                        }
                      >
                        <img
                          src={mix.image}
                          alt={`Ảnh bìa ${mix.title}`}
                          loading="lazy"
                        />
                        <div className="mix-art-shade" />
                        <span className="art-brand">
                          <AudioLines size={16} /> wavecloud
                        </span>
                        <span className="art-title">{mix.title}</span>
                        <span className="art-tag">{mix.tag}</span>
                        <span className="mix-play">
                          <Play size={21} fill="currentColor" />
                        </span>
                      </button>
                      <button
                        className="mix-title"
                        onClick={() =>
                          chooseTrack(
                            tracks.find((track) => track.id === mix.ids[0]),
                            mix.ids,
                            true,
                          )
                        }
                      >
                        {mix.title}
                      </button>
                      <p>{mix.subtitle}</p>
                    </article>
                  ))}
                </div>
              </section>
            </>
          )}

          <section id="track-section" className="track-section">
            <div className="section-heading">
              <div>
                <h2>
                  {query
                    ? `Kết quả cho “${query}”`
                    : nav === "liked"
                      ? "Những giai điệu bạn yêu"
                      : nav === "recent"
                        ? "Phát lại những khoảnh khắc"
                        : filteredView
                          ? `Nhạc ${filter === "Tất cả" ? "dành cho bạn" : filter}`
                          : "Bật lên là thấy chill"}{" "}
                  <span className="demo-badge">DEMO</span>
                </h2>
                <p>
                  {nav === "liked"
                    ? "Lưu một bài hát bằng nút trái tim để nghe lại tại đây."
                    : "Những bản nhạc gốc để bạn nghe thử mọi tính năng."}
                </p>
              </div>
              <button
                className="text-button"
                onClick={() => {
                  if (visibleTracks.length)
                    chooseTrack(
                      visibleTracks[0],
                      visibleTracks.map((track) => track.id),
                      true,
                    );
                }}
              >
                Phát tất cả <Play size={14} />
              </button>
            </div>
            {visibleTracks.length ? (
              <div className="track-table">
                <div className="table-head">
                  <span>#</span>
                  <span>BÀI HÁT</span>
                  <span>THỂ LOẠI</span>
                  <span className="table-source">NGUỒN</span>
                  <span />
                  <Clock3 size={15} />
                </div>
                {visibleTracks
                  .slice(0, showAll || filteredView ? undefined : 4)
                  .map((track, index) => (
                    <div
                      className={`track-row ${current.id === track.id ? "current" : ""}`}
                      key={track.id}
                    >
                      <button
                        className="track-number"
                        aria-label={`${current.id === track.id && playing ? "Tạm dừng" : "Phát"} ${track.title}`}
                        onClick={() =>
                          chooseTrack(
                            track,
                            visibleTracks.map((item) => item.id),
                          )
                        }
                      >
                        {current.id === track.id && playing ? (
                          <AudioLines size={17} />
                        ) : (
                          <>
                            <span>{String(index + 1).padStart(2, "0")}</span>
                            <Play
                              className="row-play"
                              size={16}
                              fill="currentColor"
                            />
                          </>
                        )}
                      </button>
                      <button
                        className="track-info"
                        onClick={() =>
                          chooseTrack(
                            track,
                            visibleTracks.map((item) => item.id),
                          )
                        }
                      >
                        <img src={track.cover} alt="" />
                        <span>
                          <strong>{track.title}</strong>
                          <small>{track.artist}</small>
                        </span>
                        {current.id === track.id && (
                          <span className="now-playing-dot" />
                        )}
                      </button>
                      <span className="genre">{track.genre}</span>
                      <span className="table-source source-label">
                        <AudioLines size={13} /> Bản gốc
                      </span>
                      <IconButton
                        className={liked.includes(track.id) ? "is-liked" : ""}
                        label={`${liked.includes(track.id) ? "Bỏ thích" : "Thích"} ${track.title}`}
                        onClick={() => toggleLike(track.id)}
                      >
                        <Heart
                          size={16}
                          fill={
                            liked.includes(track.id) ? "currentColor" : "none"
                          }
                        />
                      </IconButton>
                      <span className="track-duration">
                        {formatTime(track.duration)}
                      </span>
                    </div>
                  ))}
              </div>
            ) : (
              <div className="empty-state">
                <Search size={30} />
                <h3>
                  {nav === "liked" && !query
                    ? "Chưa có bài hát yêu thích"
                    : nav === "recent" && !query
                      ? "Một hành trình mới bắt đầu"
                      : "Chưa tìm thấy giai điệu này"}
                </h3>
                <p>
                  {nav === "recent"
                    ? "Phát một bản nhạc, chúng mình sẽ lưu lại ở đây."
                    : "Thử thể loại khác hoặc khám phá những bản nhạc bên dưới."}
                </p>
                <button
                  className="secondary-button"
                  onClick={() => navigate("home")}
                >
                  Khám phá âm nhạc <ArrowRight size={15} />
                </button>
              </div>
            )}
          </section>
          <footer className="page-footer">
            <span>
              <Wave /> Âm nhạc theo cách của bạn.
            </span>
            <span>Made for your moments.</span>
          </footer>
        </div>
      </main>

      {showQueue && (
        <aside className="queue-panel">
          <div className="queue-heading">
            <h2>Danh sách phát</h2>
            <IconButton
              label="Đóng danh sách phát"
              onClick={() => setShowQueue(false)}
            >
              <X size={19} />
            </IconButton>
          </div>
          <span className="eyebrow">ĐANG PHÁT</span>
          <div className="queue-current">
            <img src={current.cover} alt="" />
            <strong>{current.title}</strong>
            <small>{current.artist}</small>
          </div>
          <div className="queue-next-title">
            Trong danh sách <span>{upcoming.length} bài hát</span>
          </div>
          {upcoming.map((track, i) => (
            <button
              key={track.id}
              className={`queue-item ${current.id === track.id ? "selected" : ""}`}
              onClick={() => chooseTrack(track)}
            >
              <span>{i + 1}</span>
              <img src={track.cover} alt="" />
              <span>
                <strong>{track.title}</strong>
                <small>{track.genre}</small>
              </span>
              {current.id === track.id && playing && <AudioLines size={15} />}
            </button>
          ))}
        </aside>
      )}

      {(isSC || expanded) && (
        <section
          className={`now-expanded ${isSC ? "sc-expanded" : ""}`}
          aria-label="Trình phát mở rộng"
        >
          <div className="expanded-heading">
            <span>
              {isSC ? "ĐANG PHÁT TỪ SOUNDCLOUD" : "KHOẢNH KHẮC CỦA BẠN"}
            </span>
            <IconButton
              label={isSC ? "Về nhạc demo" : "Thu gọn trình phát"}
              onClick={() => {
                setExpanded(false);
                if (isSC)
                  chooseTrack(
                    tracks[0],
                    tracks.map((track) => track.id),
                  );
              }}
            >
              <ChevronDown size={20} />
            </IconButton>
          </div>
          {isSC ? (
            <>
              <iframe
                key={current.id}
                ref={iframe}
                title="Trình phát SoundCloud"
                allow="autoplay"
                src={`https://w.soundcloud.com/player/?url=${encodeURIComponent(current.url)}&color=%23ff733e&auto_play=false&hide_related=true&show_comments=false&show_reposts=false&visual=false`}
              />
              <p>
                Nhạc phát qua SoundCloud · Tùy thuộc quyền nhúng của nghệ sĩ
              </p>
            </>
          ) : (
            <>
              <img
                className="expanded-cover"
                src={current.cover}
                alt={current.title}
              />
              <h2>{current.title}</h2>
              <p>{current.artist}</p>
              <button className="primary-button" onClick={togglePlay}>
                {playing ? <Pause size={18} /> : <Play size={18} />}{" "}
                {playing ? "Tạm dừng" : "Phát nhạc"}
              </button>
            </>
          )}
          <div className="expanded-controls">
            <div className="expanded-transport">
              <IconButton
                label="Phát ngẫu nhiên mở rộng"
                aria-pressed={shuffle}
                className={shuffle ? "control-active" : ""}
                onClick={toggleShuffle}
              >
                <Shuffle size={19} />
              </IconButton>
              <IconButton
                label="Bài trước mở rộng"
                onClick={() => (elapsed > 3 ? seek(0) : nextTrack(-1))}
              >
                <SkipBack size={20} fill="currentColor" />
              </IconButton>
              <IconButton
                label="Bài tiếp theo mở rộng"
                onClick={() => nextTrack()}
              >
                <SkipForward size={20} fill="currentColor" />
              </IconButton>
              <IconButton
                label={`Lặp lại mở rộng: ${repeat === "off" ? "tắt" : repeat === "all" ? "tất cả" : "một bài"}`}
                className={repeat !== "off" ? "control-active" : ""}
                onClick={() =>
                  setRepeat(
                    repeat === "off" ? "all" : repeat === "all" ? "one" : "off",
                  )
                }
              >
                <Repeat size={19} />
                {repeat === "one" && <span className="repeat-one">1</span>}
              </IconButton>
              <IconButton
                label="Danh sách phát mở rộng"
                onClick={() => {
                  setShowQueue(!showQueue);
                  setExpanded(false);
                }}
              >
                <ListMusic size={20} />
              </IconButton>
            </div>
            <div className="expanded-volume">
              <IconButton
                label={volume ? "Tắt tiếng mở rộng" : "Bật tiếng mở rộng"}
                onClick={() => {
                  if (volume) {
                    mutedVolume.current = volume;
                    setVolume(0);
                  } else setVolume(mutedVolume.current || 0.65);
                }}
              >
                {volume ? <Volume2 size={19} /> : <VolumeX size={19} />}
              </IconButton>
              <input
                aria-label="Âm lượng mở rộng"
                type="range"
                min="0"
                max="1"
                step=".01"
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                style={{ "--progress": `${volume * 100}%` }}
              />
            </div>
          </div>
        </section>
      )}

      <footer className="player-bar">
        <div className="player-track">
          <button
            className="player-cover"
            onClick={() => setExpanded(!expanded)}
            aria-label="Mở trình phát"
          >
            <img src={current.cover} alt="Ảnh bìa bài đang chọn" />
          </button>
          <button
            className="player-title"
            onClick={() => setExpanded(!expanded)}
          >
            <strong>{current.title}</strong>
            <span>{current.artist}</span>
          </button>
          {!isSC && (
            <IconButton
              className={liked.includes(current.id) ? "is-liked" : ""}
              label={
                liked.includes(current.id)
                  ? "Bỏ thích bài đang phát"
                  : "Thích bài đang phát"
              }
              onClick={() => toggleLike(current.id)}
            >
              <Heart
                size={17}
                fill={liked.includes(current.id) ? "currentColor" : "none"}
              />
            </IconButton>
          )}
        </div>
        <div className="player-center">
          <div className="transport">
            <IconButton
              label="Phát ngẫu nhiên"
              aria-pressed={shuffle}
              className={shuffle ? "control-active" : ""}
              onClick={toggleShuffle}
            >
              <Shuffle size={17} />
            </IconButton>
            <IconButton
              label="Bài trước"
              onClick={() => {
                if (elapsed > 3) seek(0);
                else nextTrack(-1);
              }}
            >
              <SkipBack size={18} fill="currentColor" />
            </IconButton>
            <IconButton
              label={playing ? "Tạm dừng" : "Phát nhạc"}
              className="main-play"
              onClick={togglePlay}
            >
              {playing ? (
                <Pause size={19} fill="currentColor" />
              ) : (
                <Play size={19} fill="currentColor" />
              )}
            </IconButton>
            <IconButton label="Bài tiếp theo" onClick={() => nextTrack()}>
              <SkipForward size={18} fill="currentColor" />
            </IconButton>
            <IconButton
              label={`Lặp lại: ${repeat === "off" ? "tắt" : repeat === "all" ? "tất cả" : "một bài"}`}
              className={repeat !== "off" ? "control-active" : ""}
              onClick={() =>
                setRepeat(
                  repeat === "off" ? "all" : repeat === "all" ? "one" : "off",
                )
              }
            >
              <Repeat size={17} />
              {repeat === "one" && <span className="repeat-one">1</span>}
            </IconButton>
          </div>
          <div className="progress-row">
            <span>{formatTime(elapsed)}</span>
            <input
              aria-label="Tiến độ phát"
              type="range"
              min="0"
              max={duration || 1}
              step=".1"
              value={Math.min(elapsed, duration || 1)}
              onChange={(e) => seek(Number(e.target.value))}
              style={{ "--progress": `${progress}%` }}
              disabled={!duration}
            />
            <span>{formatTime(duration)}</span>
          </div>
        </div>
        <div className="player-tools">
          {!isSC && (
            <IconButton
              className="mobile-player-options"
              label="Tùy chọn phát"
              onClick={() => setExpanded(!expanded)}
            >
              <MoreHorizontal size={20} />
            </IconButton>
          )}
          <button
            className={`timer-button ${timer ? "control-active" : ""}`}
            aria-label="Hẹn giờ tắt"
            onClick={openTimer}
          >
            <Moon size={18} />
            {timer && (
              <span>
                {timer.mode === "track" ? "Hết bài" : formatTime(remaining)}
              </span>
            )}
          </button>
          <IconButton
            label="Danh sách phát"
            className={showQueue ? "control-active" : ""}
            onClick={() => setShowQueue(!showQueue)}
          >
            <ListMusic size={19} />
          </IconButton>
          <span className="volume-control">
            <IconButton
              label={volume ? "Tắt tiếng" : "Bật tiếng"}
              onClick={() => {
                if (volume) {
                  mutedVolume.current = volume;
                  setVolume(0);
                } else setVolume(mutedVolume.current || 0.65);
              }}
            >
              {volume ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </IconButton>
            <input
              aria-label="Âm lượng"
              type="range"
              min="0"
              max="1"
              step=".01"
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              style={{ "--progress": `${volume * 100}%` }}
            />
          </span>
        </div>
      </footer>

      {modal === "timer" && (
        <Modal title="Hẹn giờ tắt nhạc" onClose={closeModal}>
          <div className="modal-symbol">
            <Moon size={29} />
          </div>
          <div className="eyebrow">MỘT GIẤC NGỦ THẬT ÊM</div>
          <h2>Nhạc dừng. Mơ tiếp.</h2>
          <p>
            Chọn thời gian, thả lỏng và để Wavecloud
            <br className="desktop-br" /> đưa bạn vào giấc ngủ.
          </p>
          {timer && (
            <div className="active-timer">
              <span className="timer-orbit">
                <Moon size={17} />
              </span>
              <div>
                <strong>
                  {timer.mode === "track"
                    ? "Dừng khi hết bài"
                    : formatTime(remaining)}
                </strong>
                <small>Hẹn giờ đang hoạt động</small>
              </div>
              <button
                onClick={() => {
                  setTimer(null);
                  toast("Đã hủy hẹn giờ.");
                }}
              >
                Hủy hẹn giờ
              </button>
            </div>
          )}
          <div className="timer-presets">
            {[15, 30, 45, 60].map((minutes) => (
              <button
                key={minutes}
                aria-pressed={timerChoice === minutes}
                className={timerChoice === minutes ? "selected" : ""}
                onClick={() => setTimerChoice(minutes)}
              >
                <strong>{minutes}</strong>
                <span>phút</span>
                {timerChoice === minutes && <Check size={13} />}
              </button>
            ))}
          </div>
          <button
            className={`timer-end ${timerChoice === "track" ? "selected" : ""}`}
            onClick={() => setTimerChoice("track")}
            aria-pressed={timerChoice === "track"}
          >
            <ListMusic size={19} />
            <span>
              Hết bài hát hiện tại<small>{current.title}</small>
            </span>
            <span className="radio-dot">
              {timerChoice === "track" && <i />}
            </span>
          </button>
          <div
            className={`custom-timer ${timerChoice === "custom" ? "selected" : ""}`}
          >
            <Clock3 size={18} />
            <button
              type="button"
              aria-pressed={timerChoice === "custom"}
              onClick={() => setTimerChoice("custom")}
            >
              Tùy chỉnh
            </button>
            <input
              aria-label="Số phút tùy chỉnh"
              type="number"
              min="0.1"
              max="180"
              step="0.1"
              placeholder="1–180"
              value={customMinutes}
              onClick={() => {
                if (makeDeadline(customMinutes)) setTimerChoice("custom");
              }}
              onChange={(e) => {
                setTimerChoice("custom");
                setCustomMinutes(e.target.value);
              }}
            />
            <span>phút</span>
          </div>
          {timerChoice === "custom" && !makeDeadline(customMinutes) && (
            <small className="validation">Nhập từ 0,1 đến 180 phút.</small>
          )}
          <button
            className="primary-button timer-start"
            disabled={timerChoice === "custom" && !makeDeadline(customMinutes)}
            onClick={startTimer}
          >
            <Moon size={17} /> {timer ? "Cập nhật hẹn giờ" : "Bắt đầu hẹn giờ"}
          </button>
          <span className="timer-footnote">
            Chỉ dừng nhạc, không tắt thiết bị của bạn.
          </span>
        </Modal>
      )}
      {modal === "soundcloud" && (
        <Modal
          title="Mở bài hát SoundCloud"
          onClose={closeModal}
          className="soundcloud-modal"
        >
          <div className="modal-symbol">
            <Link2 size={27} />
          </div>
          <div className="eyebrow">GIAI ĐIỆU CỦA RIÊNG BẠN</div>
          <h2>Từ SoundCloud, đến đây.</h2>
          <p>
            Dán link một bài hát công khai và nghe trực tiếp
            <br className="desktop-br" /> với trình phát chính thức của
            SoundCloud.
          </p>
          <form onSubmit={openSoundCloud}>
            <label htmlFor="sc-url">Link bài hát SoundCloud</label>
            <input
              id="sc-url"
              type="url"
              placeholder="https://soundcloud.com/nghe-si/ten-bai"
              value={scInput}
              onChange={(e) => {
                setScInput(e.target.value);
                setScError("");
              }}
              required
            />
            {scError && (
              <p role="alert" className="form-error">
                {scError}
              </p>
            )}
            <button className="primary-button" type="submit">
              <Play size={16} fill="currentColor" /> Mở bài hát
            </button>
          </form>
          <span className="timer-footnote">
            Không cần tài khoản · Hẹn giờ tắt vẫn hoạt động
            <br />
            Không hỗ trợ playlist hoặc bài riêng tư.
          </span>
        </Modal>
      )}
      {notice && (
        <div className="toast" role="status">
          <Check size={17} />
          <span>{notice}</span>
          <IconButton label="Đóng thông báo" onClick={() => setNotice("")}>
            <X size={15} />
          </IconButton>
        </div>
      )}
    </div>
  );
}
