#!/usr/bin/env bash
# Α5 (Chris 2026-12-24): the files people download from the companion
# releases are whole. For the latest release of each repo: every file
# named in SHA256SUMS.txt or a <file>.sha256 is downloaded (one at a
# time, then deleted) and checked; zips are tested; a download a person
# would pick (one of our exe, zip, AppImage, dmg, iso, raw, deb, rpm)
# that no checksum names is a warning. Used by release-files-check.yml.
# orOS Drive has its own weekly test in koulaxizis/oros-drive.
set -uo pipefail
repos=("$@"); [ ${#repos[@]} -gt 0 ] || repos=(koulaxizis/oros-portable koulaxizis/oros-usb koulaxizis/oros-bridge)
fails=0
note() { echo "$*"; if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "$*" >> "$GITHUB_STEP_SUMMARY"; fi; }
bad() { fails=$((fails + 1)); note "- ❌ $*"; echo "::error::$*"; }
w=$(mktemp -d)
for repo in "${repos[@]}"; do
  tag=$(gh api "repos/$repo/releases/latest" --jq .tag_name) || { bad "$repo: no latest release"; continue; }
  note "### $repo $tag"
  gh api "repos/$repo/releases/latest" --jq '.assets[] | .name + "\t" + .browser_download_url' > "$w/assets"
  : > "$w/sums"
  while IFS=$'\t' read -r name url; do
    case "$name" in
      # (a .sha256 may lack its final newline: add one, or two lists run together)
      SHA256SUMS.txt|*.sha256) { curl -fsSL --retry 3 "$url" && echo; } | sed 's/\r$//' >> "$w/sums" || bad "$repo: cannot read $name" ;;
    esac
  done < "$w/assets"
  awk 'NF >= 2 { n = $2; sub(/^\*/, "", n); sub(/^\.\//, "", n); print $1, n }' "$w/sums" > "$w/s2" && mv "$w/s2" "$w/sums"
  checked=0
  while IFS=$'\t' read -r name url; do
    want=$(awk -v n="$name" '$2 == n { print $1; exit }' "$w/sums")
    if [ -z "$want" ]; then
      # Our own downloads only (third-party sources such as an SDK zip
      # ship as they came). A warning, not a failure: it can only be
      # fixed by the next release, and the checked files still count.
      case "$name" in
        [Oo]r[Oo][Ss]*.exe|[Oo]r[Oo][Ss]*.zip|[Oo]r[Oo][Ss]*.AppImage|[Oo]r[Oo][Ss]*.dmg|[Oo]r[Oo][Ss]*.iso|[Oo]r[Oo][Ss]*.raw|[Oo]r[Oo][Ss]*.deb|[Oo]r[Oo][Ss]*.rpm|[Oo]r[Oo][Ss]-sticktest-*)
          note "- ⚠️ $repo $tag: $name has no checksum"; echo "::warning::$repo $tag: $name has no checksum" ;;
      esac
      continue
    fi
    if ! curl -fsSL --retry 3 -o "$w/f" "$url"; then bad "$repo $tag: download of $name failed"; continue; fi
    got=$(sha256sum "$w/f" | cut -d' ' -f1)
    if [ "$got" != "$want" ]; then bad "$repo $tag: $name checksum differs"; rm -f "$w/f"; continue; fi
    case "$name" in *.zip) unzip -tq "$w/f" >/dev/null || bad "$repo $tag: $name is not a whole zip" ;; esac
    rm -f "$w/f"
    checked=$((checked + 1))
  done < "$w/assets"
  note "- $checked files checked"
done
rm -rf "$w"
if [ "$fails" -eq 0 ]; then note "All release files whole."; else note "**$fails problems**"; fi
exit $((fails > 0))
