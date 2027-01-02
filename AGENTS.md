# GeoPixelcons++ Shell Agent Guide

## Purpose

This repository produces the small Greasyfork-facing GeoPixelcons++ userscript.
It contains metadata, the verified library pin, and a safe boot/failure message.
The complete feature implementation is in the companion
`geopixelcons-library` repository.

Do not move feature state into this shell. `@require` runs before the shell, so
the library must expose only a side-effect-free factory; the shell calls its
`boot()` method after the document is ready.

## Required checks

```powershell
npm run verify
```

The build reads `library.require.json` by default and writes the small
`dist/user.js` artifact -- a fixed filename, since the version is already
recorded inside the file itself (`// @version` and `VERSION`), not the
filename; each build overwrites the same file rather than piling up a new
versioned one. Keep JavaScript UTF-8 without a BOM. The Release Please
configuration also treats this artifact as a generic extra file, so its
version markers must stay in the generated output and `package.json` and
`dist/user.js` must agree before a release PR is merged.

## AI Git agreement

AI may inspect, test, create commits, push, and open pull requests, but only
from an internal branch named `feature/<short-description>`. After the user
has tested the candidate in Tampermonkey and explicitly says the change is
approved for release in the current conversation, AI may merge its feature PR
and the resulting Release Please PR through the normal protected branch flow.

- Never commit, rebase, force-push, or push directly to `main`.
- Never delete or retarget tags; preview tags and stable tags are immutable.
- Never self-approve a required GitHub review or bypass a protection rule.
- Use conventional commits: `feat:` for a minor release, `fix:` for a patch
  release, and `chore:` or `docs:` for non-release work.
- Prefer squash merges so Release Please receives one intentional conventional
  commit message.
- Never add secrets, private tokens, or local credentials to the repository.

Preview tags are test candidates, not Greasyfork releases. A local
Tampermonkey test is the user's approval gate. Stable tags are created after
explicit live-test approval by merging a verified Release Please PR, except
for the explicitly manual one-time `v2.0.0` bootstrap workflow.

## Preview tag rule

After the first stable release, `feat:` (or a `release:minor` label) yields the
next minor version; `fix:` or other work (or `release:patch`) yields the next
patch version. Each same-repository PR update creates exactly one immutable tag
in this form:

```text
v<next-version>-<feature-branch-slug>-<incrementing-number>
```

The counter starts at `1` and increases across every update of that feature
branch, even if the selected minor/patch base changes. The first PR before a
stable release uses the requested `v2.0.0` baseline.

## Live-test handoff

For a shell-only change, give the user the generated candidate userscript to
paste temporarily into Tampermonkey. For a library change, first give them the
immutable preview library `@require` URL with its SRI suffix. The user tests,
restores their local stable script, and reports either failure details or
explicit release approval. Never publish a preview to Greasyfork.

## Greasyfork deploy

Deploy only when the user asks for it in the current conversation, and only a
stable release. The changelog is one short sentence.

```powershell
gh workflow run greasyfork-deploy.yml --ref main -f version=2.0.31 -f changelog="One short sentence."
```

Add `-f dry_run=true` to run only the checks. The workflow puts the released
script on the `greasyfork` branch, and Greasyfork syncs from there through a
repository webhook. After the run, read Greasyfork's answer in the webhook's
latest delivery; a green run alone does not prove that Greasyfork updated.

- Never push to `greasyfork` any other way, and never edit the code on
  Greasyfork: the next deploy overwrites it.
- Only `atharray` can start a deploy. The deploy key is in the `greasyfork`
  environment, which only accepts runs from `main`.
- `.github/` needs the owner's review. AI may open those pull requests but must
  not merge them around that rule.

## Cross-repository release order

First merge and release `geopixelcons-library`. Verify its public jsDelivr
artifact's SHA-256 SRI. Then change `library.require.json` in a new shell
feature branch, run the checks, and release the shell. Never publish a shell
whose pin is a preview/local tag, a branch, `latest`, or an unhashed URL.

The `geopixelcons-library` repo's own agent guide requires it to proactively
announce the exact `@require` line after every merge that produces a new tag
there (preview or stable). When you receive that line and update
`library.require.json` to it, echo the same information back to the user here
too — the resulting line, and whether it is the temporary Tampermonkey preview
or the new stable pin.
