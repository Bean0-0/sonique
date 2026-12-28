import css from "./ui.css";
import { openHistory, diff, equalOrder } from "./history.js";
import { recommend, categories, seedCategories } from "./match.js";
import { spotify, isList, isTrack } from "./spotify.js";

const logo =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="6" cy="5" r="2.6"/><circle cx="6" cy="19" r="2.6"/><circle cx="18" cy="5" r="2.6"/><path d="M6 8v8M18 8c0 6-12 3-12 8"/></svg>';
const closeIcon =
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m2 2 12 12M14 2 2 14"/></svg>';
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const option = (value, label, current) =>
  '<option value="' +
  esc(value) +
  '" ' +
  (value === current ? "selected" : "") +
  ">" +
  esc(label) +
  "</option>";
const stamp = (t) =>
  new Date(t).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const where = (uri) => (isList(uri) ? uri : "");
const plural = (n) => n + " song" + (n === 1 ? "" : "s");
const art = (t) =>
  /^https:\/\/(?:i|image-cdn)\.scdn\.co\//.test(t.image)
    ? '<img alt="" class="art" loading="lazy" src="' + esc(t.image) + '">'
    : '<span class="art">♪</span>';
const title = (t) =>
  '<span class="grow"><b class="cut">' +
  esc(t.name) +
  '</b><small class="cut">' +
  esc(t.artists.join(", ")) +
  "</small></span>";

async function start(S) {
  const api = spotify(S),
    history = await openHistory(S.Platform.username);
  const host = document.createElement("div");
  host.id = "sonique-extension";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML =
    "<style>" +
    css +
    '</style><dialog part="dialog" aria-label="Sonique playlist tools"></dialog>';
  document.body.append(host);
  const $ = (s) => root.querySelector(s);
  const dialog = $("dialog");
  let session,
    busy = false,
    watching = false;
  const current = () =>
    where(
      "spotify:playlist:" +
        (S.Platform.History.location.pathname.match(
          /^\/playlist\/([a-zA-Z0-9]+)/,
        )?.[1] || ""),
    );
  const active = () =>
    isTrack(S.Player.data?.item?.uri) ? S.Player.data.item.uri : "";
  function notify(error) {
    S.showNotification("Sonique · " + error.message, true);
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
  setTimeout(watch, 8000);
  setInterval(watch, 120000);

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
    $("main").innerHTML =
      `<section class="confirm"><h2>${esc(heading)}</h2><p>${esc(body)}</p>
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
        true,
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
    const s = (session = {
      tab,
      uri,
      seedUri,
      seed: null,
      related: new Set(),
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
      view: "Changes",
    });
    shell(s);
    if (!dialog.open) dialog.showModal();
    run(async () => {
      status("Loading playlists…");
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
          /* Archived playlists remain in History. */
        }
      }
      await load(s);
    });
  }
  async function load(s) {
    shell(s);
    status(
      "Loading " +
        (s.tab === "Build" ? "songs and categories" : "history") +
        "…",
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
            s.related,
          );
          if (!s.name)
            s.name = (
              (s.seedTags[0] || s.seed.artists[0] || s.seed.name) + " mix"
            ).slice(0, 100);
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
      ...s.saved.filter((a) => !s.lists.some((t) => t.uri === a.uri)),
    ];
    const select = `<section><label for="dest">${build ? "Destination" : "Playlist"}</label>
      <select id="dest">${option("", build ? "New playlist" : "Choose a playlist", s.uri)}
      ${lists.map((t) => option(t.uri, t.name + (t.canAdd === false ? " · read only" : ""), s.uri)).join("")}</select>
      ${build && !s.uri ? `<input id="name" maxlength="100" aria-label="Playlist name" placeholder="Name your playlist" value="${esc(s.name)}">` : ""}</section>`;
    if (!build) return timeline(s, select);
    if (!s.library) {
      status("Library unavailable. Close and reopen Sonique.", true);
      return;
    }
    const seed = s.seed;
    const tags = Array.from(
      new Set([...s.library.index.values()].flat()),
    ).sort();
    $("aside").innerHTML =
      select +
      `<section><label>Start with a song</label>
      ${
        seed
          ? `<div class="row seed">${art(seed)}${title(seed)}<button class="ghost" data-do="clear" aria-label="Clear seed">${closeIcon}</button></div>
      <div class="fill">${s.seedTags.map((c) => `<button class="badge" data-tag="${esc(c)}">${esc(c)}</button>`).join("")}</div>
      <small>${s.related.size ? s.related.size + " related artists · " : ""}${categories(seed, s.library.index).length ? "From Liked Songs" : s.seedTags.length ? "Categories suggested from similar artists" : "Showing artist matches"}</small>`
          : `<button data-do="playing" ${active() ? "" : "disabled"}>Use current song</button><small>Or right-click a track to start a mix.</small>`
      }</section>
      <section><label>Source</label><div class="tabs">${["Both", "Liked Songs", "Recent plays"].map((x) => `<button data-source="${x}" aria-pressed="${s.source === x}">${x}</button>`).join("")}</div></section>
      <section><label for="prompt">Describe your mix</label><input id="prompt" maxlength="140" placeholder="10 songs for a late night drive" value="${esc(s.prompt)}">
      <div class="fill">${["Gym", "Focus", "Unwind"].map((x) => `<button class="badge" data-prompt="${x}">${x}</button>`).join("")}</div>
      <small id="intent"></small></section>
      <section><label for="category">Category</label><select id="category">${option("", "All categories", s.category)}${tags.map((t) => option(t, t, s.category)).join("")}</select></section>`;
    suggest(s);
  }
  function suggest(s) {
    for (const button of root.querySelectorAll("[data-prompt], [data-tag]")) {
      const { prompt, tag } = button.dataset;
      button.setAttribute(
        "aria-pressed",
        String(tag !== undefined ? tag === s.category : prompt === s.prompt),
      );
    }
    const { tracks, intent } = recommend({
      ...s,
      ...s.library,
      existing: s.tracks,
    });
    s.proposals = tracks;
    s.checked = new Set(tracks.map((t) => t.uri));
    $("#intent").textContent = [
      intent.label || (s.prompt ? "Keyword search" : ""),
      intent.clean ? "Clean only" : "",
      ...s.library.warnings,
    ]
      .filter(Boolean)
      .join(" · ");
    drawSongs(s);
  }
  function drawSongs(s) {
    const groups = Map.groupBy
      ? Map.groupBy(s.proposals, key)
      : s.proposals.reduce(
          (m, t) => m.set(key(t), [...(m.get(key(t)) || []), t]),
          new Map(),
        );
    function key(t) {
      return s.group === "Artist"
        ? t.artists[0] || "Unknown artist"
        : s.group === "Source"
          ? t.sources.join(" + ")
          : t.category;
    }
    s.groups = [...groups.values()];
    $("article").innerHTML =
      `<div class="title"><h2>Suggestions</h2><select aria-label="Group by" id="group">${["Category", "Artist", "Source"].map((x) => option(x, "Group by " + x.toLowerCase(), s.group)).join("")}</select></div>
      <div class="row"><small>${plural(s.proposals.length)}${s.uri ? " · Excludes songs already in this playlist" : ""}</small><button class="link" data-do="all">${s.checked.size ? "Clear all" : "Select all"}</button></div>
      ${
        s.proposals.length
          ? `<div class="tracks">${[...groups]
              .map(
                (
                  [group, tracks],
                  i,
                ) => `<div class="group row"><div class="cut">${esc(group)}<span>${tracks.length}</span></div><button class="link" data-group="${i}">${tracks.every((t) => s.checked.has(t.uri)) ? "Clear" : "Select"}</button></div>
        ${tracks.map((t) => `<label part="track" class="row track">${art(t)}${title(t)}${t.reason === group ? "" : `<span class="reason cut">${esc(t.reason)}</span>`}<input type="checkbox" data-uri="${esc(t.uri)}" ${s.checked.has(t.uri) ? "checked" : ""}></label>`).join("")}`,
              )
              .join("")}</div>`
          : '<div class="empty">No new matches. Try another category, a different prompt, or both sources.</div>'
      }`;
    updateFooter(s);
  }
  function updateFooter(s) {
    const blocked = s.unavailable || s.list?.canAdd === false;
    status(
      blocked
        ? "This playlist is unavailable or read only. Choose a different destination."
        : plural(s.checked.size) +
            " selected · " +
            (s.uri
              ? "Append only"
              : s.name.trim()
                ? "New playlist"
                : "Name your playlist to continue"),
      blocked,
    );
    $("#actions").innerHTML =
      `<button part="primary" class="primary" data-do="review" ${blocked || !s.checked.size || (!s.uri && !s.name.trim()) ? "disabled" : ""}>Review</button>`;
  }
  function timeline(s, select) {
    const v = s.versions[s.version];
    $("aside").innerHTML =
      select +
      (s.uri
        ? `<section><label class="row"><span>Auto snapshots</span><input id="track" type="checkbox" role="switch" ${s.archived?.tracking ? "checked" : ""}></label>
      <small>Checks every 2 minutes while Spotify is open. Stored on this device.</small></section>
      <section><label for="message">Save a checkpoint</label><input id="message" maxlength="100" placeholder="What changed?" ${s.unavailable ? "disabled" : ""}><button data-do="save" ${s.unavailable ? "disabled" : ""}>Save current version</button></section>
      <section><label>${s.versions.length} version${s.versions.length === 1 ? "" : "s"}</label><div>${s.versions
        .map(
          (c, i) =>
            `<button part="version" class="commit" aria-pressed="${i === s.version}" data-version="${i}"><span class="cut">${esc(c.message)}</span><small>${stamp(c.time)} · ${c.tracks.length}</small></button>`,
        )
        .reverse()
        .join("")}</div></section>`
        : "");
    if (!v || !s.uri) {
      $("article").innerHTML =
        '<div class="empty">Choose a playlist to start its history. Sonique saves the first snapshot when you open it here.</div>';
      return;
    }
    const base =
      s.compare === "Latest" ? s.versions.at(-1) : s.versions[s.version - 1];
    const d = diff(base?.tracks || [], v.tracks);
    function line(t, action, tone) {
      return `<button part="track" class="row track" data-open="${esc(t.uri)}"><span class="${tone}">${action}</span>${title(t)}</button>`;
    }
    const changes =
      d.added.map((t) => line(t, "+", "add")).join("") +
      d.removed.map((t) => line(t, "−", "remove")).join("") +
      d.moved
        .map(({ track, from, to }) =>
          line(track, from + 1 + " → " + (to + 1), "move"),
        )
        .join("");
    $("article").innerHTML =
      `<div class="eyebrow">Version ${s.version + 1} · ${stamp(v.time)}</div><h2 class="cut">${esc(v.message)}</h2><p class="sub cut">${esc(v.name)} · ${plural(v.tracks.length)}</p>
      <div class="title"><div class="tabs">${["Changes", "Songs"].map((view) => `<button data-view="${view}" aria-pressed="${s.view === view}">${view}</button>`).join("")}</div>
      ${s.view === "Changes" ? `<select aria-label="Compare with" id="compare">${["Previous", "Latest"].map((x) => option(x, "vs " + x.toLowerCase(), s.compare)).join("")}</select>` : ""}</div>
      ${s.view === "Changes" ? `<div class="fill"><span class="add">+${d.added.length} added</span><span class="remove">−${d.removed.length} removed</span><span class="move">↕ ${d.moved.length} moved</span></div>` : ""}
      <div class="tracks">${s.view === "Changes" ? changes || '<div class="empty">No track changes.</div>' : v.tracks.map((t, i) => line(t, i + 1, "sub")).join("")}</div>`;
    status(
      s.unavailable
        ? "Playlist unavailable · showing saved history"
        : "Restoring creates a separate playlist.",
    );
    $("#actions").innerHTML =
      `<div class="row"><button data-do="export">Copy Git history</button><button part="primary" class="primary" data-do="restore">Restore as copy</button></div>`;
  }

  async function apply(s, restore) {
    const version = s.versions[s.version];
    const tracks = restore
      ? version.tracks
      : s.proposals.filter((t) => s.checked.has(t.uri));
    const name = restore
      ? version.name.slice(0, 80) + " · version " + (s.version + 1)
      : s.name.trim();
    let list = restore ? null : s.list,
      baseline = [];
    const creating = !list;
    status("Checking playlist…");
    if (list) {
      if (list.uri !== s.uri || list.canAdd === false || s.unavailable)
        throw Error("Choose an editable playlist.");
      baseline = await api.contents(list.uri);
      if (!equalOrder(baseline, s.tracks)) {
        await load(s);
        throw Error(
          "Playlist changed. Review the refreshed suggestions before adding.",
        );
      }
      await history.save(list, baseline, "Before Sonique update");
    } else {
      list = await api.create(name);
      s.lists.unshift(list);
    }
    s.uri = list.uri;
    status("Saving " + plural(tracks.length) + "…");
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
        restore
          ? "Restored version " + (s.version + 1)
          : "Added " +
              plural(tracks.length) +
              (s.prompt ? " · " + s.prompt : ""),
      );
    } catch (e) {
      try {
        await history.save(
          list,
          await api.contents(list.uri),
          "Unverified update",
        );
      } catch {}
      question(
        "Check your playlist",
        "Some songs may already have been saved. " +
          (e.message || "Spotify did not confirm the update."),
        "visit",
        "Open playlist",
      );
      return;
    }
    shell(s);
    $("main").innerHTML =
      `<section class="confirm"><h2>${restore ? "Copy restored" : plural(tracks.length) + " added"}</h2><p>${esc(list.name)}</p><div class="row"><button data-tab="History">View history</button><button part="primary" class="primary" data-do="visit">Open playlist</button></div></section>`;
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
      $("[data-do=all]").textContent = s.checked.size
        ? "Clear all"
        : "Select all";
      root.querySelectorAll("[data-group]").forEach((b) => {
        b.textContent = s.groups[b.dataset.group].every((t) =>
          s.checked.has(t.uri),
        )
          ? "Clear"
          : "Select";
      });
    }
  });
  dialog.addEventListener("click", (event) => {
    const el = event.target.closest("button,[data-open]");
    if (!el || busy) return;
    const s = session,
      d = el.dataset;
    if (d.do === "close") return dialog.close();
    if (d.open || d.do === "visit") {
      dialog.close();
      api.navigate(d.open || s.uri);
      return;
    }
    const pos = $(".tracks")?.scrollTop;
    if (d.group || d.do === "all") {
      const group = d.group ? s.groups[d.group] : s.proposals;
      const clear = d.group
        ? group.every((t) => s.checked.has(t.uri))
        : !!s.checked.size;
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
            related: new Set(),
            category: "",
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
          true,
        );
        return load(s);
      }
      if (d.do === "export") {
        await api.copy(
          JSON.stringify({ format: "sonique-v1", versions: s.versions }),
        );
        status("Copied snapshots. Run the Git export script to import them.");
      }
      if (d.do === "restore") {
        const v = s.versions[s.version];
        if (
          v.tracks.some(
            (t) =>
              !isTrack(t.uri) && !/^spotify:episode:[a-zA-Z0-9]+$/.test(t.uri),
          )
        )
          throw Error(
            "This version includes local or unsupported items. Copy Git history to preserve the complete list.",
          );
        question(
          "Restore as a new playlist?",
          plural(v.tracks.length) +
            " from " +
            stamp(v.time) +
            ". Your original playlist stays intact. Spotify’s default visibility applies.",
          "fork",
          "Create copy",
        );
      }
      if (d.do === "review") {
        s.previousSelection = [...s.checked];
        const count = plural(s.checked.size);
        question(
          s.uri ? "Add " + count + "?" : "Create your playlist?",
          s.uri
            ? "Append to “" +
                s.list.name +
                "”. Existing songs will stay in order."
            : "Create “" +
                s.name.trim() +
                "” with " +
                count +
                ". Spotify’s default playlist visibility applies.",
          "apply",
          s.uri ? "Add songs" : "Create playlist",
        );
      }
      if (d.do === "back") {
        if (
          !s.proposals ||
          s.tab === "History" ||
          s.uri !== (s.list?.uri || "")
        )
          return load(s);
        render(s);
        s.checked = new Set(s.previousSelection || s.checked);
        drawSongs(s);
      }
      if (d.do === "apply" || d.do === "fork") return apply(s, d.do === "fork");
    });
  });
  const button = new S.Topbar.Button(
    "Sonique · playlist builder & history",
    logo,
    () => open(),
  );
  button.element?.setAttribute("aria-label", "Sonique");
  new S.Menu.Item("Sonique", false, () => open(), logo).register();
  new S.ContextMenu.Item(
    "Build with Sonique",
    ([seedUri]) => open({ seedUri, uri: "" }),
    (uris) => uris.length === 1 && isTrack(uris[0]),
    logo,
  ).register();
  new S.ContextMenu.Item(
    "Sonique · playlist history",
    ([uri]) => open({ uri, tab: "History" }),
    (uris) => uris.length === 1 && isList(uris[0]),
    logo,
  ).register();
}

(function boot() {
  const S = window.Spicetify;
  if (
    !S?.Platform?.PlaylistAPI ||
    !S.Platform.username ||
    !S.Player ||
    !S.Topbar?.Button ||
    !S.Menu?.Item ||
    !S.ContextMenu?.Item ||
    !document.body
  )
    return setTimeout(boot, 500);
  if (!document.getElementById("sonique-extension"))
    start(S).catch((e) => {
      console.error("Sonique", e);
      S.showNotification("Sonique couldn't start. " + e.message, true);
    });
})();
