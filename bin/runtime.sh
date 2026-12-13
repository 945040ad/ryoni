# Resolve dependencies from the same install, even when launched from a desktop menu.
umask 077
root="$(dirname "$(dirname "$(realpath -- "$0")")")"
state="${XDG_STATE_HOME:-$HOME/.local/state}/ryoku"
data="${XDG_DATA_HOME:-$HOME/.local/share}/ryoni"
export PATH="$root/runtime:$root/bin:$PATH"
export RYONI_OMP_DIR="$data/omp"
export RYONI_ROOT="$root"
if [[ -x "$root/runtime/rtk" ]]; then
    export RYONI_RTK="$root/runtime/rtk"
    export RTK_DB_PATH="$data/rtk/history.db"
    export RTK_TELEMETRY_DISABLED=1 RTK_RECALL=0 RTK_TEE=0
fi
# The managed override contains only omp. Never replace a user's system installation.
export PATH="$RYONI_OMP_DIR:$PATH"
if [[ -z ${OMP_PROFILE:-}${PI_PROFILE:-}${PI_CODING_AGENT_DIR:-}${PI_CONFIG_DIR:-} && -z ${RYONI_ENGINE_HOME:-} ]]; then
    # Keep the established desktop's OMP profile when upgrading in place.
    if [[ -f "$state/ryoni-desktop/use-ryoni-profile" || ! -e "$state/ryoni-engine/workspace.json" ]]; then
        export OMP_PROFILE=ryoni
        desktop="$state/ryoni-desktop"
        profile="$HOME/.omp/profiles/ryoni/agent"
        mkdir -p "$desktop"
        touch "$desktop/use-ryoni-profile"
        starters=()
        while read -r -a batch; do
            marker="$desktop/skills-${batch[0]}"
            names=("${batch[@]:1}")
            if [[ ! -e "$marker" ]]; then
                (
                    flock 9
                    if [[ -e "$marker" ]]; then exit 0; fi
                    mkdir -p "$profile"
                    if [[ ${batch[0]} == v1 && ! -e "$profile/config.yml" ]]; then
                        (set -C; printf 'update:\n  auto: false\nstartup:\n  checkUpdate: false\n' > "$profile/config.yml")
                    fi
                    installed=()
                    for name in "${names[@]}"; do
                        dest="$profile/skills/$name"
                        if [[ -e "$dest" || -L "$dest" ]]; then continue; fi
                        mkdir -p "$dest"
                        install -m600 "$root/skills/$name/SKILL.md" "$dest/SKILL.md"
                        installed+=("$name")
                    done
                    printf '%s\n' "${installed[*]}" > "$marker"
                ) 9< "$desktop"
            fi
            # The original v1 marker was empty. New markers list only skills we installed.
            if [[ -s "$marker" ]]; then read -r -a names < "$marker"; fi
            starters+=("${names[@]}")
        done < "$root/skills/preset"
        export RYONI_STARTER_SKILLS="${starters[*]}"
    fi
fi
