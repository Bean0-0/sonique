#!/usr/bin/env bash
# Install the prebuilt extension with the current user's Spicetify configuration.
set -euo pipefail

die() { printf '%s\n' "$*" >&2; exit 1; }
command -v spicetify >/dev/null || die 'Install Spicetify first. See https://spicetify.app/docs/getting-started/'
bundle="$(cd "$(dirname "$0")" && pwd)/sonique.js"
[[ -s "$bundle" ]] || die 'Missing sonique.js. Run this script from a complete Sonique checkout.'
config="$(spicetify -c)"
[[ -f "$config" ]] || die 'Could not find the active Spicetify configuration.'
base="$(dirname "$config")"
extensions="$base/Extensions"
target="$extensions/sonique.js"
mkdir -p "$extensions"
[[ ! -L "$target" ]] || die "Refusing to overwrite a symlink at $target."

enabled() {
  awk -F= '/^[[:space:]]*extensions[[:space:]]*=/ {
    n=split($2, names, /[|]/)
    for (i=1; i<=n; ++i) {
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", names[i])
      if (names[i]==want) found=1
    }
  } END { exit !found }' want="$1" "$config"
}

backup="$(mktemp -d "$base/sonique-backup.XXXXXXXX")"
cp -p "$config" "$backup/"
if [[ -f "$target" ]]; then cp -p "$target" "$backup/"; fi
printf 'Previous configuration saved in %s\n' "$backup"

cp "$bundle" "$target"
if ! enabled sonique.js; then spicetify config extensions sonique.js; fi
enabled sonique.js || die 'Spicetify did not enable Sonique.'
if enabled crate.js && grep -q 'crate-extension' "$extensions/crate.js" 2>/dev/null; then
  spicetify config extensions crate.js-
  if enabled crate.js; then die 'Disable the previous Crate extension before applying Sonique.'; fi
fi
spicetify -n apply
cmp -s "$bundle" "$target" || die 'The installed extension did not match the bundle.'
printf '%s\n' 'Sonique installed. Quit and reopen Spotify, then right-click a song and choose Build with Sonique.'
