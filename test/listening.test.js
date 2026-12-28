import { test } from "node:test";
import assert from "node:assert/strict";
import { observePlayer, listeningRank } from "../src/listening.js";

function playback() {
  let position = 0,
    now = 0,
    playing = true,
    preview = false;
  const records = [];
  const player = {
    data: {},
    getDuration: () => 180000,
    getProgress: () => position,
    isPlaying: () => playing,
  };
  const sample = observePlayer(
    player,
    () => preview,
    (e) => records.push(e),
  );
  function tick(seconds = 1) {
    for (let i = 0; i < seconds; i++) {
      now += 1000;
      if (playing) position += 1000;
      sample(now);
    }
  }
  function song(name, id = name) {
    player.data = {
      item: { uri: "spotify:track:" + name, metadata: { artist_name: name } },
      playbackId: id,
    };
    position = 0;
    sample((now += 100));
  }
  return {
    song,
    tick,
    records,
    seek: (n) => (position = n),
    pause: (b) => (playing = !b),
    preview: (b) => (preview = b),
  };
}

test("listens use observed playback, ignore pauses and seeks, and count once per playback", () => {
  const p = playback();
  p.song("One");
  p.tick(10);
  p.pause(true);
  p.tick(40);
  p.pause(false);
  p.seek(100000);
  p.tick(20);
  assert.equal(p.records.length, 0);
  p.tick(40);
  assert.equal(p.records.length, 1);
  assert.equal(p.records[0].artist, "one");
  p.song("One", "again");
  p.tick(31);
  assert.equal(p.records.length, 2);
});
test("only early direct changes count as skips, never previews or jumping into a track", () => {
  const p = playback();
  p.song("One");
  p.tick(5);
  p.song("Two");
  p.tick(18);
  p.song("Three");
  p.tick(3);
  p.preview(true);
  p.song("Preview");
  p.tick(31);
  p.preview(false);
  p.song("Four");
  p.seek(120000);
  p.tick(4);
  p.song("Five");
  assert.equal(p.records.length, 1);
  assert.equal(p.records[0].skip, true);
  assert.equal(p.records[0].uri, "spotify:track:One");
});
test("local ranking favors recent replays and repeated session pairs and penalizes repeated skips", () => {
  const song = { uri: "a", artists: ["A"], sources: [] },
    anchors = new Set(["b"]);
  const score = (events) => listeningRank(events)(song, anchors);
  const play = { uri: "a", artist: "a", time: Date.now() },
    skip = { uri: "a", skip: true };
  const other = { uri: "b", artist: "b", time: play.time - 1000 };
  assert.equal(score([skip]), undefined);
  assert.ok(score([skip, skip]).score < 0);
  assert.ok(score([play, play]).score > score([play]).score);
  assert.ok(score([play]).score > score([{ ...play, time: 1 }]).score);
  assert.equal(score([other, play, other]).together, true);
  assert.equal(score([{ ...other, time: 1 }, play, other]).together, false);
  assert.ok(
    listeningRank([])({ ...song, sources: ["Recent plays"] }, anchors).score >
      0,
  );
});
