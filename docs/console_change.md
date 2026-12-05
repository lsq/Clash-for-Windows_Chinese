# Subscription Parser Log Contract

This document records the log contract for JavaScript subscription parsers. The change applies only to parsers executed while downloading subscriptions. Mixin, tray and Profile/Proxy action scripts, as well as `cfw-script.log`, are out of scope.

## Goals

- Capture both bare `console.log()` calls and `context.console.log()` calls from third-party parser scripts into the same parser log file.
- Append logs and keep a single file at or below 2 MiB, retaining only the newest content.
- Prefix every log line with a timestamp, level and job id.
- Keep logs from consecutive parsers, and from the same parser running concurrently, isolated by execution context.
- Do not relax the remote parser safety switch or add controller secrets to the script context.

## Log file

The fixed file remains under the main process temp directory:

```text
<temp>/cfw-parser.log
```

The renderer cannot choose an arbitrary log path. Settings still opens the file by the fixed `parser` identity. The writer must reject a symbolic-link target.

## Log format

Each log line is a single line:

```text
time="2026-06-24T12:34:56.789Z" level=info job=17 msg="parser started"
```

- `time`: ISO 8601 timestamp.
- `level`: `info`, `warn` or `error`.
- `job`: subscription download job id.
- `msg`: single-line text with newlines and quotes escaped.

Level mapping:

- `console.log / info / debug / trace` → `info`
- `console.warn` → `warn`
- `console.error` → `error`
- `console.assert(false, ...)` → `error`

Objects and multiple arguments are converted to bounded text with `util.format / util.inspect` in the worker before they cross IPC.

## Execution and concurrency model

1. Each `parseProfile()` call creates a separate logger instance belonging only to that call.
2. CommonJS parser scripts receive a module-scoped `console` through a wrapper. `context.console` uses the same logger for compatibility.
3. ES module parsers using `import` and `export` are loaded from a temporary `.mjs` file with a real dynamic import. Named `parse` and default-exported parsers are both accepted. For ESM loading and each wrapped parser call, `globalThis.console` is briefly swapped to the per-run logger and restored afterwards; ESM compilations and wrapped calls are serialized so concurrent jobs cannot share a stream by accident.
4. The worker does not write the file. It sends log events through `parentPort.postMessage()`:

   ```js
   { type: "parser-log", job: 17, level: "info", text: "parser started" }
   ```

5. The main process owns a single writer and appends events serially in IPC order.
6. The main process accepts log events only for active jobs. Events from timed-out or cancelled workers are dropped.
7. Concurrent runs of the same script use different job ids; the `job` field distinguishes their execution contexts.

## Size and rate limits

- The file is opened in append mode with mode `0600`.
- The size limit is 2 MiB.
- When the file exceeds the limit, it is atomically trimmed to keep the newest tail.
- After a write crosses the limit, the writer trims to `2 MiB - 64 KiB` to leave room for later lines.
- Each job is limited to 256 lines per second; after the limit is reached, a truncation notice is written and further lines are dropped.
- A log write failure does not fail subscription parsing. Logging is best-effort.

## Security boundaries

- Remote JavaScript parsers remain disabled by default and require the explicit compatibility switch.
- Controller secrets are not added to the script context.
- The renderer still opens logs only by fixed identity and cannot supply an arbitrary path.
- The writer rejects symbolic-link targets.
- Third-party scripts can still print arbitrary values on their own; this contract does not widen the data available to them.

## Test requirements

Regression tests cover:

1. Bare `console.log()` is written to `cfw-parser.log`.
2. `context.console.log()` still writes to the same file.
3. Log lines carry `time`, `level`, `job` and `msg`.
4. Consecutive parsers write to their own logger instances.
5. Two jobs running the same script concurrently do not overwrite each other.
6. Log events from cancelled or timed-out workers are ignored.
7. Appends do not overwrite existing content.
8. Files over 2 MiB keep the newest content.
9. Symbolic-link targets are not written.
10. Remote parsers remain disabled by default.

Verification order:

```bash
npm run test:unit
npm test
git diff --check
git status --short
```
