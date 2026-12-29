# Configuration

wigolo works with zero configuration. Everything below is optional tuning: search backends, LLM providers for synthesis, fetch behavior, cache lifetimes, and daemon policy.

## Resolution order

Every setting resolves the same way:

```text
environment variable  >  ~/.wigolo/config.json  >  built-in default
```

Env vars win per-field, so you can persist a baseline in `config.json` and override one knob per process. `WIGOLO_CONFIG_PATH` relocates the config file itself.

## The config command

```bash
wigolo config              # interactive settings shell (TUI)
wigolo config --plain      # print current settings and exit
wigolo config --plain --json
wigolo config --set searchBackend=hybrid   # headless single-setting update
wigolo config --storage    # storage usage map
wigolo config --cache-stats
wigolo config --export settings.json       # secrets excluded
wigolo config --import settings.json
wigolo config --cleanup cache              # cache|embeddings|models|browser|searxng
```

`wigolo dashboard` is an alias of `wigolo config`. Secrets (LLM keys, proxy credentials) never go into `config.json` — they live in the OS keychain (see [privacy & security](./privacy-security.md#credentials)).

## Paths and data

| Env var | Default | What it does |
| --- | --- | --- |
| `WIGOLO_DATA_DIR` | `~/.wigolo` | Root for the cache database, models, keys, plugins, shell history. |
| `WIGOLO_CONFIG_PATH` | `~/.wigolo/config.json` | Location of the persisted config file. |
| `WIGOLO_PLUGINS_DIR` | `~/.wigolo/plugins` | Where [plugins](./plugins.md) are loaded from. |

## MCP tools

| Env var | Default | What it does |
| --- | --- | --- |
| `WIGOLO_TOOLS` | `default` | Tools the MCP server lists. `default` lists `search`, `fetch`, `crawl` and `extract`; `all` lists all ten; a comma-separated list of tool names (e.g. `research,cache`) adds those to the default four. `wigolo mcp --tools <value>` sets it for one server. `wigolo config --set WIGOLO_TOOLS=…` also writes it into the `env` of the wigolo entry in each MCP client config it finds. REST and the CLI always have every tool. |

## Search backend

| Env var | Default | What it does |
| --- | --- | --- |
| `WIGOLO_SEARCH` | `core` | Backend selector: `core`, `searxng`, or `hybrid`. |
| `BRAVE_API_KEY` | unset | Enables the optional Brave engines (general + images). |
| `WIGOLO_MARGINALIA_API_KEY` | unset | Your own Marginalia API key, sent instead of the shared `public` key when you select the opt-in `marginalia` engine. |
| `DEEPSEEK_API_KEY` | unset | Enables the optional DeepSeek search engine (general + code), powered by DeepSeek's in-house index. |
| `WIGOLO_GITHUB_TOKEN` | unset | Authenticates the GitHub code-search engine (higher rate limit, private-org hydration). |
| `WIGOLO_RSS_FEEDS` | unset | Comma-separated feed URLs mixed into news-category results. |
| `WIGOLO_MULTI_QUERY_MAX` | `10` | Cap on query variants accepted in one array-query search. |
| `WIGOLO_MULTI_QUERY_CONCURRENCY` | `5` | How many variants dispatch in parallel. |

What the backends mean:

- **`core`** (default) — direct search-engine adapters queried in parallel, ranked by reciprocal-rank fusion and lexical matching. No sidecar process, no keys.
- **`searxng`** — the optional/legacy aggregator sidecar only. Higher long-tail recall on some queries, slower cold start; wigolo manages the sidecar process for you.
- **`hybrid`** — runs `core` first and falls back to the aggregator (merging results) only when a quality signal fires; the merged response names the signal in `fallback_signal`.

### Default and opt-in engines

A default `core` search, including its retry rounds when engines fail, uses only the default engines. Opt-in engines run only when you name them in the search tool's `search_engines` parameter.

| Category | Default engines | Opt-in engines |
| --- | --- | --- |
| `general` | `bing`, `duckduckgo`, `wikipedia`, plus `brave` when `BRAVE_API_KEY` is set | `mojeek`, `marginalia`, `mwmbl` |
| `news` | `hn-algolia`, `lobsters`, `bing_news`, `duckduckgo`, plus RSS feeds from `WIGOLO_RSS_FEEDS` | `mojeek` |

Mojeek usually answers keyless callers with a challenge page. Marginalia's shared `public` key is rate-limited for everyone; set `WIGOLO_MARGINALIA_API_KEY` to use your own. mwmbl runs its own open index, separate from the default engines; it often returns only one or two results for narrow technical queries, and each wigolo process spaces its requests to it at least 2 seconds apart. Example: `search_engines: ["bing", "marginalia"]` runs exactly those two.

The legacy sidecar has its own knobs when you opt in: `WIGOLO_SEARXNG_URL` (use an external instance; the legacy `SEARXNG_URL` is still accepted as a fallback), `SEARXNG_MODE` (`native` or `docker`; with `docker` the container starts on demand whenever a docker-compatible CLI is on PATH, even if Python is installed — the only option on Windows), `SEARXNG_PORT` (default `8888`).

## Fetch and browser engine

| Env var | Default | What it does |
| --- | --- | --- |
| `FETCH_TIMEOUT_MS` | `10000` | Per-request HTTP timeout. |
| `FETCH_MAX_RETRIES` | `2` | HTTP retry budget. |
| `MAX_REDIRECTS` | `5` | Redirect ceiling. |
| `WIGOLO_MAX_RESPONSE_BYTES` | `20971520` (20 MB) | Largest response body the HTTP and TLS fetch tiers will buffer. Bigger responses fail with `response_too_large` instead of exhausting memory. `0` disables the cap. Browser-rendered pages, the Reddit API and escape-hatch fetchers, and redirect-body drains aren't covered by this cap. |
| `MAX_BROWSERS` | `3` | Browser-engine pool size for JS-rendered pages. |
| `WIGOLO_BROWSER_TYPES` | `blood-browser` | Comma list of browser families to pool: `blood-browser`, `kitesurf`, `chromium`, `firefox`, `webkit`. |
| `WIGOLO_BLOOD_BROWSER_CDP_URL` | `http://127.0.0.1:9222` | CDP endpoint for the `blood-browser` browser type (a locally running blood-browser engine via `blood-browser serve --cdp`; the http origin is discovered via `/json/version` because the devtools browser id changes per start; may be `ws://`, `wss://` or `http://` for a remote engine). Credentials in the URL are keychain-backed and never persisted to config.json. |
| `WIGOLO_KITESURF_CDP_URL` | `ws://127.0.0.1:8787/devtools/browser` | CDP endpoint for the `kitesurf` browser type (a locally running cloudflare/kitesurf engine; may be `ws://`, `wss://` or `http://` origin discovered via `/json/version` for a remote engine). Credentials in the URL are keychain-backed and never persisted to config.json. |
| `WIGOLO_BLOODWRIGHT_SPAWN` | `false` | Spawn a local `blood-browser` via Bloodwright for the `blood-browser` type when no CDP endpoint is configured, instead of attaching over CDP. Persisted as `bloodwrightSpawn` in config.json settings. |
| `WIGOLO_BLOOD_BROWSER_PATH` | unset | Explicit `blood-browser` binary path for the Bloodwright spawn branch; unset resolves `blood-browser` from `PATH`. Persisted as `bloodBrowserPath` in config.json settings. |
| `WIGOLO_BROWSER_CHANNEL` | `chromium` | Which Chromium build the browser tier launches. `chromium` uses the bundled engine only, so every host behaves identically. `auto` and `chrome` prefer an installed build and fall back to the bundled engine when it cannot start. |
| `WIGOLO_BROWSER_HEADFUL` | `false` | Launch the browser with a visible window. Off by default so a background server never pops a window. |
| `WIGOLO_CHROME_PATH` | unset | Absolute path to a Chromium binary to use instead of the bundled engine. Honoured only when the file exists. |
| `BROWSER_IDLE_TIMEOUT` | `60000` | Idle ms before a pooled browser CONTEXT is released. |
| `WIGOLO_BROWSER_PROCESS_IDLE_TIMEOUT` | `300000` | Idle ms before the pooled browser PROCESS is closed. The Chromium process tree is ~1.2 GB resident, so closing it when the pool goes quiet is the single largest memory reclaim. `0` keeps it resident forever. |
| `USER_AGENT` | unset | Override the outgoing user agent. |
| `RESPECT_ROBOTS_TXT` | `true` | Honor robots.txt on crawls (on by default; be a good citizen). |
| `CRAWL_CONCURRENCY` | `2` | Parallel fetches per crawl. |
| `CRAWL_DELAY_MS` | `500` | Politeness delay between same-site requests. |
| `WIGOLO_FETCH_ALLOW_PRIVATE` | `false` | Allow fetching private/loopback address targets (SSRF guard override for local dev servers). |
| `USE_PROXY` / `PROXY_URL` | off | Route fetches through an HTTP(S) proxy. Credentials in the URL are moved to the OS keychain; only the credential-free URL is persisted. |
| `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY` / `ALL_PROXY` | unset | Standard proxy variables for search engines and the HTTP fetch tier, used when `USE_PROXY` with `PROXY_URL` is not active. `HTTP(S)_PROXY` with `NO_PROXY` apply per host, the same way Node's own proxy agent reads them; `ALL_PROXY` alone sends every request through the proxy. The browser tier uses only `USE_PROXY` with `PROXY_URL`, and the TLS-impersonation tier connects directly. A search engine request that a proxy applies to goes out as a plain request through the proxy, and its transport is reported as `degraded`. A local SearXNG process inherits these variables but not `PROXY_URL`; the Docker SearXNG container gets neither. Loopback hosts stay direct under `PROXY_URL` and `ALL_PROXY`. A proxied request is not pinned to the address wigolo validated, because the proxy resolves the name; direct requests keep that pin. An invalid proxy URL is logged and ignored. |
| `WIGOLO_TLS_TIER` | `off` | TLS-impersonation fetch tier: `off`, `auto` (only on an anti-bot signal), `on` (try first for cold domains). Improves reliability on sites that reject generic HTTP clients. This setting covers page fetches only: the Bing search engines use the same component whenever it is installed, with one fixed browser identity. |
| `WIGOLO_STEALTH` | `auto` | Browser-tier fingerprint hardening: `off`, `auto` (only on challenge escalations), `on` (every browser fetch). |
| `WIGOLO_TLS_BROWSER` | `chrome_142` | Browser profile the TLS tier presents. Allowlisted to `chrome\|firefox\|safari\|edge\|opera` + version; invalid values fall back safely. |
| `WIGOLO_TLS_SUCCESS_THRESHOLD` | `3` | Successes before a domain is auto-promoted to TLS-first routing. |
| `WIGOLO_TLS_DOMAINS` | unset | Comma list of extra domains that should try the TLS tier first. |
| `WIGOLO_CHALLENGE_COMPLETION_MS` | `15000` | How long the browser tier polls a challenge page before fast-failing with a labeled `blocked_by_challenge` result. |

Reliability framing matters here: these tiers make wigolo read pages the way a real browser does, and it learns per-domain which tier works (inspect with [`wigolo tune`](./cli.md#tune)). When a challenge doesn't clear, the failure is labeled honestly instead of returning junk. Crawling stays polite throughout — robots.txt respected by default, per-domain rate limits, and page budgets sized for research, not bulk harvesting.

For fetching pages behind a login with your own browser session: `WIGOLO_CDP_URL` (attach to a running browser's debug port), `WIGOLO_CHROME_PROFILE_PATH` (use a profile), `WIGOLO_AUTH_STATE_PATH` (a saved storage-state file). Then pass `use_auth: true` on `fetch`/`crawl`. `wigolo auth discover` lists attachable sessions. A storage-state file is loaded into a fresh context for each fetch; a browser attached over CDP is driven through its existing context, which keeps that browser's own cookies.

`blood-browser` is a CDP-backed browser type rather than a locally launched one: when selected by the pool, wigolo attaches to the engine's CDP endpoint (`WIGOLO_BLOOD_BROWSER_CDP_URL`, default `http://127.0.0.1:9222`) and drives it with Playwright. The endpoint may be remote (`ws://`/`wss://`/`http://`), but a local engine is the default. Stealth fingerprint hardening, browser channel and `WIGOLO_CHROME_PATH` do not apply to this type; if the engine is unavailable, wigolo falls back to local Chromium.

The deprecated `blood` browser-type token and `WIGOLO_BLOOD_CDP_URL`/`bloodCdpUrl` still work as aliases mapping to `blood-browser`/`WIGOLO_BLOOD_BROWSER_CDP_URL` (`bloodBrowserCdpUrl`) — kept so configs written against 8951e5ca keep working; rename to the canonical names is advised.

`kitesurf` is a CDP-backed browser type rather than a locally launched one: when selected by the pool, wigolo attaches to the engine's CDP endpoint (`WIGOLO_KITESURF_CDP_URL`, default `ws://127.0.0.1:8787/devtools/browser`) and drives it with Playwright. The endpoint may be remote (`ws://`/`wss://`/`http://`), but a local engine is the default. Stealth fingerprint hardening, browser channel and `WIGOLO_CHROME_PATH` do not apply to this type; if the engine is unavailable, wigolo falls back to local Chromium. Auth storage state is never seeded into a `kitesurf` engine's own context.

A Flatpak browser counts as an installed build, so `WIGOLO_BROWSER_CHANNEL=auto` picks it up with no extra configuration. The engine launches Flatpak through flatpak's own launcher at `~/.local/share/flatpak/app/<app-id>/current/active/export/bin/<app-id>`, so the browser runs inside its sandbox and needs no extra host libraries. One caveat. A branded Chrome installed somewhere the native table misses can still be pointed at explicitly with `WIGOLO_CHROME_PATH=/path/to/chrome`.

## On-device models

| Env var | Default | What it does |
| --- | --- | --- |
| `WIGOLO_RERANKER` | `onnx` | Result reranking: `onnx` (bundled on-device model), `remote` (self-hosted Cohere-shape endpoint), `workers-ai` (Cloudflare Workers AI shape), `decision` (any Jev-API-compatible decision model — see below; `jev` is an alias), or `none`. |
| `WIGOLO_RERANKER_MODEL` | `bge-reranker-v2-m3` | Model name sent to the hosted endpoint; the local model runs on device. |
| `WIGOLO_RERANK_API_BASE` | unset | `remote` service base URL; Wigolo sends `POST <base>/rerank`. Required for `remote`. |
| `WIGOLO_RERANK_API_KEY` | unset | Optional Bearer token for the `remote` endpoint. Requires HTTPS unless the endpoint is on loopback (`localhost`, `127.x`, `[::1]`). Read from env or keychain; never persisted in `config.json`. |
| `WIGOLO_RERANKER_REQUEST_TIMEOUT_MS` | `30000` | Remote request timeout in milliseconds. |
| `WIGOLO_RERANKER_FOLD_BUDGET_MS` | `8000` | Total time one rerank fold may spend across every query variant. Each variant races the remaining budget; one that loses is abandoned and the scores already gathered are kept. After a timeout, reranking is skipped for 60s. |
| `WIGOLO_RERANKER_IDLE_TIMEOUT_MS` | `300000` | Idle ms before the ranking model's ONNX session is released. The session parks ~500 MB of native memory that the JS heap does not own. `0` keeps it resident. |
| `WIGOLO_EMBEDDING_IDLE_TIMEOUT` | `600000` | Idle ms before the embedding model's ONNX session is released (~300 MB of native memory). `0` keeps it resident. |
| `WIGOLO_EMBEDDING_MODEL` | `BAAI/bge-small-en-v1.5` | Embedding model for the semantic cache index and `find_similar`. Also the model name sent to a remote endpoint. |
| `WIGOLO_EMBEDDING_INPUT_TYPE` | unset | Optional `input_type` (`query` or `document`) sent to hosted `/embeddings`. Some OpenRouter models require it. |
| `WIGOLO_EMBEDDING_PROVIDER` | `local` | `local` runs fastembed in-process (~290 MB resident). `openai-compatible` calls a hosted `/embeddings` endpoint instead (0 MB resident, but a network round-trip and a per-token charge). |
| `WIGOLO_EMBEDDING_BASE_URL` | unset | Hosted embeddings base URL for `WIGOLO_EMBEDDING_PROVIDER=openai-compatible`. Config appends `/embeddings` to a bare API base; a full endpoint is kept as-is. Examples: `https://api.cloudflare.com/client/v4/accounts/<id>/ai/v1`, `https://openrouter.ai/api/v1/embeddings`. |
| `WIGOLO_EMBEDDING_API_BASE` | unset | OpenAI-compatible base URL. Wigolo sends `POST <base>/embeddings`. When unset, the bundled embedding model runs in-process. |
| `WIGOLO_EMBEDDING_API_KEY` | unset | Bearer token for a hosted embeddings endpoint (`WIGOLO_EMBEDDING_API_BASE` or `WIGOLO_EMBEDDING_PROVIDER=openai-compatible`). Requires HTTPS unless the endpoint is on loopback (`localhost`, `127.x`, `[::1]`). Read from env or keychain. Never persisted in `config.json`. |
| `WIGOLO_EMBEDDING_REQUEST_TIMEOUT_MS` | `30000` | Remote embedding request timeout in milliseconds. A bad value falls back to the default. |
| `WIGOLO_RERANKER_BASE_URL` | unset | Hosted reranker URL for `workers-ai` (Workers AI shape: `.../ai/run/@cf/baai/bge-reranker-base`) and for `decision` (any Jev-API-compatible endpoint, e.g. `https://opencode.ai/inference/systemone/v1/systemone`, a Cloudflare Clef endpoint, or a self-hosted Kev/Ollaya URL). `remote` uses `WIGOLO_RERANK_API_BASE` instead. |
| `WIGOLO_RERANKER_API_KEY` | unset | Bearer token for the hosted reranker, for `workers-ai` and `decision` (`remote` uses `WIGOLO_RERANK_API_KEY`). **Optional** for `decision`: self-hosted Kev/Ollaya commonly run unauthenticated. |
| `WIGOLO_RERANKER_MODEL` | `bge-reranker-v2-m3` | Reranker model id. For `decision`: the vendor's model name (e.g. `jev-1.13`, `jev-1.13-free`, or a self-hosted name). |

> **Hosted reranking is uncalibrated.** The tier-1 boundary for a hosted adapter
> (`remote`, `workers-ai`, `decision`/`jev`) is 0.5 on the host's own relevance
> scale. That number is the logistic midpoint, NOT a threshold measured against
> any particular model, so a hosted tier-1 result means "the endpoint thinks this
> is more likely relevant than not" — not that it cleared a tuned bar. Only the
> on-device cross-encoder's thresholds are derived from data. If relevance
> ordering matters more than latency, keep `WIGOLO_RERANKER=onnx`; if a hosted
> model returns scores outside [0,1] it is detected and scored as logits rather
> than silently clamped.

### Env naming

Every knob on this surface is `WIGOLO_<AREA>_<THING>` so `env | grep WIGOLO_`
is self-explanatory:

| Area | Names |
|---|---|
| Embeddings | `WIGOLO_EMBEDDING_PROVIDER`, `_BASE_URL`, `_API_BASE`, `_API_KEY`, `_MODEL`, `_INPUT_TYPE`, `_IDLE_TIMEOUT`, `_REQUEST_TIMEOUT_MS` |
| Reranker | `WIGOLO_RERANKER` (mode), `_BASE_URL`, `_API_KEY`, `_MODEL`, `_IDLE_TIMEOUT_MS` |
| Browser | `WIGOLO_BROWSER_PROCESS_IDLE_TIMEOUT`, plus the pre-existing `WIGOLO_BROWSER_TYPES` / `_CHANNEL` / `_HEADFUL` / `_WINDOWLESS`, and `WIGOLO_CHROME_PATH` |

The bare `BROWSER_PROCESS_IDLE_TIMEOUT` was normalized to
`WIGOLO_BROWSER_PROCESS_IDLE_TIMEOUT` and the old spelling still works.
`WIGOLO_EMBEDDING_IDLE_TIMEOUT_MS` is also accepted, for symmetry with the
reranker's `_MS` suffix.

The vector width is **not** configurable: `vec_documents.embedding` is declared
`float[384]` in the schema and inserts are not length-checked, so a different
width could only corrupt nearest-neighbour results. A hosted model that is
natively wider must be asked for 384 dims via the `dimensions` request
parameter (OpenRouter and OpenAI support truncation).

### Moving inference off the machine

Two independent switches trade local RAM for network calls:

```bash
# Embeddings → hosted. Cloudflare's @cf/baai/bge-small-en-v1.5 is the SAME
# model as the local default at the same 384 dims, so cached vectors stay
# valid — no re-index.
export WIGOLO_EMBEDDING_PROVIDER=openai-compatible
export WIGOLO_EMBEDDING_BASE_URL=https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT/ai/v1
export WIGOLO_EMBEDDING_API_KEY=$CF_TOKEN
export WIGOLO_EMBEDDING_MODEL=@cf/baai/bge-small-en-v1.5

# Any OpenAI-compatible embeddings endpoint works. BASE_URL accepts either the
# API base or the full /embeddings URL, so documented endpoints paste directly.
# OpenCode Go (384 dims via the `dimensions` parameter):
export WIGOLO_EMBEDDING_PROVIDER=openai-compatible
export WIGOLO_EMBEDDING_BASE_URL=https://opencode.ai/inference/go/openai/v1/embeddings
export WIGOLO_EMBEDDING_API_KEY=$OPENCODE_API_KEY
export WIGOLO_EMBEDDING_MODEL=text-embedding-3-small

# OpenRouter:
# export WIGOLO_EMBEDDING_BASE_URL=https://openrouter.ai/api/v1/embeddings
# export WIGOLO_EMBEDDING_API_KEY=$OPENROUTER_API_KEY
# export WIGOLO_EMBEDDING_MODEL=openai/text-embedding-3-small

# Reranker → hosted. Three wire formats, many vendors:
#   workers-ai = Workers AI reranker shape ({query, contexts, top_k})
#                — BASE_URL .../ai/run/@cf/baai/bge-reranker-base
#   decision   = any Jev-API-compatible decision model ({model, state, questions})
#                — Jev, Clef, Kev, Decision Models, Ollaya, pplx-decider-style
#   remote     = Cohere-shape /rerank ({model, query, documents, top_n})
#                — any self-hosted Cohere-compatible server, via RERANK_API_BASE
# workers-ai and decision share BASE_URL/_API_KEY; remote has its own pair.
# Changing vendor = changing those vars plus MODEL. No code change.
# NOTE: all three are MODEL changes from the local ms-marco cross-encoder, so
# RERANK_RELEVANCE_THRESHOLD / RERANK_TIER_MARGIN must be re-derived before
# trusting relevance_score or tier-1 results.
export WIGOLO_RERANKER=decision
export WIGOLO_RERANKER_BASE_URL=https://opencode.ai/inference/systemone/v1/systemone
export WIGOLO_RERANKER_MODEL=jev-1.13          # or jev-1.13-free
export WIGOLO_RERANKER_API_KEY=$OPENCODE_API_KEY

# Same mode, different vendor (self-hosted, no auth needed):
# export WIGOLO_RERANKER_BASE_URL=http://localhost:8080/v1/systemone
# export WIGOLO_RERANKER_MODEL=kev-local
# (unset WIGOLO_RERANKER_API_KEY)
```

Measured on a cold daemon doing one browser fetch + one search: node RSS
**881 MB → 279 MB**. Boot memory is unchanged (~220 MB, which is the daemon's
own module graph, not the models).

Whether a given gateway can serve each job:

| Provider | Embeddings | Rerank |
|---|---|---|
| Cloudflare Workers AI | yes — `@cf/baai/bge-small-en-v1.5` (384, same model) | yes — `@cf/baai/bge-reranker-base` (`workers-ai`); Clef also via `decision` |
| OpenRouter | yes — `/embeddings`, accepts `dimensions` | no |
| OpenCode Go | yes — `/inference/go/openai/v1/embeddings`, accepts `dimensions` | **yes** — Jev at `/inference/systemone/v1/systemone` (`decision`) |
| TypeSafe Jev (direct) | no | yes (`decision`) |
| Kev / Ollaya / Decision Models / Clef self-hosted | no | yes (`decision`) |
| Laya / pplx-decider | no | same question types, own endpoint — needs a thin adapter |
| OpenAI / Jina / Voyage / Together / DeepInfra | yes (check the width) | provider-specific |
| llama.cpp / LM Studio / Ollama | yes — point `BASE_URL` at it | — |

**Why one `decision` mode rather than a mode per vendor:** "Jev-API compatible"
is the category's de-facto wire standard, and Ollaya exists specifically to
serve Laya/Kev/Clef and others **locally on Jev's endpoint**. Baking a vendor
name into the enum would have meant a new provider per product across a market
of ~20. `decision` covers the compatible majority; only the two "own endpoint,
same question types" outliers need an adapter.

| `WIGOLO_RELEVANCE_THRESHOLD` | `0` | Drop search results below this reranker score (0 = keep all). |

Selecting a backend does not enable the ML reranker at default search depth. A deep search downloads the local model on first use unless setup or warmup already cached it. To use a remote endpoint instead, set the following variables.

```bash
export WIGOLO_RERANKER=remote
export WIGOLO_RERANK_API_BASE=http://127.0.0.1:8082/v1
export WIGOLO_RERANKER_MODEL=bge-reranker-v2-m3
# WIGOLO_RERANK_API_KEY works over plain HTTP only on loopback; use HTTPS for any other host.
```

Wigolo sends `{ "model": "...", "query": "...", "documents": ["..."], "top_n": 2 }` to `/rerank`. The response must contain `results` with at least `top_n` entries shaped `{ "index": 0, "relevance_score": 0.9 }` (or `score`); if the service scores every document, Wigolo keeps the best `top_n`. Indexes refer to the original document order. This is a Cohere-style contract; OpenAI does not define a universal rerank API. Queries and candidate text are sent to the configured endpoint. Remote mode does not download the local model. `warmup` and `doctor` check configuration without contacting the endpoint; the first rerank request verifies service availability. Search falls back to its existing ordering if the endpoint fails.

## Remote embeddings

To use a local or self-hosted embedding service, set `WIGOLO_EMBEDDING_API_BASE` to an OpenAI-compatible base URL. Wigolo sends `{ "model": "...", "input": ["..."] }` to `/embeddings`. The response must hold one vector per input in `data[].embedding`.

Each vector must have 384 values. The vector index uses that size. Wigolo rejects a wrong-size vector with a clear error. Remote mode does not download the bundled embedding model.

Wigolo trims input to `WIGOLO_EMBEDDING_MAX_TEXT_LENGTH` before the send. The default is 8000 characters. Set the server-side limit above that value if the server also truncates. A server that rejects over-length input now receives trimmed text instead.

```bash
export WIGOLO_EMBEDDING_API_BASE=http://127.0.0.1:8080/v1
export WIGOLO_EMBEDDING_MODEL=BAAI/bge-small-en-v1.5
# WIGOLO_EMBEDDING_API_KEY works over plain HTTP only on loopback; use HTTPS for any other host.
```

`warmup` sends one short probe request. Cache writes and `find_similar` use the remote endpoint from then on.

### Changing the endpoint or the model

The vector store tags each row with a model id. That id combines the model name with the endpoint host and path. `find_similar` scores only rows that carry the active model id.

A change to `WIGOLO_EMBEDDING_API_BASE` or `WIGOLO_EMBEDDING_MODEL` therefore hides every row from the old provider. `wigolo backfill` selects only URLs with no vector row, so it does not repair them. The CLI has no command that re-embeds one URL. Use the MCP `fetch` tool with `force_refresh: true` instead. A plain fetch returns from cache before the embed step runs.

The model id does not change when the weights behind the same endpoint and model name change. Rows from the old weights stay in the index. To re-embed them, call the MCP `fetch` tool with `force_refresh: true` for each URL. To drop every vector, run `wigolo config --cleanup cache`. That command also deletes the cached pages.

## Migrating a config from before the upstream rebase

Before the rebase onto upstream v0.3.0, this fork spelled its Workers AI reranker `remote`. Upstream's `remote` is the Cohere-shape adapter described above and reads `WIGOLO_RERANK_API_BASE` / `WIGOLO_RERANK_API_KEY`, so a carry-over config that still says `WIGOLO_RERANKER=remote` plus `WIGOLO_RERANKER_BASE_URL` now points the new adapter at a Workers AI URL and fails. Two ways forward:

```bash
# Keep Workers AI: same endpoint variables, new mode name.
export WIGOLO_RERANKER=workers-ai
export WIGOLO_RERANKER_BASE_URL=https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT/ai/run/@cf/baai/bge-reranker-base
export WIGOLO_RERANKER_API_KEY=$CF_TOKEN

# Or move to the Cohere-shape adapter, which has its own variables.
export WIGOLO_RERANKER=remote
export WIGOLO_RERANK_API_BASE=https://reranker.example.com/v1
export WIGOLO_RERANK_API_KEY=...
```

The `custom` mode was removed with the rebase. It was a documented no-op that fell through to passthrough, so `WIGOLO_RERANKER=custom` now selects nothing that reranks — use `none` when the intent is to skip reranking, or one of the modes above when it is not.

## LLM providers (optional)

Core tools never need an LLM. Configuring one adds answer synthesis (`format: "answer"` on search), essay-grade research briefs, and a structured-extraction fallback.

| Env var | Default | What it does |
| --- | --- | --- |
| `WIGOLO_LLM_PROVIDER` | unset | `anthropic`, `openai`, `gemini`, `groq`, or `ollama` (any local OpenAI-compatible server). |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `GEMINI_API_KEY` / `GROQ_API_KEY` | unset | Per-provider keys, read from env. |
| `WIGOLO_LLM_API_KEY` | unset | Generic key slot (used by `init --provider=...`; stored in the OS keychain, never passed as a flag). |
| `WIGOLO_LLM_MODEL` | provider default | Override the model name. |
| `WIGOLO_LLM_BASE_URL` | `http://localhost:11434` | Custom base URL for the `ollama` provider — point it at any keyless OpenAI-compatible server (Ollama, vLLM, LM Studio). |
| `OPENAI_BASE_URL` | OpenAI | With `WIGOLO_LLM_PROVIDER=openai`, send requests to another OpenAI-compatible service that takes an API key. |
| `WIGOLO_LLM_CACHE_TTL_DAYS` | `7` | Cache lifetime for LLM outputs. |
| `WIGOLO_LLM_MAX_CALLS_PER_REQUEST` | `1` | Hard cap on LLM calls per tool request. |

### Using an OpenAI-compatible provider

Any service that speaks the OpenAI API works through the `openai` provider: set its base URL, its key, and one of its model names.

```bash
export WIGOLO_LLM_PROVIDER=openai
export OPENAI_BASE_URL=https://api.example.com/v1   # the service's OpenAI-compatible endpoint
export OPENAI_API_KEY=sk-...                        # your key for that service
export WIGOLO_LLM_MODEL=model-name                  # one of its model ids
```

### Keyless local ladder

| Env var | Default | What it does |
| --- | --- | --- |
| `WIGOLO_LOCAL_LLM` | `off` | `off` (never probe), `auto` (probe the default local endpoint and use it when reachable), or an explicit `http(s)://` endpoint to probe. |
| `WIGOLO_LOCAL_LLM_MODEL` | auto-pick | Preferred model name for the local tier. |

With `WIGOLO_LOCAL_LLM=auto` and a local model server running, you get synthesis with zero API keys and zero cloud round-trips.

## Cache lifetimes

| Env var | Default | What it does |
| --- | --- | --- |
| `CACHE_TTL_SEARCH` | `86400` (1 day) | Seconds a cached search result is served without re-querying. |
| `CACHE_TTL_CONTENT` | `604800` (7 days) | Seconds a cached page is served without refetching. |

Per-call `force_refresh: true` skips both and goes to the network. `wigolo cache clear` and `wigolo config --cleanup cache` manage the store; see [tools → cache](./tools.md#cache).

## Serve / daemon

| Env var | Default | What it does |
| --- | --- | --- |
| `WIGOLO_DAEMON_PORT` | `3333` | Default port for `wigolo serve`. |
| `WIGOLO_DAEMON_HOST` | `127.0.0.1` | Default bind host. |
| `WIGOLO_API_TOKEN` | unset | Bearer token required on the REST + MCP surface. **Required** for non-loopback binds. |
| `WIGOLO_API_TOKEN_FILE` | unset | Read the token from a file (Docker/systemd secret pattern). |
| `WIGOLO_SERVE_ALLOW_UNAUTHENTICATED` | unset | `1` opts into open remote access (same as `--allow-unauthenticated`). |
| `WIGOLO_SERVE_ALLOWED_ORIGINS` | unset | Comma-separated exact origins (no wildcards) allowed on the MCP transport (`/mcp`, `/sse`, `/messages`). For clients that send an `Origin` header without a CORS preflight (server-side clients, Electron main processes, proxies); browser pages are not supported, as the daemon sends no CORS headers. Honoured only when an API token is set (`WIGOLO_API_TOKEN` or `WIGOLO_API_TOKEN_FILE`), and the bearer token is still required. Admin routes refuse any `Origin` regardless. |
| `WIGOLO_SERVE_ALLOW_LOCAL_TARGETS` | unset | `1` lets a remote-exposed daemon fetch loopback/localhost URLs (blocked by default). |
| `WIGOLO_SERVE_MAX_BODY_BYTES` | `1 MiB` (5 MiB for diff/extract) | Request-body cap. |
| `WIGOLO_SERVE_MAX_CONCURRENCY` | `16` | In-flight request cap on `/v1`. |
| `WIGOLO_SERVE_TIMEOUT_SCALE` | `1` | Multiplier on per-route response deadlines. |
| `WIGOLO_SERVE_REQUEST_TIMEOUT_MS` | `120000` | Whole-request timeout (slow-client guard). |
| `WIGOLO_SERVE_HEADERS_TIMEOUT_MS` | `60000` | Header-receipt timeout. |

Full endpoint + auth semantics — including the opt-in [compat shim](./rest-api.md#compat-shim) — in [REST API](./rest-api.md) and [self-hosting](./self-hosting.md).

## Telemetry

Off by default, and stays off unless you opt in.

| Env var | Default | What it does |
| --- | --- | --- |
| `WIGOLO_TELEMETRY` | unset | `1` enables event logging to a local file: `~/.wigolo/telemetry/events-YYYYMMDD.ndjson`. Nothing is transmitted. |
| `WIGOLO_TELEMETRY_ENDPOINT` | unset | Only if you set this does wigolo additionally POST events to that URL (yours). |

## Logging

| Env var | Default | What it does |
| --- | --- | --- |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error`. |
| `LOG_FORMAT` | `json` | `json` or `text`. |

All logs go to **stderr** — stdout is reserved for MCP protocol traffic and `--json` tool output, so logs never corrupt either.

[← Docs index](./README.md) · [Next: Tools](./tools.md)
