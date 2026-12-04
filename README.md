> **Moved to https://github.com/werserk/bb-plugins/tree/main/plugins/sub2api-usage**
> This repository is archived and no longer updated. Install with
> `bb plugin install git:github.com/werserk/bb-plugins --plugin sub2api-usage`.

# Sub2API Usage for bb

A headless [bb](https://getbb.app) plugin. It shows the usage of a
[Sub2API](https://github.com/Wei-Shaw/sub2api) API key in bb's native Usage
panel, next to Claude and Codex. It also adds `bb sub2api-usage status`.

Sub2API is the gateway behind many Claude and OpenAI API resellers. The plugin
reads the key's `GET /v1/usage` endpoint. That endpoint is free: Sub2API does
not bill for it.

## What you see

| Window | Source in `/v1/usage` | Reset |
| --- | --- | --- |
| Budget | `quota` (the key's total USD quota) | never; the key stops when it is used up |
| 5 hours, Day, Week | `rate_limits` 5h / 1d / 7d (USD) | `reset_at` |
| Day, Week, Month | `subscription` limits (subscription groups) | week: window start + 7 days |

Wallet balance and days until key expiry go to the plan label. A key that is
disabled or invalid shows as unauthenticated. A key whose `expires_at` has
passed shows as expired.

Budget is shown first, so set a quota on the key if you want a dollar budget.
Sub2API counts only spend made after the quota was set. So set it to the
balance you have left, not to the amount you bought. Budget can lag a few
minutes behind the time windows: Sub2API serves the quota from its key cache
(5 minutes by default) but reads the time windows from its database. Without a
quota or rate limits, Sub2API reports only the wallet balance, and the panel
shows no bars.

## Install

```bash
git clone https://github.com/werserk/bb-plugin-sub2api-usage.git
bb plugin install ./bb-plugin-sub2api-usage --yes
```

## Configure

The plugin needs three settings. It never stores the key. Instead it runs a
command that prints the key, for example a password-manager CLI:

```bash
bb plugin config sub2api-usage set baseUrl https://api.example.com
bb plugin config sub2api-usage set providerId acp-myreseller
bb plugin config sub2api-usage set keyCommand ~/.local/bin/myreseller-key
bb plugin config sub2api-usage set label "My reseller"
bb plugin reload sub2api-usage
```

- `baseUrl`: the gateway root, without `/v1`.
- `providerId`: the bb provider whose usage this is, for example the
  ACP custom agent you route through the reseller.
- `keyCommand`: an executable run with no arguments. It must print one line
  with the key. A key command can be as small as this:

```bash
#!/usr/bin/env bash
exec op read --no-newline "op://Vault/Item/password"
```

Check the setup:

```bash
bb sub2api-usage status
```

The command exits 0 on a fresh answer. It exits 1 when the key is rejected or
the call failed; it then prints the last known values marked stale. It exits 2
when the plugin is not configured.

## Behaviour

- **Caching.** bb's timer reads reuse a measurement up to 60 s old, and a
  rejected-key answer for 10 minutes. Sub2API rate-limits repeated bad
  authentication. Refresh in the Usage panel always makes a fresh call.
- **Key handling.** The key is cached in memory for 10 minutes and re-read
  after a 401. Error messages are fixed strings and never include the key.
- **Failures.** A failed call keeps the last windows, labelled `stale`.

## Development

The native generation extension currently targets the private BB fork. The
registry SDK pin is the upstream baseline; it does not yet contain these
experimental generation declarations. Before checks or builds, stage the SDK
packed from the exact BB release checkout as described in
[the fork build instructions](docs/fork-build.md). Do not publish the staged SDK
or save a local tarball path in this package's manifest or lockfile.

Follow the linked sequence in order: install dependencies first, stage the fork
SDK, then run checks and build with the matching BB CLI.

`usage-contract.ts` mirrors bb's `provider-usage.v1` RPC contract.

## Optional native text generation

Generation is disabled by default and does not change Usage or its CLI. Enable
it only for a gateway that implements Anthropic Messages with the configured
key. The adapter uses `Authorization: Bearer`, matching `ANTHROPIC_AUTH_TOKEN`,
and `anthropic-version: 2023-06-01`. It lists Claude model IDs from `/v1/models`
and sends tool-free requests to `/v1/messages`.

Set `generationHostId` to the explicit enrolled host where `keyCommand` exists,
then set `generationProtocol` to `anthropic` and reload the plugin. The host is
persisted: changing BB's primary host never moves credential execution. The
existing Usage reader still executes its key command on the server. Both paths
use the same configured URL and executable path; verify both execution locations
when using a remote BB server. No key is stored in configuration or transported
from server to host.

On a BB build exposing native text generation, models appear in the unified AI
catalog under this plugin's `generation` service and `anthropic:<providerId>`
profile. Consumers use `bb.experimental_aiServices.experimental_generate` or
the BB AI Gateway `/v1/chat/completions` interface. On older BB builds the plugin
continues to provide Usage and skips generation registration.

Generation runs on the bound host. `generation-service.ts` owns the binding and
registration; `generation-contract.ts` validates host requests and responses;
`host.ts` wires `generation.ts` to host RPC. The host reads the key into memory
for each request, with no shell, arguments or credential cache. Calls have
bounded deadlines and 1 MiB response limits; redirects are refused. Errors never
include provider bodies or credential command output.

The wire request uses Anthropic's required `max_tokens: 1024`. Custom output
limits, temperature, reasoning and service-tier controls are not advertised and
non-default requests are rejected: the inspected gateway did not reliably honor
its requested output limit.
Usage reports actual model identity, stop/length and cache-read tokens when the
endpoint supplies them. Missing usage/cache values remain unknown. Model catalog
presence alone does not prove a model accepts generation; validate with a short
synthetic request before selecting it for Prompt Suggestion.
