# Building against the private BB fork

Use Node 22. This extension needs the fork's experimental shared-generation SDK
declarations and runtime test harness. The npm manifest and lockfile retain the
published upstream baseline; `npm ci` alone is insufficient for this extension.

From the exact BB release checkout, build and pack its SDK:

```bash
pnpm exec turbo run build:types --filter=@get-bb/plugin-sdk
npm pack ./packages/plugin-sdk --pack-destination "$BB_THREAD_STORAGE"
```

From this plugin checkout, install the locked dependencies, then stage that
tarball without changing dependency records. Set `FORK_SDK_TARBALL` to the
absolute path produced above:

```bash
npm ci
npm install --no-save --package-lock=false "$FORK_SDK_TARBALL"
npm run typecheck
npm test
bb plugin build
```

Use the matching fork's CLI for the final build. Building does not install or
reload the plugin. Native generation remains disabled until explicitly configured.
Repeat SDK staging after any npm operation that replaces `node_modules`.

Release validation uses clean core revision
`07ef99ff7de55b4a55f0144a8e4a34cbce07e75c`, SDK version
`0.6.132+werserk.artifacts.3`, and SDK tarball SHA-256
`11e0b1d375827e8a56a50e8dc8be3ba9ed398a53382fbb235955e923c14dfb15`.
The release SDK was packed with `--ignore-scripts` after the candidate build
had generated its runtime and declarations. When packing an unbuilt checkout,
use the normal packing command above to run its preparation scripts.
