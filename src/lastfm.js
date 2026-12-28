import { parseScrobbles, profileStore, rankScrobbles } from "./scrobbles.js";
import { localListening } from "./listening.js";
import { closeIcon } from "./markup.js";

const maxSize = 32 * 1024 * 1024;

export async function lastfmSettings(root, S, previewing) {
  const user = S.Platform.username;
  const local = await localListening(S, previewing);
  let profile;
  try {
    const saved = await profileStore(user);
    // Retire credentials from the unreleased username-sync build.
    if (saved?.apiKey) await profileStore(user, null);
    else profile = saved;
  } catch {
    // Spotify sometimes blocks local storage. Ordinary suggestions still work.
  }
  let imported = rankScrobbles(profile);
  const settings = {
    rank(track, anchors) {
      const history = local.rank?.(track, anchors);
      const fm = imported?.(track, anchors);
      if (!history) return fm;
      if (!fm) return history;
      const score = Math.min(9, fm.score + history.score);
      return {
        score,
        together: history.together || fm.together,
        reason:
          history.score < 0 || history.score > fm.score
            ? history.reason
            : "Last.fm · " + fm.reason,
      };
    },
    get label() {
      return local.enabled || profile ? "Personalize ✓" : "Personalize";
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
        <strong>${local.enabled ? "Learning on this device · " + local.count + (local.count === 1 ? " event" : " events") : "Learn from Spotify playback"}</strong>
        <p>Boost recent favorites and artists you play together. Repeated early skips lower a song’s rank. Sonique previews don’t count.</p>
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
      const file = q("input"),
        paste = q("textarea");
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
            q("[data-live] strong").textContent =
              "Learning stopped for this session";
            q("[data-listen]").textContent = "Retry deleting activity";
          }
          q("[role=alert]").textContent = local.needsDeletion
            ? "Couldn’t clear stored activity. Retry before restarting Spotify."
            : "Couldn’t enable learning. Check Spotify’s local storage.";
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
            error.textContent =
              e instanceof SyntaxError
                ? "Couldn’t read the JSON. Check your export."
                : e.message;
            return;
          }
        }
        try {
          await profileStore(user, next);
        } catch {
          dialog.inert = false;
          error.textContent =
            "Couldn’t update Last.fm data. Check Spotify’s local storage.";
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
    },
  };
  return settings;
}
