# Wavecloud

A Vietnamese, Spotify-inspired shell for **real SoundCloud music**, with in-app search, a persistent audio player, and a sleep timer. No local music library, audio downloads, reuploads, account cookies, or registered SoundCloud app credentials.

## Run

Node.js 20.19+ or 22.12+ is required; Node.js 24 is recommended. Production runs a small Node server for public SoundCloud metadata, stream redirects, search, and static assets. Vite development includes the same endpoints.

```sh
npm install
npm run dev
```

For production: `npm run build` then `npm start` (listens on `0.0.0.0:4173`). Verification: `npm test`, `npm run format:check`, and `npm run build`. No pre-commit hooks are present.

## Listen

1. The page opens the public **Soulhack** album by Forss. Press **Nghe ngay** or Play in the bottom bar. Music streams directly from SoundCloud into one persistent HTML audio element, using native HLS in Safari and HLS.js where needed.
2. Search for a song or artist in the main field, choose **Bài hát** or **Playlist**, and click a result to play immediately. Search reads SoundCloud's public search page and uses public oEmbed metadata for artwork and attribution; it does not use private API keys. You can also pick a featured source or paste a public track/playlist link into the same field. Short `on.soundcloud.com` links are accepted too.
3. Set a timer for 15, 30, 45, or 60 minutes, or enter 0.1–180 custom minutes. Click **Bắt đầu hẹn giờ**. `0.1` minutes is useful for a six-second test.

Music continues into the next song in the playlist. At the end of a song or collection, Wavecloud randomly selects from SoundCloud's own **Recommended tracks** for the current song (or loops the collection when Repeat is enabled). The related list is prefetched from SoundCloud's public `/recommended` page and displayed below the player; search results are never used as the continuation queue. If SoundCloud returns no recommendations, a visible retry state is shown rather than substituting unrelated tracks. **The sleep timer deadline stays unchanged across transitions.** You can cancel or replace the timer without stopping playback, and reloading a tab preserves that tab's deadline without overwriting other tabs' timers.

The bottom bar controls play/pause, previous/next, seeking, volume/mute, collection repeat, and saved sources. Playlist tracks also appear below the player, including tracks whose metadata initially contains only IDs. Saved sources, recently opened links, and volume are stored only in this browser.

## Scope and limits

- Playback uses an **unofficial anonymous SoundCloud web integration**, not the official widget or an authenticated API app. It reads public page metadata and the public application identifier shipped in SoundCloud's web bundle. Changes to their web player or access rules can break it. There are no user account cookies, OAuth tokens, client secrets, private-track credentials, or paid app credentials.
- The server only fetches HTML, JavaScript configuration, and JSON metadata. `/api/audio` returns an HTTP redirect to SoundCloud's original stream. It never fetches, proxies, stores, uploads, or rehosts audio or HLS manifests. Browser requests for manifests and audio segments go directly to SoundCloud. The player displays the artist, artwork, SoundCloud credit, and original-source link.
- Search returns up to eight live public SoundCloud matches with one-click playback. It relies on public HTML search markup, not the authenticated API, so upstream markup changes or access restrictions may affect results. Responses are cached briefly; errors are shown with retry, never replaced by fake results. There is no upload or download feature.
- Network access and a publicly playable source are required. Region, account, preview, and availability restrictions still apply. Only full, non-preview public renditions are selected; restricted or unavailable tracks show an error and a link to SoundCloud. This is not an access-control or DRM workaround.
- The first play requires an explicit selection or Play click in Wavecloud. The player starts that request in the click handler and keeps the same audio element across track changes, instead of replacing a cross-origin iframe. Browser settings can still block playback; failures are shown instead of claiming a track is playing.
- The timer pauses Wavecloud's audio element; it does not shut down the device or control SoundCloud in another tab. After expiry an explicit **Tiếp tục nghe** action resumes music, preventing an automatic playlist advance from restarting it.
- Timing uses an absolute deadline and checks again on tab focus/visibility changes. An operating system that completely suspends the browser, particularly on a locked phone, can delay JavaScript and therefore delay the stop. Keep the browser active when exact timing matters.
- The absolute timer deadline survives a page reload in this browser; an expired deadline immediately shows the stopped state. Reloading does not intentionally autoplay music. Custom minutes accept both a decimal dot and comma (`0.1` or `0,1` means six seconds).

Artwork and audio come directly from SoundCloud. The starter sources are embeddable Forss songs and the Soulhack album, with public links in `src/data.js`; search can find any public artist. No copies of their audio are stored in this repository. Typography is Be Vietnam Pro; icons are Lucide.

Playback library: [HLS.js](https://github.com/video-dev/hls.js). Search and recommendations read SoundCloud's public web pages; playback compatibility is not guaranteed by SoundCloud's registered API program.
