# InferBench

A local, browser-only benchmark for any OpenAI-compatible endpoint. It streams real completions and measures what the user actually feels: time to first byte, first token, total latency, throughput, token usage, and code correctness.

**Hosted:** <https://javavalentin.github.io/inferhub-bench/>

The hosted copy needs your key pasted once per browser — it is stored in that
origin's `localStorage` and sent only to the base URL you configure.

## Run

Double-click `start.cmd`, or:

```
node serve.mjs
```

Then open <http://127.0.0.1:8899>.

## Use

1. Paste your InferHub key (`ih_...`) and keep the base URL `https://api.inferhub.sh/v1`.
2. Connect, then pick up to 12 models.
3. Choose a task:
   - **Chat** — plain latency on a normal answer.
   - **Reasoning** — bat-and-ball trap, scored automatically.
   - **Code** — asks for `twoSum`, extracts the code, runs three tests in a sandboxed worker, and scores pass rate.
   - **Custom** — your own prompt.
4. Run. Requests are sequential to respect pool rate limits.

## Metrics

- **TTFT** — request start to response headers.
- **First token** — start to first content/reasoning delta.
- **Total** — start to stream end.
- **tok/s** — output tokens / total time (end-to-end).
- **Score** — reasoning answer or code test pass rate.
- Click any row for the full response, reasoning, tokens, and route.

The key is stored in `localStorage` on this machine and sent only to the base URL you configure. The page talks directly to the API from the browser (CORS is enabled by InferHub).
