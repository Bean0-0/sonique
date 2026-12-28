import { fold } from "./match.js";
import { equalOrder } from "./history.js";

export const isTrack = (uri) => /^spotify:track:[a-zA-Z0-9]+$/.test(uri);
export const isList = (uri) => /^spotify:playlist:[a-zA-Z0-9]+$/.test(uri);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function track(row) {
  const t = row.track ?? row;
  const url =
    t.album?.images?.[0]?.url ??
    t.albumOfTrack?.coverArt?.sources?.[0]?.url ??
    "";
  const artists = t.artists?.items ??
    t.artists ?? [
      ...(t.firstArtist?.items || []),
      ...(t.otherArtists?.items || []),
    ];
  return {
    uri: t.uri,
    name: t.name || t.uri,
    artists: artists.map((a) => a.profile?.name ?? a.name).filter(Boolean),
    album: t.album?.name ?? t.albumOfTrack?.name ?? "",
    image: url.replace(/^spotify:image:/, "https://i.scdn.co/image/"),
    explicit: t.isExplicit ?? t.contentRating?.label === "EXPLICIT",
  };
}
export function spotify(S) {
  const P = S.Platform,
    api = P.PlaylistAPI,
    lib = P.LibraryAPI;
  async function playlists() {
    const root = await P.RootlistAPI.getContents();
    const flatten = (rows) =>
      rows.flatMap((t) =>
        t.type === "folder" ? flatten(t.items || []) : isList(t.uri) ? [t] : [],
      );
    return flatten(root.items).sort(
      (a, b) =>
        Number(!!b.isOwnedBySelf) - Number(!!a.isOwnedBySelf) ||
        a.name.localeCompare(b.name),
    );
  }
  async function contents(uri) {
    const { items, totalLength } = await api.getContents(uri, {
      limit: 100000,
      offset: 0,
    });
    if (
      !Array.isArray(items) ||
      items.length !== totalLength ||
      items.some((t) => !t.uri)
    )
      throw Error(
        "Spotify returned an incomplete playlist. Try again after it loads.",
      );
    return items.map(track);
  }
  async function seedInfo(uri, pool) {
    let seed = pool.find((t) => t.uri === uri),
      related = [];
    try {
      const gql = S.GraphQL;
      const t = (await gql.Request(gql.Definitions.getTrack, { uri })).data
        ?.trackUnion;
      if (t?.uri && t.name) {
        seed = track(t);
        const artist = t.firstArtist?.items?.[0];
        related = artist?.relatedContent?.relatedArtists?.items || [];
        if (
          !related.length &&
          artist?.uri &&
          gql.Definitions.queryArtistRelated
        ) {
          const r = await gql.Request(gql.Definitions.queryArtistRelated, {
            uri: artist.uri,
            offset: 0,
            limit: 20,
          });
          related =
            r.data?.artistUnion?.relatedContent?.relatedArtists?.items || [];
        }
      }
    } catch {
      /* Local metadata is sufficient when GraphQL is unavailable. */
    }
    if (!seed && S.Player.data?.item?.uri === uri)
      seed = track(S.Player.data.item);
    if (!seed)
      throw Error("Spotify couldn't load that track. Try another song.");
    return {
      seed,
      related: new Set(
        related.map((x) => fold(x.profile?.name)).filter(Boolean),
      ),
    };
  }
  async function library() {
    const warnings = [],
      rows = new Map(),
      index = new Map();
    const [likes, plays, groups] = await Promise.allSettled([
      lib.getTracks({ limit: 5000, offset: 0 }),
      Promise.resolve().then(() => P.PlayHistoryAPI.getContents()),
      Promise.resolve().then(() => lib.getTracksFilterTags()),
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
    const tags = Array.isArray(groups.value)
      ? groups.value.filter((t) => t.filter && t.name)
      : [];
    const lists = [];
    // Limit concurrency so opening the extension doesn't flood Spotify.
    for (let i = 0; i < tags.length; i += 3) {
      const batch = await Promise.allSettled(
        tags
          .slice(i, i + 3)
          .map((t) => lib.getTracks({ filters: [t.filter], limit: 5000 })),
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
      before: "start",
    });
    const uri = typeof result === "string" ? result : result?.uri;
    if (!isList(uri) || result?.success === false)
      throw Error(
        "Couldn't confirm playlist creation. Check your library before retrying.",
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
    navigate: (uri) => P.History.push("/" + uri.split(":").slice(1).join("/")),
  };
}
