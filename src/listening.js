import { fold } from "./match.js";
import { isTrack } from "./spotify.js";
import { profileStore } from "./scrobbles.js";

// Measure progress actually observed while playing. A seek, pause or laptop
// sleep must not look like a listen. Only early direct track changes count as skips.
export function observePlayer(player, previewing, record) {
  let current;
  return (now = Date.now()) => {
    const item = player.data?.item;
    const position =
      isTrack(item?.uri) && !previewing() ? player.getProgress?.() : null;
    if (!Number.isFinite(position)) {
      current = null;
      return;
    }
    const id = player.data.playbackId;
    const playing = player.isPlaying?.();
    if (!current || current.uri !== item.uri || current.id !== id) {
      if (
        current &&
        current.uri !== item.uri &&
        !current.done &&
        current.fromStart &&
        current.playing &&
        playing &&
        now - current.time < 3500 &&
        current.heard >= 2000 &&
        current.position < 15000 &&
        current.duration > 30000
      )
        record({ uri: current.uri, skip: true, time: now });
      current = {
        uri: item.uri,
        id,
        heard: 0,
        duration: player.getDuration?.(),
        fromStart: position <= 2500,
      };
    } else {
      const delta = position - current.position,
        elapsed = now - current.time;
      if (delta < 0 || delta > elapsed + 750 || elapsed >= 3500)
        current.fromStart = false;
      if (
        playing &&
        current.playing &&
        elapsed > 0 &&
        elapsed < 3500 &&
        delta > 0 &&
        delta <= elapsed + 750
      )
        current.heard += Math.min(delta, elapsed);
      const threshold =
        current.duration > 0 ? Math.min(current.duration / 2, 30000) : 30000;
      if (!current.done && current.heard >= threshold) {
        current.done = true;
        record({
          uri: item.uri,
          time: now,
          artist: fold(item.artists?.[0]?.name ?? item.metadata?.artist_name),
        });
      }
    }
    Object.assign(current, { position, playing, time: now });
  };
}

export function listeningRank(events) {
  const songs = new Map(),
    pairs = new Map();
  let previous;
  for (const event of events) {
    const stats = songs.get(event.uri) || { plays: 0, skips: 0, last: 0 };
    songs.set(event.uri, stats);
    if (event.skip) {
      stats.skips++;
      continue;
    }
    stats.plays++;
    stats.last = event.time;
    if (
      event.artist &&
      previous?.artist &&
      previous.artist !== event.artist &&
      event.time - previous.time <= 30 * 60000
    ) {
      for (const [a, b] of [
        [event.artist, previous.artist],
        [previous.artist, event.artist],
      ]) {
        if (!pairs.has(a)) pairs.set(a, new Map());
        const others = pairs.get(a);
        others.set(b, (others.get(b) || 0) + 1);
      }
    }
    previous = event;
  }
  return (track, anchors) => {
    const { plays = 0, skips = 0, last = 0 } = songs.get(track.uri) || {};
    const together = track.artists.some((name) => {
      const others = pairs.get(fold(name));
      if (others)
        for (const [artist, n] of others)
          if (n >= 2 && anchors.has(artist)) return true;
      return false;
    });
    const recent =
      track.sources.includes("Recent plays") ||
      (last && Date.now() - last < 7 * 86400000);
    const penalty = skips >= 2 ? Math.min(6, 2 * skips) : 0;
    const score =
      Math.min(4, Math.log2(1 + plays)) +
      (recent ? 1 : 0) +
      (together ? 5 : 0) -
      penalty;
    if (!score && !together) return;
    return {
      score,
      together,
      reason:
        score < 0
          ? "Often skipped"
          : together
            ? "Played together"
            : plays > 1
              ? plays + " local plays"
              : recent
                ? "Recently played"
                : "Played locally",
    };
  };
}

export async function localListening(S, previewing) {
  const user = S.Platform.username;
  const store = (value) => profileStore(user, value, "listening");
  let events = await store().catch(() => null);
  let needsDeletion = false,
    timer,
    rank,
    queue = Promise.resolve();
  function stop() {
    clearInterval(timer);
    events = rank = null;
  }
  function start(history) {
    events = history;
    rank = listeningRank(events);
    const sample = observePlayer(S.Player, previewing, (event) => {
      events.push(event);
      if (events.length > 1000) events.shift();
      rank = listeningRank(events);
      const snapshot = events.slice();
      queue = queue
        .then(() => store(snapshot))
        .catch(() => {
          stop();
          needsDeletion = true;
          S.showNotification(
            "Sonique stopped learning because local storage failed.",
            true,
          );
        });
    });
    timer = setInterval(() => {
      if (user !== S.Platform.username) return stop();
      sample();
    }, 1000);
  }
  if (events) start(events);
  return {
    get enabled() {
      return !!events;
    },
    get needsDeletion() {
      return needsDeletion;
    },
    get count() {
      return events?.length || 0;
    },
    get rank() {
      return rank;
    },
    async toggle() {
      if (events || needsDeletion) {
        stop();
        await queue;
        needsDeletion = true;
        await store(null);
        needsDeletion = false;
      } else {
        await store([]);
        start([]);
      }
    },
  };
}
