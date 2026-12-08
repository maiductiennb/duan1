# Wavecloud

A Vietnamese, Spotify-inspired shell for **real SoundCloud music**, with an official embedded player and a sleep timer. No local music library, audio downloads, reuploads, SoundCloud API key, or backend.

## Run

Node.js 20.19+ or 22.12+ is required; Node.js 24 is recommended.

```sh
npm install
npm run dev
```

For production: `npm run build` then `npm start` (listens on `0.0.0.0:4173`). Verification: `npm test`, `npm run format:check`, and `npm run build`. No pre-commit hooks are present.

## Listen

1. The page opens the public **Soulhack** album by Forss in SoundCloud's official widget. Press Play in the widget or the bottom player bar. Music streams directly from SoundCloud.
2. Pick another real SoundCloud source from the cards, or paste a public track/playlist link into the link field. Short `on.soundcloud.com` links are accepted too.
3. Set a timer for 15, 30, 45, or 60 minutes, or enter 0.1–180 custom minutes. Click **Bắt đầu hẹn giờ**. `0.1` minutes is useful for a six-second test.

Music continues into the next song in the playlist. At the end of a collection, Wavecloud continues with another featured SoundCloud source (or loops the collection when Repeat is enabled). **Only the timer deadline stops the music.** Moving between tracks or sources does not reset the deadline. You can cancel or replace the timer without stopping playback.

The bottom bar controls SoundCloud play/pause, previous/next, seeking, volume/mute, collection repeat, and saved sources. Playlist tracks also appear below the embed. Saved sources, recently opened links, and volume are stored only in this browser.

## Scope and limits

- Only the official SoundCloud music widget is embedded, not the SoundCloud website. The visible frame preserves attribution and browser playback permissions.
- A curated set of actual SoundCloud links is provided, not a fake catalog or live SoundCloud search. Paste another public song or playlist to listen to your own selections. There is no upload or download feature.
- Network access and a public embeddable source are required. SoundCloud can impose region, account, preview, advertising, or availability restrictions. A track may become unavailable later. The first play can require clicking inside the widget because of browser autoplay rules.
- The timer pauses the embedded SoundCloud player; it does not shut down the device or control SoundCloud in another tab. After expiry an explicit **Tiếp tục nghe** action resumes music, preventing an automatic playlist advance from restarting it.
- Timing uses an absolute deadline and checks again on tab focus/visibility changes. An operating system that completely suspends the browser, particularly on a locked phone, can delay JavaScript and therefore delay the stop. Keep the browser active when exact timing matters.
- Timers do not survive a page reload. Reloading also does not autoplay music.

Artwork and audio come directly from SoundCloud. The starter sources are Forss, Tycho, ODESZA, and Bonobo, with public links in `src/data.js`. No copies of their audio are stored in this repository. Typography is Be Vietnam Pro; icons are Lucide.

Integration reference: [SoundCloud Widget API](https://developers.soundcloud.com/docs/api/html5-widget).
