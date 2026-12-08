export const formatTime = (seconds = 0) => {
  const value = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
};

export function soundCloudUrl(input) {
  try {
    const url = new URL(input.trim());
    if (
      url.protocol !== "https:" ||
      !["soundcloud.com", "www.soundcloud.com", "on.soundcloud.com"].includes(
        url.hostname,
      )
    )
      return null;
    const segments = url.pathname.split("/").filter(Boolean);
    if (url.username || url.password || (url.port && url.port !== "443"))
      return null;
    if (
      url.hostname !== "on.soundcloud.com" &&
      (segments.length < 2 || (segments[1] === "sets" && segments.length !== 3))
    )
      return null;
    if (!segments.length) return null;
    return url.href;
  } catch {
    return null;
  }
}

// Track IDs remain playable even if the optional metadata service is unavailable.
export function availableTracks(sounds) {
  return sounds
    .map((item, widgetIndex) => ({
      ...item,
      widgetIndex,
      title: item.title || `Bài ${widgetIndex + 1}`,
    }))
    .filter((item) => item.id);
}

export async function hydrateTrackMetadata(
  ids,
  onTracks,
  signal,
  fetcher = fetch,
) {
  for (let offset = 0; offset < ids.length && !signal.aborted; offset += 50) {
    try {
      const response = await fetcher(
        `/api/tracks?${new URLSearchParams({ ids: ids.slice(offset, offset + 50).join(",") })}`,
        { signal },
      );
      const data = response.ok ? await response.json() : null;
      if (!signal.aborted && data?.tracks) onTracks(data.tracks);
    } catch {
      if (signal.aborted) return;
    }
  }
}

export function makeDeadline(minutes, now = Date.now()) {
  const value = Number(
    typeof minutes === "string" ? minutes.trim().replace(",", ".") : minutes,
  );
  if (!Number.isFinite(value) || value < 0.1 || value > 180) return null;
  return now + Math.round(value * 60_000);
}

export function remainingSeconds(deadline, now = Date.now()) {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

// Absolute deadlines avoid drift when the browser throttles background tabs.
export function watchDeadline(
  deadline,
  onTick,
  onExpire,
  runtime = globalThis,
) {
  let finished = false;
  const check = () => {
    if (finished) return;
    const remaining = remainingSeconds(deadline, runtime.Date.now());
    onTick(remaining);
    if (!remaining) {
      finished = true;
      onExpire();
    }
  };
  const interval = runtime.setInterval(check, 250);
  runtime.addEventListener?.("focus", check);
  runtime.document?.addEventListener("visibilitychange", check);
  check();
  return () => {
    finished = true;
    runtime.clearInterval(interval);
    runtime.removeEventListener?.("focus", check);
    runtime.document?.removeEventListener("visibilitychange", check);
  };
}
