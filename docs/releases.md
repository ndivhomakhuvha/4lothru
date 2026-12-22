# Package release process

The only npm package is `4lothru`, which bundles the SDK, CLI, and guide schema:

| Package | Purpose |
| --- | --- |
| `4lothru` | SDK exports and `4lothru` CLI |

The workspace root, internal implementation packages, applications, and guide
content are not published or independently versioned.

## Versioning policy

Package versions follow [Semantic Versioning](https://semver.org/):

- **patch** for backwards-compatible bug fixes and documentation-only package
  corrections;
- **minor** for backwards-compatible features;
- **major** for removed APIs or other breaking changes.

Until `1.0.0`, breaking changes still use a minor bump.

The package began at `0.1.0`, recorded as the initial-development baseline in
its changelog. Do not manually edit later package versions or changelog entries;
Changesets produces them during the release step.

## Branch workflow

- Start each pull request from an up-to-date `main` on a new branch. Do not
  keep pushing to a branch after its pull request has merged.
- Sync before pushing and before opening or updating a pull request:

  ```bash
  git fetch --prune origin
  git rebase origin/main
  ```

- When a pull request is squash-merged, a reused branch that still contains the
  merged commit will show duplicate changes and conflict with `main` (including
  README and changeset edits). If that happens, create a fresh branch from
  `origin/main` and cherry-pick only the new commits, or replay them with
  `git rebase --onto origin/main <last-merged-commit>`.
- Base README and documentation edits on the latest `main` and keep them scoped
  to the pull request's behavior changes.
- Do not force-push unless updating your own open pull request after rebasing;
  use `--force-with-lease`. Merged head branches are deleted automatically, and
  `git fetch --prune` removes their stale remote-tracking refs.

## Pull requests

Every pull request that changes code, public types, package metadata, or runtime
behavior included in `4lothru` must include a changeset:

```bash
pnpm changeset
```

Select `4lothru`, choose the appropriate SemVer bump, and write a concise
user-facing summary. Commit the generated file under `.changeset/`.
Changes limited to private applications, guides, CI, or repository
documentation need no changeset. If an externally observable package change
intentionally needs no release, record the reason in the pull request.

## Preparing a release

The `Release 4lothru` workflow manages versions automatically:

1. Add a changeset to the pull request with `pnpm changeset`.
2. Merge the pull request into `main`.
3. GitHub Actions opens or updates a release PR with the next version and
   generated changelog.
4. Merge the release PR.
5. The workflow validates the release and publishes the new version to npm.
6. After publishing, the workflow tags the release commit as `v<version>` and
   creates a matching GitHub Release (for example `v0.2.0`). This is what makes
   the release appear in the repository's **Releases** sidebar.

Do not manually edit the package version or changelog. The release PR is the
review point for generated version changes.

The repository must allow GitHub Actions to create pull requests. In
**Settings → Actions → General → Workflow permissions**, enable **Allow GitHub
Actions to create and approve pull requests**. The workflow already requests
`contents: write` and `pull-requests: write`; the repository setting is an
additional GitHub safety control.

## Publishing

The package is configured for public npm publication through npm trusted
publishing (OIDC); no `NPM_TOKEN` secret is required. In the npm package
settings for `4lothru`, add a GitHub Actions trusted publisher with these exact
values:

| Field | Value |
| --- | --- |
| Organization or user | `ndivhomakhuvha` |
| Repository | `4lothru` |
| Workflow filename | `release.yml` |
| Environment name | `npm-publish` |

Allow direct `npm publish` for this publisher. The workflow uses the npm CLI
with GitHub's `id-token: write` permission; do not replace it with
`pnpm publish`, because npm's trusted-publishing exchange is performed by the
npm CLI. Versions already on npm are skipped.

Publishing a version and creating its GitHub Release are separate steps: npm
versions do not create git tags or GitHub Releases. The `Create GitHub release
if missing` step uses `gh release create` (with the job's `contents: write`
permission) so that the tag and the release always point at the commit that was
published. The step is idempotent, so re-running the workflow only backfills a
missing release.

Test each package's contents before announcing a release:

```bash
pnpm --dir packages/4lothru exec npm pack --dry-run
```

The older **Publish 4lothru** workflow remains available for an explicitly
selected release commit or recovery publish. The protected `npm-publish`
environment can require maintainer approval before the automatic publish job
runs.

Run `npm view 4lothru version` after publication and verify the generated
changelog and tarball contents before announcing the release.
