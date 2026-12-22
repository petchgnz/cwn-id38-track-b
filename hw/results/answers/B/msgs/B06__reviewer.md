# รอบ 1 จาก yolo4

I wrote `/workspace/plans/shopsnap/app/web/dispatcher/index.ts`, and it meets every done-criterion when run against a real Postgres 16, both mock-ai servers and a stand-in proxy for NGINX. One gap: nothing starts it inside the Next.js web container yet, because that needs `web/instrumentation.ts`, which is outside my block.

What the tests showed:
- **G4 order:** with the dispatcher paused, 10 normal + 5 urgent + 5 urgent, then resumed, came out as `UUUUNUUUUNUUNNNNNNNN`, with seq 1–20 in the order received. Retries kept their original seq.
- **G5 retries:** `fail2` ended OK after 3 attempts, `poison` ended ERROR after 3 attempts, and neither got a 4th try.
- **Timeout:** responses at 59 s and 60 s were accepted and 61 s was aborted. The abort timer allows 250 ms over 60 s so a reply sent at exactly 60 s isn't cut off by network overhead. You can change that with `DISPATCHER_TIMEOUT_GRACE_MS`.
- **Statuses:** R1–R4 and the edge case conf 80 / description 20 / S 50 all came out right. Raw text, logprobs, completion_tokens and a 32-hex request ID were saved.
- **Speed and telemetry:** 30 items finished in about 1 s with concurrency 8. `upstream_stats` counted both upstreams.
- **Failover:** after stopping mock-ai-1, 20 more items finished with no ERROR. The X-Upstream header `a, b` was split, and the failed upstream was marked `last_ok=false`.
- **Recovery:** on restart, a stuck PROCESSING item went back to the queue, or to ERROR if it had already used 3 attempts.

Other blocks need to know the following:
- **Starting it:** someone needs to add `web/instrumentation.ts` that calls `startDispatcher()`. Run on its own, `npx tsx dispatcher/index.ts` also works.
- **Prompt file:** `ai/train/prompt.md` doesn't exist in the repo; training generates it under `~/hw/results/train`. In GPU mode the web container needs that file mounted and `PROMPT_PATH` set. Without it the dispatcher uses a built-in prompt, which is fine for mock mode but has no label list.

The test setup was temporary, in `/tmp`, and I've removed it. I didn't touch B07's Postgres on port 55432.
