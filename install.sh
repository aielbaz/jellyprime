#!/bin/sh
# Installs JellyPrime into Jellyfin's web client. Safe to run again: Jellyfin
# updates replace the web client, so run it after each one, or at every start.
#
#   install.sh             install or update
#   install.sh uninstall   remove
#
# JELLYFIN_WEB overrides where the web client is.
set -eu

# In linuxserver's custom-cont-init.d this script sits alone, so look in /config too.
HERE=$(cd "$(dirname "$0")" && pwd)
for SRC in "$HERE/theme" /config/jellyprime/theme ""; do
    [ -n "$SRC" ] && [ -f "$SRC/jellyprime.js" ] && break
done

for WEB in "${JELLYFIN_WEB:-}" /usr/share/jellyfin/web /jellyfin/jellyfin-web /usr/lib/jellyfin/bin/jellyfin-web ""; do
    [ -n "$WEB" ] && [ -f "$WEB/index.html" ] && break
done

# Never stop the container from starting: report the problem and leave quietly.
[ -n "$WEB" ] || { echo "[jellyprime] web client not found, set JELLYFIN_WEB"; exit 0; }
[ -w "$WEB/index.html" ] || { echo "[jellyprime] cannot write to $WEB, run as root"; exit 0; }

page=$(mktemp)
trap 'rm -f "$page"' EXIT

if [ "${1:-}" = uninstall ]; then
    sed 's#<script [^>]*data-jellyprime[^>]*></script>##g' "$WEB/index.html" > "$page"
    cat "$page" > "$WEB/index.html"
    rm -f "$WEB/ui/jellyprime.css" "$WEB/ui/jellyprime.js" "$WEB/ui/figtree.woff2"
    rmdir "$WEB/ui" 2>/dev/null || true
    echo "[jellyprime] removed. Take the @import line out of Custom CSS code too."
    exit 0
fi

[ -n "$SRC" ] || { echo "[jellyprime] theme files not found"; exit 0; }
mkdir -p "$WEB/ui"
for f in jellyprime.css jellyprime.js figtree.woff2; do
    cp -f "$SRC/$f" "$WEB/ui/$f"
    chmod 644 "$WEB/ui/$f"
done
version=$(cksum "$SRC/jellyprime.js" | cut -d' ' -f1)
sed -e 's#<script [^>]*data-jellyprime[^>]*></script>##g' \
    -e "s#</body>#<script src=\"ui/jellyprime.js?v=$version\" defer data-jellyprime></script></body>#" "$WEB/index.html" > "$page"
grep -q data-jellyprime "$page" || { echo "[jellyprime] could not edit index.html"; exit 0; }
cat "$page" > "$WEB/index.html"
echo "[jellyprime] installed in $WEB"
