import assert from "node:assert/strict";
import { test } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import {
  parseScrobbles,
  profileStore,
  rankScrobbles,
} from "../src/scrobbles.js";
import { recommend } from "../src/match.js";

function song(artist, name) {
  return {
    name,
    artists: [artist],
    uri: "spotify:track:" + name,
    sources: ["Liked Songs"],
  };
}

test("quoted CSV, headerless exports and semicolon dates match normalized track names", () => {
  const csv =
    '\ufeffTrack,Artist,Date\r\n"Go ""Home""","Míra, Lane",1700000000\r\n"Go\nHome","Mira, Lane",';
  const rank = rankScrobbles(parseScrobbles(csv));
  assert.equal(rank(song("Mira Lane", "Go Home"), new Set()).reason, "2 plays");
  assert.equal(rank(song("Other", "Go Home"), new Set()), undefined);
  for (const text of [
    "Artist;Album;AlbumId;Track;Date\nA;Album;100;Fire;1700000000000",
    "A,Album,Fire,1700000000",
    "A,Album,100,Fire,2025-02-03T19:00:00Z",
    JSON.stringify({
      scrobbles: [{ artist: "A", track: "Fire", date: 1700000000000 }],
    }),
  ])
    assert.equal(parseScrobbles(text).tracks.get("a\nfire"), 1);
  for (const bad of [
    "Name,Date\nA,1",
    'Artist,Track\nA,"Unclosed',
    "{}",
    "Artist,Track\n,\n",
    "[]",
  ])
    assert.throws(() => parseScrobbles(bad));
});

test("recenttracks ignores now-playing and collapses plays into counts without timestamps", () => {
  const item = {
    artist: { "#text": "水" },
    name: "光",
    date: { uts: "1700000000" },
  };
  const profile = parseScrobbles(
    JSON.stringify({
      recenttracks: {
        track: [item, { ...item, "@attr": { nowplaying: "true" } }],
      },
    }),
  );
  assert.deepEqual(profile, {
    count: 1,
    tracks: new Map([["水\n光", 1]]),
    artists: new Map([["水", 1]]),
    pairs: new Map(),
  });
});

test("repeated adjacent artists can match a seed across sessions without bypassing filters", () => {
  const profile = parseScrobbles(`Artist,Track,Date
A,Start,1700010200
B,One,1700010000
C,Two,1700009000
A,Start,1700000000
B,One,1700000200
C,Two,1700020000`);
  const rank = rankScrobbles(profile);
  const seed = song("A", "Start"),
    paired = song("B", "One"),
    other = song("C", "Two");
  assert.equal(rank(paired, new Set(["a"])).together, 2);
  assert.equal(rank(other, new Set(["a", "b"])).together, 0);
  const options = {
    seed,
    pool: [other, paired],
    rank,
    existing: [],
    related: new Set(),
    index: new Map(),
    prompt: "",
    source: "Both",
  };
  const tracks = recommend(options).tracks;
  assert.deepEqual(
    tracks.map((t) => t.name),
    ["Start", "One"],
  );
  assert.match(tracks[1].reason, /Last.fm/);
  for (const filters of [
    { prompt: "missing" },
    { category: "Indie" },
    { source: "Recent plays" },
    { prompt: "clean", pool: [{ ...paired, explicit: true }] },
    { existing: [paired] },
    { rank: undefined },
  ])
    assert.deepEqual(
      recommend({ ...options, ...filters }).tracks.map((t) => t.name),
      ["Start"],
    );
});

test("local Last.fm counts survive reopening and remain separate per Spotify account", async (t) => {
  globalThis.indexedDB = new IDBFactory();
  t.after(() => delete globalThis.indexedDB);
  const profile = parseScrobbles("Artist,Track\nOne,Two");
  await profileStore("first", profile);
  assert.deepEqual(await profileStore("first"), profile);
  assert.equal(await profileStore("second"), undefined);
  await profileStore("first", null);
  assert.equal(await profileStore("first"), undefined);
});
