<img src="build/icon.png" width="96" alt="">

# Takeup

Save videos and music from a link. Takeup is a small tape deck for Windows: load a link, press a key, and watch the reels wind while it saves.

![Takeup with a video loaded, ready to save as video or audio](docs/takeup.png)

## Install

1. Download `Takeup-Setup` from the [latest release](https://github.com/Farenfv/takeup/releases/latest).
2. Open it. The installer isn't code-signed, so Windows may say it protected your PC. If you trust this project, choose **More info**, then **Run anyway**.
3. Open Takeup. The Windows installer includes yt-dlp, FFmpeg, FFprobe and a JavaScript runtime. No separate first-run download is needed.

Takeup runs on 64-bit Windows 10 and 11.

## What it does

- Saves video at the best quality on offer, or a size you pick
- Saves audio as MP3, M4A or the untouched original, with cover art where the site has it
- Saves whole playlists, up to 500 videos at a time
- Adds English subtitles, if you ask for them
- Works with YouTube and [many other sites](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md)

You can paste or drop a link anywhere in the window.

## If YouTube limits you

For public links, Takeup checks YouTube’s embedded player alongside the usual playback options. Some videos only offer lower resolutions through that player. A verification request shows sign-in instructions immediately.

YouTube sometimes stops answering a connection that has asked for a lot of videos. No app can prevent that, but Takeup makes it less likely. It starts YouTube downloads a few seconds apart and doesn't ask for the same details twice. If YouTube asks for a break, Takeup waits and then carries on by itself.

**Settings → YouTube sign-in** defaults to **No browser cookies** on new installs. If YouTube asks for verification, Takeup tries up to two other public playback options. If a selected browser is unavailable or still needs verification, Takeup automatically retries without browser cookies. A rate limit stops these retries. Quality may be lower and some links still require verification.

You can choose Chrome, Edge, Firefox, Brave, Chromium, Opera, Vivaldi or Whale. This lets yt-dlp read the selected browser’s cookie database for YouTube requests. Takeup saves the browser choice, not a cookie export. Firefox works best on Windows: Chrome, Brave, Edge and similar browsers lock their cookies while open, and Windows may protect them even when closed. If that happens, Takeup offers a **Switch to Firefox** button. Sign in to YouTube in Firefox first. Heavy downloading while signed in can put your account at risk. Existing Firefox opt-ins carry over.

If both methods fail, **B1** means Windows protected the cookies, **B2** means the profile was missing, and **B3** means Takeup couldn’t open the cookie database. **Y1** means all public players requested verification. Share the code when reporting a problem. Never send cookies or browser profiles.

## Privacy

Takeup has no accounts, ads or tracking. It connects to the sites you save from, and to GitHub to fetch and update its tools. Your list of downloads stays on your computer.

## Please use it fairly

Only save videos you own or have permission to keep. YouTube's terms generally don't allow downloads without permission.

## Build it yourself

You need [Node.js](https://nodejs.org) 24 or newer.

```
npm ci
npm start          # run the app
npm test           # run the tests
npm run check      # check types
npm run installer  # build the installer into release/
```

`src/main` runs downloads and talks to Windows. `src/renderer` is the window, which is sandboxed and can only make the requests listed in `src/shared/types.ts`.

## Credits

Takeup is its own program, and it stands on [yt-dlp](https://github.com/yt-dlp/yt-dlp) and [FFmpeg](https://ffmpeg.org). The installer includes checksum-verified builds from the yt-dlp project. Their licenses and source links are in resources/tools. [ytDownloader](https://github.com/aandrew-me/ytDownloader) was an inspiration.

The typefaces are Anybody and Atkinson Hyperlegible Next, both under the SIL Open Font License. The screenshot shows *Big Buck Bunny*, © Blender Foundation, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

Takeup is under the [MIT license](LICENSE).
