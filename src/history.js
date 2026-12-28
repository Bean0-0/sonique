export const equalOrder = (a, b) =>
  a.length === b.length && a.every((t, i) => t.uri === b[i].uri);

// Match occurrences, then keep the longest increasing subsequence of old
// positions. Inserting at the front shouldn't mark every other song as moved.
export function diff(before, after) {
  const positions = new Map();
  before.forEach((t, i) => {
    if (!positions.has(t.uri)) positions.set(t.uri, []);
    positions.get(t.uri).push(i);
  });
  const used = new Set(),
    common = [],
    added = [],
    ends = [],
    previous = [];
  for (const [i, t] of after.entries()) {
    const from = positions.get(t.uri)?.shift();
    if (from === undefined) {
      added.push(t);
      continue;
    }
    used.add(from);
    let l = 0,
      r = ends.length;
    while (l < r) {
      const m = (l + r) >> 1;
      if (common[ends[m]].from < from) l = m + 1;
      else r = m;
    }
    previous.push(ends[l - 1]);
    ends[l] = common.push({ track: t, from, to: i }) - 1;
  }
  const kept = new Set();
  for (let i = ends.at(-1); i !== undefined; i = previous[i]) kept.add(i);
  return {
    added,
    removed: before.filter((_, i) => !used.has(i)),
    moved: common.filter((_, i) => !kept.has(i)),
  };
}

export async function openHistory(user) {
  if (!user) throw Error("Sign into Spotify to use Sonique.");
  const db = await new Promise((resolve, reject) => {
    // Keep the original database name so earlier Crate installs retain their history.
    const req = indexedDB.open("crate-v1-" + user, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("lists", { keyPath: "uri" });
      db.createObjectStore("versions", {
        keyPath: "id",
        autoIncrement: true,
      }).createIndex("list", "uri");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  function read(store, query) {
    return new Promise((resolve, reject) => {
      const request = query(db.transaction(store).objectStore(store));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  function write(work) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(["lists", "versions"], "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () =>
        reject(tx.error || Error("History could not be saved."));
      work(tx.objectStore("lists"), tx.objectStore("versions"));
    });
  }
  return {
    lists: () => read("lists", (s) => s.getAll()),
    versions: (uri) => read("versions", (s) => s.index("list").getAll(uri)),
    setTracking: (uri, tracking) =>
      write((lists) => {
        const req = lists.get(uri);
        req.onsuccess = () => {
          if (req.result) lists.put({ ...req.result, tracking });
        };
      }),
    save: ({ uri, name }, tracks, message = "", manual = false) =>
      write((lists, versions) => {
        const list = lists.get(uri);
        const latest = versions
          .index("list")
          .openCursor(IDBKeyRange.only(uri), "prev");
        latest.onsuccess = () => {
          const last = latest.result?.value;
          const tracking = list.result?.tracking ?? true;
          lists.put({ uri, name, tracking });
          if (
            !manual &&
            last &&
            last.name === name &&
            equalOrder(last.tracks, tracks)
          )
            return;
          const snapshot = tracks.map(({ uri, name, artists }) => ({
            uri,
            name,
            artists,
          }));
          versions.add({
            uri,
            name,
            time: Date.now(),
            message:
              message ||
              (!last
                ? "Initial snapshot"
                : last.name !== name
                  ? "Playlist renamed"
                  : "Playlist changed"),
            tracks: snapshot,
          });
        };
      }),
  };
}
