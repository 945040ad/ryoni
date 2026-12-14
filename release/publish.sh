#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
version="$(node -p 'require("./out/ryoni/desktop/package.json").version')"
tag="ryoni-v$version"
assets=(out/ryoni-linux-x86_64.tar.gz{,.sha256} "out/ryoni-$version-1-x86_64.pkg.tar.zst"{,.sha256} install.sh)
(cd out && sha256sum -c ryoni-linux-x86_64.tar.gz.sha256 "ryoni-$version-1-x86_64.pkg.tar.zst.sha256")
if existing=$(gh release view "$tag" --json isDraft,targetCommitish 2>/dev/null); then
    if [[ $(jq -r .isDraft <<< "$existing") == false ]]; then
        [[ $(gh api "repos/{owner}/{repo}/commits/$tag" --jq .sha) == "$GITHUB_SHA" ]] || {
            echo "Version conflict: $tag is already in use by another commit." >&2
            exit 1
        }
        echo "Already published $tag"
        exit 0
    fi
    [[ $(jq -r .targetCommitish <<< "$existing") == "$GITHUB_SHA" ]]
else
    gh release create "$tag" --draft --target "$GITHUB_SHA" --title "Ryoni v$version" \
      --notes "Linux x86-64 desktop with OMP, Prowl, RTK and six starter skills including Ponytail. See the [installation guide](https://github.com/Ryoku-dev/ryoni/blob/$tag/README.md)."
fi
gh release upload "$tag" --clobber "${assets[@]}"
if [[ ${GITHUB_REF_NAME:-} == unstable-dev ]]; then
    gh release edit "$tag" --draft=false --prerelease --latest=false
    exit 0
fi
latest=true
previous=$(gh release view --json tagName --jq .tagName)
if [[ $previous == ryoni-v* && $(printf '%s\n' "$previous" "$tag" | sort -V | tail -1) != "$tag" ]]; then latest=false; fi
gh release edit "$tag" --draft=false --latest="$latest"
