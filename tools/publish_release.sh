#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Publishes the GitHub release of a version tag with all files of one folder (REQ-012).
# Usage: tools/publish_release.sh TAG FOLDER
# FOLDER holds the files, their SHA256SUMS and CHANGELOG-TAG.md. Without the SBOM in both formats
# the script stops (REQ-060). The release workflow sets GH_REPO and GH_TOKEN for gh.
#
# The release stays a draft, which only the project can see, until GitHub has every file. So you
# can start the script again after any failure:
#   no release yet         it makes a draft with all files, then publishes it
#   a draft of a failure   it uploads all files again, then publishes it
#   already published      it changes nothing; it fails when the files are not those of FOLDER
# It is done when the last line reads "Release TAG: published with N files" or "Release TAG:
# already published with these files".
set -euo pipefail

if (($# != 2)); then
  echo "Usage: tools/publish_release.sh TAG FOLDER" >&2
  exit 2
fi
tag="$1"
folder="$2"

(cd "$folder" && sha256sum --check --strict SHA256SUMS)
for sbom in "trudering-open-world-$tag".{spdx,sbom.cdx}.json; do
  if [[ ! -s "$folder/$sbom" ]]; then
    echo "Release $tag: $sbom is missing or empty. Nothing was changed." >&2
    exit 1
  fi
done
notes="$folder/CHANGELOG-$tag.md"
files=("$folder"/*)

# The SHA-256 digests and names of the files, sorted: in the folder, and later on GitHub.
here="$(cd "$folder" && sha256sum -- * | sed 's/^/sha256:/' | LC_ALL=C sort)"
there=""
ask_github() {
  there="$(gh release view "$tag" --json assets --jq '.assets[] | "\(.digest)  \(.name)"')"
  there="$(LC_ALL=C sort <<<"$there")"
}

refuse() {
  printf 'In the folder:\n%s\nOn GitHub:\n%s\nRelease %s: %s\n' "$here" "$there" "$tag" "$1" >&2
  exit 1
}

# One line "TAG true" for a draft and "TAG false" for a published release. A failing gh stops the
# script here, so no answer never counts as "no release yet".
releases="$(gh release list --limit 1000 --json tagName,isDraft --jq '.[] | "\(.tagName) \(.isDraft)"')"
state=none
while read -r name draft; do
  if [[ "$name" == "$tag" ]]; then
    state="$draft"
    # A published release counts more than a draft with the same tag.
    if [[ "$draft" == false ]]; then
      break
    fi
  fi
done <<<"$releases"

case "$state" in
  false)
    ask_github
    [[ "$here" == "$there" ]] || refuse "already published with other files. Nothing was changed."
    echo "Release $tag: already published with these files"
    exit 0
    ;;
  true) gh release upload "$tag" --clobber "${files[@]}" ;;
  *) gh release create "$tag" --draft --verify-tag --title "$tag" --notes-file "$notes" "${files[@]}" ;;
esac

ask_github
[[ "$here" == "$there" ]] ||
  refuse "the draft does not have the files of this build. It is not published."
gh release edit "$tag" --draft=false --verify-tag --notes-file "$notes"
echo "Release $tag: published with ${#files[@]} files"
