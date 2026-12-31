#!/usr/bin/env bash
# Sets up Material Storage on Linux with one command. It asks a few things with the arrow keys,
# fetches the newest release, checks it, installs it and starts it. Nothing has to be edited by hand.
#   curl -fsSL https://raw.githubusercontent.com/Ding-Ding-Projects/material-storage/main/setup.sh | bash
# Without questions:  ... | bash -s -- --yes --language yue --look plain
set -euo pipefail
REPO=Ding-Ding-Projects/material-storage
CONF="${XDG_CONFIG_HOME:-$HOME/.config}/Material Storage"
SAVED="$CONF/setup-values.txt"
KEYS=(kind language look start)
declare -A V=([kind]=auto [language]=en [look]=modern [start]=yes)
declare -A ASK=([kind]="How should it be installed?" [language]="Which language?" [look]="How should it look?" [start]="Start it when it is ready?")
declare -A CHOICES=([kind]="auto package folder" [language]="en yue both" [look]="modern plain" [start]="yes no")
declare -A WORDS=([auto]="The way that fits this computer" [package]="As a package (.deb, asks for your password)" [folder]="Only for me, in my own folder" [en]="English" [yue]="廣東話" [both]="Both together" [modern]="Modern" [plain]="Plain, uses less memory" [yes]="Yes" [no]="No")
YES=0 PLAIN=0 DRY=0
say() { printf '%s\n' "$*" >&2; }
die() { say "Stopped: $*"; exit 1; }
# Values of an earlier run stay the starting point.
if [ -f "$SAVED" ]; then while IFS='=' read -r k v; do [ -n "${V[$k]+x}" ] && V[$k]="$v"; done < "$SAVED"; fi

check() { # name value: says what is wrong, or nothing
  case "$1" in
    *) for c in ${CHOICES[$1]}; do [ "$c" = "$2" ] && return; done; echo "Choose one of: ${CHOICES[$1]}.";;
  esac
}
while [ $# -gt 0 ]; do
  case "$1" in
    --yes|-y) YES=1;; --plain-questions) PLAIN=1;; --dry-run) DRY=1;;
    --help|-h) say "Options: --yes, --kind auto|package|folder, --language en|yue|both, --look modern|plain, --start yes|no, --plain-questions, --dry-run"; exit 0;;
    --*=*) set -- "${1%%=*}" "${1#*=}" "${@:2}"; continue;;
    --*) k="${1#--}"; [ -n "${V[$k]+x}" ] || die "$1 is not an option. Try --help."; [ $# -gt 1 ] || die "$1 needs a value."; case "$k:$2" in folder:'~'*) V[$k]="$HOME${2#\~}";; *) V[$k]="$2";; esac; w="$(check "$k" "${V[$k]}")"; [ -z "$w" ] || die "$1: $w"; shift;;
    *) die "$1 is not an option. Try --help.";;
  esac; shift
done
shown() { printf '%s' "${WORDS[${V[$1]}]:-${V[$1]}}"; }

TTY=/dev/tty
if ! { : <"$TTY"; } 2>/dev/null; then TTY=""; fi
[ -z "$TTY" ] && [ $YES = 0 ] && { say "There is no keyboard here, so the usual answers are used. Give others with options, see --help."; YES=1; }

key() { local k r=""; IFS= read -rsn1 k <"$TTY" || k=q; if [ "$k" = $'\e' ]; then IFS= read -rsn2 -t 0.05 r <"$TTY" || true; case "$r" in '[A') echo up;; '[B') echo down;; '[D') echo back;; '[C') echo next;; *) echo back;; esac; elif [ -z "$k" ]; then echo next; else printf '%s\n' "$k"; fi; }
clear_to() { printf '\e[%dA\e[J' "$1" >&2; }
menu() { # name: 0 next, 1 back
  local -a o; read -ra o <<<"${CHOICES[$1]}"; local i=0 n=${#o[@]} k first=1
  for j in "${!o[@]}"; do [ "${o[$j]}" = "${V[$1]}" ] && i=$j; done
  while :; do
    [ $first = 1 ] || clear_to $((n + 2)); first=0
    printf '\e[1m%s\e[0m\n' "${ASK[$1]}" >&2
    for j in "${!o[@]}"; do if [ "$j" = "$i" ]; then printf '  \e[7m > %s \e[0m\n' "${WORDS[${o[$j]}]}" >&2; else printf '    %s\n' "${WORDS[${o[$j]}]}" >&2; fi; done
    printf '\e[2mUp and down to choose, Enter to go on, left to go back\e[0m\n' >&2
    k="$(key)"; case "$k" in up) i=$(((i + n - 1) % n));; down) i=$(((i + 1) % n));; next) V[$1]="${o[$i]}"; return 0;; back) return 1;; q) die "nothing was changed.";; esac
  done
}
text() { # name: 0 next, 1 back
  local a w
  while :; do
    printf '\e[1m%s\e[0m\n\e[2mEnter keeps what is there, a single < goes back\e[0m\n' "${ASK[$1]}" >&2
    IFS= read -re -i "${V[$1]}" -p "  " a <"$TTY" 2>/dev/tty || die "nothing was changed."
    [ "$a" = "<" ] && return 1
    [ "${a:0:1}" = "~" ] && a="$HOME${a#\~}"
    [ -z "$a" ] && a="${V[$1]}"
    w="$(check "$1" "$a")"; [ -z "$w" ] && { V[$1]="$a"; return 0; }; say "  $w"
  done
}
plain() { local a w; while :; do printf '%s [%s]%s: ' "${ASK[$1]}" "${V[$1]}" "${CHOICES[$1]:+ (${CHOICES[$1]// / | })}" >&2; IFS= read -r a <"$TTY" || die "nothing was changed."; [ -z "$a" ] && return; w="$(check "$1" "$a")"; [ -z "$w" ] && { V[$1]="$a"; return; }; say "  $w"; done; }
review() { say ""; say "This is what will happen:"; for k in "${KEYS[@]}"; do printf '  %-32s %s\n' "${ASK[$k]}" "$(shown "$k")" >&2; done; }
if [ $YES = 0 ]; then
  say "Material Storage"; say ""
  if [ $PLAIN = 1 ] || [ "${TERM:-dumb}" = dumb ]; then for k in "${KEYS[@]}"; do plain "$k"; done; review; printf 'Go on? [yes]: ' >&2; IFS= read -r a <"$TTY"; case "$a" in ''|y|yes) ;; *) die "nothing was changed.";; esac
  else
    i=0
    while :; do
      if [ $i -ge ${#KEYS[@]} ]; then review; printf '\e[2mEnter to install, left to go back, q to stop\e[0m\n' >&2; case "$(key)" in next) break;; back) i=$((i - 1)); continue;; q) die "nothing was changed.";; *) continue;; esac; fi
      k="${KEYS[$i]}"; if [ -n "${CHOICES[$k]:-}" ]; then menu "$k" && i=$((i + 1)) || i=$((i > 0 ? i - 1 : 0)); else text "$k" && i=$((i + 1)) || i=$((i > 0 ? i - 1 : 0)); fi; say ""
    done
  fi
fi
[ "$(uname -s)" = Linux ] || die "this is for Linux. On Windows use setup.ps1."
[ "$(uname -m)" = x86_64 ] || die "there is only a version for x86-64 processors so far."
for c in curl sha256sum tar; do command -v $c >/dev/null || die "$c is missing."; done
kind="${V[kind]}"; [ "$kind" = auto ] && { if command -v apt-get >/dev/null && { [ "$(id -u)" = 0 ] || command -v sudo >/dev/null; }; then kind=package; else kind=folder; fi; }

work="$(mktemp -d)"; trap 'rm -rf "${work:?}"' EXIT
api() { curl -fsSL ${GH_TOKEN:+-H "authorization: Bearer $GH_TOKEN"} "$1"; }
say "Looking for the newest version"
# GitHub gives the releases in pages, and not the newest first, so all of them are read.
urls=""; for page in 1 2 3 4 5 6; do l="$(api "https://api.github.com/repos/$REPO/releases?per_page=100&page=$page")"; urls+="$(grep -oE "https://github.com/$REPO/releases/download/desktop(-linux)?-v[^\"]+" <<<"$l" || true)"$'\n'; [ "$(grep -c '"tag_name"' <<<"$l" || true)" -ge 100 ] || break; done
end='-portable\.tar\.gz'; [ $kind = package ] && end='\.deb'
# One release holds every app, so the file is taken by its whole name: the app's has a digit after
# "Material-Storage-", the drive's does not. Releases named desktop-linux-v are from before that.
url="$(sed -nE "s#^(.*/Material-Storage-([0-9]+\.[0-9]+\.[0-9]+)-linux-[A-Za-z0-9_]+$end)\$#\2 \1#p" <<<"$urls" | sort -V | tail -1 | cut -d' ' -f2)"; [ -n "$url" ] || die "no release for Linux was found."
tag="${url%/*}"; tag="${tag##*/}"
sums="$(grep -E "/$tag/SHA256SUMS-linux\.txt$" <<<"$urls" | head -1)"
[ -n "$sums" ] || die "the release $tag is not complete."
name="${url##*/}"; say "Fetching $name"
if [ $DRY = 1 ]; then say "Only looking: nothing was fetched or installed."; for k in "${KEYS[@]}"; do echo "$k=${V[$k]}"; done; echo "url=$url"; exit 0; fi
bar=-sS; [ -t 2 ] && bar=--progress-bar; curl -fL $bar -o "$work/$name" "$url"; curl -fsSL -o "$work/sums" "$sums"
want="$(grep -E "[ *]$(sed 's/[.[\*^$]/\\&/g' <<<"$name")\$" "$work/sums" | cut -d' ' -f1)"; [ -n "$want" ] && [ "$(sha256sum "$work/$name" | cut -d' ' -f1)" = "$want" ] || die "the file is not the one that was published."
say "The file is the one that was published."
if [ $kind = package ]; then
  root=(); [ "$(id -u)" = 0 ] || root=(sudo); chmod 755 "$work"; "${root[@]}" apt-get install -y "$work/$name" >&2; run=material-storage
else
  dir="${XDG_DATA_HOME:-$HOME/.local/share}/material-storage"; mkdir -p "$dir.new" "$HOME/.local/bin" "${XDG_DATA_HOME:-$HOME/.local/share}/applications"
  tar -xzf "$work/$name" -C "$dir.new" --strip-components=1; if [ -d "$dir" ]; then mv "$dir" "$work/old"; fi; mv "$dir.new" "$dir"
  ln -sf "$dir/material-storage" "$HOME/.local/bin/material-storage"; run="$HOME/.local/bin/material-storage"
  printf '[Desktop Entry]\nType=Application\nName=Material Storage\nExec="%s" %%U\nCategories=Utility;\nTerminal=false\n' "$dir/material-storage" > "${XDG_DATA_HOME:-$HOME/.local/share}/applications/material-storage.desktop"
fi
mkdir -p "$CONF"; chmod 700 "$CONF"; : > "$SAVED"; for k in "${KEYS[@]}"; do printf '%s=%s\n' "$k" "${V[$k]}" >> "$SAVED"; done
printf '{ "look": "%s", "language": "%s" }
' "${V[look]}" "${V[language]}" > "$CONF/first-values.json"
say ""; say "Material Storage is installed. Start it with: material-storage"
if [ "${V[start]}" = yes ] && { [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; }; then (setsid "$run" >/dev/null 2>&1 &); say "It is starting now."; fi
