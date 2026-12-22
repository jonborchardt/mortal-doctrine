# 0008 — Content asset delivery at `/content/<package>/`

**Status:** Accepted

**Decision.** A content package's `assets/` directory (manifest and textures) is served
unmodified, by the app that composes the package, at `/content/<package name without scope>/` on
the app's own origin; for example `/content/arena-training-hall/manifest.json`. The app's Vite
config does it with a small plugin, `contentAssets` in `scripts/content-assets.ts`: a dev-server
middleware for that URL prefix, and a copy of the directory into `dist/content/<name>/` at build.
The plugin fails when the directory has no `manifest.json` and never serves paths outside it.
`apps/game/vite.config.ts` was the first; `apps/studio/vite.config.ts` uses it too (#544).

**Context.** Content packages (ADR 0007) keep their assets in `assets/` with a manifest whose
texture paths are relative to it (`docs/content-conventions.md`). The renderer loads a manifest by
URL and resolves texture paths against it, so the browser needs the directory at a stable URL with
the file names unchanged. The first arena package (`arena-training-hall`, #226) had no way to reach
the browser (#233).

**Alternatives.**

- Vite asset imports (`?url`, `new URL(..., import.meta.url)`): hashed file names break the
  manifest's relative paths, a `.../assets/...` specifier is a forbidden deep import, and avoiding
  both needs a new renderer or match-view API.
- A pre-dev / pre-build script copying into a public directory: generated files in the checkout,
  stale copies, hazards across worktrees.
- Vite `publicDir`: an app has only one, and the game already uses it for the Studio skeleton
  fixture.

**Rationale.** Serving the directory as-is keeps the manifest format and the renderer API
unchanged, writes nothing into the source tree, and gives every content package the same
predictable URL.

**Consequences.** Every app that composes a content package adds it to its Vite config. The
plugin lives in one place, `scripts/content-assets.ts`, and the game and Studio both import it;
each passes its config's `import.meta.url`, against which the package directory is resolved. The
browser tests exercise only the dev path (they run `vite`): `e2e/game.spec.ts` and
`e2e/studio-content.spec.ts`. The build copy and the traversal rule (a request that decodes to a
path outside the directory gets 404) are tested in `scripts/content-assets.test.ts` against a
fixture directory, with a real Vite dev server and a real Vite build.
