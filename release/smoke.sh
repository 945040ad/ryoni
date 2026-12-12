#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
export HOME="$work/test user"
export XDG_STATE_HOME="$HOME/.local/state" XDG_DATA_HOME="$HOME/.local/share" XDG_RUNTIME_DIR="$work/run"
unset OMP_PROFILE PI_PROFILE PI_CODING_AGENT_DIR PI_CONFIG_DIR RYONI_ENGINE_HOME RYONI_TUNNEL_SOCKET
export PROWL_BRAIN_HOME="$XDG_DATA_HOME/prowl-agent/brain"
mkdir -m700 "$HOME" "$XDG_RUNTIME_DIR"
engine="$HOME/.local/bin/ryoku-ryoni-engine"
cleanup() {
  if [[ -x $engine ]]; then "$engine" stop || true; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
archive="$PWD/out/ryoni-linux-x86_64.tar.gz"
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
"$engine" get | jq -e '(.workspace.bots | map(.id)) == ["controller"] and .workspace.tasks == [] and .workspace.routines == []'
printf '%s' '{"op":"omp-library","kind":"skills"}' | "$engine" rpc | jq -e '
  [.ompLibrary.skills[] | select(.origin == "preinstalled" and (.name | startswith("ryoni-"))) | .name] | sort
  == ["ryoni-file-care","ryoni-plan-work","ryoni-project-tour"]'
"$engine" stop
skill="$HOME/.omp/profiles/ryoni/agent/skills/ryoni-file-care/SKILL.md"
echo "Owner edit" >> "$skill"
cp "$archive.sha256" "$work/bad.sha256"
echo "invalid" > "$work/bad"
if bash install.sh --archive "$work/bad"; then exit 1; fi
[[ -x $engine ]]
bash install.sh --archive "$archive"
"$engine" ensure
grep -q "Owner edit" "$skill"
bash install.sh --remove
[[ ! -e $engine && ! -e $XDG_DATA_HOME/applications/ryoku-ryoni.desktop && -e $skill ]]
echo "Clean install, engine, damaged download, reinstall and removal passed."
