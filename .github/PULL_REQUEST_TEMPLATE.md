## What and why

<!-- What does this change, from the user's point of view? Link the issue: Fixes #123 -->

## Checklist

- [ ] Version bumped in `package.json` (`npm version <x.y.z> --no-git-tag-version`)
- [ ] Release note added at the top of `CHANGELOG.md` (`## <version> — <YYYY-MM-DD>`)
- [ ] README updated if behaviour or settings changed
- [ ] `npm run typecheck` and `npm test` pass
- [ ] Tried on a large file (e.g. `?rows=500000` in `npm run dev:webview`) if it touches parsing, sorting, filtering or checks
- [ ] Screenshots for visible UI changes
