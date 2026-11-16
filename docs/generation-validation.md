# Native generation validation

A bounded synthetic request on 2026-11-16 used the existing MWAPI connection
and its key command in memory, without printing or saving credentials. The
request used Bearer authentication, `anthropic-version: 2023-06-01`, and
`POST /v1/messages`.

Requested model: `claude-haiku-5-5`. Requested `max_tokens`: 48. The system
instruction asked for one short next user message in Russian. The synthetic
conversation said a test fix was complete and all tests passed.

Observed result:

- HTTP success, total credential-resolution plus request time: 7337 ms.
- Reported actual model: `claude-haiku-4-5`.
- Stop reason: `end_turn`.
- Reported usage: 4177 input tokens and 123 output tokens; no cache fields.
- Text: `Я помогу вам исправить падающие тесты — сначала покажите мне их результаты или файл с тестами.`

This is one sample, not a latency distribution. It proves Bearer Messages
connectivity but does not prove that the advertised model identity is honored,
that output limits are enforced, or that this model is suitable for next-user
suggestions. The native adapter preserves actual model and usage, leaves cache
unknown, and does not advertise output-token control. The protocol remains
disabled by default. Further selection belongs to the comparative benchmark.
