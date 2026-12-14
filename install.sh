#!/usr/bin/env bash
# Install or update a per-user release, keeping the current version until verification succeeds.
set -euo pipefail
umask 022
fail() { printf 'Ryoni: %s\n' "$*" >&2; exit 1; }
[[ $EUID != 0 ]] || fail "Run as your desktop user, without sudo."
[[ $(uname -sm) == 'Linux x86_64' ]] || fail "This release requires Linux x86-64."
data="${XDG_DATA_HOME:-$HOME/.local/share}"
data=${data%/}
base="$data/ryoni"
bin="$HOME/.local/bin"
entry="$data/applications/ryoku-ryoni.desktop"
icon="$data/icons/hicolor/256x256/apps/ryoni.png"
current="$base/app"
links=(ryoni ryoku-ryoni ryoku-ryoni-engine)
target() { if [[ $1 == ryoku-ryoni-engine ]]; then echo "$current/bin/$1"; else echo "$current/bin/ryoku-ryoni"; fi; }
owned_link() {
    local link="$bin/$1" expected
    [[ -n $old && -L $link ]] || return 1
    expected=$(target "$1")
    # A relative link or one pinned to the active release can name the same binary.
    [[ $(readlink -e -- "$link") == "$old/bin/${expected##*/}" ]]
}
check_links() {
    local name
    for name in "${links[@]}"; do
        if [[ -e $bin/$name || -L $bin/$name ]]; then
            owned_link "$name" || fail "Existing $bin/$name would be overwritten. Left it in place. Use the original install method and XDG_DATA_HOME."
        fi
    done
}
refresh() {
    if command -v update-desktop-database >/dev/null; then update-desktop-database "$data/applications" || true; fi
}
owned() { [[ -f $entry ]] && grep -Fqx 'X-Ryoni-Installer=user' "$entry"; }
[[ $base == /* && $base != *[$'\r\n"%`$\\']* ]] || fail "Use an absolute data directory without special characters."
[[ ! -L $base/releases ]] || fail "Cannot verify the release directory at $base/releases."
if [[ -d $base ]]; then
    exec 9< "$base"
    flock -n 9 || fail "Another installation is in progress."
fi
old=
if [[ -e $current || -L $current ]]; then
    [[ -L $current && -f $base/.installed && ! -L $base/.installed ]] || fail "An existing $current is not managed by this installer."
    old=$(readlink -e -- "$current" || :)
    [[ -d $old && ${old%/*} -ef $base/releases && ${old##*/} =~ ^[0-9]+\.[0-9]+\.[0-9]+-[0-9a-f]{16}$ ]] ||
        fail "Cannot verify the installed release at $current. Leave the launcher in place and check the original installation."
fi
previous="$base/.previous"
retire_previous() {
    local path
    [[ -L $previous ]] || return 0
    path=$(readlink -e -- "$previous" || :)
    if [[ -d $path && ${path%/*} -ef $base/releases && ${path##*/} =~ ^[0-9]+\.[0-9]+\.[0-9]+-[0-9a-f]{16}$ &&
          $path != "$old" && ! $path -ef $current ]]; then
        rm -rf -- "$path"
    fi
    rm -f -- "$previous"
}
if [[ ${1:-} == --remove ]]; then
    [[ -n $old ]] || fail "No per-user installation found."
    if command -v systemctl >/dev/null && [[ $(systemctl --user show -p FragmentPath --value ryoni-runtime.service 2>/dev/null || :) == "$base/"* ]]; then
        systemctl --user disable --now ryoni-runtime.service
    fi
    if [[ -x $current/bin/ryoku-ryoni-engine ]]; then "$current/bin/ryoku-ryoni-engine" stop; fi
    launchers=()
    for name in "${links[@]}"; do
        if owned_link "$name"; then launchers+=("$bin/$name"); fi
    done
    if (( ${#launchers[@]} )); then rm -- "${launchers[@]}"; fi
    if owned; then rm -f -- "$entry" "$icon"; fi
    retire_previous
    rm -f -- "$current" "$base/.installed" "$base/.ryoni-update.tar.gz"
    rm -rf -- "$old"
    rmdir -- "$base/releases" 2>/dev/null || true
    if [[ -f $base/omp/omp ]]; then rm -- "$base/omp/omp"; fi
    refresh
    echo "Removed Ryoni. Your workspace and settings are preserved."
    exit 0
fi
updating=false
if [[ ${1:-} == --update ]]; then
    [[ $# == 5 && -n $old && $old == "$3" && $5 =~ ^[0-9a-f]{64}$ ]] || fail "The active installation changed. Reopen Ryoni."
    updating=true
else
    [[ $# == 0 || ( $# == 2 && $1 == --archive ) ]] || fail "Usage: install.sh [--remove | --archive FILE]"
fi
for tool in sha256sum tar gzip flock curl git ffmpeg ffprobe gio xdg-open openssl; do
    command -v "$tool" >/dev/null || fail "Install $tool with your package manager first."
done
[[ ! -e $entry ]] || owned || fail "An existing desktop entry is managed separately at $entry."
[[ ! -e /opt/ryoni/bin/ryoku-ryoni ]] || fail "Use Ryoku Hub to manage the system installation."
check_links
mkdir -p "$base/releases" "$bin" "${entry%/*}" "${icon%/*}"
stage=$(mktemp -d "$base/.setup.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
asset=ryoni-linux-x86_64.tar.gz
url=https://github.com/Ryoku-dev/ryoni/releases/latest/download
if $updating; then
    archive="$stage/$asset"
    cp --reflink=auto -- "$2" "$archive"
    printf '%s  %s\n' "$5" "$asset" > "$stage/checksum"
elif [[ $# == 2 ]]; then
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
if $updating; then
    installed=${old##*/}
    installed=${installed%-*}
    [[ $version == "$4" && $version != "$installed" && $(printf '%s\n' "$installed" "$version" | sort -V | tail -1) == "$version" ]] ||
        fail "The release does not match the requested update."
    [[ -x $app/bin/ryoku-ryoni-engine && -s $app/desktop/dist-electron/main.mjs && -s $app/engine/dist/server.mjs &&
       -s $app/desktop/dist/index.html && -s $app/ryoni.png && -s $app/ryoku-ryoni.desktop ]] || fail "Incomplete release."
fi
"$app/runtime/omp" --version
"$app/runtime/prowl" --version
"$app/runtime/rtk" --version
ELECTRON_RUN_AS_NODE=1 "$app/electron/electron" -p 'process.versions.electron' >/dev/null || fail "Install Electron's desktop libraries."
installPath="$base/releases/$version-${digest:0:16}"
# A different installer may have claimed a launcher during the download.
check_links
[[ -z $old || $(readlink -e -- "$current") == "$old" ]] || fail "The active installation changed."
[[ ! -L $installPath ]] || fail "An existing $installPath is a symbolic link."
if $updating && [[ -e $installPath ]]; then fail "The new release directory already exists."; fi
if [[ -e $previous && ! -L $previous ]]; then fail "Unexpected previous release marker."; fi
{
    while IFS= read -r row; do
        case "$row" in
          Exec=*) printf 'Exec="%s/bin/ryoku-ryoni" %%u\n' "$current";;
          TryExec=*) printf 'TryExec=%s/bin/ryoku-ryoni\n' "$current";;
          *) printf '%s\n' "$row";;
        esac
    done < "$app/ryoku-ryoni.desktop"
    echo X-Ryoni-Installer=user
} > "$stage/entry"
install -m644 "$app/ryoni.png" "$stage/icon"
if [[ ! -d $installPath ]]; then mv -- "$app" "$installPath"; fi
ln -s "$installPath" "$stage/app"
mv -Tf "$stage/app" "$current"
touch "$base/.installed"
for name in "${links[@]}"; do ln -sfn "$(target "$name")" "$bin/$name"; done
mv -Tf "$stage/icon" "$icon"
mv -f "$stage/entry" "$entry"
if [[ -n $old && ! $old -ef $installPath ]]; then
    # Older service registrations can point into a specific release. Keep them on the stable launcher.
    unit=ryoni-runtime.service
    userUnits="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
    for link in "$userUnits/$unit" "$userUnits/default.target.wants/$unit"; do
        if [[ -L $link && $link -ef $old/units/$unit ]]; then
            ln -sfn "$current/units/$unit" "$link"
        fi
    done
    retire_previous
    if $updating; then
        # The current Electron process and engine still have open files in this release.
        ln -s "$old" "$previous"
    else
        rm -rf -- "$old"
    fi
fi
refresh
printf 'Ryoni v%s installed. Open Ryoni from the app launcher.\n' "$version"
