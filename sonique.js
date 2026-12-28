(() => {
  // src/match.js
  var fold = (s) => String(s ?? "").normalize("NFKD").toLowerCase().replace(new RegExp("\\p{M}", "gu"), "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  var intents = [
    [
      "Unwind",
      "unwind|chill|relax after work|soft mellow songs|wind down|sleepy calm slow music|cozy rainy afternoon|quiet and peaceful|laid back lazy sunday|decompress and rest",
      "chill mellow acoustic ambient lofi lo-fi soft soul folk relaxing calm downtempo dreamy sleep piano"
    ],
    [
      "Night drive",
      "late night drive|driving through the city after dark|neon midnight|nighttime cruising|dreamy nocturnal|moody evening|dark atmospheric sound|2am ride",
      "night midnight dark drive atmospheric synthwave electronic dreamy alternative r&b rnb soul chill trap"
    ],
    [
      "Workout",
      "gym|go running|lift weights|get pumped|high energy|workout|go hard|training session|hype me up|sprint and cardio|exercise|power through a run",
      "workout energy power hype rap trap metal rock phonk edm hardstyle dance punk drum-and-bass"
    ],
    [
      "Focus",
      "focused work|concentration|study music|instrumentals|reading a book|background music|coding|no distractions|getting homework done|deep focus",
      "instrumental soundtrack piano ambient classical lofi lo-fi jazz study focus minimal electronic"
    ],
    [
      "Dance",
      "dance all night|party with friends|club bangers|throw a party|rave|festival|dancefloor|upbeat dance music|house party",
      "dance disco party house techno edm pop club electronic funk reggaeton"
    ],
    [
      "Heartbreak",
      "heartbroken|sad songs|crying|miss someone|breakup|lonely|melancholy|in my feelings|gloomy|emotional ballads|tears",
      "sad heartbreak lonely miss tears emo melancholy ballad indie acoustic soul blues"
    ],
    [
      "Romance",
      "love songs|romantic|date night|falling in love|love story|crush|slow dance|wedding",
      "love romantic heart kiss soul r&b rnb ballad acoustic"
    ],
    [
      "Sunshine",
      "happy upbeat|sunny beach day|good vibes|summer vacation|feel good|bright morning|cheer me up|positive energy|sunshine|poolside",
      "happy sunshine summer pop upbeat funk tropical reggae latin afrobeats dance"
    ],
    [
      "Road trip",
      "road trip|sing along|driving on the highway|windows down|long car ride|open road|travel mix",
      "road drive highway rock country pop indie folk americana"
    ],
    [
      "Heavy",
      "angry|heavy guitars|headbanging|rage|aggressive loud|mosh pit|distorted guitars",
      "metal rock hardcore punk grunge metalcore heavy"
    ],
    [
      "Throwbacks",
      "throwback|old school|nostalgic|retro|childhood memories|oldies|classics",
      "classic oldies retro disco throwback 70s 80s 90s 2000s"
    ]
  ];
  var words = (s) => fold(s).split(" ").filter(
    (w) => w.length > 1 && !/^(my|me|with|for|the|and|some|playlist|mix|music|tracks?|songs?|from|make|give|add|play|like[ds]?|recent|something|that|more|want|when|can|you|please|new|to|of|in|at|on|it|by|only|clean|\d{1,2})$/.test(
      w
    )
  );
  function features(text) {
    const v = /* @__PURE__ */ new Map();
    for (const word of words(text)) {
      v.set(word, 2);
      const padded = "^" + word + "$";
      for (let i = 0; i < padded.length - 2; i++)
        v.set("#" + padded.slice(i, i + 3), 0.65);
    }
    const norm = Math.hypot(...v.values()) || 1;
    for (const [k, n] of v) v.set(k, n / norm);
    return v;
  }
  var examples = intents.flatMap(
    ([label, phrases, tags]) => phrases.split("|").map((p) => ({ label, tags, vector: features(p) }))
  );
  function interpret(prompt) {
    const cleanPattern = /\b(clean|no explicit|without explicit)\b/i;
    const description = prompt.replace(cleanPattern, "");
    const query = features(description);
    const ranked = examples.map(({ label, tags, vector }) => {
      let score = 0;
      for (const [k, n] of vector) score += n * (query.get(k) || 0);
      return { label, tags, score };
    }).sort((a, b) => b.score - a.score);
    const votes = /* @__PURE__ */ new Map();
    for (const item of ranked.slice(0, 5)) {
      if (item.score < 0.26) continue;
      const prior = votes.get(item.label)?.score || 0;
      votes.set(item.label, { ...item, score: prior + item.score ** 2 });
    }
    const best = [...votes.values()].sort((a, b) => b.score - a.score)[0];
    const limit = prompt.match(
      /\b(\d{1,2})\b(?:\s+[a-z-]+){0,4}\s+(?:songs?|tracks?)\b/i
    );
    return {
      label: best?.label,
      terms: words(description),
      expanded: best?.tags.split(" ").map(fold) || [],
      clean: cleanPattern.test(prompt),
      limit: limit ? Math.max(1, Number(limit[1])) : 30
    };
  }
  function categories(track2, index) {
    return index.get(track2.uri) || [];
  }
  function seedCategories(seed, pool, index, related) {
    const exact = categories(seed, index);
    if (exact.length) return exact;
    const artists = new Set(seed.artists.map(fold)), weights = /* @__PURE__ */ new Map();
    for (const t of pool) {
      const weight = t.artists.some((a) => artists.has(fold(a))) ? 4 : t.artists.some((a) => related.has(fold(a))) ? 1 : 0;
      if (weight)
        for (const tag of categories(t, index))
          weights.set(tag, (weights.get(tag) || 0) + weight);
    }
    return [...weights].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([tag]) => tag);
  }
  function recommend({
    pool,
    existing,
    seed,
    related,
    index,
    prompt,
    category,
    source,
    rank
  }) {
    const intent = interpret(prompt);
    const known = new Set(existing.map((t) => t.uri));
    const anchors = seed ? [seed] : existing;
    const artists = new Set(anchors.flatMap((t) => t.artists.map(fold)));
    const counts = /* @__PURE__ */ new Map();
    for (const t of anchors)
      for (const c of categories(t, index))
        counts.set(c, (counts.get(c) || 0) + 1);
    const affinity = seed ? seedCategories(seed, pool, index, related) : [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]);
    const results = [];
    for (const t of pool) {
      if (known.has(t.uri) || intent.clean && t.explicit) continue;
      if (source !== "Both" && !t.sources.includes(source)) continue;
      const tags = categories(t, index);
      if (category && !tags.includes(category)) continue;
      const same = t.artists.find((a) => artists.has(fold(a)));
      const neighbor = t.artists.find((a) => related.has(fold(a)));
      const shared = tags.find((c) => affinity.includes(c));
      const haystack = " " + fold([t.name, t.album, ...t.artists, ...tags].join(" ")) + " ";
      const hits = (terms) => terms.filter((term) => haystack.includes(" " + term + " "));
      const direct = hits(intent.terms);
      const inferred = hits(intent.expanded);
      const match = direct.length + inferred.length;
      if ((intent.terms.length || intent.label) && !match) continue;
      const signal = rank?.(t, artists);
      if (seed && !category && !match && !same && !neighbor && !shared && !signal?.together)
        continue;
      const score = (signal?.score || 0) + direct.length * 10 + inferred.length * 4 + (same ? 8 : 0) + (neighbor ? 6 : 0) + (shared ? 4 : 0) + (t.sources.length > 1 ? 2 : 0);
      const reason = direct[0] || inferred[0] || same && (seed ? "Same artist" : "Artist in playlist") || neighbor && "Related artist" || shared || t.sources.join(" + ");
      results.push({
        ...t,
        score,
        reason: signal?.source ? signal.source + " \xB7 " + signal.reason : signal?.reason || reason,
        category: category || shared || tags[0] || "Other"
      });
    }
    results.sort((a, b) => b.score - a.score);
    const pinned = seed && !known.has(seed.uri) && !(intent.clean && seed.explicit) ? [
      {
        ...seed,
        category: "Seed song",
        sources: ["Seed song"],
        reason: "Seed song"
      }
    ] : [];
    return {
      intent,
      affinity,
      tracks: [
        ...pinned,
        ...results.filter((t) => t.uri !== seed?.uri).slice(0, intent.limit - pinned.length)
      ]
    };
  }

  // src/scrobbles.js
  function* csv(text) {
    const delimiter = text.match(/^(?:"(?:[^"]|"")*"|[^,;\r\n]*)([,;])/)?.[1];
    if (!delimiter) throw Error("Expected a CSV with Artist and Track columns.");
    const field = delimiter === "," ? /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n?|\n|$)/y : /(?:"((?:[^"]|"")*)"|([^";\r\n]*))(;|\r\n?|\n|$)/y;
    let row = [], columns;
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
        const artist = names.findIndex(
          (n) => ["artist", "artist name"].includes(n)
        );
        const track2 = names.findIndex(
          (n) => ["track", "track name", "title", "song"].includes(n)
        );
        const date = names.findIndex(
          (n) => ["date", "timestamp", "uts", "scrobble date"].includes(n)
        );
        if (artist >= 0 && track2 >= 0) {
          columns = [artist, track2, date];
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
        row.date?.uts ?? row.date ?? row.timestamp
      ];
    }
  }
  function timestamp(value) {
    if (!value) return 0;
    const n = Number(value);
    return Number.isFinite(n) ? n < 1e11 ? n * 1e3 : n : Date.parse(value);
  }
  var increment = (counts, key) => counts.set(key, (counts.get(key) || 0) + 1);
  function parseScrobbles(text) {
    const tracks = /* @__PURE__ */ new Map(), artists = /* @__PURE__ */ new Map(), pairs = /* @__PURE__ */ new Map(), timed = [];
    let count = 0;
    for (const [a, t, date] of records(text.trim())) {
      if (typeof a !== "string" || typeof t !== "string") continue;
      const artist = fold(a), name = fold(t);
      if (!artist || !name) continue;
      count++;
      increment(tracks, artist + "\n" + name);
      increment(artists, artist);
      const time = timestamp(date);
      if (time > 0) timed.push({ artist, time });
    }
    if (!count) throw Error("No completed plays found. Check your export.");
    timed.sort((a, b) => a.time - b.time);
    for (let i = 1; i < timed.length; i++) {
      const a = timed[i - 1], b = timed[i];
      if (a.artist === b.artist || a.time === b.time || b.time - a.time > 30 * 60 * 1e3)
        continue;
      for (const [from, to] of [
        [a.artist, b.artist],
        [b.artist, a.artist]
      ]) {
        if (!pairs.has(from)) pairs.set(from, /* @__PURE__ */ new Map());
        increment(pairs.get(from), to);
      }
    }
    for (const [artist, neighbors] of pairs) {
      for (const [other, n] of neighbors) if (n < 2) neighbors.delete(other);
      if (!neighbors.size) pairs.delete(artist);
    }
    return { count, tracks, artists, pairs };
  }
  function rankScrobbles(profile) {
    if (!profile) return;
    return (track2, anchors) => {
      const name = fold(track2.name);
      let plays = 0, artistPlays = 0, together = 0;
      for (const artist of track2.artists.map(fold)) {
        plays = Math.max(plays, profile.tracks.get(artist + "\n" + name) || 0);
        artistPlays = Math.max(artistPlays, profile.artists.get(artist) || 0);
        for (const [other, n] of profile.pairs.get(artist) || [])
          if (anchors.has(other)) together = Math.max(together, n);
      }
      const favorite = plays ? Math.min(4, Math.log2(1 + plays)) : artistPlays >= 3 ? 1 : 0;
      if (!favorite && !together) return;
      return {
        source: "Last.fm",
        together,
        score: favorite + (together ? 5 : 0),
        reason: together ? "Played together" : plays ? plays.toLocaleString() + " play" + (plays === 1 ? "" : "s") : "Frequent artist"
      };
    };
  }
  async function profileStore(user, value, key = "profile") {
    const request = indexedDB.open("sonique-lastfm-" + user, 1);
    return new Promise((resolve, reject) => {
      request.onupgradeneeded = () => request.result.createObjectStore("stats");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const read = value === void 0;
        const tx = db.transaction("stats", read ? "readonly" : "readwrite");
        const store = tx.objectStore("stats");
        const op = read ? store.get(key) : value ? store.put(value, key) : store.delete(key);
        tx.oncomplete = () => resolve(op.result);
        tx.onabort = () => reject(tx.error);
        db.close();
      };
    });
  }

  // src/history.js
  var equalOrder = (a, b) => a.length === b.length && a.every((t, i) => t.uri === b[i].uri);
  function diff(before, after) {
    const positions = /* @__PURE__ */ new Map();
    before.forEach((t, i) => {
      if (!positions.has(t.uri)) positions.set(t.uri, []);
      positions.get(t.uri).push(i);
    });
    const used = /* @__PURE__ */ new Set(), common = [], added = [], ends = [], previous = [];
    for (const [i, t] of after.entries()) {
      const from = positions.get(t.uri)?.shift();
      if (from === void 0) {
        added.push(t);
        continue;
      }
      used.add(from);
      let l = 0, r = ends.length;
      while (l < r) {
        const m = l + r >> 1;
        if (common[ends[m]].from < from) l = m + 1;
        else r = m;
      }
      previous.push(ends[l - 1]);
      ends[l] = common.push({ track: t, from, to: i }) - 1;
    }
    const kept = /* @__PURE__ */ new Set();
    for (let i = ends.at(-1); i !== void 0; i = previous[i]) kept.add(i);
    return {
      added,
      removed: before.filter((_, i) => !used.has(i)),
      moved: common.filter((_, i) => !kept.has(i))
    };
  }
  async function openHistory(user) {
    if (!user) throw Error("Sign into Spotify to use Sonique.");
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("crate-v1-" + user, 1);
      req.onupgradeneeded = () => {
        const db2 = req.result;
        db2.createObjectStore("lists", { keyPath: "uri" });
        db2.createObjectStore("versions", {
          keyPath: "id",
          autoIncrement: true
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
        tx.onabort = () => reject(tx.error || Error("History could not be saved."));
        work(tx.objectStore("lists"), tx.objectStore("versions"));
      });
    }
    return {
      lists: () => read("lists", (s) => s.getAll()),
      versions: (uri) => read("versions", (s) => s.index("list").getAll(uri)),
      setTracking: (uri, tracking) => write((lists) => {
        const req = lists.get(uri);
        req.onsuccess = () => {
          if (req.result) lists.put({ ...req.result, tracking });
        };
      }),
      save: ({ uri, name }, tracks, message = "", manual = false) => write((lists, versions) => {
        const list = lists.get(uri);
        const latest = versions.index("list").openCursor(IDBKeyRange.only(uri), "prev");
        latest.onsuccess = () => {
          const last = latest.result?.value;
          const tracking = list.result?.tracking ?? true;
          lists.put({ uri, name, tracking });
          if (!manual && last && last.name === name && equalOrder(last.tracks, tracks))
            return;
          const snapshot = tracks.map(({ uri: uri2, name: name2, artists }) => ({
            uri: uri2,
            name: name2,
            artists
          }));
          versions.add({
            uri,
            name,
            time: Date.now(),
            message: message || (!last ? "Initial snapshot" : last.name !== name ? "Playlist renamed" : "Playlist changed"),
            tracks: snapshot
          });
        };
      })
    };
  }

  // src/spotify.js
  var isTrack = (uri) => /^spotify:track:[a-zA-Z0-9]+$/.test(uri);
  var isList = (uri) => /^spotify:playlist:[a-zA-Z0-9]+$/.test(uri);
  var wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  function track(row) {
    const t = row.track ?? row;
    const url = t.album?.images?.[0]?.url ?? t.albumOfTrack?.coverArt?.sources?.[0]?.url ?? "";
    const artists = t.artists?.items ?? t.artists ?? [
      ...t.firstArtist?.items || [],
      ...t.otherArtists?.items || []
    ];
    return {
      uri: t.uri,
      name: t.name || t.uri,
      artists: artists.map((a) => a.profile?.name ?? a.name).filter(Boolean),
      album: t.album?.name ?? t.albumOfTrack?.name ?? "",
      image: url.replace(/^spotify:image:/, "https://i.scdn.co/image/"),
      explicit: t.isExplicit ?? t.contentRating?.label === "EXPLICIT"
    };
  }
  function spotify(S) {
    const P = S.Platform, api = P.PlaylistAPI, lib = P.LibraryAPI;
    async function playlists() {
      const root = await P.RootlistAPI.getContents();
      const flatten = (rows) => rows.flatMap(
        (t) => t.type === "folder" ? flatten(t.items || []) : isList(t.uri) ? [t] : []
      );
      return flatten(root.items).sort(
        (a, b) => Number(!!b.isOwnedBySelf) - Number(!!a.isOwnedBySelf) || a.name.localeCompare(b.name)
      );
    }
    async function contents(uri) {
      const { items, totalLength } = await api.getContents(uri, {
        limit: 1e5,
        offset: 0
      });
      if (!Array.isArray(items) || items.length !== totalLength || items.some((t) => !t.uri))
        throw Error(
          "Spotify returned an incomplete playlist. Try again after it loads."
        );
      return items.map(track);
    }
    async function seedInfo(uri, pool) {
      let seed = pool.find((t) => t.uri === uri), related = [];
      try {
        const gql = S.GraphQL;
        const t = (await gql.Request(gql.Definitions.getTrack, { uri })).data?.trackUnion;
        if (t?.uri && t.name) {
          seed = track(t);
          const artist = t.firstArtist?.items?.[0];
          related = artist?.relatedContent?.relatedArtists?.items || [];
          if (!related.length && artist?.uri && gql.Definitions.queryArtistRelated) {
            const r = await gql.Request(gql.Definitions.queryArtistRelated, {
              uri: artist.uri,
              offset: 0,
              limit: 20
            });
            related = r.data?.artistUnion?.relatedContent?.relatedArtists?.items || [];
          }
        }
      } catch {
      }
      if (!seed && S.Player.data?.item?.uri === uri)
        seed = track(S.Player.data.item);
      if (!seed)
        throw Error("Spotify couldn't load that track. Try another song.");
      return {
        seed,
        related: new Set(
          related.map((x) => fold(x.profile?.name)).filter(Boolean)
        )
      };
    }
    async function library() {
      const warnings = [], rows = /* @__PURE__ */ new Map(), index = /* @__PURE__ */ new Map();
      const [likes, plays, groups] = await Promise.allSettled([
        lib.getTracks({ limit: 5e3, offset: 0 }),
        Promise.resolve().then(() => P.PlayHistoryAPI.getContents()),
        Promise.resolve().then(() => lib.getTracksFilterTags())
      ]);
      function collect(response, source) {
        if (!response.value?.items) {
          warnings.push(source + " unavailable");
          return;
        }
        for (const row of response.value.items) {
          if (!isTrack(row.uri) || row.isPlayable === false) continue;
          if (!rows.has(row.uri))
            rows.set(row.uri, { ...track(row), sources: [] });
          const entry = rows.get(row.uri);
          if (!entry.sources.includes(source)) entry.sources.push(source);
        }
      }
      collect(likes, "Liked Songs");
      collect(plays, "Recent plays");
      if (likes.value?.totalLength > likes.value.items.length)
        warnings.push("Using the first 5,000 likes");
      const tags = Array.isArray(groups.value) ? groups.value.filter((t) => t.filter && t.name) : [];
      const lists = [];
      for (let i = 0; i < tags.length; i += 3) {
        const batch = await Promise.allSettled(
          tags.slice(i, i + 3).map((t) => lib.getTracks({ filters: [t.filter], limit: 5e3 }))
        );
        lists.push(...batch);
      }
      if (!tags.length || lists.some((x) => x.status === "rejected"))
        warnings.push("Some Liked Songs categories unavailable");
      lists.forEach(({ value }, i) => {
        for (const item of value?.items || []) {
          if (!index.has(item.uri)) index.set(item.uri, []);
          index.get(item.uri).push(tags[i].name);
        }
      });
      return { pool: [...rows.values()], index, warnings };
    }
    async function create(name) {
      const result = await P.RootlistAPI.createPlaylist(name, {
        before: "start"
      });
      const uri = typeof result === "string" ? result : result?.uri;
      if (!isList(uri) || result?.success === false)
        throw Error(
          "Couldn't confirm playlist creation. Check your library before retrying."
        );
      return { uri, name, isOwnedBySelf: true, canAdd: true };
    }
    async function append(list, baseline, tracks) {
      const expected = [...baseline, ...tracks];
      for (let i = 0; i < tracks.length; i += 100) {
        const chunk = tracks.slice(i, i + 100).map((t) => t.uri);
        const result = await api.add(list.uri, chunk, { after: "end" });
        if (result?.success === false)
          throw Error("Spotify declined a batch of songs.");
      }
      for (const delay of [0, 350, 1200, 2200]) {
        if (delay) await wait(delay);
        const now = await contents(list.uri);
        if (equalOrder(expected, now)) return now;
      }
      throw Error("The saved track order or count differs from the preview.");
    }
    return {
      playlists,
      contents,
      seedInfo,
      library,
      create,
      append,
      metadata: (uri) => api.getMetadata(uri),
      copy: (data) => P.ClipboardAPI.copy(data),
      navigate: (uri) => P.History.push("/" + uri.split(":").slice(1).join("/"))
    };
  }

  // src/listening.js
  function observePlayer(player, previewing, record) {
    let current;
    return (now = Date.now()) => {
      const item = player.data?.item;
      const position = isTrack(item?.uri) && !previewing() ? player.getProgress?.() : null;
      if (!Number.isFinite(position)) {
        current = null;
        return;
      }
      const id = player.data.playbackId;
      const playing = player.isPlaying?.();
      if (!current || current.uri !== item.uri || current.id !== id) {
        if (current && current.uri !== item.uri && !current.done && current.fromStart && current.playing && playing && now - current.time < 3500 && current.heard >= 2e3 && current.position < 15e3 && current.duration > 3e4)
          record({ uri: current.uri, skip: true, time: now });
        current = {
          uri: item.uri,
          id,
          heard: 0,
          duration: player.getDuration?.(),
          fromStart: position <= 2500
        };
      } else {
        const delta = position - current.position, elapsed = now - current.time;
        if (delta < 0 || delta > elapsed + 750 || elapsed >= 3500)
          current.fromStart = false;
        if (playing && current.playing && elapsed > 0 && elapsed < 3500 && delta > 0 && delta <= elapsed + 750)
          current.heard += Math.min(delta, elapsed);
        const threshold = current.duration > 0 ? Math.min(current.duration / 2, 3e4) : 3e4;
        if (!current.done && current.heard >= threshold) {
          current.done = true;
          record({
            uri: item.uri,
            time: now,
            artist: fold(item.artists?.[0]?.name ?? item.metadata?.artist_name)
          });
        }
      }
      Object.assign(current, { position, playing, time: now });
    };
  }
  function listeningRank(events) {
    const songs = /* @__PURE__ */ new Map(), pairs = /* @__PURE__ */ new Map();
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
      if (event.artist && previous?.artist && previous.artist !== event.artist && event.time - previous.time <= 30 * 6e4) {
        for (const [a, b] of [
          [event.artist, previous.artist],
          [previous.artist, event.artist]
        ]) {
          if (!pairs.has(a)) pairs.set(a, /* @__PURE__ */ new Map());
          const others = pairs.get(a);
          others.set(b, (others.get(b) || 0) + 1);
        }
      }
      previous = event;
    }
    return (track2, anchors) => {
      const { plays = 0, skips = 0, last = 0 } = songs.get(track2.uri) || {};
      const together = track2.artists.some((name) => {
        const others = pairs.get(fold(name));
        if (others) {
          for (const [artist, n] of others)
            if (n >= 2 && anchors.has(artist)) return true;
        }
        return false;
      });
      const recent = track2.sources.includes("Recent plays") || last && Date.now() - last < 7 * 864e5;
      const penalty = skips >= 2 ? Math.min(6, 2 * skips) : 0;
      const score = Math.min(4, Math.log2(1 + plays)) + (recent ? 1 : 0) + (together ? 5 : 0) - penalty;
      if (!score && !together) return;
      return {
        score,
        together,
        reason: score < 0 ? "Often skipped" : together ? "Played together" : plays > 1 ? plays + " local plays" : recent ? "Recently played" : "Played locally"
      };
    };
  }
  async function localListening(S, previewing) {
    const user = S.Platform.username;
    const store = (value) => profileStore(user, value, "listening");
    let events = await store().catch(() => null);
    let needsDeletion = false, timer, rank, queue = Promise.resolve();
    function stop() {
      clearInterval(timer);
      events = rank = null;
    }
    function start2(history) {
      events = history;
      rank = listeningRank(events);
      const sample = observePlayer(S.Player, previewing, (event) => {
        events.push(event);
        if (events.length > 1e3) events.shift();
        rank = listeningRank(events);
        const snapshot = events.slice();
        queue = queue.then(() => store(snapshot)).catch(() => {
          stop();
          needsDeletion = true;
          S.showNotification(
            "Sonique stopped learning because local storage failed.",
            true
          );
        });
      });
      timer = setInterval(() => {
        if (user !== S.Platform.username) return stop();
        sample();
      }, 1e3);
    }
    if (events) start2(events);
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
          start2([]);
        }
      }
    };
  }

  // src/markup.js
  var logo = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="6" cy="5" r="2.6"/><circle cx="6" cy="19" r="2.6"/><circle cx="18" cy="5" r="2.6"/><path d="M6 8v8M18 8c0 6-12 3-12 8"/></svg>';
  var closeIcon = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m2 2 12 12M14 2 2 14"/></svg>';
  var esc = (s) => String(s ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  var option = (value, label, current) => '<option value="' + esc(value) + '" ' + (value === current ? "selected" : "") + ">" + esc(label) + "</option>";
  var stamp = (t) => new Date(t).toLocaleString(void 0, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
  var art = (t) => /^https:\/\/(?:i|image-cdn)\.scdn\.co\//.test(t.image) ? '<img alt="" class="art" loading="lazy" src="' + esc(t.image) + '">' : '<span class="art">\u266A</span>';
  var title = (t) => '<span class="grow"><b class="cut">' + esc(t.name) + '</b><small class="cut">' + esc(t.artists.join(", ")) + "</small></span>";

  // src/lastfm.js
  var maxSize = 32 * 1024 * 1024;
  async function lastfmSettings(root, S, previewing) {
    const user = S.Platform.username;
    const local = await localListening(S, previewing);
    let profile;
    try {
      const saved = await profileStore(user);
      if (saved?.apiKey) await profileStore(user, null);
      else profile = saved;
    } catch {
    }
    let imported = rankScrobbles(profile);
    const settings = {
      rank(track2, anchors) {
        const history = local.rank?.(track2, anchors);
        const fm = imported?.(track2, anchors);
        if (!history) return fm;
        if (!fm) return history;
        const score = Math.min(9, fm.score + history.score);
        return {
          score,
          together: history.together || fm.together,
          reason: history.score < 0 || history.score > fm.score ? history.reason : "Last.fm \xB7 " + fm.reason
        };
      },
      get label() {
        return local.enabled || profile ? "Personalize \u2713" : "Personalize";
      },
      open(refresh) {
        const dialog = document.createElement("dialog");
        dialog.className = "lastfm";
        dialog.setAttribute("aria-labelledby", "lastfm-heading");
        dialog.innerHTML = `<header class="row"><h2 id="lastfm-heading">Personalize suggestions</h2>
        <button class="ghost" aria-label="Close personalization">${closeIcon}</button></header>
        <section>
        <div class="tabs"><button data-mode="local">Listening</button><button data-mode="file">Last.fm import</button></div>
        <section data-live>
        <strong>${local.enabled ? "Learning on this device \xB7 " + local.count + (local.count === 1 ? " event" : " events") : "Learn from Spotify playback"}</strong>
        <p>Boost recent favorites and artists you play together. Repeated early skips lower a song\u2019s rank. Sonique previews don\u2019t count.</p>
        <small>Off by default. While enabled, Sonique saves up to 1,000 plays and skips for this account on this device, including track IDs, artist names and times.</small>
        </section>
        <section data-file hidden>
        ${profile ? `<strong>${profile.count.toLocaleString()} scrobbles imported</strong>` : ""}
        <p>Boost songs you replay and artists you listen to together. Only play counts and artist pair counts stay on this device, under your Spotify account.</p>
        <label for="scrobbles">Choose a CSV or JSON file</label>
        <input type="file" id="scrobbles" accept=".csv,.json">
        <small>Up to 32 MB. Use Artist and Track columns, with an optional Date, or Last.fm recenttracks JSON.</small>
        <label for="paste">Or paste your scrobbles</label>
        <textarea id="paste" rows="3" spellcheck="false" placeholder="Artist,Track,Date"></textarea>
        </section>
        <div class="error" role="alert"></div>
        </section><footer>
        <button class="primary" data-listen>${local.needsDeletion ? "Retry deleting activity" : local.enabled ? "Stop and delete activity" : "Enable local learning"}</button>
        <button class="link" data-remove ${profile ? "" : "hidden"}>Remove history</button>
        <button class="primary" data-import>${profile ? "Replace history" : "Import history"}</button>
        </footer>`;
        root.append(dialog);
        const q = (selector) => dialog.querySelector(selector);
        const file = q("input"), paste = q("textarea");
        function tab(fileMode) {
          q("[data-live]").hidden = fileMode;
          q("[data-listen]").hidden = fileMode;
          q("[data-file]").hidden = !fileMode;
          q("[data-remove]").hidden = !fileMode || !profile;
          q("[data-import]").hidden = !fileMode;
          q("[data-mode=local]").setAttribute("aria-pressed", String(!fileMode));
          q("[data-mode=file]").setAttribute("aria-pressed", String(fileMode));
          q("[role=alert]").textContent = "";
        }
        q("[data-mode=file]").onclick = () => tab(true);
        q("[data-mode=local]").onclick = () => tab(false);
        tab(false);
        q("[data-listen]").onclick = async () => {
          dialog.inert = true;
          try {
            await local.toggle();
          } catch {
            dialog.inert = false;
            if (local.needsDeletion) {
              q("[data-live] strong").textContent = "Learning stopped for this session";
              q("[data-listen]").textContent = "Retry deleting activity";
            }
            q("[role=alert]").textContent = local.needsDeletion ? "Couldn\u2019t clear stored activity. Retry before restarting Spotify." : "Couldn\u2019t enable learning. Check Spotify\u2019s local storage.";
            return;
          }
          dialog.close();
          refresh();
        };
        file.onchange = () => {
          if (file.files.length) paste.value = "";
        };
        paste.oninput = () => {
          if (paste.value) file.value = "";
        };
        q(".ghost").onclick = () => dialog.close();
        dialog.onclose = () => dialog.remove();
        dialog.oncancel = (event) => {
          if (dialog.inert) event.preventDefault();
        };
        async function update(remove) {
          dialog.inert = true;
          const error = q("[role=alert]");
          error.textContent = "";
          let next = null;
          if (!remove) {
            try {
              const source = file.files[0];
              if ((source?.size ?? paste.value.length) > maxSize)
                throw Error("Please use an export under 32 MB.");
              const text = source ? await source.text() : paste.value;
              if (!text.trim())
                throw Error("Choose a file or paste your listening history.");
              next = parseScrobbles(text);
            } catch (e) {
              dialog.inert = false;
              error.textContent = e instanceof SyntaxError ? "Couldn\u2019t read the JSON. Check your export." : e.message;
              return;
            }
          }
          try {
            await profileStore(user, next);
          } catch {
            dialog.inert = false;
            error.textContent = "Couldn\u2019t update Last.fm data. Check Spotify\u2019s local storage.";
            return;
          }
          profile = next;
          imported = rankScrobbles(profile);
          dialog.close();
          refresh();
        }
        q("[data-import]").onclick = () => update(false);
        q("[data-remove]").onclick = () => update(true);
        dialog.showModal();
      }
    };
    return settings;
  }

  // src/ui.css
  var ui_default = '/* Inherit the client font and live theme tokens across the shadow boundary. */\n:host {\n  font-family: inherit;\n}\n* {\n  box-sizing: border-box;\n}\ndialog {\n  --surface: var(--spice-main, var(--background-base, #121212));\n  --text: var(--spice-text, var(--text-base, #fff));\n  --sub: var(--spice-subtext, var(--text-subdued, #b3b3b3));\n  --accent: var(--spice-button, var(--essential-bright-accent, #1ed760));\n  --shadow: var(--spice-shadow, #000);\n  --panel: var(\n    --spice-main-elevated,\n    var(--background-elevated-base, var(--spice-card, var(--surface)))\n  );\n  --hover: var(\n    --spice-highlight-elevated,\n    var(--background-elevated-highlight, var(--panel))\n  );\n  --line: color-mix(in srgb, var(--text) 12%, transparent);\n  --chip: color-mix(in srgb, var(--text) 9%, transparent);\n  --radius: var(--encore-corner-radius-base, 4px);\n  --round: var(--encore-border-radius-rounded, 9999px);\n  width: min(940px, 96vw);\n  height: min(720px, 94vh);\n  max-width: none;\n  max-height: none;\n  padding: 0;\n  border: 0;\n  border-radius: var(--encore-corner-radius-larger-2, 8px);\n  background: var(--surface);\n  color: var(--text);\n  box-shadow: 0 16px 48px color-mix(in srgb, var(--shadow) 45%, transparent);\n  overflow: hidden;\n  font-family: inherit;\n  font-size: 0.875rem;\n  line-height: 1.4;\n  text-align: start;\n  -webkit-app-region: no-drag;\n}\ndialog[open] {\n  display: flex;\n  flex-direction: column;\n}\ndialog::backdrop {\n  background: rgba(var(--spice-rgb-shadow, 0, 0, 0), 0.7);\n}\nheader,\nfooter,\n.row,\nnav,\n.title,\n.tabs,\n.fill {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\nheader,\nfooter {\n  flex-shrink: 0;\n  padding: 16px 24px;\n}\nheader {\n  border-bottom: 1px solid var(--line);\n}\nfooter {\n  border-top: 1px solid var(--line);\n  justify-content: space-between;\n}\nfooter .grow {\n  overflow-wrap: anywhere;\n  max-height: 70px;\n  overflow: auto;\n}\nh1,\nh2,\np {\n  margin: 0;\n}\nh1,\nh2 {\n  font-size: 1.375rem;\n  line-height: 1.25;\n  letter-spacing: -0.03em;\n}\n.logo {\n  display: flex;\n  color: var(--accent);\n}\nnav {\n  margin-inline: 20px auto;\n}\nbutton,\ninput,\nselect {\n  font: inherit;\n  color: inherit;\n  border: none;\n  margin: 0;\n}\nbutton,\nselect,\ninput[type="checkbox"] {\n  cursor: pointer;\n}\nbutton {\n  font-weight: 700;\n  background: transparent;\n  padding: 8px 16px;\n  border-radius: var(--round);\n  box-shadow: inset 0 0 0 1px var(--sub);\n}\nbutton:enabled:hover {\n  box-shadow: inset 0 0 0 1px var(--text);\n}\nbutton:disabled,\ninput:disabled {\n  opacity: 0.5;\n  cursor: default;\n}\n:focus-visible {\n  outline: 2px solid var(--text);\n  outline-offset: 2px;\n}\nbutton.primary {\n  --fill: var(--accent);\n  padding: 12px 24px;\n  background: var(--fill);\n  color: #000;\n  color: contrast-color(var(--fill));\n  box-shadow: none;\n}\nbutton.primary:enabled:hover {\n  --fill: var(--spice-button-active, var(--accent));\n  transform: scale(1.03);\n  box-shadow: none;\n}\nnav button,\n.tabs button,\n.badge {\n  font-weight: 400;\n  background: var(--chip);\n  box-shadow: none;\n  padding: 6px 12px;\n  overflow-wrap: anywhere;\n}\n:is(nav, .tabs, .fill) button:enabled:hover,\n.ghost:enabled:hover {\n  background: color-mix(in srgb, var(--text) 16%, transparent);\n  box-shadow: none;\n  color: var(--text);\n}\n:is(nav, .tabs, .fill) button[aria-pressed="true"],\n:is(nav, .tabs, .fill) button[aria-pressed="true"]:hover {\n  background: var(--text);\n  color: var(--surface);\n}\n.tabs,\n.fill {\n  flex-wrap: wrap;\n}\n.tabs button,\n.badge {\n  padding: 6px 11px;\n  font-size: 0.8125rem;\n}\n.ghost,\n.link,\n.commit,\n.track {\n  box-shadow: none;\n}\n.ghost {\n  display: grid;\n  place-items: center;\n  flex: 0 0 32px;\n  height: 32px;\n  padding: 0;\n  color: var(--sub);\n}\n.link,\n.link:enabled:hover {\n  color: var(--sub);\n  font-size: 0.8125rem;\n  padding: 4px;\n  box-shadow: none;\n  white-space: nowrap;\n}\n.link:enabled:hover {\n  color: var(--text);\n  text-decoration: underline;\n}\nmain {\n  flex: 1;\n  min-height: 0;\n  display: grid;\n  grid-template-columns: 320px minmax(0, 1fr);\n}\naside,\narticle,\nsection {\n  display: flex;\n  flex-direction: column;\n  min-width: 0;\n  gap: 8px;\n}\naside,\narticle,\n.tracks {\n  overflow: auto;\n  min-height: 0;\n  scrollbar-width: thin;\n  scrollbar-color: color-mix(in srgb, var(--sub) 45%, transparent) transparent;\n}\naside,\narticle {\n  padding: 20px 24px;\n}\naside {\n  gap: 12px;\n  padding-block: 16px;\n  background: var(--spice-sidebar, var(--surface));\n  border-inline-end: 1px solid var(--line);\n}\narticle {\n  padding-bottom: 12px;\n}\naside section {\n  gap: 6px;\n}\n.fill:empty,\n#intent:empty {\n  display: none;\n}\nsection > label {\n  font-weight: 700;\n}\ninput:not([type="checkbox"]),\nselect {\n  width: 100%;\n  min-width: 0;\n  padding: 9px 12px;\n  background: var(--panel);\n  border: 1px solid var(--line);\n  border-radius: var(--radius);\n  text-overflow: ellipsis;\n}\nselect:hover,\ninput:not([type="checkbox"]):enabled:hover {\n  border-color: var(--sub);\n}\noption {\n  background: var(--panel);\n  color: var(--text);\n}\ninput::placeholder {\n  color: var(--sub);\n}\ninput[type="checkbox"] {\n  appearance: none;\n  flex-shrink: 0;\n  display: grid;\n  place-items: center;\n  width: 18px;\n  height: 18px;\n  border-radius: var(--round);\n  border: 1.5px solid var(--sub);\n}\ninput[type="checkbox"]:checked {\n  background: var(--accent);\n  border-color: var(--accent);\n  color: #000;\n  color: contrast-color(var(--accent));\n}\n.track input:checked::after {\n  content: "";\n  width: 8px;\n  height: 4px;\n  border: solid currentColor;\n  border-width: 0 0 2px 2px;\n  transform: translateY(-1px) rotate(-45deg);\n}\n#track:not(:checked) {\n  background: var(--sub);\n}\n#track {\n  width: 32px;\n  justify-items: start;\n  padding: 0 2px;\n  border: none;\n}\n#track::after {\n  content: "";\n  background: var(--surface);\n  width: 14px;\n  height: 14px;\n  border-radius: 50%;\n}\n#track:checked {\n  justify-items: end;\n}\n#track:checked::after {\n  background: currentColor;\n}\nsmall,\n.sub,\n.empty,\n.eyebrow,\n.reason {\n  font-size: 0.8125rem;\n  color: var(--sub);\n}\nsmall {\n  display: block;\n}\n.grow {\n  min-width: 0;\n  flex: 1;\n}\n.cut {\n  white-space: nowrap;\n  text-overflow: ellipsis;\n  overflow: hidden;\n  display: block;\n}\n.row,\n.title {\n  justify-content: space-between;\n}\n.art {\n  display: grid;\n  place-items: center;\n  height: 40px;\n  width: 40px;\n  flex-shrink: 0;\n  background: var(--panel);\n  border-radius: var(--radius);\n  color: var(--sub);\n  object-fit: cover;\n}\n.track,\n.seed {\n  gap: 12px;\n}\n.track,\n.commit {\n  display: flex;\n  width: 100%;\n  text-align: start;\n  padding: 8px;\n  font-weight: 400;\n  border-radius: var(--radius);\n  cursor: pointer;\n}\n.track:hover,\n.track:enabled:hover,\n.commit:enabled:hover {\n  background: var(--hover);\n  box-shadow: none;\n}\n.track label {\n  cursor: pointer;\n  gap: 12px;\n}\n.track b,\n.seed b {\n  font-size: 0.9375rem;\n  font-weight: 400;\n}\n.reason {\n  max-width: 34%;\n  text-align: end;\n}\n.tracks {\n  flex: 1;\n  padding-inline: 4px;\n  margin-inline: -12px;\n}\n.group {\n  position: sticky;\n  top: 0;\n  padding: 6px 4px 6px 8px;\n  background: var(--surface);\n  border-bottom: 1px solid var(--line);\n  z-index: 1;\n  font-weight: 700;\n}\n.group span {\n  color: var(--sub);\n  font-weight: 400;\n  margin-inline-start: 6px;\n}\n.title select {\n  width: auto;\n  max-width: 48%;\n  font-size: 0.8125rem;\n  padding: 6px;\n  background: transparent;\n  border-color: transparent;\n  color: var(--sub);\n}\n.title select:hover {\n  color: var(--text);\n  background: var(--panel);\n}\n.empty {\n  margin: auto;\n  text-align: center;\n  max-width: 310px;\n  line-height: 1.7;\n  padding: 30px 0;\n  font-size: 0.875rem;\n}\n.commit {\n  position: relative;\n  flex-direction: column;\n  padding: 10px 10px 10px 28px;\n}\n.commit > * {\n  max-width: 100%;\n}\n.commit::before,\n.commit::after {\n  content: "";\n  position: absolute;\n}\n.commit::before {\n  top: 16px;\n  left: 9px;\n  width: 8px;\n  height: 8px;\n  border-radius: 50%;\n  background: var(--sub);\n}\n.commit:not(:last-child)::after {\n  top: 26px;\n  left: 12px;\n  height: calc(100% - 12px);\n  width: 2px;\n  background: var(--line);\n}\n.commit[aria-pressed="true"] {\n  background: var(--chip);\n  font-weight: 700;\n}\n.commit[aria-pressed="true"]::before {\n  background: var(--accent);\n}\n.commit small {\n  font-weight: 400;\n}\n.add {\n  color: color-mix(in srgb, var(--accent) 65%, var(--text));\n}\n.remove,\n.error {\n  color: color-mix(\n    in srgb,\n    var(--spice-notification-error, var(--text-negative, red)) 56%,\n    var(--text)\n  );\n}\n.move {\n  color: color-mix(\n    in srgb,\n    var(--spice-notification, var(--text-announcement, var(--sub))) 50%,\n    var(--text)\n  );\n}\ndialog:has(.confirm) {\n  width: min(524px, 96vw);\n  height: fit-content;\n  max-height: 94vh;\n}\nmain:has(.confirm) {\n  flex: auto;\n  display: block;\n  overflow: auto;\n}\nfooter:has(.status:empty):has(#actions:empty) {\n  display: none;\n}\n.confirm {\n  margin: auto;\n  max-width: 450px;\n  gap: 16px;\n  padding: 24px;\n  text-align: center;\n  overflow: auto;\n}\n.confirm p {\n  color: var(--sub);\n  overflow-wrap: anywhere;\n}\n.confirm .row {\n  justify-content: center;\n  flex-wrap: wrap;\n}\n@media (max-width: 740px) {\n  main {\n    display: block;\n    overflow: auto;\n  }\n  aside,\n  article {\n    overflow: visible;\n    padding: 16px;\n  }\n  aside {\n    gap: 12px;\n    border: none;\n  }\n  article {\n    min-height: 200px;\n  }\n  header,\n  footer {\n    padding: 12px 16px;\n  }\n  nav {\n    margin-inline-start: auto;\n  }\n  .tracks {\n    overflow: visible;\n  }\n  footer {\n    font-size: 0.8125rem;\n    flex-wrap: wrap;\n  }\n  #actions .row {\n    flex-wrap: wrap;\n  }\n}\n@media (max-width: 450px) {\n  .logo,\n  .reason {\n    display: none;\n  }\n  h1,\n  h2 {\n    font-size: 1.125rem;\n  }\n  nav button {\n    padding-inline: 9px;\n  }\n  footer .grow {\n    flex-basis: 100%;\n  }\n}\n@media (forced-colors: active) {\n  input[type="checkbox"],\n  #track {\n    appearance: auto;\n    background: none;\n    width: 18px;\n  }\n  input[type="checkbox"]::after,\n  #track::after {\n    display: none;\n  }\n}\n\n.lastfm {\n  width: min(460px, 96vw);\n  height: fit-content;\n  max-height: 94vh;\n  overflow: auto;\n}\n.lastfm [hidden],\n.lastfm [role="alert"]:empty {\n  display: none;\n}\n.lastfm > section {\n  padding: 20px 24px;\n}\n.lastfm label {\n  margin-top: 8px;\n}\n.lastfm input::file-selector-button {\n  background: var(--chip);\n  border: none;\n  border-radius: var(--round);\n  color: var(--text);\n  font: inherit;\n  font-weight: 700;\n  padding: 6px 12px;\n  margin-inline-end: 12px;\n  cursor: pointer;\n}\n.lastfm input::file-selector-button:hover {\n  background: var(--hover);\n}\n.lastfm textarea {\n  resize: vertical;\n  font: inherit;\n  color: inherit;\n  background: var(--panel);\n  border: 1px solid var(--line);\n  border-radius: var(--radius);\n  padding: 9px 12px;\n}\n.lastfm .primary {\n  margin-inline-start: auto;\n}\n';

  // src/preview.css
  var preview_default = 'button.preview,\nbutton.preview:enabled:hover {\n  position: relative;\n  padding: 0;\n  flex: 0 0 40px;\n  width: 40px;\n  height: 40px;\n  box-shadow: none;\n  background: transparent;\n  border-radius: var(--radius);\n  overflow: hidden;\n}\nbutton.preview svg {\n  position: absolute;\n  inset: auto 2px 2px auto;\n  width: 19px;\n  height: 19px;\n  border-radius: 50%;\n  padding: 2px;\n  background: rgb(0 0 0 / 80%);\n  fill: white;\n}\n.preview:is(:hover, :focus-visible, [data-playing="true"]) svg {\n  inset: 0;\n  width: 100%;\n  height: 100%;\n  padding: 8px;\n  background: rgb(0 0 0 / 60%);\n  border-radius: inherit;\n}\n.preview[data-playing="true"] .play,\n.preview:not([data-playing="true"]) .pause {\n  display: none;\n}\n.preview[data-playing="true"] svg {\n  fill: var(--accent);\n}\n.preview:disabled {\n  cursor: wait;\n}\n';

  // src/preview.js
  function createPreviews(S) {
    const player = S.Player;
    let pending, active, timer;
    const playing = () => player.data?.item && player.isPlaying?.() ? player.data.item.uri : "";
    function update(button2) {
      const uri = button2.dataset.preview;
      const on = playing() === uri;
      const label = pending === uri ? "Starting preview" : on ? "Pause" : "Preview for 30 seconds in Spotify";
      button2.dataset.playing = String(on);
      button2.disabled = !!pending;
      button2.title = label;
      button2.setAttribute("aria-label", label + " \xB7 " + button2.dataset.name);
    }
    function sync() {
      if (active && (playing() !== active.uri || active.id && player.data?.playbackId !== active.id)) {
        clearTimeout(timer);
        active = null;
      }
      for (const id of ["sonique-extension", "sonique-playlist"]) {
        document.getElementById(id)?.shadowRoot?.querySelectorAll("[data-preview]").forEach(update);
      }
    }
    function failed() {
      S.showNotification("Sonique couldn\u2019t play this preview in Spotify.", true);
    }
    async function toggle(uri) {
      if (pending || !isTrack(uri)) return;
      try {
        if (playing() === uri) {
          await player.pause();
          return;
        }
        pending = uri;
        sync();
        await player.playUri(uri);
        for (let i = 0; i < 50 && playing() !== uri; ++i)
          await new Promise((resolve) => setTimeout(resolve, 100));
        if (playing() !== uri) return failed();
        clearTimeout(timer);
        active = { uri, id: player.data?.playbackId };
        timer = setTimeout(async () => {
          sync();
          if (!active) return;
          active = null;
          try {
            await player.pause();
          } catch {
            failed();
          }
          sync();
        }, 3e4);
      } catch {
        failed();
      } finally {
        pending = null;
        sync();
      }
    }
    for (const event of ["songchange", "onplaypause"])
      player.addEventListener?.(event, sync);
    function attach(root) {
      const style = document.createElement("style");
      style.textContent = preview_default;
      root.append(style);
      root.addEventListener(
        "click",
        (event) => {
          const button2 = event.target.closest("[data-preview]");
          if (!button2) return;
          event.stopPropagation();
          toggle(button2.dataset.preview);
        },
        true
      );
    }
    function button(track2) {
      if (!player.playUri || !player.isPlaying || !player.pause || !isTrack(track2.uri))
        return art(track2);
      return `<button type="button" class="preview" data-preview="${esc(track2.uri)}" data-name="${esc(track2.name)}">${art(track2)}<svg viewBox="0 0 24 24" aria-hidden="true"><path class="play" d="M7 4v16l13-8z"/><path class="pause" d="M5 4h5v16H5zm9 0h5v16h-5z"/></svg></button>`;
    }
    return { attach, button, sync, previewing: () => !!(pending || active) };
  }

  // src/playlist.css
  var playlist_default = ':host {\n  --ink: var(--spice-text, var(--text-base, #fff));\n  --muted: var(--spice-subtext, var(--text-subdued, #b3b3b3));\n  --accent: var(--spice-button, var(--essential-bright-accent, #1ed760));\n  --chip: color-mix(in srgb, var(--ink) 9%, transparent);\n  --radius: var(--encore-corner-radius-base, 4px);\n  display: block;\n  color: var(--ink);\n  font: inherit;\n  font-size: 0.875rem;\n  line-height: 1.4;\n  margin: 0 0 12px;\n  container-type: inline-size;\n}\n* {\n  box-sizing: border-box;\n}\n[hidden],\n:empty[role="status"],\n.details:empty,\n.panel:empty {\n  display: none;\n}\n.bar,\n.line,\n.song,\nlabel,\nbutton {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n.bar,\n.line {\n  flex-wrap: wrap;\n}\nbutton,\nselect,\ninput {\n  border: 0;\n  font: inherit;\n  color: var(--ink);\n  background: var(--chip);\n  cursor: pointer;\n  border-radius: var(--encore-border-radius-rounded, 9999px);\n  min-height: 32px;\n  padding: 6px 13px;\n}\nbutton svg {\n  width: 16px;\n  height: 16px;\n}\nbutton:hover,\nselect:hover,\ninput:hover,\n.song:hover {\n  background: color-mix(in srgb, var(--ink) 15%, transparent);\n}\nbutton[aria-expanded="true"]:not(.link) {\n  background: var(--ink);\n  color: var(--spice-main, #121212);\n}\nbutton:focus-visible,\nselect:focus-visible,\ninput:focus-visible {\n  outline: 2px solid var(--ink);\n  outline-offset: 1px;\n}\n.link {\n  background: transparent;\n  color: var(--muted);\n  font-weight: 700;\n  padding-inline: 6px;\n  font-size: 0.8125rem;\n}\n.link:hover,\n.link[aria-expanded="true"] {\n  text-decoration: underline;\n  background: transparent;\n  color: var(--ink);\n}\n[data-more],\n[data-refresh],\n[data-next] {\n  margin-inline-start: auto;\n}\n.panel {\n  margin-block: 12px;\n  color: var(--muted);\n}\n.line {\n  margin-block-end: 8px;\n}\nlabel {\n  max-width: 100%;\n  white-space: nowrap;\n}\nselect,\ninput {\n  min-width: 0;\n  width: min(300px, 48cqw);\n  text-overflow: ellipsis;\n  border-radius: var(--radius);\n}\ninput {\n  cursor: text;\n}\ninput::placeholder {\n  color: var(--muted);\n}\noption {\n  background: var(--spice-main, #121212);\n  color: var(--ink);\n}\n.song {\n  gap: 12px;\n  padding: 8px 16px;\n  border-radius: var(--radius);\n  color: var(--ink);\n}\n.song:hover {\n  background: var(--chip);\n}\n.grow {\n  flex: 1;\n  min-width: 0;\n}\n.art {\n  width: 40px;\n  height: 40px;\n  background: var(--chip);\n  display: grid;\n  place-items: center;\n  border-radius: var(--radius);\n  object-fit: cover;\n}\n.cut {\n  display: block;\n  text-overflow: ellipsis;\n  overflow: hidden;\n  white-space: nowrap;\n}\nb {\n  font-size: 1rem;\n  font-weight: 400;\n}\nsmall,\n.reason {\n  color: var(--muted);\n  font-size: 0.875rem;\n}\n.reason {\n  max-width: 30%;\n  margin-inline-end: 16px;\n}\n.song button:not(.link, .preview),\n[data-save] {\n  background: transparent;\n  box-shadow: inset 0 0 0 1px var(--muted);\n  font-weight: 700;\n  padding: 5px 16px;\n}\n.song button:not(.link, .preview):hover,\n[data-save]:hover {\n  box-shadow: inset 0 0 0 1px var(--ink);\n}\n.song button.confirm {\n  background: var(--accent);\n  color: black;\n  color: contrast-color(var(--accent));\n  box-shadow: none;\n}\n.details {\n  max-height: 224px;\n  overflow: auto;\n  scrollbar-width: thin;\n}\n.added {\n  color: color-mix(in srgb, var(--accent) 65%, var(--ink));\n}\n.removed {\n  color: color-mix(\n    in srgb,\n    var(--spice-notification-error, #e91429) 55%,\n    var(--ink)\n  );\n}\n.moved {\n  color: color-mix(in srgb, var(--spice-notification, #2e77d0) 50%, var(--ink));\n}\n[role="status"] {\n  overflow-wrap: anywhere;\n  margin-block: 8px;\n}\n@container (max-width:480px) {\n  .line label {\n    width: 100%;\n  }\n  .line select {\n    flex: 1;\n  }\n  .reason {\n    display: none;\n  }\n  .song {\n    padding-inline: 4px;\n    gap: 8px;\n  }\n  button {\n    padding-inline: 10px;\n  }\n  .bar {\n    gap: 4px;\n  }\n  b {\n    font-size: 0.875rem;\n  }\n  .song button:not(.link, .preview) {\n    padding-inline: 10px;\n  }\n}\n';

  // src/playlist.js
  var rowSelector = '.main-trackList-trackListRow, [data-testid="tracklist-row"]';
  var gridSelector = '.main-trackList-trackList, [data-testid="playlist-tracklist"]';
  var pageSelector = '.playlist-playlist-page, [data-testid="playlist-page"]';
  function rowUri(row) {
    const link = row.querySelector('a[href*="/track/"], a[href*="/episode/"]');
    const match = link?.getAttribute("href")?.match(/\/(track|episode)\/([a-zA-Z0-9]+)/);
    if (match) return "spotify:" + match[1] + ":" + match[2];
    if (row.dataset.uri) return row.dataset.uri;
    const key = Object.keys(row).find((k) => k.startsWith("__reactFiber$"));
    if (!key) return;
    let node = row[key];
    const props = row[key.replace("__reactFiber$", "__reactProps$")];
    if (props && node?.alternate?.memoizedProps === props) node = node.alternate;
    for (let level = 0; node && level < 12; level++, node = node.return) {
      const props2 = node.memoizedProps;
      const uri = props2?.uri ?? props2?.track?.uri ?? props2?.item?.uri;
      if (/^spotify:(track|episode):/.test(uri)) return uri;
    }
  }
  function markers(tracks, changes) {
    const labels = /* @__PURE__ */ new Map();
    const added = new Set(changes.added);
    const moved = new Map(changes.moved.map((m) => [m.track, m.from + 1]));
    for (const t of tracks) {
      const label = added.has(t) ? "+ Added" : moved.has(t) ? "\u2195 From " + moved.get(t) : "";
      labels.set(
        t.uri,
        labels.has(t.uri) && labels.get(t.uri) !== label ? "" : label
      );
    }
    return labels;
  }
  function paint(grid, labels) {
    if (!grid) return;
    for (const row of grid.querySelectorAll(rowSelector)) {
      const label = labels?.get(rowUri(row));
      const cell = row.querySelector(".main-trackList-rowSectionStart");
      if (cell && label && cell.dataset.soniqueLabel !== label)
        cell.dataset.soniqueLabel = label;
      else if (!label && cell?.hasAttribute("data-sonique-label"))
        cell.removeAttribute("data-sonique-label");
      if (label) {
        if (row.dataset.soniqueChange !== label)
          row.dataset.soniqueChange = label;
      } else if (row.hasAttribute("data-sonique-change")) {
        row.removeAttribute("data-sonique-change");
      }
    }
  }
  function playlistView({ api, history, open, run, current, previews, lastfm }, uri, host) {
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${playlist_default}</style>
    <div class="bar">
      <button data-mode="changes" aria-expanded="false">${logo}Changes</button>
      <button data-mode="suggestions" aria-expanded="false"><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="m6 2 1.65 4.35L12 8l-4.35 1.65L6 14l-1.65-4.35L0 8l4.35-1.65zM13 0l.8 2.2L16 3l-2.2.8L13 6l-.8-2.2L10 3l2.2-.8z"/></svg>Suggestions</button>
      <button class="link" data-more hidden></button>
    </div>
    <div class="panel"></div>`;
    previews.attach(root);
    const q = (selector) => root.querySelector(selector);
    const panel = q(".panel");
    const more = q("[data-more]");
    let mode, request = 0, list, tracks, versions, labels, grid, library, suggestions, offset = 0, saving = false;
    const live = () => {
      const page = host.closest(pageSelector);
      return host.isConnected && page && current() === uri && (!page.dataset.testUri || page.dataset.testUri === uri);
    };
    const mark = (next) => {
      labels = next;
      paint(grid, labels);
    };
    const message = (text) => {
      panel.innerHTML = '<div role="status"></div>';
      q("[role=status]").textContent = text;
    };
    function changes(index) {
      const base = versions[index];
      if (!base) {
        panel.innerHTML = '<div class="line">Save a first version to compare future edits.<button data-save>Save version</button></div>';
        return;
      }
      const delta = diff(base.tracks, tracks);
      mark(markers(tracks, delta));
      const groups = [
        ["added", "+", delta.added],
        ["removed", "\u2212", delta.removed],
        ["moved", "\u2195", delta.moved.map((x) => x.track)]
      ];
      const counts = groups.filter(([, , items]) => items.length).map(
        ([type, symbol, items]) => `<button class="link ${type}" data-group="${type}" aria-expanded="false">${symbol}${items.length} ${type}</button>`
      ).join("");
      panel.innerHTML = `<div class="line"><label>Compare with
      <select aria-label="Compare playlist with">${versions.map(
        (v, i) => option(
          String(i),
          `v${i + 1} \xB7 ${v.message} \xB7 ${stamp(v.time)}`,
          String(index)
        )
      ).reverse().join("")}</select></label>
      ${counts || "No changes"}
      <button class="link" data-refresh>Refresh</button></div><div class="details"></div>`;
      for (const [type, symbol, items] of groups) {
        const button = q(`[data-group="${type}"]`);
        if (!button) continue;
        button.onclick = () => {
          const show2 = button.getAttribute("aria-expanded") !== "true";
          for (const b of root.querySelectorAll("[data-group]"))
            b.setAttribute("aria-expanded", String(b === button && show2));
          q(".details").innerHTML = show2 ? items.map(
            (t, i) => `<div class="song"><span class="${type}">${type === "moved" ? delta.moved[i].from + 1 + " \u2192 " + (delta.moved[i].to + 1) : symbol}</span>${title(t)}</div>`
          ).join("") : "";
        };
      }
    }
    function results() {
      const { tracks: matches } = recommend({
        ...library,
        existing: tracks,
        source: "Both",
        rank: lastfm.rank,
        prompt: q("input").value,
        related: /* @__PURE__ */ new Set()
      });
      if (offset >= matches.length) offset = 0;
      suggestions = matches.slice(offset, offset + 4);
      q("[data-next]").hidden = matches.length <= 4;
      renderSuggestions();
    }
    function renderSuggestions(confirmIndex) {
      q(".songs").innerHTML = suggestions.map(
        (t, i) => `<div class="song">${previews.button(t)}${title(t)}${confirmIndex === i ? `<button class="confirm" data-confirm="${i}">Confirm add</button><button class="link" data-cancel>Cancel</button>` : `<span class="reason cut">${esc(t.reason)}</span><button data-add="${i}" aria-label="Add ${esc(t.name)}">Add</button>`}</div>`
      ).join("") || "No matches. Try a different mood or artist.";
      previews.sync();
    }
    function suggest() {
      offset = 0;
      panel.innerHTML = `<div class="line"><input maxlength="140" placeholder="Mood, activity or artist" aria-label="Filter suggestions"><button class="link" data-lastfm>${lastfm.label}</button><button class="link" data-next>Show more</button></div><div class="songs"></div><div role="status"></div>`;
      q("[role=status]").textContent = library.warnings.join(" \xB7 ");
      q("input").oninput = () => {
        offset = 0;
        results();
      };
      const button = q("[data-lastfm]");
      button.onclick = () => lastfm.open(() => {
        if (!button.isConnected || !live()) return;
        button.textContent = lastfm.label;
        offset = 0;
        results();
      });
      q("[data-next]").onclick = () => {
        offset += 4;
        results();
      };
      results();
    }
    async function show(next, baseId) {
      const token = ++request;
      mode = next;
      if (labels) mark(null);
      versions = library = suggestions = null;
      for (const button of root.querySelectorAll("[data-mode]"))
        button.setAttribute(
          "aria-expanded",
          String(button.dataset.mode === mode)
        );
      more.hidden = !mode;
      more.textContent = mode === "changes" ? "Version history" : "Open builder";
      panel.replaceChildren();
      if (!mode) return;
      message(mode === "changes" ? "Checking versions\u2026" : "Finding songs\u2026");
      try {
        const [metadata, now] = await Promise.all([
          api.metadata(uri),
          api.contents(uri)
        ]);
        if (token !== request || !live()) return;
        list = { ...metadata, uri };
        tracks = now;
        if (mode === "changes") {
          const saved = await history.versions(uri);
          if (token !== request || !live()) return;
          versions = saved;
          const selected = versions.findIndex((v) => v.id === baseId);
          const latest = versions.length - 1;
          changes(
            selected >= 0 ? selected : latest > 0 && equalOrder(versions[latest].tracks, tracks) ? latest - 1 : latest
          );
        } else {
          if (metadata.canAdd === false || metadata.canEditItems === false)
            return message("This playlist is read only.");
          const data = await api.library();
          if (token !== request || !live()) return;
          library = data;
          suggest();
        }
      } catch (e) {
        if (token === request) message(e.message);
      }
    }
    async function save(track2) {
      saving = true;
      host.inert = true;
      try {
        const baseline = await api.contents(uri);
        if (!live()) return;
        if (!track2) {
          await history.save(list, baseline);
          return await show("changes");
        }
        if (!equalOrder(baseline, tracks)) {
          await show("suggestions");
          if (q(".songs"))
            q("[role=status]").textContent = "Playlist changed. Review the refreshed suggestions.";
          return;
        }
        await history.save(list, baseline, "Before Sonique update");
        if (!live()) return;
        const after = await api.append(list, baseline, [track2]);
        await history.save(list, after, "Added " + track2.name);
        tracks = after;
        offset = 0;
        results();
        q("[role=status]").textContent = "Added " + track2.name;
      } catch (e) {
        message(
          (track2 ? "Check the playlist before retrying. " : "") + e.message
        );
      } finally {
        saving = false;
        host.inert = false;
      }
    }
    root.addEventListener("change", (e) => {
      if (e.target.matches("select")) changes(Number(e.target.value));
    });
    root.addEventListener("click", (e) => {
      const button = e.target.closest("button");
      if (!button || !live() || saving) return;
      const d = button.dataset;
      if (d.mode) return show(mode === d.mode ? null : d.mode);
      if ("more" in d)
        return open({ tab: mode === "changes" ? "History" : "Build", uri });
      if ("refresh" in d) return show(mode, versions[q("select").value].id);
      if ("save" in d) return run(() => save());
      if ("add" in d) {
        renderSuggestions(Number(d.add));
        q("[data-confirm]").focus({ preventScroll: true });
      }
      if ("cancel" in d) renderSuggestions();
      if ("confirm" in d) return run(() => save(suggestions[Number(d.confirm)]));
    });
    const rows = new MutationObserver(() => {
      if (labels) paint(grid, labels);
    });
    return {
      bind(next) {
        if (grid === next) return;
        rows.disconnect();
        paint(grid, null);
        grid = next;
        if (!grid) return;
        if (labels) paint(grid, labels);
        rows.observe(grid, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ["href", "data-uri", "aria-rowindex"]
        });
      },
      reset() {
        if (mode && !saving) show(mode);
      }
    };
  }
  function mountPlaylists(deps, dialog) {
    const style = document.createElement("style");
    style.textContent = `
    [data-sonique-change] {
      --sonique-tone: var(--spice-button, #1ed760);
      box-shadow: inset 3px 0 var(--sonique-tone);
      background-color: color-mix(in srgb, var(--sonique-tone) 8%, transparent);
    }
    [data-sonique-change^="\u2195"] { --sonique-tone: var(--spice-notification, #2e77d0); }
    [data-sonique-change] [data-sonique-label]::after {
      content: attr(data-sonique-label);
      color: color-mix(in srgb, var(--sonique-tone) 65%, var(--spice-text, white));
      font-size: .75rem;
      white-space: nowrap;
      margin-inline-start: auto;
    }
    @container tracklist-row-start (max-width: 240px) {
      [data-sonique-change] [data-sonique-label]::after {display:none}
    }`;
    document.head.append(style);
    let host, view, uri, scheduled = false, boundGrid;
    function sync() {
      scheduled = false;
      const next = deps.current();
      const mounted = host?.closest(pageSelector);
      if (mounted?.isConnected && uri === next && boundGrid?.isConnected && mounted.contains(boundGrid) && (!mounted.dataset.testUri || mounted.dataset.testUri === uri))
        return;
      const page = next && [...document.querySelectorAll(pageSelector)].find(
        (el) => !el.dataset.testUri || el.dataset.testUri === next
      );
      const grid = page && [...page.querySelectorAll(gridSelector)].find(
        (el) => !el.closest('[data-testid="recommended-track"]')
      );
      const anchor = grid || page && page.querySelector(
        '.playlist-playlist-emptyStateContainer, [data-testid="recommended-track"]'
      );
      if (host && (uri !== next || !page || !page.contains(host) || !anchor)) {
        view.bind(null);
        host.remove();
        boundGrid = host = view = null;
      }
      if (!anchor) return;
      if (!host) {
        host = document.createElement("div");
        host.id = "sonique-playlist";
        uri = next;
        view = playlistView(deps, uri, host);
      }
      const spacing = anchor.closest(".contentSpacing");
      let before = anchor;
      if (spacing && spacing !== anchor && page.contains(spacing))
        while (before.parentElement !== spacing) before = before.parentElement;
      if (before.previousElementSibling !== host) before.before(host);
      boundGrid = grid;
      view.bind(grid);
    }
    function schedule() {
      if (scheduled || !host && !deps.current()) return;
      scheduled = true;
      if (window.requestAnimationFrame) window.requestAnimationFrame(sync);
      else window.setTimeout(sync, 0);
    }
    deps.route?.listen?.(schedule);
    new MutationObserver(schedule).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-test-uri"]
    });
    dialog.addEventListener("close", () => view?.reset());
    sync();
  }

  // src/main.js
  var where = (uri) => isList(uri) ? uri : "";
  var plural = (n) => n + " song" + (n === 1 ? "" : "s");
  async function start(S) {
    const api = spotify(S), history = await openHistory(S.Platform.username);
    const host = document.createElement("div");
    host.id = "sonique-extension";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = "<style>" + ui_default + '</style><dialog part="dialog" aria-label="Sonique playlist tools"></dialog>';
    document.body.append(host);
    const previews = createPreviews(S);
    const lastfm = await lastfmSettings(root, S, previews.previewing);
    previews.attach(root);
    const $ = (s) => root.querySelector(s);
    const dialog = $("dialog");
    let session, busy = false, watching = false;
    const current = () => where(
      "spotify:playlist:" + (S.Platform.History?.location?.pathname?.match(
        /^\/playlist\/([a-zA-Z0-9]+)/
      )?.[1] || "")
    );
    const active = () => isTrack(S.Player.data?.item?.uri) ? S.Player.data.item.uri : "";
    function notify(error) {
      S.showNotification("Sonique \xB7 " + error.message, true);
    }
    async function watch() {
      if (busy || watching) return;
      watching = true;
      try {
        for (const list of await history.lists()) {
          if (busy) break;
          if (!list.tracking) continue;
          try {
            const metadata = await api.metadata(list.uri);
            const tracks = await api.contents(list.uri);
            if (!busy)
              await history.save({ ...list, name: metadata.name }, tracks);
          } catch (e) {
            console.warn("Sonique couldn't refresh a tracked playlist.", e.name);
          }
        }
      } catch (e) {
        notify(e);
      } finally {
        watching = false;
      }
    }
    setTimeout(watch, 8e3);
    setInterval(watch, 12e4);
    function shell(s) {
      dialog.innerHTML = `<header part="header"><div class="row"><div class="logo" aria-hidden="true">${logo}</div><h1>Sonique</h1></div>
      <nav aria-label="Sonique">${["Build", "History"].map((x) => `<button data-tab="${x}" aria-pressed="${s.tab === x}">${x}</button>`).join("")}</nav>
      <button class="ghost" data-do="close" aria-label="Close">${closeIcon}</button></header>
      <main><aside part="sidebar"></aside><article part="content"></article></main><footer part="footer"><div class="grow status" role="status"></div><div id="actions"></div></footer>`;
    }
    function status(msg, error = false) {
      $(".status").textContent = msg;
      $(".status").classList.toggle("error", error);
    }
    function question(heading, body, action, confirm) {
      $("main").innerHTML = `<section class="confirm"><h2>${esc(heading)}</h2><p>${esc(body)}</p>
    <div class="row"><button data-do="back">Cancel</button><button part="primary" class="primary" data-do="${action}">${esc(confirm)}</button></div></section>`;
      $("#actions").innerHTML = "";
      status("");
    }
    async function run(work) {
      if (busy) return;
      busy = true;
      dialog.inert = true;
      try {
        await work();
      } catch (e) {
        status(
          e?.message || "Spotify could not finish that action. Try again.",
          true
        );
        if (!$("aside")?.children.length)
          $("#actions").innerHTML = '<button data-do="back">Go back</button>';
      } finally {
        busy = false;
        dialog.inert = false;
      }
    }
    function open({ tab = "Build", uri = current(), seedUri = "" } = {}) {
      if (busy) return;
      const s = session = {
        tab,
        uri,
        seedUri,
        seed: null,
        related: /* @__PURE__ */ new Set(),
        name: "",
        prompt: "",
        category: "",
        source: "Both",
        group: "Category",
        library: null,
        lists: [],
        saved: [],
        tracks: [],
        versions: [],
        compare: "Previous",
        view: "Changes"
      };
      shell(s);
      if (!dialog.open) dialog.showModal();
      run(async () => {
        status("Loading playlists\u2026");
        s.saved = await history.lists();
        try {
          s.lists = await api.playlists();
        } catch (e) {
          if (!s.saved.length && !uri) throw e;
        }
        if (uri && !s.lists.some((t) => t.uri === uri)) {
          try {
            s.lists.unshift(await api.metadata(uri));
          } catch {
          }
        }
        await load(s);
      });
    }
    async function load(s) {
      shell(s);
      status(
        "Loading " + (s.tab === "Build" ? "songs and categories" : "history") + "\u2026"
      );
      s.saved = await history.lists();
      if (s.tab === "History" && !s.uri) s.uri = s.saved.at(-1)?.uri || "";
      s.list = s.lists.find((t) => t.uri === s.uri);
      s.archived = s.saved.find((t) => t.uri === s.uri);
      s.tracks = [];
      s.unavailable = false;
      if (s.uri) {
        try {
          if (!s.list) s.list = await api.metadata(s.uri);
          s.tracks = await api.contents(s.uri);
        } catch (e) {
          s.unavailable = true;
          if (!s.archived) {
            s.uri = "";
            s.list = null;
            s.versions = [];
            s.unavailable = false;
            render(s);
            throw e;
          }
        }
      }
      if (s.tab === "Build") {
        s.library ??= await api.library();
        if (s.seedUri && !s.seed) {
          try {
            Object.assign(s, await api.seedInfo(s.seedUri, s.library.pool));
            s.seedTags = seedCategories(
              s.seed,
              s.library.pool,
              s.library.index,
              s.related
            );
            if (!s.name)
              s.name = ((s.seedTags[0] || s.seed.artists[0] || s.seed.name) + " mix").slice(0, 100);
          } catch (e) {
            s.seedUri = "";
            render(s);
            throw e;
          }
        }
      } else if (s.uri) {
        if (!s.unavailable && s.archived?.tracking !== false)
          await history.save(s.list, s.tracks);
        s.versions = await history.versions(s.uri);
        s.version = s.versions.length - 1;
        s.archived = (await history.lists()).find((t) => t.uri === s.uri);
      } else s.versions = [];
      render(s);
    }
    function render(s) {
      shell(s);
      const build = s.tab === "Build";
      const lists = [
        ...s.lists,
        ...s.saved.filter((a) => !s.lists.some((t) => t.uri === a.uri))
      ];
      const select = `<section><label for="dest">${build ? "Destination" : "Playlist"}</label>
      <select id="dest">${option("", build ? "New playlist" : "Choose a playlist", s.uri)}
      ${lists.map((t) => option(t.uri, t.name + (t.canAdd === false ? " \xB7 read only" : ""), s.uri)).join("")}</select>
      ${build && !s.uri ? `<input id="name" maxlength="100" aria-label="Playlist name" placeholder="Name your playlist" value="${esc(s.name)}">` : ""}</section>`;
      if (!build) return timeline(s, select);
      if (!s.library) {
        status("Library unavailable. Close and reopen Sonique.", true);
        return;
      }
      const seed = s.seed;
      const tags = Array.from(
        new Set([...s.library.index.values()].flat())
      ).sort();
      $("aside").innerHTML = select + `<section><label>Start with a song</label>
      ${seed ? `<div class="row seed">${art(seed)}${title(seed)}<button class="ghost" data-do="clear" aria-label="Clear seed">${closeIcon}</button></div>
      <div class="fill">${s.seedTags.map((c) => `<button class="badge" data-tag="${esc(c)}">${esc(c)}</button>`).join("")}</div>
      <small>${s.related.size ? s.related.size + " related artists \xB7 " : ""}${categories(seed, s.library.index).length ? "From Liked Songs" : s.seedTags.length ? "Categories suggested from similar artists" : "Showing artist matches"}</small>` : `<button data-do="playing" ${active() ? "" : "disabled"}>Use current song</button><small>Or right-click a track to start a mix.</small>`}</section>
      <section><div class="row"><strong>Source</strong><button data-do="lastfm" class="link">${lastfm.label}</button></div><div class="tabs">${["Both", "Liked Songs", "Recent plays"].map((x) => `<button data-source="${x}" aria-pressed="${s.source === x}">${x}</button>`).join("")}</div></section>
      <section><label for="prompt">Describe your mix</label><input id="prompt" maxlength="140" placeholder="10 songs for a late night drive" value="${esc(s.prompt)}">
      <div class="fill">${["Gym", "Focus", "Unwind"].map((x) => `<button class="badge" data-prompt="${x}">${x}</button>`).join("")}</div>
      <small id="intent"></small></section>
      <section><label for="category">Category</label><select id="category">${option("", "All categories", s.category)}${tags.map((t) => option(t, t, s.category)).join("")}</select></section>`;
      suggest(s);
    }
    function suggest(s, preserve = false) {
      for (const button2 of root.querySelectorAll("[data-prompt], [data-tag]")) {
        const { prompt, tag } = button2.dataset;
        button2.setAttribute(
          "aria-pressed",
          String(tag !== void 0 ? tag === s.category : prompt === s.prompt)
        );
      }
      const { tracks, intent } = recommend({
        ...s,
        ...s.library,
        existing: s.tracks,
        rank: lastfm.rank
      });
      s.proposals = tracks;
      if (preserve)
        s.checked = new Set(
          tracks.filter((t) => s.checked.has(t.uri)).map((t) => t.uri)
        );
      else s.checked = new Set(tracks.map((t) => t.uri));
      $("#intent").textContent = [
        intent.label || (s.prompt ? "Keyword search" : ""),
        intent.clean ? "Clean only" : "",
        ...s.library.warnings
      ].filter(Boolean).join(" \xB7 ");
      drawSongs(s);
    }
    function drawSongs(s) {
      const groups = Map.groupBy ? Map.groupBy(s.proposals, key) : s.proposals.reduce(
        (m, t) => m.set(key(t), [...m.get(key(t)) || [], t]),
        /* @__PURE__ */ new Map()
      );
      function key(t) {
        return s.group === "Artist" ? t.artists[0] || "Unknown artist" : s.group === "Source" ? t.sources.join(" + ") : t.category;
      }
      s.groups = [...groups.values()];
      $("article").innerHTML = `<div class="title"><h2>Suggestions</h2><select aria-label="Group by" id="group">${["Category", "Artist", "Source"].map((x) => option(x, "Group by " + x.toLowerCase(), s.group)).join("")}</select></div>
      <div class="row"><small>${plural(s.proposals.length)}${s.uri ? " \xB7 Excludes songs already in this playlist" : ""}</small><button class="link" data-do="all">${s.checked.size ? "Clear all" : "Select all"}</button></div>
      ${s.proposals.length ? `<div class="tracks">${[...groups].map(
        ([group, tracks], i) => `<div class="group row"><div class="cut">${esc(group)}<span>${tracks.length}</span></div><button class="link" data-group="${i}">${tracks.every((t) => s.checked.has(t.uri)) ? "Clear" : "Select"}</button></div>
        ${tracks.map((t) => `<div part="track" class="row track">${previews.button(t)}<label class="row grow">${title(t)}${t.reason === group ? "" : `<span class="reason cut">${esc(t.reason)}</span>`}<input type="checkbox" data-uri="${esc(t.uri)}" ${s.checked.has(t.uri) ? "checked" : ""}></label></div>`).join("")}`
      ).join("")}</div>` : '<div class="empty">No new matches. Try another category, a different prompt, or both sources.</div>'}`;
      previews.sync();
      updateFooter(s);
    }
    function updateFooter(s) {
      const blocked = s.unavailable || s.list?.canAdd === false;
      status(
        blocked ? "This playlist is unavailable or read only. Choose a different destination." : plural(s.checked.size) + " selected \xB7 " + (s.uri ? "Append only" : s.name.trim() ? "New playlist" : "Name your playlist to continue"),
        blocked
      );
      $("#actions").innerHTML = `<button part="primary" class="primary" data-do="review" ${blocked || !s.checked.size || !s.uri && !s.name.trim() ? "disabled" : ""}>Review</button>`;
    }
    function timeline(s, select) {
      const v = s.versions[s.version];
      $("aside").innerHTML = select + (s.uri ? `<section><label class="row"><span>Auto snapshots</span><input id="track" type="checkbox" role="switch" ${s.archived?.tracking ? "checked" : ""}></label>
      <small>Checks every 2 minutes while Spotify is open. Stored on this device.</small></section>
      <section><label for="message">Save a checkpoint</label><input id="message" maxlength="100" placeholder="What changed?" ${s.unavailable ? "disabled" : ""}><button data-do="save" ${s.unavailable ? "disabled" : ""}>Save current version</button></section>
      <section><label>${s.versions.length} version${s.versions.length === 1 ? "" : "s"}</label><div>${s.versions.map(
        (c, i) => `<button part="version" class="commit" aria-pressed="${i === s.version}" data-version="${i}"><span class="cut">${esc(c.message)}</span><small>${stamp(c.time)} \xB7 ${c.tracks.length}</small></button>`
      ).reverse().join("")}</div></section>` : "");
      if (!v || !s.uri) {
        $("article").innerHTML = '<div class="empty">Choose a playlist to start its history. Sonique saves the first snapshot when you open it here.</div>';
        return;
      }
      const base = s.compare === "Latest" ? s.versions.at(-1) : s.versions[s.version - 1];
      const d = diff(base?.tracks || [], v.tracks);
      function line(t, action, tone) {
        return `<button part="track" class="row track" data-open="${esc(t.uri)}"><span class="${tone}">${action}</span>${title(t)}</button>`;
      }
      const changes = d.added.map((t) => line(t, "+", "add")).join("") + d.removed.map((t) => line(t, "\u2212", "remove")).join("") + d.moved.map(
        ({ track: track2, from, to }) => line(track2, from + 1 + " \u2192 " + (to + 1), "move")
      ).join("");
      $("article").innerHTML = `<div class="eyebrow">Version ${s.version + 1} \xB7 ${stamp(v.time)}</div><h2 class="cut">${esc(v.message)}</h2><p class="sub cut">${esc(v.name)} \xB7 ${plural(v.tracks.length)}</p>
      <div class="title"><div class="tabs">${["Changes", "Songs"].map((view) => `<button data-view="${view}" aria-pressed="${s.view === view}">${view}</button>`).join("")}</div>
      ${s.view === "Changes" ? `<select aria-label="Compare with" id="compare">${["Previous", "Latest"].map((x) => option(x, "vs " + x.toLowerCase(), s.compare)).join("")}</select>` : ""}</div>
      ${s.view === "Changes" ? `<div class="fill"><span class="add">+${d.added.length} added</span><span class="remove">\u2212${d.removed.length} removed</span><span class="move">\u2195 ${d.moved.length} moved</span></div>` : ""}
      <div class="tracks">${s.view === "Changes" ? changes || '<div class="empty">No track changes.</div>' : v.tracks.map((t, i) => line(t, i + 1, "sub")).join("")}</div>`;
      status(
        s.unavailable ? "Playlist unavailable \xB7 showing saved history" : "Restoring creates a separate playlist."
      );
      $("#actions").innerHTML = `<div class="row"><button data-do="export">Copy Git history</button><button part="primary" class="primary" data-do="restore">Restore as copy</button></div>`;
    }
    async function apply(s, restore) {
      const version = s.versions[s.version];
      const tracks = restore ? version.tracks : s.proposals.filter((t) => s.checked.has(t.uri));
      const name = restore ? version.name.slice(0, 80) + " \xB7 version " + (s.version + 1) : s.name.trim();
      let list = restore ? null : s.list, baseline = [];
      const creating = !list;
      status("Checking playlist\u2026");
      if (list) {
        if (list.uri !== s.uri || list.canAdd === false || s.unavailable)
          throw Error("Choose an editable playlist.");
        baseline = await api.contents(list.uri);
        if (!equalOrder(baseline, s.tracks)) {
          await load(s);
          throw Error(
            "Playlist changed. Review the refreshed suggestions before adding."
          );
        }
        await history.save(list, baseline, "Before Sonique update");
      } else {
        list = await api.create(name);
        s.lists.unshift(list);
      }
      s.uri = list.uri;
      status("Saving " + plural(tracks.length) + "\u2026");
      try {
        if (creating) {
          baseline = await api.contents(list.uri);
          if (baseline.length) throw Error("Expected an empty playlist.");
          await history.save(list, baseline, "Playlist created");
        }
        const after = await api.append(list, baseline, tracks);
        await history.save(
          list,
          after,
          restore ? "Restored version " + (s.version + 1) : "Added " + plural(tracks.length) + (s.prompt ? " \xB7 " + s.prompt : "")
        );
      } catch (e) {
        try {
          await history.save(
            list,
            await api.contents(list.uri),
            "Unverified update"
          );
        } catch {
        }
        question(
          "Check your playlist",
          "Some songs may already have been saved. " + (e.message || "Spotify did not confirm the update."),
          "visit",
          "Open playlist"
        );
        return;
      }
      shell(s);
      $("main").innerHTML = `<section class="confirm"><h2>${restore ? "Copy restored" : plural(tracks.length) + " added"}</h2><p>${esc(list.name)}</p><div class="row"><button data-tab="History">View history</button><button part="primary" class="primary" data-do="visit">Open playlist</button></div></section>`;
      status("Saved and verified in Spotify.");
    }
    dialog.addEventListener("cancel", (e) => {
      if (busy) e.preventDefault();
    });
    dialog.addEventListener("input", ({ target: t }) => {
      const s = session;
      if (t.id === "prompt") {
        s.prompt = t.value;
        suggest(s);
      }
      if (t.id === "name") {
        s.name = t.value;
        updateFooter(s);
      }
    });
    dialog.addEventListener("change", ({ target: t }) => {
      const s = session;
      if (t.id === "dest") {
        s.uri = t.value;
        run(() => load(s));
      }
      if (t.id === "group") {
        s.group = t.value;
        drawSongs(s);
      }
      if (t.id === "category") {
        s.category = t.value;
        suggest(s);
      }
      if (t.id === "compare") {
        s.compare = t.value;
        render(s);
      }
      if (t.id === "track")
        run(async () => {
          await history.setTracking(s.uri, t.checked);
          await load(s);
        });
      if (t.dataset.uri) {
        if (t.checked) s.checked.add(t.dataset.uri);
        else s.checked.delete(t.dataset.uri);
        updateFooter(s);
        $("[data-do=all]").textContent = s.checked.size ? "Clear all" : "Select all";
        root.querySelectorAll("[data-group]").forEach((b) => {
          b.textContent = s.groups[b.dataset.group].every(
            (t2) => s.checked.has(t2.uri)
          ) ? "Clear" : "Select";
        });
      }
    });
    dialog.addEventListener("click", (event) => {
      const el = event.target.closest("button,[data-open]");
      if (!el || busy) return;
      const s = session, d = el.dataset;
      if (d.do === "lastfm")
        return lastfm.open(() => {
          if (s !== session || !dialog.open) return;
          el.textContent = lastfm.label;
          suggest(s, true);
        });
      if (d.do === "close") return dialog.close();
      if (d.open || d.do === "visit") {
        dialog.close();
        api.navigate(d.open || s.uri);
        return;
      }
      const pos = $(".tracks")?.scrollTop;
      if (d.group || d.do === "all") {
        const group = d.group ? s.groups[d.group] : s.proposals;
        const clear = d.group ? group.every((t) => s.checked.has(t.uri)) : !!s.checked.size;
        for (const t of group)
          if (clear) s.checked.delete(t.uri);
          else s.checked.add(t.uri);
        drawSongs(s);
        if ($(".tracks")) $(".tracks").scrollTop = pos;
        return;
      }
      if (d.prompt || d.tag) {
        if (d.prompt)
          $("#prompt").value = s.prompt = s.prompt === d.prompt ? "" : d.prompt;
        if (d.tag)
          $("#category").value = s.category = s.category === d.tag ? "" : d.tag;
        return suggest(s);
      }
      run(async () => {
        if (d.tab) {
          s.tab = d.tab;
          s.library = null;
          return load(s);
        }
        if (d.source || d.do === "clear") {
          if (d.source) s.source = d.source;
          if (d.do === "clear")
            Object.assign(s, {
              seed: null,
              seedUri: "",
              related: /* @__PURE__ */ new Set(),
              category: ""
            });
          return render(s);
        }
        if (d.do === "playing") {
          s.seedUri = active();
          return load(s);
        }
        if (d.version || d.view) {
          const scroll = $("aside").scrollTop;
          if (d.version) s.version = Number(d.version);
          if (d.view) s.view = d.view;
          render(s);
          $("aside").scrollTop = scroll;
          return;
        }
        if (d.do === "save") {
          await history.save(
            s.list,
            await api.contents(s.uri),
            $("#message").value.trim() || "Checkpoint",
            true
          );
          return load(s);
        }
        if (d.do === "export") {
          await api.copy(
            JSON.stringify({ format: "sonique-v1", versions: s.versions })
          );
          status("Copied snapshots. Run the Git export script to import them.");
        }
        if (d.do === "restore") {
          const v = s.versions[s.version];
          if (v.tracks.some(
            (t) => !isTrack(t.uri) && !/^spotify:episode:[a-zA-Z0-9]+$/.test(t.uri)
          ))
            throw Error(
              "This version includes local or unsupported items. Copy Git history to preserve the complete list."
            );
          question(
            "Restore as a new playlist?",
            plural(v.tracks.length) + " from " + stamp(v.time) + ". Your original playlist stays intact. Spotify\u2019s default visibility applies.",
            "fork",
            "Create copy"
          );
        }
        if (d.do === "review") {
          s.previousSelection = [...s.checked];
          const count = plural(s.checked.size);
          question(
            s.uri ? "Add " + count + "?" : "Create your playlist?",
            s.uri ? "Append to \u201C" + s.list.name + "\u201D. Existing songs will stay in order." : "Create \u201C" + s.name.trim() + "\u201D with " + count + ". Spotify\u2019s default playlist visibility applies.",
            "apply",
            s.uri ? "Add songs" : "Create playlist"
          );
        }
        if (d.do === "back") {
          if (!s.proposals || s.tab === "History" || s.uri !== (s.list?.uri || ""))
            return load(s);
          render(s);
          s.checked = new Set(s.previousSelection || s.checked);
          drawSongs(s);
        }
        if (d.do === "apply" || d.do === "fork") return apply(s, d.do === "fork");
      });
    });
    mountPlaylists(
      {
        api,
        history,
        current,
        open,
        run,
        previews,
        route: S.Platform.History,
        lastfm
      },
      dialog
    );
    const button = new S.Topbar.Button(
      "Sonique \xB7 playlist builder & history",
      logo,
      () => open()
    );
    button.element?.setAttribute("aria-label", "Sonique");
    new S.Menu.Item("Sonique", false, () => open(), logo).register();
    new S.ContextMenu.Item(
      "Build with Sonique",
      ([seedUri]) => open({ seedUri, uri: "" }),
      (uris) => uris.length === 1 && isTrack(uris[0]),
      logo
    ).register();
    new S.ContextMenu.Item(
      "Sonique \xB7 playlist history",
      ([uri]) => open({ uri, tab: "History" }),
      (uris) => uris.length === 1 && isList(uris[0]),
      logo
    ).register();
  }
  (function boot() {
    const S = window.Spicetify;
    if (!S?.Platform?.PlaylistAPI || !S.Platform.username || !S.Player || !S.Topbar?.Button || !S.Menu?.Item || !S.ContextMenu?.Item || !document.body)
      return setTimeout(boot, 500);
    if (!document.getElementById("sonique-extension"))
      start(S).catch((e) => {
        console.error("Sonique", e);
        S.showNotification("Sonique couldn't start. " + e.message, true);
      });
  })();
})();
