import css from "./playlist.css";
import { diff, equalOrder } from "./history.js";
import { recommend } from "./match.js";
import { esc, logo, option, stamp, title } from "./markup.js";

const rowSelector =
  '.main-trackList-trackListRow, [data-testid="tracklist-row"]';
const gridSelector =
  '.main-trackList-trackList, [data-testid="playlist-tracklist"]';
const pageSelector = '.playlist-playlist-page, [data-testid="playlist-page"]';

// Spotify recycles rows and may hide the track link. Only use an identity
// attached to this row, never its displayed position in a sorted/filtered grid.
function rowUri(row) {
  const link = row.querySelector('a[href*="/track/"], a[href*="/episode/"]');
  const match = link
    ?.getAttribute("href")
    ?.match(/\/(track|episode)\/([a-zA-Z0-9]+)/);
  if (match) return "spotify:" + match[1] + ":" + match[2];
  if (row.dataset.uri) return row.dataset.uri;
  // On updates React can keep the old fiber attached to the DOM node.
  const key = Object.keys(row).find((k) => k.startsWith("__reactFiber$"));
  if (!key) return;
  let node = row[key];
  const props = row[key.replace("__reactFiber$", "__reactProps$")];
  if (props && node?.alternate?.memoizedProps === props) node = node.alternate;
  for (let level = 0; node && level < 12; level++, node = node.return) {
    const props = node.memoizedProps;
    const uri = props?.uri ?? props?.track?.uri ?? props?.item?.uri;
    if (/^spotify:(track|episode):/.test(uri)) return uri;
  }
}

function markers(tracks, changes) {
  const labels = new Map();
  const added = new Set(changes.added);
  const moved = new Map(changes.moved.map((m) => [m.track, m.from + 1]));
  for (const t of tracks) {
    const label = added.has(t)
      ? "+ Added"
      : moved.has(t)
        ? "↕ From " + moved.get(t)
        : "";
    // If occurrences differ, use the change list instead of guessing.
    labels.set(
      t.uri,
      labels.has(t.uri) && labels.get(t.uri) !== label ? "" : label,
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

function playlistView(
  { api, history, open, run, current, previews, lastfm },
  uri,
  host,
) {
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${css}</style>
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
  let mode,
    request = 0,
    list,
    tracks,
    versions,
    labels,
    grid,
    library,
    suggestions,
    offset = 0,
    saving = false;
  const live = () => {
    const page = host.closest(pageSelector);
    return (
      host.isConnected &&
      page &&
      current() === uri &&
      (!page.dataset.testUri || page.dataset.testUri === uri)
    );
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
      panel.innerHTML =
        '<div class="line">Save a first version to compare future edits.<button data-save>Save version</button></div>';
      return;
    }
    const delta = diff(base.tracks, tracks);
    mark(markers(tracks, delta));
    const groups = [
      ["added", "+", delta.added],
      ["removed", "−", delta.removed],
      ["moved", "↕", delta.moved.map((x) => x.track)],
    ];
    const counts = groups
      .filter(([, , items]) => items.length)
      .map(
        ([type, symbol, items]) =>
          `<button class="link ${type}" data-group="${type}" aria-expanded="false">${symbol}${items.length} ${type}</button>`,
      )
      .join("");
    panel.innerHTML = `<div class="line"><label>Compare with
      <select aria-label="Compare playlist with">${versions
        .map((v, i) =>
          option(
            String(i),
            `v${i + 1} · ${v.message} · ${stamp(v.time)}`,
            String(index),
          ),
        )
        .reverse()
        .join("")}</select></label>
      ${counts || "No changes"}
      <button class="link" data-refresh>Refresh</button></div><div class="details"></div>`;
    for (const [type, symbol, items] of groups) {
      const button = q(`[data-group="${type}"]`);
      if (!button) continue;
      button.onclick = () => {
        const show = button.getAttribute("aria-expanded") !== "true";
        for (const b of root.querySelectorAll("[data-group]"))
          b.setAttribute("aria-expanded", String(b === button && show));
        q(".details").innerHTML = show
          ? items
              .map(
                (t, i) =>
                  `<div class="song"><span class="${type}">${type === "moved" ? delta.moved[i].from + 1 + " → " + (delta.moved[i].to + 1) : symbol}</span>${title(t)}</div>`,
              )
              .join("")
          : "";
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
      related: new Set(),
    });
    if (offset >= matches.length) offset = 0;
    suggestions = matches.slice(offset, offset + 4);
    q("[data-next]").hidden = matches.length <= 4;
    renderSuggestions();
  }
  function renderSuggestions(confirmIndex) {
    q(".songs").innerHTML =
      suggestions
        .map(
          (t, i) =>
            `<div class="song">${previews.button(t)}${title(t)}${
              confirmIndex === i
                ? `<button class="confirm" data-confirm="${i}">Confirm add</button><button class="link" data-cancel>Cancel</button>`
                : `<span class="reason cut">${esc(t.reason)}</span><button data-add="${i}" aria-label="Add ${esc(t.name)}">Add</button>`
            }</div>`,
        )
        .join("") || "No matches. Try a different mood or artist.";
    previews.sync();
  }
  function suggest() {
    offset = 0;
    panel.innerHTML = `<div class="line"><input maxlength="140" placeholder="Mood, activity or artist" aria-label="Filter suggestions"><button class="link" data-lastfm>${lastfm.label}</button><button class="link" data-next>Show more</button></div><div class="songs"></div><div role="status"></div>`;
    q("[role=status]").textContent = library.warnings.join(" · ");
    q("input").oninput = () => {
      offset = 0;
      results();
    };
    const button = q("[data-lastfm]");
    button.onclick = () =>
      lastfm.open(() => {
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
        String(button.dataset.mode === mode),
      );
    more.hidden = !mode;
    more.textContent = mode === "changes" ? "Version history" : "Open builder";
    panel.replaceChildren();
    if (!mode) return;
    message(mode === "changes" ? "Checking versions…" : "Finding songs…");
    try {
      const [metadata, now] = await Promise.all([
        api.metadata(uri),
        api.contents(uri),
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
          selected >= 0
            ? selected
            : latest > 0 && equalOrder(versions[latest].tracks, tracks)
              ? latest - 1
              : latest,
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
  async function save(track) {
    saving = true;
    host.inert = true;
    try {
      const baseline = await api.contents(uri);
      if (!live()) return;
      if (!track) {
        await history.save(list, baseline);
        return await show("changes");
      }
      if (!equalOrder(baseline, tracks)) {
        await show("suggestions");
        if (q(".songs"))
          q("[role=status]").textContent =
            "Playlist changed. Review the refreshed suggestions.";
        return;
      }
      await history.save(list, baseline, "Before Sonique update");
      if (!live()) return;
      const after = await api.append(list, baseline, [track]);
      await history.save(list, after, "Added " + track.name);
      tracks = after;
      offset = 0;
      results();
      q("[role=status]").textContent = "Added " + track.name;
    } catch (e) {
      message(
        (track ? "Check the playlist before retrying. " : "") + e.message,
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
        attributeFilter: ["href", "data-uri", "aria-rowindex"],
      });
    },
    reset() {
      if (mode && !saving) show(mode);
    },
  };
}

export function mountPlaylists(deps, dialog) {
  const style = document.createElement("style");
  style.textContent = `
    [data-sonique-change] {
      --sonique-tone: var(--spice-button, #1ed760);
      box-shadow: inset 3px 0 var(--sonique-tone);
      background-color: color-mix(in srgb, var(--sonique-tone) 8%, transparent);
    }
    [data-sonique-change^="↕"] { --sonique-tone: var(--spice-notification, #2e77d0); }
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
  let host,
    view,
    uri,
    scheduled = false,
    boundGrid;
  function sync() {
    scheduled = false;
    const next = deps.current();
    const mounted = host?.closest(pageSelector);
    if (
      mounted?.isConnected &&
      uri === next &&
      boundGrid?.isConnected &&
      mounted.contains(boundGrid) &&
      (!mounted.dataset.testUri || mounted.dataset.testUri === uri)
    )
      return;
    const page =
      next &&
      [...document.querySelectorAll(pageSelector)].find(
        (el) => !el.dataset.testUri || el.dataset.testUri === next,
      );
    const grid =
      page &&
      [...page.querySelectorAll(gridSelector)].find(
        (el) => !el.closest('[data-testid="recommended-track"]'),
      );
    const anchor =
      grid ||
      (page &&
        page.querySelector(
          '.playlist-playlist-emptyStateContainer, [data-testid="recommended-track"]',
        ));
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
    if (scheduled || (!host && !deps.current())) return;
    scheduled = true;
    if (window.requestAnimationFrame) window.requestAnimationFrame(sync);
    else window.setTimeout(sync, 0);
  }
  deps.route?.listen?.(schedule);
  new MutationObserver(schedule).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-test-uri"],
  });
  dialog.addEventListener("close", () => view?.reset());
  sync();
}
