#!/usr/bin/env bash
# Verify the release boundary with the actual v0.1.1 installer and Linux payload.
set -euo pipefail
cd "$(dirname "$0")/.."
asset=ryoni-linux-x86_64.tar.gz
archive=${1:-"$PWD/out/$asset"}
work=$(mktemp -d)
home="$work/test user"
data="$home/.local/share"
app="$data/ryoni/app"
bin="$home/.local/bin"
engine="$app/bin/ryoku-ryoni-engine"
mkdir -m700 "$home" "$work/run"

# Use the per-user defaults, even on a developer machine with XDG or OMP overrides.
run() {
    env -i PATH=/usr/bin:/bin HOME="$home" XDG_RUNTIME_DIR="$work/run" LANG=C.UTF-8 "$@"
}
cleanup() {
    if [[ -x $engine ]]; then run "$engine" stop || true; fi
    rm -rf -- "$work"
}
trap cleanup EXIT

for file in install.sh "$asset"; do
    if [[ -n ${RYONI_V011_DIR:-} ]]; then
        cp -- "$RYONI_V011_DIR/$file" "$work/$file"
    else
        curl --proto '=https' --proto-redir '=https' -fLsS --retry 3 \
          "https://github.com/Ryoku-dev/ryoni/releases/download/ryoni-v0.1.1/$file" -o "$work/$file"
    fi
done
(
    cd "$work"
    echo '7d3ea48a26ffabf9e3a8cf2371e86b4d0f6f08edd922d17b97200a1bea1ebc51  install.sh' | sha256sum -c -
    echo "30faaecbc0d973e4d9eb286339b71dc3bce4da095e636a58d9fa3332e1c383f1  $asset" > "$asset.sha256"
    # The old installer verifies its archive against the pinned digest.
    run bash install.sh --archive "$PWD/$asset"
)
[[ $(jq -r .version "$app/desktop/package.json") == 0.1.1 ]]
old=$(readlink -e "$app")
original=$(readlink "$bin/ryoni")
[[ $original == "$app/bin/ryoku-ryoni" ]]
printf '%s' '{"op":"draft","botId":"controller","text":"Keep this unsent draft"}' | run "$engine" rpc >/dev/null
run "$engine" stop
skill="$home/.omp/profiles/ryoni/agent/skills/ryoni-file-care/SKILL.md"
echo "Owner edit" >> "$skill"
skills="$home/.omp/profiles/ryoni/agent/skills"
rm -r "$skills/ryoni-plan-work"
mkdir "$skills/ryoni-review"
printf '%s\n' --- 'name: ryoni-review' 'description: Personal review' --- 'Owner review' > "$skills/ryoni-review/SKILL.md"

# A different XDG root must not claim these launchers or create a second install.
if run env XDG_DATA_HOME="$work/other" bash install.sh --archive "$archive" > "$work/conflict" 2>&1; then exit 1; fi
grep -Fq "Existing $bin/ryoni would be overwritten" "$work/conflict"
[[ ! -e $work/other && $(readlink "$bin/ryoni") == "$original" && $(readlink -e "$app") == "$old" ]]

# Upgrade using the exact links and XDG defaults written by the old installer.
run bash install.sh --archive "$archive"
read -r digest _ < "$archive.sha256"
version=$(jq -r .version "$app/desktop/package.json")
[[ $(readlink "$app") == "$data/ryoni/releases/$version-${digest:0:16}" && ! -e $old ]]
[[ -x $bin/ryoni && $bin/ryoni -ef $app/bin/ryoku-ryoni ]]
desktop-file-validate "$data/applications/ryoku-ryoni.desktop"
run "$bin/ryoku-ryoni-engine" get | jq -e 'any(.workspace.threads[]; .botId == "controller" and .draft == "Keep this unsent draft")'
printf '%s' '{"op":"omp-library","kind":"skills"}' | run "$engine" rpc | jq -e '
  .ompLibrary.skills | any(.name == "ponytail" and .origin == "preinstalled")
    and any(.name == "ryoni-review" and .origin == "profile")'
run "$engine" stop
grep -q "Owner edit" "$skill"
[[ ! -e "$skills/ryoni-plan-work" ]]
cmp "$skills/ponytail/SKILL.md" skills/ponytail/SKILL.md
cmp "$skills/ryoni-debug/SKILL.md" skills/ryoni-debug/SKILL.md
cmp "$skills/ryoni-browser/SKILL.md" skills/ryoni-browser/SKILL.md
grep -Fxq "Owner review" "$skills/ryoni-review/SKILL.md"
echo "v0.1.1 to v$version passed. Draft, skill edits, removals and personal overrides preserved."
