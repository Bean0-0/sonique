import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { exportGit } from "../export-git.mjs";
import { diff, openHistory } from "../src/history.js";
import { interpret, recommend, seedCategories } from "../src/match.js";
import { spotify } from "../src/spotify.js";

const list = { uri: "spotify:playlist:ABC", name: "Test" };
const song = (name, artist = name) => ({
  uri: "spotify:track:" + name,
  name,
  artists: [artist],
  sources: ["Liked Songs"],
});
const a = song("A"),
  b = song("B"),
  c = song("C"),
  d = song("D");
test("order diff distinguishes duplicate occurrences and ignores index shifts", () => {
  assert.deepEqual(diff([a, b, c, a], [d, a, c]), {
    added: [d],
    removed: [b, a],
    moved: [],
  });
  const result = diff([a, b, c, a], [b, c, a, a]);
  assert.equal(result.moved.length, 1);
  assert.equal(result.added.length + result.removed.length, 0);
});
test("snapshot transactions deduplicate concurrent saves, preserve checkpoints and isolate accounts", async () => {
  const db = await openHistory("one");
  await Promise.all([db.save(list, [a, b]), db.save(list, [a, b])]);
  await db.setTracking(list.uri, false);
  await db.save(list, [a, b], "Review", true);
  await db.save(list, [b, a]);
  await db.save({ ...list, name: "Renamed" }, [b, a]);
  assert.deepEqual(
    (await db.versions(list.uri)).map((v) => v.message),
    ["Initial snapshot", "Review", "Playlist changed", "Playlist renamed"],
  );
  assert.equal((await db.lists())[0].tracking, false);
  assert.deepEqual(await (await openHistory("two")).lists(), []);
});
test("prompt classifier recognizes activities and leaves unknown requests to keyword matching", () => {
  for (const [prompt, label] of [
    ["some music for lifting weights", "Workout"],
    ["drive through the city after dark", "Night drive"],
    ["unwind", "Unwind"],
    ["study music", "Focus"],
    ["indie rock", undefined],
  ])
    assert.equal(interpret(prompt).label, label);
  assert.equal(interpret("12 mellow clean songs").limit, 12);
});
test("unliked seed suggests categories based on artists, filters known tracks and keeps the seed first", () => {
  const seed = song("Seed", "A"),
    related = new Set(["b"]);
  const index = new Map([
    [a.uri, ["Rock"]],
    [b.uri, ["Blues"]],
    [c.uri, ["Rock"]],
  ]);
  const pool = [a, b, c, d];
  assert.deepEqual(seedCategories(seed, pool, index, related), [
    "Rock",
    "Blues",
  ]);
  const result = recommend({
    seed,
    related,
    pool,
    index,
    existing: [b],
    source: "Both",
    prompt: "",
  });
  assert.deepEqual(
    result.tracks.map((t) => t.uri),
    [seed.uri, a.uri, c.uri],
  );
});
test("prompt, explicit flag and source constrain recommendations together", () => {
  const pool = [
    a,
    { ...b, explicit: true },
    c,
    { ...d, sources: ["Recent plays"] },
  ];
  const index = new Map([a, b, d].map((t) => [t.uri, ["Hip Hop", "Rap"]]));
  const result = recommend({
    pool,
    existing: [],
    index,
    related: new Set(),
    prompt: "clean gym songs",
    source: "Liked Songs",
  });
  assert.deepEqual(
    result.tracks.map((t) => t.name),
    ["A"],
  );
});
test("library deduplicates repeated plays, ignores non-tracks, tolerates absent tags", async () => {
  const platform = {
    LibraryAPI: { getTracks: async () => ({ items: [a] }) },
    PlayHistoryAPI: {
      getContents: async () => ({
        items: [a, b, b, { uri: "spotify:episode:1" }],
      }),
    },
  };
  const { pool, warnings } = await spotify({ Platform: platform }).library();
  assert.deepEqual(
    pool.map((t) => t.sources),
    [["Liked Songs", "Recent plays"], ["Recent plays"]],
  );
  assert.ok(warnings.length);
});
test("Spotify adapter rejects incomplete reads and verifies batched writes in order", async () => {
  let rows = [],
    calls = [];
  const api = spotify({
    Platform: {
      PlaylistAPI: {
        getContents: async () => ({
          items: rows,
          totalLength: rows.length || 1,
        }),
        add: async (uri, uris, position) => {
          assert.deepEqual(position, { after: "end" });
          calls.push(uris.length);
          rows.push(...uris.map((uri) => ({ uri })));
        },
      },
    },
  });
  await assert.rejects(api.contents(list.uri), /incomplete/);
  const tracks = Array.from({ length: 215 }, (_, i) => song(String(i)));
  assert.equal((await api.append(list, [], tracks)).length, 215);
  assert.deepEqual(calls, [100, 100, 15]);
});
test("Git export creates new, clean, ordered commits with Unicode, duplicate tracks and multiline messages", () => {
  const parent = mkdtempSync(join(tmpdir(), "sonique-git-"));
  try {
    const data = {
      format: "sonique-v1",
      versions: [
        [a, b],
        [b, a, b],
      ].map((tracks, i) => ({
        ...list,
        name: "Café 🎧",
        tracks,
        time: 1700000000000 + i * 1000,
        message: "Version " + i + "\n\nbody\nreset refs/heads/other",
      })),
    };
    const path = exportGit(data, join(parent, "repo"));
    const git = (...args) =>
      execFileSync("git", args, { cwd: path, encoding: "utf8" }).trim();
    assert.equal(git("log", "--format=%s"), "Version 1\nVersion 0");
    assert.equal(git("status", "--porcelain"), "");
    assert.equal(git("branch", "--list"), "* main");
    assert.equal(
      JSON.parse(readFileSync(join(path, "playlist.json"))).name,
      "Café 🎧",
    );
    assert.equal(git("show", "HEAD:tracks.jsonl").split("\n").length, 3);
    exportGit({ ...data, format: "crate-v1" }, join(parent, "legacy"));
    assert.throws(() => exportGit(data, path), /EEXIST/);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
