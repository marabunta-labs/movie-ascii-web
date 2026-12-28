# movie-ascii-web

Web demo of [movie-ascii](https://github.com/marabunta-labs/movie-ascii): turn photos, GIFs, videos, your webcam and YouTube links into ASCII art, right in the browser.

**Live:** https://movie-ascii.vercel.app

## How it works

- The real `movie-ascii` Python package (unmodified, from PyPI) runs in the browser through [Pyodide](https://pyodide.org) (WebAssembly). The modules only used by its terminal CLI (`termios`, `ffpyplayer`, `yt_dlp`…) are replaced with empty stubs at boot.
- The browser decodes the video; each frame goes through the library's `resize_image` + `pixels_to_html`. PNG and GIF export use `export_to_file`. Video export renders every frame with `resize_image` + the library's PIL renderer (`_render_frame_to_pil`), faster than playback, and encodes mp4 with WebCodecs and the vendored `mp4-muxer` (MIT) in `vendor/`; browsers without WebCodecs fall back to recording with MediaRecorder.
- `api/yt.js` is a small relay (Vercel function, `youtubei.js`) that serves a 360p MP4 of a YouTube video from the same origin so the canvas can read its pixels. YouTube blocks some server requests with a bot check, so it does not work for every video.
- Analytics: Google Analytics 4, only after the visitor accepts the cookie notice (`consent-ga.js`).

## Develop

```bash
npm ci
vercel dev          # static site + /api/yt on http://localhost:3000
```

Every push to `main` is deployed to production by Vercel's Git integration.

`legacy-streamlit/` holds the previous Streamlit version of the demo.
