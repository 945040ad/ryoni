# Resolve dependencies from the same install, even when launched from a desktop menu.
umask 077
root="$(dirname "$(dirname "$(realpath -- "$0")")")"
state="${XDG_STATE_HOME:-$HOME/.local/state}/ryoku"
data="${XDG_DATA_HOME:-$HOME/.local/share}/ryoni"
export PATH="$root/runtime:$root/bin:$PATH"
export RYONI_OMP_DIR="$data/omp"
export RYONI_ROOT="$root"
# The managed override contains only omp. Never replace a user's system installation.
export PATH="$RYONI_OMP_DIR:$PATH"
if [[ -z ${OMP_PROFILE:-}${PI_PROFILE:-}${PI_CODING_AGENT_DIR:-}${PI_CONFIG_DIR:-} && -z ${RYONI_ENGINE_HOME:-} ]]; then
    # Keep the established desktop's OMP profile when upgrading in place.
    if [[ -f "$state/ryoni-desktop/use-ryoni-profile" || ! -e "$state/ryoni-engine/workspace.json" ]]; then
        export OMP_PROFILE=ryoni
        mkdir -p "$state/ryoni-desktop"
        touch "$state/ryoni-desktop/use-ryoni-profile"
        if [[ ! -e "$state/ryoni-desktop/skills-v1" ]]; then
            profile="$HOME/.omp/profiles/ryoni/agent"
            for name in ryoni-project-tour ryoni-plan-work ryoni-file-care; do
                dest="$profile/skills/$name"
                mkdir -p "$dest"
                if [[ ! -e "$dest/SKILL.md" ]]; then
                    (set -C; cat "$root/skills/$name/SKILL.md" > "$dest/SKILL.md") || [[ -s "$dest/SKILL.md" ]]
                fi
            done
            if [[ ! -e "$profile/config.yml" ]]; then
                (set -C; printf 'update:\n  auto: false\nstartup:\n  checkUpdate: false\n' > "$profile/config.yml") || [[ -e "$profile/config.yml" ]]
            fi
            touch "$state/ryoni-desktop/skills-v1"
        fi
    fi
fi
