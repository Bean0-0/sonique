#!/usr/bin/env bash
# Exercise the installer without modifying a real Spotify installation.
set -euo pipefail
cd "$(dirname "$0")/.."
fixture="$(mktemp -d)"
trap 'rm -rf -- "$fixture"' EXIT
export CONFIG="$fixture/Spicetify Config/config-xpui.ini"
ext="$(dirname "$CONFIG")/Extensions"
mkdir -p "$ext"
cat > "$fixture/spicetify" <<'MOCK'
#!/usr/bin/env bash
set -eu
case "$*" in
  '-c') printf '%s\n' "$CONFIG" ;;
  'config extensions sonique.js') sed 's/$/|sonique.js/' "$CONFIG" > "$CONFIG.next"; mv "$CONFIG.next" "$CONFIG" ;;
  'config extensions crate.js-') sed 's/|crate\.js//g' "$CONFIG" > "$CONFIG.next"; mv "$CONFIG.next" "$CONFIG" ;;
  '-n apply') echo apply >> "$CONFIG.calls" ;;
  *) exit 2 ;;
esac
MOCK
chmod +x "$fixture/spicetify"
export PATH="$fixture:$PATH"
echo "extensions = other.js" > "$CONFIG"
bash install.sh
grep -qx 'extensions = other\.js|sonique\.js' "$CONFIG"
cmp sonique.js "$ext/sonique.js"
echo "extensions = other.js|crate.js" > "$CONFIG"
echo 'id="crate-extension"' > "$ext/crate.js"
bash install.sh
bash install.sh
grep -qx 'extensions = other\.js|sonique\.js' "$CONFIG"
[[ "$(grep -c '^apply$' "$CONFIG.calls")" == 3 ]]
echo 'Installer checks passed.'
