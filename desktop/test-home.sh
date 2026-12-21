#!/bin/sh
# One throwaway engine home for every test bundle. The engine resolves its folders when a module loads,
# so a suite started without this writes chats, pictures and approvals into the owner's real state.
T=$(mktemp -d "${TMPDIR:-/tmp}/ryoni-test-home-XXXXXX") || exit 1
trap 'rm -rf "$T"' EXIT INT TERM
RYONI_ENGINE_HOME="$T" XDG_STATE_HOME="$T" XDG_RUNTIME_DIR="$T" TMPDIR="$T" "$@"
