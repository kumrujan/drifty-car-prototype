#!/bin/sh
# Rebuild the site and publish it: main keeps the source + docs/, gh-pages serves docs/ (GitHub Pages).
set -e
cd "$(dirname "$0")/.."
node tools/build.js
node tools/bot.js 12
git add -A
git -c user.name="03 Gameplay Engineering" -c user.email="noreply@anthropic.com" commit -qm "${1:-Update prototype}" || true
git subtree split --prefix docs -b gh-pages-new >/dev/null
git branch -f gh-pages gh-pages-new && git branch -D gh-pages-new >/dev/null
git -c push.negotiate=true push origin main
git -c push.negotiate=true push -f origin gh-pages
