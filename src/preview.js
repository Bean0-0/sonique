import { art, esc } from "./markup.js";
import { isTrack } from "./spotify.js";
import css from "./preview.css";

// Both surfaces control the same Spotify player. A timer only owns playback
// started here, and loses ownership if the listener pauses or skips.
export function createPreviews(S) {
  const player = S.Player;
  let pending, active, timer;
  const playing = () =>
    player.data?.item && player.isPlaying?.() ? player.data.item.uri : "";
  function update(button) {
    const uri = button.dataset.preview;
    const on = playing() === uri;
    const label =
      pending === uri
        ? "Starting preview"
        : on
          ? "Pause"
          : "Preview for 30 seconds in Spotify";
    button.dataset.playing = String(on);
    button.disabled = !!pending;
    button.title = label;
    button.setAttribute("aria-label", label + " · " + button.dataset.name);
  }
  function sync() {
    if (
      active &&
      (playing() !== active.uri ||
        (active.id && player.data?.playbackId !== active.id))
    ) {
      clearTimeout(timer);
      active = null;
    }
    for (const id of ["sonique-extension", "sonique-playlist"]) {
      document
        .getElementById(id)
        ?.shadowRoot?.querySelectorAll("[data-preview]")
        .forEach(update);
    }
  }
  function failed() {
    S.showNotification("Sonique couldn’t play this preview in Spotify.", true);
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
      // Spotify may resolve the command before publishing the new player state.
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
      }, 30000);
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
    style.textContent = css;
    root.append(style);
    root.addEventListener(
      "click",
      (event) => {
        const button = event.target.closest("[data-preview]");
        if (!button) return;
        event.stopPropagation();
        toggle(button.dataset.preview);
      },
      true,
    );
  }
  function button(track) {
    if (
      !player.playUri ||
      !player.isPlaying ||
      !player.pause ||
      !isTrack(track.uri)
    )
      return art(track);
    return `<button type="button" class="preview" data-preview="${esc(track.uri)}" data-name="${esc(track.name)}">${art(track)}<svg viewBox="0 0 24 24" aria-hidden="true"><path class="play" d="M7 4v16l13-8z"/><path class="pause" d="M5 4h5v16H5zm9 0h5v16h-5z"/></svg></button>`;
  }
  return { attach, button, sync, previewing: () => !!(pending || active) };
}
