#!/usr/bin/env bash
# Probe the installed OMP runtime over the same RPC interface as project chats.
# The isolated shells expand their own profile variables.
# shellcheck disable=SC2016
set -euo pipefail
app=$(realpath -- "$1")
work=$2
cd "$work/example"
git init -q
touch "sample file.txt"
env -i HOME="$HOME" LANG=C.UTF-8 PATH=/usr/bin:/bin OPENAI_API_KEY=unused-offline \
  bash -euc '
    source "$(dirname "$0")/runtime.sh"
    [[ $(command -v rtk) == "$RYONI_RTK" && $RTK_DB_PATH == "$HOME/.local/share/ryoni/rtk/history.db" ]]
    [[ $RTK_TELEMETRY_DISABLED == 1 && $RTK_RECALL == 0 && $RTK_TEE == 0 ]]
    timeout 30 omp --mode rpc-ui --no-session --no-title --offline --model openai/gpt-4o-mini
  ' "$app/bin/ryoku-ryoni" > "$work/omp.jsonl" <<'RPC'
{"id":"menu","type":"get_available_commands"}
{"id":"shell","type":"bash","command":"command -v rtk && rtk --version && rtk git status"}
RPC
jq -se --arg binary "$app/runtime/rtk" '
  any(.[]; .id == "menu" and .success and
    ([.data.commands[] | select(.source == "skill") | .name] | sort) ==
    ["skill:ponytail","skill:ryoni-debug","skill:ryoni-file-care","skill:ryoni-plan-work","skill:ryoni-project-tour","skill:ryoni-review"])
  and any(.[]; .id == "shell" and .success and .data.exitCode == 0 and
    (.data.output | contains($binary) and contains("rtk 1.3.0") and contains("sample file.txt")))' "$work/omp.jsonl"
RTK_DB_PATH="$HOME/.local/share/ryoni/rtk/history.db" "$app/runtime/rtk" gain --format json | jq -e '.summary.total_commands == 1'
[[ ! -e "$HOME/.omp/agent/extensions/rtk.ts" && ! -e "$HOME/.local/bin/rtk" ]]

# A custom profile, or a pre-profile Ryoni workspace, keeps its own skill library.
other="$work/another user"
mkdir "$other"
env -i HOME="$other" PATH=/usr/bin:/bin OMP_PROFILE=mine bash -euc '
  source "$(dirname "$0")/runtime.sh"
  [[ $OMP_PROFILE == mine && ! -e "$HOME/.omp" ]]
' "$app/bin/ryoku-ryoni"
mkdir -p "$other/.local/state/ryoku/ryoni-engine"
touch "$other/.local/state/ryoku/ryoni-engine/workspace.json"
env -i HOME="$other" PATH=/usr/bin:/bin bash -euc '
  source "$(dirname "$0")/runtime.sh"
  [[ ! -v OMP_PROFILE && ! -e "$HOME/.omp" ]]
' "$app/bin/ryoku-ryoni"
echo "OMP skill commands, bundled RTK and custom profiles passed."
