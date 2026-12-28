import { fold } from "./match.js";

// Last.fm exports can be comma or semicolon separated, including quoted
// artist names, escaped quotes and titles spanning multiple lines.
function* csv(text) {
  const delimiter = text.match(/^(?:"(?:[^"]|"")*"|[^,;\r\n]*)([,;])/)?.[1];
  if (!delimiter) throw Error("Expected a CSV with Artist and Track columns.");
  const field =
    delimiter === ","
      ? /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n?|\n|$)/y
      : /(?:"((?:[^"]|"")*)"|([^";\r\n]*))(;|\r\n?|\n|$)/y;
  let row = [],
    columns;
  while (field.lastIndex < text.length) {
    const match = field.exec(text);
    if (!match) throw Error("Check the quoting in your CSV.");
    row.push(match[1]?.replaceAll('""', '"') ?? match[2]);
    if (match[3] === delimiter && field.lastIndex < text.length) continue;
    const values = row;
    row = [];
    if (values.length === 1 && !values[0].trim()) continue;
    if (!columns) {
      const names = values.map(fold);
      const artist = names.findIndex((n) =>
        ["artist", "artist name"].includes(n),
      );
      const track = names.findIndex((n) =>
        ["track", "track name", "title", "song"].includes(n),
      );
      const date = names.findIndex((n) =>
        ["date", "timestamp", "uts", "scrobble date"].includes(n),
      );
      if (artist >= 0 && track >= 0) {
        columns = [artist, track, date];
        continue;
      }
      if (![4, 5].includes(values.length) || !timestamp(values.at(-1)))
        throw Error("Expected Artist and Track columns in the CSV.");
      columns = [0, values.length - 2, values.length - 1];
    }
    yield columns.map((i) => values[i]);
  }
}

function* records(text) {
  if (!/^[\[{]/.test(text)) return yield* csv(text);
  const data = JSON.parse(text);
  const rows = data?.recenttracks?.track ?? data?.scrobbles ?? data;
  if (!Array.isArray(rows))
    throw Error("Expected Last.fm scrobbles or recenttracks JSON.");
  for (const row of rows) {
    if (!row || row["@attr"]?.nowplaying === "true") continue;
    yield [
      row.artist?.["#text"] ?? row.artist?.name ?? row.artist,
      row.track ?? row.name,
      row.date?.uts ?? row.date ?? row.timestamp,
    ];
  }
}

function timestamp(value) {
  if (!value) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? (n < 1e11 ? n * 1000 : n) : Date.parse(value);
}

const increment = (counts, key) => counts.set(key, (counts.get(key) || 0) + 1);

export function parseScrobbles(text) {
  const tracks = new Map(),
    artists = new Map(),
    pairs = new Map(),
    timed = [];
  let count = 0;
  for (const [a, t, date] of records(text.trim())) {
    if (typeof a !== "string" || typeof t !== "string") continue;
    const artist = fold(a),
      name = fold(t);
    if (!artist || !name) continue;
    count++;
    increment(tracks, artist + "\n" + name);
    increment(artists, artist);
    const time = timestamp(date);
    if (time > 0) timed.push({ artist, time });
  }
  if (!count) throw Error("No completed plays found. Check your export.");
  // Count adjacent artists once per transition, independent of export order.
  timed.sort((a, b) => a.time - b.time);
  for (let i = 1; i < timed.length; i++) {
    const a = timed[i - 1],
      b = timed[i];
    if (
      a.artist === b.artist ||
      a.time === b.time ||
      b.time - a.time > 30 * 60 * 1000
    )
      continue;
    for (const [from, to] of [
      [a.artist, b.artist],
      [b.artist, a.artist],
    ]) {
      if (!pairs.has(from)) pairs.set(from, new Map());
      increment(pairs.get(from), to);
    }
  }
  for (const [artist, neighbors] of pairs) {
    for (const [other, n] of neighbors) if (n < 2) neighbors.delete(other);
    if (!neighbors.size) pairs.delete(artist);
  }
  return { count, tracks, artists, pairs };
}

export function rankScrobbles(profile) {
  if (!profile) return;
  return (track, anchors) => {
    const name = fold(track.name);
    let plays = 0,
      artistPlays = 0,
      together = 0;
    for (const artist of track.artists.map(fold)) {
      plays = Math.max(plays, profile.tracks.get(artist + "\n" + name) || 0);
      artistPlays = Math.max(artistPlays, profile.artists.get(artist) || 0);
      for (const [other, n] of profile.pairs.get(artist) || [])
        if (anchors.has(other)) together = Math.max(together, n);
    }
    // Keep repeated plays below a direct keyword match, even for huge libraries.
    const favorite = plays
      ? Math.min(4, Math.log2(1 + plays))
      : artistPlays >= 3
        ? 1
        : 0;
    if (!favorite && !together) return;
    return {
      source: "Last.fm",
      together,
      score: favorite + (together ? 5 : 0),
      reason: together
        ? "Played together"
        : plays
          ? plays.toLocaleString() + " play" + (plays === 1 ? "" : "s")
          : "Frequent artist",
    };
  };
}

// A separate store keeps the playlist history readable by older releases.
export async function profileStore(user, value, key = "profile") {
  const request = indexedDB.open("sonique-lastfm-" + user, 1);
  return new Promise((resolve, reject) => {
    request.onupgradeneeded = () => request.result.createObjectStore("stats");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const read = value === undefined;
      const tx = db.transaction("stats", read ? "readonly" : "readwrite");
      const store = tx.objectStore("stats");
      const op = read
        ? store.get(key)
        : value
          ? store.put(value, key)
          : store.delete(key);
      tx.oncomplete = () => resolve(op.result);
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
}
