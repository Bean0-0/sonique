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
async function fixture(t) {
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
    indexedDB: new IDBFactory(),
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
      Player: { data: { item: row(1) } },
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
