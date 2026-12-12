#!/usr/bin/env bash
# Install or update a per-user release, keeping the current version until verification succeeds.
set -euo pipefail
umask 022
fail() { printf 'Ryoni: %s\n' "$*" >&2; exit 1; }
[[ $EUID != 0 ]] || fail "Run as your desktop user, without sudo."
[[ $(uname -sm) == 'Linux x86_64' ]] || fail "This release requires Linux x86-64."
data="${XDG_DATA_HOME:-$HOME/.local/share}"
base="$data/ryoni"
bin="$HOME/.local/bin"
entry="$data/applications/ryoku-ryoni.desktop"
icon="$data/icons/hicolor/256x256/apps/ryoni.png"
current="$base/app"
links=(ryoni ryoku-ryoni ryoku-ryoni-engine)
target() { if [[ $1 == ryoku-ryoni-engine ]]; then echo "$current/bin/$1"; else echo "$current/bin/ryoku-ryoni"; fi; }
refresh() {
    if command -v update-desktop-database >/dev/null; then update-desktop-database "$data/applications" || true; fi
}
owned() { [[ -f $entry ]] && grep -Fqx 'X-Ryoni-Installer=user' "$entry"; }
if [[ ${1:-} == --remove ]]; then
    [[ -L $current && -f $base/.installed ]] || fail "No per-user installation found."
    if command -v systemctl >/dev/null && [[ $(systemctl --user show -p FragmentPath --value ryoni-runtime.service 2>/dev/null || :) == "$base/"* ]]; then
        systemctl --user disable --now ryoni-runtime.service
    fi
    if [[ -x $current/bin/ryoku-ryoni-engine ]]; then "$current/bin/ryoku-ryoni-engine" stop; fi
    for name in "${links[@]}"; do
        if [[ -L $bin/$name && $(readlink "$bin/$name") == "$(target "$name")" ]]; then rm -- "$bin/$name"; fi
    done
    if owned; then rm -f -- "$entry" "$icon"; fi
    rm -f -- "$current" "$base/.installed"
    rm -rf -- "$base/releases"
    if [[ -f $base/omp/omp ]]; then rm -- "$base/omp/omp"; fi
    refresh
    echo "Removed Ryoni. Your workspace and settings are preserved."
    exit 0
fi
[[ $# == 0 || ( $# == 2 && $1 == --archive ) ]] || fail "Usage: install.sh [--remove | --archive FILE]"
[[ $base == /* && $base != *[$'\r\n"%`$\\']* ]] || fail "Use an absolute data directory without special characters."
for tool in sha256sum tar gzip flock curl git ffmpeg ffprobe gio xdg-open openssl; do
    command -v "$tool" >/dev/null || fail "Install $tool with your package manager first."
done
[[ ! -e $entry ]] || owned || fail "An existing desktop entry is managed separately at $entry."
[[ ! -e /opt/ryoni/bin/ryoku-ryoni ]] || fail "Use Ryoku Hub to manage the system installation."
[[ ! -e $current || ( -L $current && -f $base/.installed ) ]] || fail "An existing $current is not managed by this installer."
for name in "${links[@]}"; do
    if [[ -e $bin/$name || -L $bin/$name ]]; then
        [[ -L $bin/$name && $(readlink "$bin/$name") == "$(target "$name")" ]] || fail "Existing $bin/$name would be overwritten."
    fi
done
mkdir -p "$base/releases" "$bin" "${entry%/*}" "${icon%/*}"
stage=$(mktemp -d "$base/.setup.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
asset=ryoni-linux-x86_64.tar.gz
url=https://github.com/Ryoku-dev/ryoni/releases/latest/download
if [[ $# == 2 ]]; then
    archive="$(realpath -- "$2")"
    cp -- "$archive.sha256" "$stage/checksum"
else
    archive="$stage/$asset"
    for file in "$asset.sha256" "$asset"; do
        curl --proto '=https' --proto-redir '=https' -fLsS --retry 3 "$url/$file" -o "$stage/$file"
    done
    mv "$stage/$asset.sha256" "$stage/checksum"
fi
read -r digest filename < "$stage/checksum"
[[ $digest =~ ^[0-9a-f]{64}$ && $filename == "$asset" ]] || fail "Invalid checksum file."
[[ $(sha256sum < "$archive" | cut -c1-64) == "$digest" ]] || fail "Checksum mismatch. Your installed version is unchanged."
tar --no-same-owner -xzf "$archive" -C "$stage"
app="$stage/ryoni"
version=$("$app/runtime/node" -p 'require(process.argv[1]).version' "$app/desktop/package.json")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && -x $app/bin/ryoku-ryoni && -x $app/electron/electron ]] || fail "Incomplete release."
"$app/runtime/omp" --version
"$app/runtime/prowl" --version
ELECTRON_RUN_AS_NODE=1 "$app/electron/electron" -p 'process.versions.electron' >/dev/null || fail "Install Electron's desktop libraries."
installPath="$base/releases/$version-${digest:0:16}"
if [[ ! -d $installPath ]]; then mv -- "$app" "$installPath"; fi
old=$(readlink "$current" || :)
ln -s "$installPath" "$stage/app"
mv -Tf "$stage/app" "$current"
touch "$base/.installed"
for name in "${links[@]}"; do ln -sfn "$(target "$name")" "$bin/$name"; done
install -m644 "$current/ryoni.png" "$icon"
{
    while IFS= read -r row; do
        case "$row" in
          Exec=*) printf 'Exec="%s/bin/ryoku-ryoni" %%u\n' "$current";;
          TryExec=*) printf 'TryExec=%s/bin/ryoku-ryoni\n' "$current";;
          *) printf '%s\n' "$row";;
        esac
    done < "$current/ryoku-ryoni.desktop"
    echo X-Ryoni-Installer=user
} > "$stage/entry"
mv -f "$stage/entry" "$entry"
if [[ $old == "$base/releases/"* && $old != "$installPath" && ${old##*/} =~ ^[0-9]+\.[0-9]+\.[0-9]+-[0-9a-f]{16}$ ]]; then
    rm -rf -- "$old"
fi
refresh
printf 'Ryoni v%s installed. Open Ryoni from the app launcher.\n' "$version"
