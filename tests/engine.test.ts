import { browsers, browserChoice } from "../src/shared/types.ts";
import { failure, withPublicFallback } from "../src/main/downloader.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { findLink, formatDuration, formatSpeed, reelRadius } from "../src/shared/format.ts";
import type { SaveChoice } from "../src/shared/types.ts";
import { findChecksum } from "../src/main/tools.ts";
import { checkChoice, checkItems, checkUrl } from "../src/main/validate.ts";
import { lookupArgs, saveArgs } from "../src/main/ytdlp-args.ts";
import { explainError, isRateLimit, parseLine, parseLookup } from "../src/main/ytdlp-output.ts";

const tools = { ytdlp: "yt-dlp.exe", ffmpegDir: "C:\\bin", node: "C:\\app.exe" };
const video: SaveChoice = { kind: "video", maxHeight: null, compatible: false, subtitles: false, audioFormat: "mp3" };
const link = { url: "https://x.test/v" };
const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

test("best quality puts no limit on the picture", () => {
  const args = saveArgs(link, video, "C:\\out", tools);
  assert.equal(after(args, "--format"), "bv*+ba[ext=m4a]/bv*+ba/b/b");
  assert.ok(!args.includes("--format-sort"));
});

test("a chosen height caps the picture", () => {
  assert.match(after(saveArgs(link, { ...video, maxHeight: 720 }, "C:\\out", tools), "--format")!, /height<=720/);
});

test("compatible mode puts H.264 first", () => {
  assert.match(after(saveArgs(link, { ...video, compatible: true }, "C:\\out", tools), "--format-sort")!, /^vcodec:h264/);
});

test("MP3 uses the highest quality setting", () => {
  const args = saveArgs(link, { ...video, kind: "audio" }, "C:\\out", tools);
  assert.equal(after(args, "--audio-format"), "mp3");
  assert.equal(after(args, "--audio-quality"), "0");
});

test("a link can never be read as an option", () => {
  for (const args of [lookupArgs("--exec=calc", tools), saveArgs({ url: "--exec=calc" }, video, "C:\\out", tools)]) {
    assert.deepEqual(args.slice(-2), ["--", "--exec=calc"]);
  }
});

test("details from an earlier lookup are reused", () => {
  const args = saveArgs({ infoFile: "C:\\w\\a.json" }, video, "C:\\out", tools);
  assert.equal(after(args, "--load-info-json"), "C:\\w\\a.json");
  assert.ok(!args.includes("--"));
});

test("picture then sound fills the reel once", () => {
  const progress = (line: string) => {
    const event = parseLine(line);
    return event?.type === "progress" ? event.progress : null;
  };
  assert.equal(progress("@@progress|50|100|NA|1000|5|vp9|none"), 0.46);
  assert.equal(progress("@@progress|100|100|NA|NA|NA|none|mp4a"), 1);
  assert.equal(progress("@@progress|50|NA|200|1000|5|avc1|mp4a"), 0.25);
  assert.equal(progress("@@progress|50|NA|NA|NA|NA|avc1|mp4a"), 0);
});

test("file names may contain the separator", () => {
  assert.deepEqual(parseLine("@@file|C:\\out\\a|b 日本.mp4"), { type: "file", path: "C:\\out\\a|b 日本.mp4" });
  assert.equal(parseLine("[download] something"), null);
});

test("lookup lists each height once, tallest first", () => {
  const result = parseLookup(JSON.stringify({
    title: "Clip", webpage_url: "https://x.test/v", duration: 61, thumbnail: "http://insecure.test/a.jpg",
    formats: [{ height: 360, vcodec: "avc1" }, { height: 2160, vcodec: "vp9" }, { height: 360, vcodec: "vp9" }, { height: 90, vcodec: "none" }],
  }), "https://x.test/v");
  assert.ok(result.type === "single");
  assert.deepEqual(result.heights, [2160, 360]);
  assert.equal(result.item.thumbnail, null);
});

test("playlists skip private and deleted videos", () => {
  const entry = (title: string) => ({ title, url: `https://x.test/${title.length}` });
  const result = parseLookup(JSON.stringify({ _type: "playlist", title: "Mix", entries: [entry("One"), entry("[Private video]"), null, entry("[Deleted video]")] }), "https://x.test/p");
  assert.ok(result.type === "playlist");
  assert.deepEqual(result.items.map((i) => i.title), ["One"]);
});

test("live streams are turned away", () => {
  assert.throws(() => parseLookup(JSON.stringify({ title: "Now", is_live: true }), "https://x.test/v"), /live/);
});

test("errors are explained in plain words", () => {
  assert.match(explainError("ERROR: [youtube] abc: Private video. Sign in"), /private/);
  const verification = "ERROR: [youtube] abc: Sign in to confirm you’re not a bot";
  assert.ok(!isRateLimit(verification));
  assert.match(explainError(verification), /Settings/);
  assert.match(explainError(verification, "chrome"), /complete any checks/);
  assert.ok(isRateLimit("HTTP Error 429: Too Many Requests"));
  assert.ok(isRateLimit("This content isn't available, try again later"));
  assert.ok(!isRateLimit("ERROR: [youtube] abc: Private video"));
  assert.equal(explainError("WARNING: x\nERROR: [site] Something odd"), "Something odd");
  assert.match(explainError("ERROR: [youtube] 000: This video is unavailable"), /no longer available/);
  assert.equal(explainError("ERROR: [site] abc: Broken"), "Broken");
  assert.match(explainError(""), /Try again/);
});

test("requests from the window are checked", () => {
  assert.throws(() => checkUrl("file:///C:/secret.txt"));
  assert.throws(() => checkUrl("--exec"));
  assert.throws(() => checkItems([]));
  assert.throws(() => checkItems([{ url: "javascript:alert(1)" }]));
  assert.deepEqual(checkChoice({ kind: "x", maxHeight: "9", audioFormat: "exe" }), video);
});

test("checksums are matched by exact file name", () => {
  const hash = "a".repeat(64);
  const sums = `${"b".repeat(64)}  yt-dlp.exe.old\n${hash} *yt-dlp.exe\r\n`;
  assert.equal(findChecksum(sums, "yt-dlp.exe"), hash);
  assert.equal(findChecksum(sums, "missing.exe"), null);
});

test("formatting", () => {
  assert.equal(formatDuration(3725), "1:02:05");
  assert.equal(formatDuration(59.7), "1:00");
  assert.equal(formatDuration(null), "");
  assert.equal(formatSpeed(2_500_000), "2.5 MB/s");
  assert.equal(findLink("look: https://youtu.be/abc <-"), "https://youtu.be/abc");
  assert.equal(findLink("youtube.com/watch?v=abc"), "https://youtube.com/watch?v=abc");
  assert.equal(findLink("hello"), null);
});

test("tape is never lost between the two reels", () => {
  const area = (f: number) => reelRadius(f, 10, 30) ** 2;
  for (const f of [0, 0.3, 0.5, 1]) assert.ok(Math.abs(area(f) + area(1 - f) - (100 + 900)) < 1e-9);
});

test("the browser sign-in is only used when asked for", () => {
  assert.ok(!lookupArgs("https://x.test/v", tools).includes("--cookies-from-browser"));
  assert.equal(after(lookupArgs("https://youtu.be/example", { ...tools, browser: "firefox" }), "--cookies-from-browser"), "firefox");
});

test("public YouTube links include embedded playback for lookups and direct saves", () => {
  const url = "https://youtu.be/example";
  for (const args of [lookupArgs(url, tools), saveArgs({ url }, video, "out", tools)]) {
    assert.equal(after(args, "--extractor-args"), "youtube:player_client=default,web_embedded");
  }
  assert.ok(!lookupArgs(url, { ...tools, browser: "firefox" }).includes("--extractor-args"));
  assert.ok(!lookupArgs("https://youtube.com.example.org/v", tools).includes("--extractor-args"));
  assert.ok(!saveArgs({ infoFile: "a.json" }, video, "out", tools).includes("--extractor-args"));
});

test("browser selection is restricted to YouTube and known browser names", () => {
  const url = "https://www.youtube.com/watch?v=example";
  for (const name of Object.keys(browsers)) {
    const options = { ...tools, browser: browserChoice(name) };
    for (const args of [lookupArgs(url, options), saveArgs({ url }, video, "out", options)]) {
      if (name === "none") assert.ok(!args.includes("--cookies-from-browser"));
      else assert.equal(after(args, "--cookies-from-browser"), name);
    }
    assert.ok(!lookupArgs("https://youtube.com.example.org/", options).includes("--cookies-from-browser"));
  }
  for (const bad of ["chrome:profile", "__proto__", "constructor", 1, null]) assert.equal(browserChoice(bad), "none");
  assert.match(explainError("failed to decrypt with DPAPI", "chrome"), /Windows.*Chrome.*Firefox/);
  assert.match(explainError("Could not copy Chrome cookie database", "brave"), /Brave locks.*Firefox/);
  assert.doesNotMatch(explainError("Could not copy Chrome cookie database", "firefox"), /switch/i);
});

test("verification gets bounded cookie-free fallbacks and rate limits get none", async () => {
  const url = "https://youtu.be/example";
  const verification = "Sign in to confirm you're not a bot";
  const attempts: string[][] = [];
  await assert.rejects(withPublicFallback(url, tools, async options => {
    attempts.push(lookupArgs(url, options));
    throw failure(verification, options);
  }), /verification/);
  assert.equal(attempts.length, 3);
  assert.ok(attempts[2]!.includes("youtube:player_client=web_embedded,web_safari"));
  assert.ok(attempts[1]!.includes("youtube:player_client=android_vr"));
  assert.ok(attempts.every(args => !args.includes("--cookies-from-browser")));
  for (const [link, browser, problem] of [[url, "none", "HTTP Error 429"], [url, "chrome", "HTTP Error 429"], ["https://example.org", "none", verification]] as const) {
    let calls = 0;
    await assert.rejects(withPublicFallback(link, { ...tools, browser }, async opts => {
      calls++;
      throw failure(problem, opts);
    }));
    assert.equal(calls, 1);
  }
});

test("locked, missing and protected profiles recover without touching another browser", async () => {
  for (const reason of ["Could not copy Chrome cookie database", "could not find firefox cookies database", "failed to decrypt with DPAPI", "confirm you’re not a bot"]) {
    const url = "https://youtu.be/example";
    const calls: string[][] = [];
    const result = await withPublicFallback(url, { ...tools, browser: "chrome" }, async options => {
      calls.push(lookupArgs(url, options));
      if (calls.length === 1) throw failure(reason, options);
      if (calls.length === 2) throw failure("confirm you’re not a bot", options);
      return "ok";
    });
    assert.equal(result, "ok");
    assert.equal(after(calls[0]!, "--cookies-from-browser"), "chrome");
    assert.equal(calls.length, 3);
    assert.ok(calls.slice(1).every(args => !args.includes("--cookies-from-browser")));
  }
});

test("combined failure gives a safe diagnostic and never prints a profile path", async () => {
  await assert.rejects(withPublicFallback("https://youtu.be/example", { ...tools, browser: "edge" }, async options => {
    throw failure(options.browser === "edge" ? "Could not copy cookie database /secret" : "confirm you're not a bot", options);
  }), (error: Error) => error.message.includes("[B3]") && !error.message.includes("secret"));
});
