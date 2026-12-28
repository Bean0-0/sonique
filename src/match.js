export const fold = (s) =>
  String(s ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

// Only hand-written examples and the user's own request enter this classifier.
// The output is a vocabulary for ordinary string lookups in the library.
const intents = [
  [
    "Unwind",
    "unwind|chill|relax after work|soft mellow songs|wind down|sleepy calm slow music|cozy rainy afternoon|quiet and peaceful|laid back lazy sunday|decompress and rest",
    "chill mellow acoustic ambient lofi lo-fi soft soul folk relaxing calm downtempo dreamy sleep piano",
  ],
  [
    "Night drive",
    "late night drive|driving through the city after dark|neon midnight|nighttime cruising|dreamy nocturnal|moody evening|dark atmospheric sound|2am ride",
    "night midnight dark drive atmospheric synthwave electronic dreamy alternative r&b rnb soul chill trap",
  ],
  [
    "Workout",
    "gym|go running|lift weights|get pumped|high energy|workout|go hard|training session|hype me up|sprint and cardio|exercise|power through a run",
    "workout energy power hype rap trap metal rock phonk edm hardstyle dance punk drum-and-bass",
  ],
  [
    "Focus",
    "focused work|concentration|study music|instrumentals|reading a book|background music|coding|no distractions|getting homework done|deep focus",
    "instrumental soundtrack piano ambient classical lofi lo-fi jazz study focus minimal electronic",
  ],
  [
    "Dance",
    "dance all night|party with friends|club bangers|throw a party|rave|festival|dancefloor|upbeat dance music|house party",
    "dance disco party house techno edm pop club electronic funk reggaeton",
  ],
  [
    "Heartbreak",
    "heartbroken|sad songs|crying|miss someone|breakup|lonely|melancholy|in my feelings|gloomy|emotional ballads|tears",
    "sad heartbreak lonely miss tears emo melancholy ballad indie acoustic soul blues",
  ],
  [
    "Romance",
    "love songs|romantic|date night|falling in love|love story|crush|slow dance|wedding",
    "love romantic heart kiss soul r&b rnb ballad acoustic",
  ],
  [
    "Sunshine",
    "happy upbeat|sunny beach day|good vibes|summer vacation|feel good|bright morning|cheer me up|positive energy|sunshine|poolside",
    "happy sunshine summer pop upbeat funk tropical reggae latin afrobeats dance",
  ],
  [
    "Road trip",
    "road trip|sing along|driving on the highway|windows down|long car ride|open road|travel mix",
    "road drive highway rock country pop indie folk americana",
  ],
  [
    "Heavy",
    "angry|heavy guitars|headbanging|rage|aggressive loud|mosh pit|distorted guitars",
    "metal rock hardcore punk grunge metalcore heavy",
  ],
  [
    "Throwbacks",
    "throwback|old school|nostalgic|retro|childhood memories|oldies|classics",
    "classic oldies retro disco throwback 70s 80s 90s 2000s",
  ],
];
const words = (s) =>
  fold(s)
    .split(" ")
    .filter(
      (w) =>
        w.length > 1 &&
        !/^(my|me|with|for|the|and|some|playlist|mix|music|tracks?|songs?|from|make|give|add|play|like[ds]?|recent|something|that|more|want|when|can|you|please|new|to|of|in|at|on|it|by|only|clean|\d{1,2})$/.test(
          w,
        ),
    );
function features(text) {
  const v = new Map();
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
const examples = intents.flatMap(([label, phrases, tags]) =>
  phrases.split("|").map((p) => ({ label, tags, vector: features(p) })),
);

export function interpret(prompt) {
  const cleanPattern = /\b(clean|no explicit|without explicit)\b/i;
  const description = prompt.replace(cleanPattern, "");
  const query = features(description);
  const ranked = examples
    .map(({ label, tags, vector }) => {
      let score = 0;
      for (const [k, n] of vector) score += n * (query.get(k) || 0);
      return { label, tags, score };
    })
    .sort((a, b) => b.score - a.score);
  const votes = new Map();
  for (const item of ranked.slice(0, 5)) {
    if (item.score < 0.26) continue;
    const prior = votes.get(item.label)?.score || 0;
    votes.set(item.label, { ...item, score: prior + item.score ** 2 });
  }
  const best = [...votes.values()].sort((a, b) => b.score - a.score)[0];
  const limit = prompt.match(
    /\b(\d{1,2})\b(?:\s+[a-z-]+){0,4}\s+(?:songs?|tracks?)\b/i,
  );
  return {
    label: best?.label,
    terms: words(description),
    expanded: best?.tags.split(" ").map(fold) || [],
    clean: cleanPattern.test(prompt),
    limit: limit ? Math.max(1, Number(limit[1])) : 30,
  };
}

export function categories(track, index) {
  return index.get(track.uri) || [];
}
// A seed outside Liked Songs has no Spotify filter tags of its own. Suggest
// categories represented by the same artist or their related artists instead.
export function seedCategories(seed, pool, index, related) {
  const exact = categories(seed, index);
  if (exact.length) return exact;
  const artists = new Set(seed.artists.map(fold)),
    weights = new Map();
  for (const t of pool) {
    const weight = t.artists.some((a) => artists.has(fold(a)))
      ? 4
      : t.artists.some((a) => related.has(fold(a)))
        ? 1
        : 0;
    if (weight)
      for (const tag of categories(t, index))
        weights.set(tag, (weights.get(tag) || 0) + weight);
  }
  return [...weights]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([tag]) => tag);
}
export function recommend({
  pool,
  existing,
  seed,
  related,
  index,
  prompt,
  category,
  source,
  rank,
}) {
  const intent = interpret(prompt);
  const known = new Set(existing.map((t) => t.uri));
  const anchors = seed ? [seed] : existing;
  const artists = new Set(anchors.flatMap((t) => t.artists.map(fold)));
  const counts = new Map();
  for (const t of anchors)
    for (const c of categories(t, index))
      counts.set(c, (counts.get(c) || 0) + 1);
  const affinity = seed
    ? seedCategories(seed, pool, index, related)
    : [...counts]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map((x) => x[0]);
  const results = [];
  for (const t of pool) {
    if (known.has(t.uri) || (intent.clean && t.explicit)) continue;
    if (source !== "Both" && !t.sources.includes(source)) continue;
    const tags = categories(t, index);
    if (category && !tags.includes(category)) continue;
    const same = t.artists.find((a) => artists.has(fold(a)));
    const neighbor = t.artists.find((a) => related.has(fold(a)));
    const shared = tags.find((c) => affinity.includes(c));
    const haystack =
      " " + fold([t.name, t.album, ...t.artists, ...tags].join(" ")) + " ";
    const hits = (terms) =>
      terms.filter((term) => haystack.includes(" " + term + " "));
    const direct = hits(intent.terms);
    const inferred = hits(intent.expanded);
    const match = direct.length + inferred.length;
    if ((intent.terms.length || intent.label) && !match) continue;
    const signal = rank?.(t, artists);
    if (
      seed &&
      !category &&
      !match &&
      !same &&
      !neighbor &&
      !shared &&
      !signal?.together
    )
      continue;
    const score =
      (signal?.score || 0) +
      direct.length * 10 +
      inferred.length * 4 +
      (same ? 8 : 0) +
      (neighbor ? 6 : 0) +
      (shared ? 4 : 0) +
      (t.sources.length > 1 ? 2 : 0);
    const reason =
      direct[0] ||
      inferred[0] ||
      (same && (seed ? "Same artist" : "Artist in playlist")) ||
      (neighbor && "Related artist") ||
      shared ||
      t.sources.join(" + ");
    results.push({
      ...t,
      score,
      reason: signal?.source
        ? signal.source + " · " + signal.reason
        : signal?.reason || reason,
      category: category || shared || tags[0] || "Other",
    });
  }
  results.sort((a, b) => b.score - a.score);
  const pinned =
    seed && !known.has(seed.uri) && !(intent.clean && seed.explicit)
      ? [
          {
            ...seed,
            category: "Seed song",
            sources: ["Seed song"],
            reason: "Seed song",
          },
        ]
      : [];
  return {
    intent,
    affinity,
    tracks: [
      ...pinned,
      ...results
        .filter((t) => t.uri !== seed?.uri)
        .slice(0, intent.limit - pinned.length),
    ],
  };
}
