import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { setTimeout as pause } from "node:timers/promises";

const bundle = buildSync({
  entryPoints: ["src/main.js"],
  bundle: true,
  format: "iife",
  write: false,
  loader: { ".css": "text" },
}).outputFiles[0].text;
function row(id) {
  return {
    uri: "spotify:track:" + id,
    name: "Track <" + id + ">",
    artists: [{ name: "Artist" }],
  };
}
async function fixture(t, database = new IDBFactory()) {
  const dom = new JSDOM("<body></body>", { runScripts: "outside-only" });
  const w = dom.window;
  t.after(() => w.close());
  const menus = {},
    lists = new Map(),
    calls = [];
  const one = "spotify:playlist:1";
  lists.set(one, [row(1)]);
  class Item {
    constructor(name, fn) {
      menus[name] = fn;
    }
    register() {}
  }
  let open, exported;
  Object.assign(w, {
    indexedDB: database,
    IDBKeyRange,
    Spicetify: {
      Topbar: {
        Button: class {
          constructor(label, icon, fn) {
            open = fn;
          }
        },
      },
      Menu: { Item },
      ContextMenu: { Item },
      Player: {
        data: { item: row(1) },
        events: new Map(),
        addEventListener(type, cb) {
          this.events.set(type, cb);
        },
      },
      Platform: {
        username: "fixture",
        History: { location: { pathname: "/" } },
        ClipboardAPI: {
          copy: (data) => {
            exported = JSON.parse(data);
          },
        },
        RootlistAPI: {
          getContents: async () => ({
            items: [{ type: "playlist", uri: one, name: "List", canAdd: true }],
          }),
          createPlaylist: async (name) => {
            calls.push(["create", name]);
            const uri = "spotify:playlist:" + (lists.size + 1);
            lists.set(uri, []);
            return { uri, success: true };
          },
        },
        LibraryAPI: {
          getTracks: async () => ({ items: [row(1), row(2), row(3)] }),
          getTracksFilterTags: async () => [{ name: "Indie", filter: "indie" }],
        },
        PlayHistoryAPI: { getContents: async () => ({ items: [row(3)] }) },
        PlaylistAPI: {
          getMetadata: async (uri) => ({ uri, name: "List", canAdd: true }),
          getContents: async (uri) => ({
            items: lists.get(uri),
            totalLength: lists.get(uri).length,
          }),
          add: async (uri, uris) => {
            calls.push(["append", uri, uris]);
            lists.get(uri).push(...uris.map((x) => row(x.split(":").at(-1))));
          },
        },
      },
      showNotification: (msg) => assert.fail(msg),
    },
  });
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event("close"));
  };
  w.eval(bundle);
  async function wait(ready) {
    for (let i = 0; i < 100; i++) {
      if (ready()) return;
      await pause(5);
    }
    assert.fail("Extension timed out");
  }
  await wait(() => open);
  const root = w.document.getElementById("sonique-extension").shadowRoot;
  const q = (s) => root.querySelector(s);
  async function act(fn) {
    fn();
    await wait(() => !q("dialog").inert);
  }
  async function click(s) {
    const el = q(s);
    assert.ok(el, "Missing " + s + " / " + q(".status")?.textContent);
    assert.equal(!!el.disabled, false, s + " is disabled");
    await act(() => el.click());
  }
  return {
    w,
    wait,
    open,
    menus,
    one,
    q,
    act,
    click,
    lists,
    calls,
    exported: () => exported,
  };
}

test("seed → review → cancel preserves selection, then creates a playlist and records history", async (t) => {
  const { menus, act, q, click, calls, exported } = await fixture(t);
  await act(() => menus["Build with Sonique"]([row(1).uri]));
  assert.equal(q("#name").value, "Indie mix");
  assert.equal(q(".seed b").textContent, "Track <1>");
  await click('[data-uri="spotify:track:2"]');
  await click("[data-do=review]");
  await click("[data-do=back]");
  assert.equal(q('[data-uri="spotify:track:2"]').checked, false);
  await click("[data-do=review]");
  assert.equal(calls.length, 0);
  await click("[data-do=apply]");
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ["create", "Indie mix"],
    ["append", "spotify:playlist:2", [row(1).uri, row(3).uri]],
  ]);
  await click("[data-tab=History]");
  await click("[data-do=export]");
  assert.equal(exported().format, "sonique-v1");
  assert.deepEqual(
    exported().versions.map((v) => v.tracks.length),
    [0, 2],
  );
});

test("restoring an older checkpoint forks it and preserves the live playlist", async (t) => {
  const { menus, act, q, click, one, lists } = await fixture(t);
  await act(() => menus["Sonique · playlist history"]([one]));
  lists.get(one).push(row(2));
  q("#message").value = "Test checkpoint";
  await click("[data-do=save]");
  assert.equal(q(".add").textContent, "+1 added");
  await click('[data-version="0"]');
  await click("[data-do=restore]");
  assert.equal(lists.size, 1);
  await click("[data-do=fork]");
  assert.equal(lists.get(one).length, 2);
  assert.equal(lists.get("spotify:playlist:2").length, 1);
});

test("a concurrent edit cancels the reviewed append and refreshes existing-song exclusions", async (t) => {
  const { menus, act, q, click, calls, one, lists } = await fixture(t);
  await act(() => menus["Sonique · playlist history"]([one]));
  await click("[data-tab=Build]");
  assert.equal(q('[data-uri="spotify:track:1"]'), null);
  await click("[data-do=review]");
  lists.get(one).push(row(2));
  await click("[data-do=apply]");
  assert.match(q(".status").textContent, /Playlist changed/);
  assert.equal(calls.length, 0);
  assert.equal(q('[data-uri="spotify:track:2"]'), null);
  await click("[data-do=review]");
  await click("[data-do=apply]");
  assert.equal(lists.get(one).length, 3);
  assert.equal(calls.length, 1);
});

test("theme hooks and selected chips stay in sync with the builder controls", async (t) => {
  const { menus, act, q, click, calls } = await fixture(t);
  await act(() => menus["Build with Sonique"]([row(1).uri]));
  for (const part of [
    "dialog",
    "header",
    "sidebar",
    "content",
    "track",
    "footer",
    "primary",
  ]) {
    assert.ok(q(`[part="${part}"]`), part);
  }
  assert.equal(q("nav [aria-pressed=true]").dataset.tab, "Build");
  await click("[data-tag=Indie]");
  assert.equal(q("#category").value, "Indie");
  assert.equal(q("[data-tag=Indie]").getAttribute("aria-pressed"), "true");
  function edit(selector, value, type) {
    const field = q(selector);
    field.value = value;
    field.dispatchEvent(
      new field.ownerDocument.defaultView.Event(type, { bubbles: true }),
    );
  }
  edit("#category", "", "change");
  assert.equal(q("[data-tag=Indie]").getAttribute("aria-pressed"), "false");
  await click("[data-prompt=Focus]");
  assert.equal(q("#prompt").value, "Focus");
  edit("#prompt", "Gym", "input");
  assert.equal(q("[data-prompt][aria-pressed=true]").dataset.prompt, "Gym");
  await click("[data-prompt=Gym]");
  assert.equal(q("#prompt").value, "");
  await click('[data-source="Liked Songs"]');
  assert.equal(
    q("[data-source][aria-pressed=true]").dataset.source,
    "Liked Songs",
  );
  assert.equal(calls.length, 0);
});

async function playlistFixture(t) {
  const context = await fixture(t);
  const { w, wait, one } = context;
  const page = w.document.createElement("section");
  page.className = "playlist-playlist-page";
  page.dataset.testUri = one;
  const platform = w.Spicetify.Platform;
  platform.History.location.pathname = "/playlist/1";
  page.innerHTML =
    '<div class="contentSpacing"><div><div class="main-trackList-trackList"></div></div><div data-testid="recommended-track"><div class="main-trackList-trackList"></div></div></div>';
  w.document.body.append(page);
  const host = () => page.querySelector("#sonique-playlist");
  await wait(host);
  const inline = (s) => host()?.shadowRoot.querySelector(s);
  const grid = page.querySelector(".main-trackList-trackList");
  function renderRow(id) {
    const r = w.document.createElement("div");
    r.className = "main-trackList-trackListRow";
    r.innerHTML = `<div class="main-trackList-rowSectionStart"><a href="/track/${id}">Track ${id}</a></div>`;
    grid.append(r);
    return r;
  }
  return { ...context, page, inline, grid, renderRow, platform, host };
}

test("inline comparison follows track identities across reordering, recycling and navigation", async (t) => {
  const { page, inline, lists, one, wait, renderRow, host, q, platform } =
    await playlistFixture(t);
  const tracks = lists.get(one);
  tracks.push(row(2), row(3), row(4));
  inline("[data-mode=changes]").click();
  await wait(() => inline("[data-save]"));
  inline("[data-save]").click();
  await wait(() => inline("select") && !host().inert);
  tracks.splice(0, 4, row(3), row(1), row(2), row(5));
  const added = renderRow(5),
    moved = renderRow(3),
    unchanged = renderRow(1);
  inline("[data-refresh]").click();
  await wait(() => added.dataset.soniqueChange);
  assert.equal(added.dataset.soniqueChange, "+ Added");
  assert.equal(moved.dataset.soniqueChange, "↕ From 3");
  assert.equal(unchanged.dataset.soniqueChange, undefined);
  inline("[data-group=removed]").click();
  assert.equal(inline(".details b").textContent, "Track <4>");
  added.querySelector("a").href = "/track/2";
  await wait(() => !added.dataset.soniqueChange);
  assert.equal(added.querySelector("div").dataset.soniqueLabel, undefined);
  const recycled = renderRow(5);
  await wait(() => recycled.dataset.soniqueChange);
  assert.equal(page.querySelectorAll("#sonique-playlist").length, 1);
  assert.equal(q("dialog").open, false);
  platform.History.location.pathname = "/playlist/2";
  page.dataset.testUri = "spotify:playlist:2";
  await wait(() => !moved.dataset.soniqueChange);
  assert.equal(inline("select"), null);
  platform.History.location.pathname = "/";
  page.removeAttribute("data-test-uri");
  await wait(() => !host());
});

test("ambiguous duplicates stay in the change list without marking the original", async (t) => {
  const { inline, wait, renderRow, lists, one, host } =
    await playlistFixture(t);
  const r = renderRow(1);
  inline("[data-mode=changes]").click();
  await wait(() => inline("[data-save]"));
  inline("[data-save]").click();
  await wait(() => inline("select") && !host().inert);
  lists.get(one).push(row(1));
  inline("[data-refresh]").click();
  await wait(() => inline("[data-group=added]"));
  assert.equal(r.dataset.soniqueChange, undefined);
  inline("[data-group=added]").click();
  assert.equal(inline(".details b").textContent, "Track <1>");
});

test("inline suggestions confirm one addition and compare it to its checkpoint", async (t) => {
  const { inline, wait, calls, one, q, renderRow, host } =
    await playlistFixture(t);
  inline("[data-mode=suggestions]").click();
  await wait(() => inline("[data-add]"));
  assert.equal(inline(".songs b").textContent, "Track <3>");
  inline("[data-add]").click();
  inline("[data-cancel]").click();
  assert.equal(calls.length, 0);
  inline("[data-add]").click();
  inline("[data-confirm]").click();
  await wait(
    () =>
      inline("[role=status]")?.textContent.startsWith("Added") && !host().inert,
  );
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ["append", one, ["spotify:track:3"]],
  ]);
  assert.equal(inline(".songs b").textContent, "Track <2>");
  const added = renderRow(3);
  inline("[data-mode=changes]").click();
  await wait(() => added.dataset.soniqueChange);
  assert.equal(inline("select").options.length, 2);
  assert.equal(inline("select").value, "0");
  assert.equal(q("dialog").open, false);
  inline("[data-mode=changes]").click();
  assert.equal(added.dataset.soniqueChange, undefined);
});

test("inline add cancels on a concurrent edit and refreshes the exclusions", async (t) => {
  const { inline, wait, calls, one, lists } = await playlistFixture(t);
  inline("[data-mode=suggestions]").click();
  await wait(() => inline("[data-add]"));
  inline("[data-add]").click();
  lists.get(one).push(row(2));
  inline("[data-confirm]").click();
  await wait(() =>
    inline("[role=status]")?.textContent.includes("Playlist changed"),
  );
  assert.equal(calls.length, 0);
  assert.equal(inline(".songs b").textContent, "Track <3>");
});

test("a late library response cannot replace a comparison or enable read-only writes", async (t) => {
  const { inline, platform, wait, calls } = await playlistFixture(t);
  let release;
  platform.LibraryAPI.getTracks = async (opts) =>
    opts.filters
      ? { items: [] }
      : new Promise((resolve) => (release = resolve));
  inline("[data-mode=suggestions]").click();
  await wait(() => release);
  inline("[data-mode=changes]").click();
  await wait(() => inline("[data-save]"));
  release({ items: [row(2)] });
  await pause(10);
  assert.ok(inline("[data-save]"));
  platform.PlaylistAPI.getMetadata = async () => ({
    name: "List",
    canAdd: false,
  });
  inline("[data-mode=suggestions]").click();
  await wait(() => inline("[role=status]")?.textContent.includes("read only"));
  assert.equal(inline("[data-add]"), null);
  assert.equal(calls.length, 0);
});

function mockPlayback(w) {
  const player = w.Spicetify.Player;
  const commands = [],
    timers = new Map(),
    listeners = player.events;
  let playing = false;
  const setTimer = w.setTimeout.bind(w),
    clearTimer = w.clearTimeout.bind(w);
  w.setTimeout = (fn, ms, ...args) => {
    if (ms !== 30000) return setTimer(fn, ms, ...args);
    const handle = Symbol();
    timers.set(handle, fn);
    return handle;
  };
  w.clearTimeout = (key) => {
    if (typeof key === "symbol") timers.delete(key);
    else clearTimer(key);
  };
  Object.assign(player, {
    isPlaying: () => playing,
    playUri: async (uri) => {
      commands.push(uri);
      player.data = { item: { uri }, playbackId: String(commands.length) };
      playing = true;
      listeners.get("songchange")?.();
    },
    pause: () => {
      playing = false;
      commands.push("pause");
      listeners.get("onplaypause")?.();
    },
  });
  async function expire() {
    const [key, callback] = [...timers.entries()][0];
    timers.delete(key);
    await callback();
  }
  return { commands, timers, player, expire };
}

test("previewing a suggestion pauses after 30 seconds without adding or selecting it", async (t) => {
  const { inline, w, wait, calls, menus, act, q } = await playlistFixture(t);
  const { commands, timers, expire } = mockPlayback(w);
  inline("[data-mode=suggestions]").click();
  await wait(() => inline("[data-preview]"));
  const preview = inline("[data-preview]");
  const uri = preview.dataset.preview;
  preview
    .querySelector("svg")
    .dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await wait(() => timers.size === 1);
  assert.deepEqual(commands, [uri]);
  assert.equal(preview.dataset.playing, "true");
  assert.equal(inline("[data-confirm]"), null);
  await act(() => menus["Build with Sonique"]([row(1).uri]));
  const match = q(`[data-preview="${uri}"]`);
  assert.equal(match.dataset.playing, "true");
  const checkbox = q(`input[data-uri="${uri}"]`);
  checkbox.click();
  await expire();
  assert.deepEqual(commands, [uri, "pause"]);
  assert.equal(match.dataset.playing, "false");
  match.click();
  await wait(() => match.dataset.playing === "true" && !match.disabled);
  match.click();
  await wait(() => match.dataset.playing === "false");
  assert.deepEqual(commands, [uri, "pause", uri, "pause"]);
  assert.equal(checkbox.checked, false);
  assert.equal(calls.length, 0);
});

test("switching tracks or starting another session prevents a stale preview timer from pausing playback", async (t) => {
  const { inline, w, wait } = await playlistFixture(t);
  const { commands, timers, player, expire } = mockPlayback(w);
  inline("[data-mode=suggestions]").click();
  await wait(() => inline("[data-preview]"));
  inline("[data-preview]").click();
  await wait(() => timers.size === 1);
  player.data.playbackId = "another-session";
  await expire();
  assert.equal(commands.length, 1);
  inline(".song:nth-child(2) [data-preview]").click();
  await wait(() => timers.size === 1);
  player.data.item.uri = "spotify:track:external";
  await expire();
  assert.equal(commands.length, 2);
  assert.ok(!commands.includes("pause"));
});

test("Last.fm reranks both views, keeps selection and handles invalid replacements and removal", async (t) => {
  const { inline, wait, q, click, act, open, calls } = await playlistFixture(t);
  inline("[data-mode=suggestions]").click();
  await wait(() => inline("[data-add]"));
  assert.equal(inline(".songs b").textContent, "Track <3>");
  inline("[data-lastfm]").click();
  await click("[data-mode=file]");
  q("#paste").value = "Artist,Track\n" + "Artist,Track 2\n".repeat(12);
  await click("[data-import]");
  await wait(() => !q(".lastfm"));
  assert.equal(inline(".songs b").textContent, "Track <2>");
  assert.equal(inline(".reason").textContent, "Last.fm · 12 plays");
  await act(open);
  assert.equal(q(".track b").textContent, "Track <2>");
  await click('[data-uri="spotify:track:2"]');
  await click("[data-do=lastfm]");
  await click("[data-mode=file]");
  q("#paste").value = "not a scrobble file";
  await click("[data-import]");
  assert.match(q(".lastfm [role=alert]").textContent, /CSV/);
  assert.match(q("[data-file] strong").textContent, /12 scrobbles/);
  await click("[data-remove]");
  await wait(() => !q(".lastfm"));
  assert.equal(q(".track b").textContent, "Track <3>");
  assert.equal(q('[data-uri="spotify:track:2"]').checked, false);
  assert.equal(calls.length, 0);
});

test("listening is opt-in, persists across Spotify restarts and deletes separately from imports", async (t) => {
  const { w, q, wait, click, act, open, calls } = await fixture(t);
  let sample,
    now = 100000,
    position = 0;
  const schedule = w.setInterval.bind(w);
  w.setInterval = (fn, ms) => {
    if (ms === 1000) {
      sample = fn;
      return 99;
    }
    return schedule(fn, ms);
  };
  w.Date.now = () => now;
  Object.assign(w.Spicetify.Player, {
    getProgress: () => position,
    getDuration: () => 180000,
    isPlaying: () => true,
  });
  await act(open);
  await click("[data-do=lastfm]");
  assert.equal(q("[data-listen]").textContent, "Enable local learning");
  assert.equal(sample, undefined);
  await click("[data-listen]");
  await wait(() => !q(".lastfm"));
  sample();
  for (let i = 0; i < 31; i++) {
    now += 1000;
    position += 1000;
    sample();
  }
  await click("[data-do=lastfm]");
  assert.match(q("[data-live]").textContent, /1 event/);
  await click("[data-mode=file]");
  q("#paste").value = "Artist,Track\nArtist,Track 2";
  await click("[data-import]");
  await wait(() => !q(".lastfm"));
  const second = await fixture(t, w.indexedDB);
  await second.act(second.open);
  await second.click("[data-do=lastfm]");
  assert.match(second.q("[data-live]").textContent, /1 event/);
  await second.click("[data-listen]");
  await second.wait(() => !second.q(".lastfm"));
  const third = await fixture(t, w.indexedDB);
  await third.act(third.open);
  await third.click("[data-do=lastfm]");
  assert.equal(third.q("[data-listen]").textContent, "Enable local learning");
  assert.match(third.q("[data-file]").textContent, /1 scrobble/);
  assert.equal(calls.length, 0);
});
