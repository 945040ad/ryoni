#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
export HOME="$work/test user"
export XDG_STATE_HOME="$HOME/.local/state" XDG_DATA_HOME="$HOME/.local/share" XDG_RUNTIME_DIR="$work/run"
export XDG_CONFIG_HOME="$HOME/.config" XDG_CACHE_HOME="$HOME/.cache" DBUS_SESSION_BUS_ADDRESS="unix:path=$work/no-bus"
unset OMP_PROFILE PI_PROFILE PI_CODING_AGENT_DIR PI_CONFIG_DIR RYONI_ENGINE_HOME RYONI_TUNNEL_SOCKET
export PROWL_BRAIN_HOME="$XDG_DATA_HOME/prowl-agent/brain"
mkdir -m700 "$HOME" "$XDG_RUNTIME_DIR"
engine="$HOME/.local/bin/ryoku-ryoni-engine"
cleanup() {
  if [[ -x $engine ]]; then "$engine" stop || true; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
archive=${1:-"$PWD/out/ryoni-linux-x86_64.tar.gz"}
bash install.sh --archive "$archive"
desktop-file-validate "$XDG_DATA_HOME/applications/ryoku-ryoni.desktop"
[[ -x $HOME/.local/bin/ryoni ]]
(
  mkdir "$work/example"
  cd "$work/example"
  prowl="$XDG_DATA_HOME/ryoni/app/runtime/prowl"
  printf 'module example.org/smoke\n' > go.mod
  printf 'package example\nfunc Greet() string {return "Hello"}\n' > main.go
  "$prowl" find Greet --format json | jq -e 'any(.[]; .file == "main.go" and .name == "Greet")'
  [[ ! -e .prowl ]]
)
printf '%s' '{"op":"prowl-overview","refresh":true}' | "$engine" rpc | jq -e '
  any(.prowlOverview.projects[]; .name == "example" and .indexed and .policy.memory == true)'
expected='["controller"]'
if [[ -x $(type -P ryoku-shell) ]]; then expected='["controller","doctor"]'; fi
"$engine" get | jq -e --argjson bots "$expected" '(.workspace.bots | map(.id)) == $bots and .workspace.tasks == [] and .workspace.routines == []'
printf '%s' '{"op":"omp-library","kind":"skills"}' | "$engine" rpc > "$work/library.json"
jq -e --arg preset "$(cut -d' ' -f2- skills/preset)" '
  ([.ompLibrary.skills[] | select(.origin == "preinstalled" and .starter) | .name] | sort)
  == ($preset | [splits("\\s+")] | sort)' "$work/library.json"
pony=$(jq -er '.ompLibrary.skills[] | select(.name == "ponytail").id' "$work/library.json")
jq -nc --arg id "$pony" '{op:"omp-skill-detail",id:$id}' | "$engine" rpc > "$work/detail.json"
jq -e '.ompSkillDetail.selected.editable and .ompSkillDetail.selected.version == 1' "$work/detail.json"
jq -c --arg id "$pony" '.ompSkillDetail.selected |
  {op:"omp-skill-save",id:$id,file:.path,revision,text:(.text + "\nOwner preference\n")}' "$work/detail.json" | "$engine" rpc > "$work/edit.json"
jq -e '.ompSkillDetail.selected.version == 2 and .ompSkillDetail.history[0].change == "edited"' "$work/edit.json"
jq -c --arg id "$pony" '.ompSkillDetail |
  {op:"omp-skill-restore",id:$id,file:.selected.path,revision:.selected.revision,version:.history[-1].id}' "$work/edit.json" |
  "$engine" rpc | jq -e '.ompSkillDetail.history[0].change == "restored"'
cmp skills/ponytail/SKILL.md "$HOME/.omp/profiles/ryoni/agent/skills/ponytail/SKILL.md"
"$engine" stop
app="$XDG_DATA_HOME/ryoni/app"
bash release/toolkit.sh "$app" "$work"
"$app/runtime/node" release/ryoni-smoke.mjs "$app"
skill="$HOME/.omp/profiles/ryoni/agent/skills/ryoni-file-care/SKILL.md"
echo "Owner edit" >> "$skill"
rm "$HOME/.omp/profiles/ryoni/agent/skills/ryoni-debug/SKILL.md"
cp "$archive.sha256" "$work/bad.sha256"
echo "invalid" > "$work/bad"
if bash install.sh --archive "$work/bad"; then exit 1; fi
[[ -x $engine ]]
# The same owned binaries may be spelled as relative or resolved paths.
bin="$HOME/.local/bin"
ln -sfn ../share/ryoni/app/bin/ryoku-ryoni "$bin/ryoni"
ln -sfn "$(readlink -e "$bin/ryoku-ryoni")" "$bin/ryoku-ryoni"
XDG_DATA_HOME="$XDG_DATA_HOME/" bash install.sh --archive "$archive"
[[ -x $bin/ryoni && $bin/ryoni -ef $bin/ryoku-ryoni ]]
"$engine" ensure
grep -q "Owner edit" "$skill"
[[ ! -e "$HOME/.omp/profiles/ryoni/agent/skills/ryoni-debug/SKILL.md" ]]
current="$XDG_DATA_HOME/ryoni/app"
active=$(readlink -e "$current")
conflict() {
  if bash install.sh --archive "$archive" > "$work/conflict" 2>&1; then exit 1; fi
  grep -Fq "Existing $bin/ryoni would be overwritten" "$work/conflict"
  [[ $(readlink -e "$current") == "$active" ]]
}
# Exercise the refusal path independently of the happy-path migration.
mv "$bin/ryoni" "$work/owned"
printf 'another program\n' > "$bin/ryoni"
conflict
grep -Fxq 'another program' "$bin/ryoni"
mv "$bin/ryoni" "$work/other"
ln -s "$work/other" "$bin/ryoni"
conflict
[[ $(readlink "$bin/ryoni") == "$work/other" ]]
mv "$work/other" "$work/unavailable"
conflict
[[ -L $bin/ryoni && ! -e $bin/ryoni ]]
mv -Tf "$work/owned" "$bin/ryoni"
# Exercise the exact install mode used by a desktop with a verified download.
"$engine" background check-update
"$engine" background finish-update
version=$(jq -r .version "$current/desktop/package.json")
read -r digest _ < "$archive.sha256"
old="$XDG_DATA_HOME/ryoni/releases/0.0.0-1234567890abcdef"
mv "$active" "$old"
ln -sfn "$old" "$current"
unit=ryoni-runtime.service
mkdir -p "$XDG_CONFIG_HOME/systemd/user"
ln -s "$old/units/$unit" "$XDG_CONFIG_HOME/systemd/user/$unit"
if bash "$old/release/install.sh" --update "$work/bad" "$old" "$version" "$digest"; then exit 1; fi
if bash "$old/release/install.sh" --update "$archive" "$active" "$version" "$digest"; then exit 1; fi
[[ $(readlink -e "$current") == "$old" ]]
bash "$old/release/install.sh" --update "$archive" "$old" "$version" "$digest"
[[ $(readlink -e "$current") == "$active" && $XDG_DATA_HOME/ryoni/.previous -ef $old ]]
[[ $XDG_CONFIG_HOME/systemd/user/$unit -ef $active/units/$unit ]]
grep -q "Owner edit" "$skill"
"$engine" ensure
bash install.sh --remove
[[ ! -e $old && ! -e $active ]]
[[ ! -L $engine && ! -L $bin/ryoni && ! -L $bin/ryoku-ryoni ]]
[[ ! -e $XDG_DATA_HOME/applications/ryoku-ryoni.desktop && -e $skill ]]
echo "Clean install, engine, damaged download, reinstall, in-app update and removal passed."
