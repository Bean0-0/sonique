import { parseScrobbles, profileStore, rankScrobbles } from "./scrobbles.js";
import { closeIcon } from "./markup.js";

const maxSize = 32 * 1024 * 1024;

export async function lastfmSettings(root, user) {
  let profile;
  try {
    profile = await profileStore(user);
  } catch {
    // Spotify sometimes blocks local storage. Ordinary suggestions still work.
  }
  const settings = {
    rank: rankScrobbles(profile),
    get label() {
      return profile ? "Last.fm ✓" : "Last.fm";
    },
    open(refresh) {
      const dialog = document.createElement("dialog");
      dialog.className = "lastfm";
      dialog.setAttribute("aria-labelledby", "lastfm-heading");
      dialog.innerHTML = `<header class="row"><h2 id="lastfm-heading">Last.fm listening history</h2>
        <button class="ghost" aria-label="Close Last.fm">${closeIcon}</button></header>
        <section>
        ${profile ? `<strong>${profile.count.toLocaleString()} scrobbles imported</strong>` : ""}
        <p>Boost songs you replay and artists you listen to together. Only play counts and artist pair counts stay on this device, under your Spotify account.</p>
        <label for="scrobbles">Choose a CSV or JSON file</label>
        <input type="file" id="scrobbles" accept=".csv,.json">
        <small>Up to 32 MB. Use Artist and Track columns, with an optional Date, or Last.fm recenttracks JSON.</small>
        <label for="paste">Or paste your scrobbles</label>
        <textarea id="paste" rows="3" spellcheck="false" placeholder="Artist,Track,Date"></textarea>
        <div class="error" role="alert"></div>
        </section><footer>
        <button class="link" data-remove ${profile ? "" : "hidden"}>Remove history</button>
        <button class="primary" data-import>${profile ? "Replace history" : "Import history"}</button>
        </footer>`;
      root.append(dialog);
      const q = (selector) => dialog.querySelector(selector);
      const file = q("input"),
        paste = q("textarea");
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
        settings.rank = rankScrobbles(profile);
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
