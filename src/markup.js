export const logo =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="6" cy="5" r="2.6"/><circle cx="6" cy="19" r="2.6"/><circle cx="18" cy="5" r="2.6"/><path d="M6 8v8M18 8c0 6-12 3-12 8"/></svg>';
export const closeIcon =
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m2 2 12 12M14 2 2 14"/></svg>';
export const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export const option = (value, label, current) =>
  '<option value="' +
  esc(value) +
  '" ' +
  (value === current ? "selected" : "") +
  ">" +
  esc(label) +
  "</option>";
export const stamp = (t) =>
  new Date(t).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export const art = (t) =>
  /^https:\/\/(?:i|image-cdn)\.scdn\.co\//.test(t.image)
    ? '<img alt="" class="art" loading="lazy" src="' + esc(t.image) + '">'
    : '<span class="art">♪</span>';
export const title = (t) =>
  '<span class="grow"><b class="cut">' +
  esc(t.name) +
  '</b><small class="cut">' +
  esc(t.artists.join(", ")) +
  "</small></span>";
