#!/bin/sh
# Install the repo's git hooks. Run once in every clone: sh scripts/setup-hooks.sh
set -eu
hooks=$(git rev-parse --git-path hooks)
mkdir -p "$hooks"
target="$hooks/commit-msg"
new="$target.new"
cat > "$new" <<'HOOK'
#!/bin/sh
# Strip AI attribution lines from commit messages. Human co-authors are kept.
msg="$1"
tmp="$msg.stripped"
grep -viE 'co-authored-by.*(claude|anthropic)|generated with \[?claude|claude\.ai/code' "$msg" > "$tmp"
# grep exits 1 when no lines remain, which is fine; 2 or more is a real error.
[ $? -le 1 ] || { rm -f "$tmp"; exit 1; }
cat "$tmp" > "$msg" && rm -f "$tmp"
HOOK
# Keep a copy of any different hook that is already installed.
if [ -f "$target" ] && ! cmp -s "$target" "$new"; then
  cp "$target" "$target.bak"
  echo "Existing commit-msg hook saved as $target.bak"
fi
mv "$new" "$target"
chmod +x "$target"
echo "Installed $target"
