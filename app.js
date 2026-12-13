/* InferBench — browser-side streaming benchmark for OpenAI-compatible endpoints. */

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const LS = {
  key: "ib_key",
  base: "ib_base",
  selected: "ib_selected",
  history: "ib_history",
  task: "ib_task",
};

const TASKS = {
  chat: {
    label: "Chat",
    prompt: "Explain what an API gateway does in exactly three sentences.",
    maxTokens: 512,
    temp: 0.2,
    effort: "low",
  },
  reasoning: {
    label: "Reasoning",
    prompt:
      "A bat and a ball cost $1.10 total. The bat costs $1.00 more than the ball. How much does the ball cost? Think it through, then answer in one sentence.",
    maxTokens: 1024,
    temp: 0,
    effort: "high",
    score: (row) => (/\$?\s*0?\.05\b|5\s*cents|five\s*cents/i.test(row.text) ? 100 : 0),
  },
  code: {
    label: "Code",
    prompt:
      "Write a JavaScript function `twoSum(nums, target)` that returns the indices of the two numbers that add up to target. Return only the code, no explanation.",
    maxTokens: 1024,
    temp: 0,
    effort: "high",
  },
  custom: {
    label: "Custom",
    prompt: "",
    maxTokens: 1024,
    temp: 0.2,
    effort: "",
  },
};

const state = {
  key: localStorage.getItem(LS.key) || "",
  base: localStorage.getItem(LS.base) || "https://api.inferhub.sh/v1",
  models: [],
  selected: new Set(),
  task: "chat",
  running: false,
  abort: null,
  results: [],
  plannedTotal: 0,
  history: readJSON(LS.history, []),
};

try {
  const saved = JSON.parse(localStorage.getItem(LS.selected) || "[]");
  if (Array.isArray(saved)) state.selected = new Set(saved.filter((x) => typeof x === "string"));
} catch {
  /* ignore */
}

/* ---------- elements ---------- */
const apiKeyEl = $("#apiKey");
const baseUrlEl = $("#baseUrl");
const revealKeyBtn = $("#revealKey");
const connectBtn = $("#connectBtn");
const connError = $("#connError");
const connPill = $("#connPill");
const connText = $("#connText");
const modelsSection = $("#modelsSection");
const modelSearch = $("#modelSearch");
const tierFilter = $("#tierFilter");
const modelList = $("#modelList");
const modelCount = $("#modelCount");
const selectVisibleBtn = $("#selectVisible");
const clearModelsBtn = $("#clearModels");
const promptEl = $("#prompt");
const maxTokensEl = $("#maxTokens");
const repsEl = $("#reps");
const temperatureEl = $("#temperature");
const effortEl = $("#effort");
const runBtn = $("#runBtn");
const stopBtn = $("#stopBtn");
const statRuns = $("#statRuns");
const statRunsSub = $("#statRunsSub");
const statTtft = $("#statTtft");
const statTtftSub = $("#statTtftSub");
const statTps = $("#statTps");
const statTpsSub = $("#statTpsSub");
const statScore = $("#statScore");
const statScoreSub = $("#statScoreSub");
const ttftChart = $("#ttftChart");
const tpsChart = $("#tpsChart");
const runMeta = $("#runMeta");
const resultsBody = $("#resultsBody");
const tableWrap = $("#tableWrap");
const emptyState = $("#emptyState");
const exportCsvBtn = $("#exportCsv");
const exportJsonBtn = $("#exportJson");
const historyList = $("#historyList");
const clearHistoryBtn = $("#clearHistory");
const toasts = $("#toasts");
const detailDialog = $("#detailDialog");
const detailTitle = $("#detailTitle");
const detailBody = $("#detailBody");
const detailClose = $("#detailClose");

/* ---------- helpers ---------- */
function readJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clampNum(value, min, max, fallback) {
  const n = Number.parseFloat(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function isNum(v) {
  return typeof v === "number" && Number.isFinite(v);
}

function median(values) {
  const arr = values.filter(isNum).slice().sort((a, b) => a - b);
  if (!arr.length) return null;
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

function estimateTokens(text) {
  return text ? Math.ceil(text.length / 4) : 0;
}

function fmtMs(v) {
  if (!isNum(v)) return "—";
  return v < 1000 ? Math.round(v) + " ms" : (v / 1000).toFixed(2) + " s";
}

function fmtMsShort(v) {
  if (!isNum(v)) return "—";
  return v < 1000 ? Math.round(v) + " ms" : (v / 1000).toFixed(1) + " s";
}

function fmtTps(v) {
  if (!isNum(v)) return "—";
  return v >= 100 ? String(Math.round(v)) : v.toFixed(1);
}

function fmtInt(v) {
  return isNum(v) ? v.toLocaleString() : "—";
}

function tierClass(tier) {
  return ["official", "relay", "community", "stealth"].includes(tier) ? tier : "unknown";
}

function normalizeBase(raw) {
  let url = String(raw || "").trim().replace(/\/+$/, "");
  if (!url) url = "https://api.inferhub.sh/v1";
  if (!/^https?:\/\//i.test(url)) url = "https://" + url;
  if (!/\/v1$/i.test(url) && !/\/v1\//i.test(url)) url += "/v1";
  return url;
}

function toast(message, kind = "info") {
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.textContent = message;
  toasts.appendChild(el);
  setTimeout(() => {
    el.style.transition = "opacity .2s, transform .2s";
    el.style.opacity = "0";
    el.style.transform = "translateY(6px)";
    setTimeout(() => el.remove(), 220);
  }, 3600);
}

function setConn(kind, text) {
  connPill.className = "pill" + (kind ? " " + kind : "");
  connText.textContent = text;
}

function persistSelected() {
  localStorage.setItem(LS.selected, JSON.stringify(Array.from(state.selected)));
}

/* ---------- connection ---------- */
async function connect() {
  const key = apiKeyEl.value.trim();
  const base = normalizeBase(baseUrlEl.value);

  if (!key) {
    connError.textContent = "Enter your API key first.";
    apiKeyEl.focus();
    return;
  }

  apiKeyEl.value = key;
  baseUrlEl.value = base;
  connError.textContent = "";
  connectBtn.disabled = true;
  connectBtn.textContent = "Connecting…";
  setConn("busy", "Connecting…");

  try {
    const res = await fetch(base + "/models", {
      headers: { Authorization: "Bearer " + key },
    });
    if (!res.ok) throw new Error(await errorMessage(res));

    const payload = await res.json();
    const raw = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : [];
    state.models = raw
      .filter((m) => m && typeof m.id === "string")
      .map((m) => ({ id: m.id, tier: m.tier || "", owned_by: m.owned_by || "" }))
      .sort((a, b) => a.id.localeCompare(b.id));

    state.key = key;
    state.base = base;
    localStorage.setItem(LS.key, key);
    localStorage.setItem(LS.base, base);

    const valid = new Set(state.models.map((m) => m.id));
    for (const id of Array.from(state.selected)) if (!valid.has(id)) state.selected.delete(id);

    if (!state.selected.size) {
      for (const id of ["claude-opus-5.5", "gpt-oss-120b", "qwen3.8-27b"]) {
        if (valid.has(id)) state.selected.add(id);
      }
      if (!state.selected.size) state.models.slice(0, 3).forEach((m) => state.selected.add(m.id));
      persistSelected();
    }

    modelsSection.classList.remove("hidden");
    renderModels();
    updateModelCount();
    updateRunEnabled();
    setConn("ok", state.models.length + " models");
    toast("Connected · " + state.models.length + " models", "success");
  } catch (err) {
    setConn("err", "Connection failed");
    connError.textContent = err?.message || String(err);
    toast("Connection failed", "error");
  } finally {
    connectBtn.disabled = false;
    connectBtn.textContent = "Connect & load models";
  }
}

async function errorMessage(res) {
  let raw = "";
  try {
    raw = await res.text();
  } catch {
    /* ignore */
  }

  let msg = raw;
  try {
    const j = JSON.parse(raw);
    msg = j?.error?.message || j?.error?.code || j?.message || raw;
  } catch {
    /* keep raw */
  }

  const retry = res.headers.get("retry-after");
  return (
    res.status +
    (res.statusText ? " " + res.statusText : "") +
    " — " +
    String(msg || "request failed").slice(0, 320) +
    (retry ? " (retry after " + retry + "s)" : "")
  );
}

/* ---------- models ---------- */
function filteredModels() {
  const q = modelSearch.value.trim().toLowerCase();
  const tier = tierFilter.value;
  return state.models.filter((m) => {
    if (q && !m.id.toLowerCase().includes(q)) return false;
    if (tier && (m.tier || "") !== tier) return false;
    return true;
  });
}

function renderModels() {
  const list = filteredModels();
  if (!list.length) {
    modelList.innerHTML = '<p class="hint" style="padding:12px">No models match this filter.</p>';
    return;
  }

  modelList.innerHTML = list
    .map(
      (m) =>
        '<label class="model-row">' +
        '<input type="checkbox" data-model="' + esc(m.id) + '"' + (state.selected.has(m.id) ? " checked" : "") + ">" +
        '<span class="model-name" title="' + esc(m.id) + '">' + esc(m.id) + "</span>" +
        '<span class="badge ' + tierClass(m.tier) + '">' + esc(m.tier || "?") + "</span>" +
        "</label>"
    )
    .join("");
}

function updateModelCount() {
  modelCount.textContent = state.selected.size + " / 12 selected";
}

function updateRunEnabled() {
  runBtn.disabled = state.running || state.selected.size === 0;
}

/* ---------- benchmark ---------- */
class BenchError extends Error {
  constructor(message, status, retryAfter) {
    super(message);
    this.name = "BenchError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

async function runOne({ model, prompt, maxTokens, temperature, effort, signal }) {
  const headers = {
    "Content-Type": "application/json",
    Authorization: "Bearer " + state.key,
  };

  const payload = {
    model,
    messages: [{ role: "user", content: prompt }],
    max_tokens: maxTokens,
    stream: true,
    stream_options: { include_usage: true },
  };
  if (isNum(temperature)) payload.temperature = temperature;
  if (effort) payload.reasoning_effort = effort;

  const t0 = performance.now();
  let res;
  try {
    res = await fetch(state.base + "/chat/completions", {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new BenchError("Network error: " + (err.message || err), 0, null);
  }
  const tHeaders = performance.now();

  if (!res.ok) {
    throw new BenchError(await errorMessage(res), res.status, res.headers.get("retry-after"));
  }
  if (!res.body) throw new BenchError("Response has no body stream.", res.status, null);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let firstByteAt = null;
  let firstTokenAt = null;
  let firstContentAt = null;
  let firstReasoningAt = null;
  let text = "";
  let reasoning = "";
  let usage = null;
  let finishReason = "";
  let chunks = 0;

  const consume = (line, at) => {
    if (!line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") return;

    let obj;
    try {
      obj = JSON.parse(data);
    } catch {
      return;
    }

    chunks++;
    if (obj.usage) usage = obj.usage;

    const choice = (obj.choices || [])[0];
    if (!choice) return;
    if (choice.finish_reason) finishReason = choice.finish_reason;

    const delta = choice.delta || {};
    const hasReasoning = typeof delta.reasoning === "string" && delta.reasoning.length > 0;
    const hasReasoningContent = typeof delta.reasoning_content === "string" && delta.reasoning_content.length > 0;
    const hasContent = typeof delta.content === "string" && delta.content.length > 0;

    if (hasReasoning || hasReasoningContent) {
      if (firstReasoningAt == null) firstReasoningAt = at;
      if (firstTokenAt == null) firstTokenAt = at;
      reasoning += hasReasoningContent ? delta.reasoning_content : delta.reasoning;
    }

    if (hasContent) {
      if (firstContentAt == null) firstContentAt = at;
      if (firstTokenAt == null) firstTokenAt = at;
      text += delta.content;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const at = performance.now();
    if (firstByteAt == null) firstByteAt = at;
    buffer += decoder.decode(value, { stream: true });

    let nl;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).replace(/\r$/, "");
      buffer = buffer.slice(nl + 1);
      consume(line, at);
    }
  }
  if (buffer.trim()) consume(buffer.replace(/\r$/, ""), performance.now());

  const tEnd = performance.now();
  const inputTok = usage?.prompt_tokens ?? 0;
  const outTok = usage?.completion_tokens ?? estimateTokens(text + reasoning);
  const reasoningTok = usage?.completion_tokens_details?.reasoning_tokens ?? 0;
  const cachedTok = usage?.prompt_tokens_details?.cached_tokens ?? 0;

  return {
    ttft: tHeaders - t0,
    firstByte: firstByteAt == null ? null : firstByteAt - t0,
    firstToken: firstTokenAt == null ? null : firstTokenAt - t0,
    firstContent: firstContentAt == null ? null : firstContentAt - t0,
    total: tEnd - t0,
    inputTok,
    outTok,
    reasoningTok,
    cachedTok,
    e2eTps: outTok > 0 ? outTok / ((tEnd - t0) / 1000) : null,
    decodeTps: outTok > 0 && firstTokenAt != null ? outTok / ((tEnd - firstTokenAt) / 1000) : null,
    text,
    reasoning,
    finishReason,
    chunks,
    tier: res.headers.get("x-ih-tier") || "",
    pool: res.headers.get("x-ih-pool") || "",
    usedModel: res.headers.get("x-ih-model") || "",
  };
}

/* ---------- code scoring ---------- */
const WORKER_SRC = `
try {
  self.fetch = undefined;
  self.XMLHttpRequest = undefined;
  self.WebSocket = undefined;
  self.EventSource = undefined;
  self.importScripts = undefined;
} catch (e) {}
self.onmessage = function (e) {
  var tests = [
    { nums: [2, 7, 11, 15], target: 9, expect: [0, 1] },
    { nums: [3, 2, 4], target: 6, expect: [1, 2] },
    { nums: [3, 3], target: 6, expect: [0, 1] }
  ];
  try {
    var fn = new Function(e.data.code + "\\n;return typeof twoSum === 'function' ? twoSum : null;")();
    if (!fn) { self.postMessage({ error: 'twoSum is not defined' }); return; }
    var results = tests.map(function (t) {
      try {
        var out = fn(t.nums.slice(), t.target);
        var ok = Array.isArray(out) && out.length === 2 &&
          out.slice().sort(function (a, b) { return a - b; }).join(',') === t.expect.join(',');
        return { ok: ok, out: out };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    });
    self.postMessage({ results: results });
  } catch (err) {
    self.postMessage({ error: String(err) });
  }
};
`;

function extractCode(raw) {
  const s = String(raw || "").trim();
  const fence = s.match(/```(?:js|javascript|ts|typescript)?\s*\n?([\s\S]*?)```/i);
  return (fence ? fence[1] : s).trim();
}

function evaluateCode(raw) {
  return new Promise((resolve) => {
    const code = extractCode(raw);
    if (!code) return resolve({ score: 0, detail: "empty output" });

    const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
    const worker = new Worker(url);
    let settled = false;
    let timer = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      resolve(result);
    };

    timer = setTimeout(() => finish({ score: 0, detail: "timeout (3s)" }), 3000);

    worker.onmessage = (e) => {
      const data = e.data || {};
      if (data.error) return finish({ score: 0, detail: String(data.error) });
      const results = Array.isArray(data.results) ? data.results : [];
      const passed = results.filter((r) => r.ok).length;
      finish({
        score: Math.round((passed / Math.max(1, results.length)) * 100),
        detail: passed + "/" + results.length + " tests",
      });
    };
    worker.onerror = (e) => finish({ score: 0, detail: e.message || "worker error" });
    worker.postMessage({ code });
  });
}

/* ---------- run loop ---------- */
async function startRun() {
  if (state.running) return;

  const models = Array.from(state.selected);
  if (!models.length) return toast("Pick at least one model.", "warn");

  const prompt = promptEl.value.trim();
  if (!prompt) return toast("Prompt is empty.", "warn");

  const maxTokens = clampInt(maxTokensEl.value, 16, 32000, 1024);
  const temperature = clampNum(temperatureEl.value, 0, 2, 0.2);
  const reps = clampInt(repsEl.value, 1, 3, 1);
  const effort = effortEl.value;
  const task = state.task;
  const total = models.length * reps;
  const startedAt = Date.now();

  state.results = [];
  state.running = true;
  state.abort = new AbortController();
  state.plannedTotal = total;
  state.startedAt = startedAt;

  setRunningUI(true);
  renderResults();
  updateStats();
  renderCharts();

  let done = 0;
  let failed = 0;

  for (const model of models) {
    for (let rep = 1; rep <= reps; rep++) {
      if (!state.running) break;

      const row = {
        id: uid(),
        model,
        rep,
        task,
        status: "running",
        startedAt: Date.now(),
        ttft: null,
        firstByte: null,
        firstToken: null,
        firstContent: null,
        total: null,
        inputTok: 0,
        outTok: 0,
        reasoningTok: 0,
        cachedTok: 0,
        e2eTps: null,
        decodeTps: null,
        tier: "",
        pool: "",
        usedModel: "",
        finishReason: "",
        text: "",
        reasoning: "",
        score: null,
        scoreDetail: "",
        error: "",
      };
      state.results.push(row);
      renderResults();
      updateStats();

      try {
        const metrics = await runOne({
          model,
          prompt,
          maxTokens,
          temperature,
          effort,
          signal: state.abort.signal,
        });
        Object.assign(row, metrics, { status: "done" });

        if (task === "reasoning") {
          row.score = TASKS.reasoning.score(row);
        } else if (task === "code") {
          const scored = await evaluateCode(row.text);
          row.score = scored.score;
          row.scoreDetail = scored.detail;
        }
      } catch (err) {
        if (err?.name === "AbortError") {
          row.status = "stopped";
          row.error = "Stopped by user";
        } else {
          row.status = "error";
          row.error = err?.message || String(err);
          failed++;
        }
      }

      done++;
      renderResults();
      updateStats();
      renderCharts();
      updateRunProgress(done, total, failed, startedAt);

      if (state.running && done < total) await sleep(750);
    }
    if (!state.running) break;
  }

  state.running = false;
  setRunningUI(false);
  renderResults();
  updateStats();
  renderCharts();

  if (state.results.some((r) => r.status === "done")) {
    saveHistory(startedAt, task, reps);
  }

  if (!done) return;
  if (failed) toast("Finished with " + failed + " failed request" + (failed > 1 ? "s" : ""), "warn");
  else toast("Benchmark complete", "success");
}

function updateRunProgress(done, total, failed, startedAt) {
  runBtn.textContent = "Running " + done + "/" + total + "…";
  runMeta.textContent =
    done + "/" + total + " requests · " + (TASKS[state.task]?.label || state.task) +
    (failed ? " · " + failed + " failed" : "") +
    " · " + new Date(startedAt).toLocaleTimeString();
}

function setRunningUI(running) {
  runBtn.classList.toggle("running", running);
  stopBtn.classList.toggle("hidden", !running);
  connectBtn.disabled = running;
  if (!running) {
    runBtn.textContent = "Run benchmark";
    updateRunEnabled();
  } else {
    runBtn.disabled = true;
    runBtn.textContent = "Running…";
  }
}

function stopRun() {
  if (!state.running) return;
  state.running = false;
  state.abort?.abort();
}

/* ---------- results rendering ---------- */
function aggregates() {
  const groups = new Map();
  for (const row of state.results) {
    if (row.status !== "done") continue;
    if (!groups.has(row.model)) groups.set(row.model, []);
    groups.get(row.model).push(row);
  }

  return Array.from(groups.entries()).map(([model, rows]) => ({
    model,
    tier: rows[0].tier,
    ttft: median(rows.map((r) => r.ttft)),
    total: median(rows.map((r) => r.total)),
    tps: median(rows.map((r) => r.e2eTps)),
    score: rows.some((r) => isNum(r.score)) ? median(rows.map((r) => r.score)) : null,
  }));
}

function scoreClass(score) {
  if (!isNum(score)) return "";
  if (score >= 100) return "good";
  if (score >= 50) return "mid";
  return "bad";
}

function statusLabel(status) {
  return { running: "running", done: "done", error: "error", stopped: "stopped", queued: "queued" }[status] || status;
}

function rowHtml(row) {
  const sub = row.usedModel && row.usedModel !== row.model ? row.usedModel : row.pool;
  const statusTitle = row.error || row.finishReason || "";
  const score = isNum(row.score)
    ? '<span class="score-pill ' + scoreClass(row.score) + '" title="' + esc(row.scoreDetail) + '">' + row.score + "</span>"
    : "—";

  return (
    '<tr data-row-id="' + esc(row.id) + '">' +
    '<td class="model-cell"><span class="name">' + esc(row.model) + "</span>" +
    (sub ? '<span class="sub">' + esc(sub) + "</span>" : "") +
    "</td>" +
    "<td>" + (row.tier ? '<span class="badge ' + tierClass(row.tier) + '">' + esc(row.tier) + "</span>" : '<span class="badge unknown">—</span>') + "</td>" +
    '<td class="num">' + fmtMs(row.ttft) + "</td>" +
    '<td class="num">' + fmtMs(row.firstToken) + "</td>" +
    '<td class="num">' + fmtMs(row.total) + "</td>" +
    '<td class="num">' + fmtInt(row.outTok) + "</td>" +
    '<td class="num">' + fmtTps(row.e2eTps) + "</td>" +
    '<td class="num">' + score + "</td>" +
    '<td><span class="status-chip ' + esc(row.status) + '" title="' + esc(statusTitle) + '">' + statusLabel(row.status) + "</span></td>" +
    "</tr>"
  );
}

function renderResults() {
  const hasRows = state.results.length > 0;
  emptyState.classList.toggle("hidden", hasRows);
  tableWrap.classList.toggle("hidden", !hasRows);
  resultsBody.innerHTML = state.results.map(rowHtml).join("");
  exportCsvBtn.disabled = !hasRows;
  exportJsonBtn.disabled = !hasRows;

  if (!state.running && hasRows && runMeta.textContent === "No runs yet") {
    runMeta.textContent = state.results.length + " requests";
  }
}

function updateStats() {
  const done = state.results.filter((r) => r.status === "done");

  statRuns.textContent = String(done.length);
  if (state.running) {
    statRunsSub.textContent = "of " + state.plannedTotal + " planned";
  } else if (done.length) {
    statRunsSub.textContent = new Set(done.map((r) => r.model)).size + " models";
  } else {
    statRunsSub.textContent = "no runs yet";
  }

  const aggs = aggregates();

  const fastest = aggs.filter((a) => isNum(a.ttft)).sort((a, b) => a.ttft - b.ttft)[0];
  if (fastest) {
    statTtft.textContent = fmtMsShort(fastest.ttft);
    statTtftSub.textContent = fastest.model;
  } else {
    statTtft.textContent = "—";
    statTtftSub.textContent = "first byte";
  }

  const best = aggs.filter((a) => isNum(a.tps)).sort((a, b) => b.tps - a.tps)[0];
  if (best) {
    statTps.textContent = fmtTps(best.tps);
    statTpsSub.textContent = best.model;
  } else {
    statTps.textContent = "—";
    statTpsSub.textContent = "tokens / second";
  }

  const scored = aggs.filter((a) => isNum(a.score));
  if (scored.length) {
    const avg = scored.reduce((sum, a) => sum + a.score, 0) / scored.length;
    statScore.textContent = Math.round(avg) + "%";
    statScoreSub.textContent = scored.length + " model" + (scored.length > 1 ? "s" : "") + " scored";
  } else {
    statScore.textContent = "—";
    statScoreSub.textContent = "reasoning / code task";
  }
}

/* ---------- charts ---------- */
function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(out + "…").width > maxWidth) out = out.slice(0, -1);
  return out + "…";
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawBars(canvas, rows, format) {
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(240, canvas.clientWidth || canvas.parentElement?.clientWidth || 320);
  const rowH = 27;
  const pad = 7;
  const height = Math.max(170, rows.length * rowH + pad * 2 + 6);

  canvas.style.height = height + "px";
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  if (!rows.length) {
    ctx.fillStyle = "#5e6b7a";
    ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("No completed runs yet", width / 2, height / 2);
    return;
  }

  const labelW = Math.min(150, Math.max(82, width * 0.34));
  const valueW = 58;
  const barX = labelW + 8;
  const barMax = Math.max(20, width - barX - valueW - 4);
  const max = Math.max(...rows.map((r) => r.value), 1);

  ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  ctx.textBaseline = "middle";

  for (let p = 1; p <= 3; p++) {
    const x = barX + (barMax * p) / 4;
    ctx.strokeStyle = "#18202a";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, pad);
    ctx.lineTo(x, height - pad);
    ctx.stroke();
  }

  rows.forEach((row, index) => {
    const cy = pad + index * rowH + rowH / 2;

    ctx.textAlign = "left";
    ctx.fillStyle = "#8b98a8";
    ctx.fillText(fitText(ctx, row.label, labelW - 6), 0, cy);

    const barW = Math.max(2, (row.value / max) * barMax);
    ctx.fillStyle = index === 0 ? "#7ee787" : "rgba(108, 182, 255, 0.6)";
    roundRect(ctx, barX, cy - 6, barW, 12, 3);
    ctx.fill();

    ctx.textAlign = "right";
    ctx.fillStyle = index === 0 ? "#a7f3b2" : "#c9d4e0";
    ctx.fillText(format(row.value), barX + barMax + valueW - 2, cy);
  });
}

function renderCharts() {
  const aggs = aggregates();

  const ttftRows = aggs
    .filter((a) => isNum(a.ttft))
    .sort((a, b) => a.ttft - b.ttft)
    .map((a) => ({ label: a.model, value: a.ttft }));

  const tpsRows = aggs
    .filter((a) => isNum(a.tps))
    .sort((a, b) => b.tps - a.tps)
    .map((a) => ({ label: a.model, value: a.tps }));

  drawBars(ttftChart, ttftRows, (v) => (v < 1000 ? Math.round(v) + " ms" : (v / 1000).toFixed(2) + " s"));
  drawBars(tpsChart, tpsRows, (v) => fmtTps(v) + " t/s");
}

/* ---------- detail dialog ---------- */
function openDetail(id) {
  const row = state.results.find((r) => r.id === id);
  if (!row) return;

  detailTitle.textContent = row.model + " · rep " + row.rep + " · " + statusLabel(row.status);

  const lines = [];
  lines.push("TTFT        " + fmtMs(row.ttft));
  lines.push("first byte  " + fmtMs(row.firstByte));
  lines.push("first token " + fmtMs(row.firstToken));
  lines.push("total       " + fmtMs(row.total));
  lines.push("tokens      in " + fmtInt(row.inputTok) + " · out " + fmtInt(row.outTok) + " · reasoning " + fmtInt(row.reasoningTok) + " · cached " + fmtInt(row.cachedTok));
  lines.push("speed       " + fmtTps(row.e2eTps) + " t/s end-to-end · " + fmtTps(row.decodeTps) + " t/s decode");
  lines.push("route       " + (row.usedModel || row.model) + (row.tier ? " · " + row.tier : "") + (row.pool ? " · " + row.pool : ""));
  if (row.finishReason) lines.push("finish      " + row.finishReason);
  if (isNum(row.score)) lines.push("score       " + row.score + (row.scoreDetail ? " · " + row.scoreDetail : ""));
  if (row.error) lines.push("error       " + row.error);
  lines.push("");
  lines.push("--- response ---");
  lines.push(row.text || "(no text)");
  if (row.reasoning) {
    lines.push("");
    lines.push("--- reasoning ---");
    lines.push(row.reasoning);
  }

  detailBody.textContent = lines.join("\n");
  if (typeof detailDialog.showModal === "function") detailDialog.showModal();
  else detailDialog.setAttribute("open", "");
}

/* ---------- history ---------- */
function saveHistory(startedAt, task, reps) {
  const rows = state.results.map((r) => ({
    ...r,
    text: String(r.text || "").slice(0, 2000),
    reasoning: String(r.reasoning || "").slice(0, 1000),
  }));

  const entry = { id: uid(), ts: startedAt, task, reps, rows };
  state.history = [entry, ...state.history].slice(0, 10);
  try {
    localStorage.setItem(LS.history, JSON.stringify(state.history));
  } catch {
    /* quota */
  }
  renderHistory();
}

function renderHistory() {
  if (!state.history.length) {
    historyList.innerHTML = '<p class="hint">Completed sessions will appear here.</p>';
    return;
  }

  historyList.innerHTML = state.history
    .map((entry) => {
      const done = (entry.rows || []).filter((r) => r.status === "done");
      const models = new Set((entry.rows || []).map((r) => r.model)).size;
      const best = median(done.map((r) => r.ttft));
      const when = new Date(entry.ts);
      return (
        '<div class="history-item">' +
        '<div class="history-main">' +
        '<div class="history-title"><span class="task-badge">' + esc(TASKS[entry.task]?.label || entry.task) + "</span>" +
        models + " model" + (models === 1 ? "" : "s") + "</div>" +
        '<div class="history-meta">' + esc(when.toLocaleString()) + " · best TTFT " + fmtMs(best) + "</div>" +
        "</div>" +
        '<div class="history-actions">' +
        '<button class="btn ghost tiny" data-history-load="' + esc(entry.id) + '" type="button">Load</button>' +
        '<button class="btn ghost tiny" data-history-del="' + esc(entry.id) + '" type="button">Delete</button>' +
        "</div></div>"
      );
    })
    .join("");
}

function loadHistory(id) {
  const entry = state.history.find((h) => h.id === id);
  if (!entry) return;
  state.results = entry.rows || [];
  state.task = entry.task || "chat";
  state.plannedTotal = state.results.length;
  $$("#taskTabs .tab").forEach((b) => b.classList.toggle("active", b.dataset.task === state.task));
  renderResults();
  updateStats();
  renderCharts();
  toast("Loaded session · " + state.results.length + " requests", "success");
}

/* ---------- export ---------- */
function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value) {
  const s = String(value ?? "");
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function exportCsv() {
  const cols = [
    "model", "used_model", "tier", "pool", "task", "rep", "status",
    "ttft_ms", "first_byte_ms", "first_token_ms", "total_ms",
    "input_tokens", "output_tokens", "reasoning_tokens", "cached_tokens",
    "e2e_tps", "decode_tps", "score", "finish_reason", "error",
  ];
  const lines = [cols.join(",")];
  for (const r of state.results) {
    lines.push(
      [
        r.model, r.usedModel, r.tier, r.pool, r.task, r.rep, r.status,
        round(r.ttft), round(r.firstByte), round(r.firstToken), round(r.total),
        r.inputTok, r.outTok, r.reasoningTok, r.cachedTok,
        round(r.e2eTps, 2), round(r.decodeTps, 2), r.score ?? "", r.finishReason, r.error,
      ].map(csvCell).join(",")
    );
  }
  download("inferbench-" + timestamp() + ".csv", lines.join("\n"), "text/csv");
}

function exportJson() {
  const data = {
    exportedAt: new Date().toISOString(),
    baseUrl: state.base,
    task: state.task,
    results: state.results,
  };
  download("inferbench-" + timestamp() + ".json", JSON.stringify(data, null, 2), "application/json");
}

function round(value, digits = 1) {
  return isNum(value) ? Number(value.toFixed(digits)) : "";
}

function timestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return (
    d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "-" +
    pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds())
  );
}

/* ---------- task presets ---------- */
function applyTask(task, { setPrompt = true } = {}) {
  const preset = TASKS[task] || TASKS.chat;
  state.task = task;
  localStorage.setItem(LS.task, task);

  $$("#taskTabs .tab").forEach((btn) => btn.classList.toggle("active", btn.dataset.task === task));

  if (setPrompt && task !== "custom") promptEl.value = preset.prompt;
  maxTokensEl.value = String(preset.maxTokens);
  temperatureEl.value = String(preset.temp);
  effortEl.value = preset.effort || "";
}

/* ---------- init ---------- */
function bindEvents() {
  connectBtn.addEventListener("click", connect);
  apiKeyEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") connect();
  });
  baseUrlEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") connect();
  });

  revealKeyBtn.addEventListener("click", () => {
    const isPassword = apiKeyEl.type === "password";
    apiKeyEl.type = isPassword ? "text" : "password";
    revealKeyBtn.setAttribute("aria-pressed", String(isPassword));
  });

  modelSearch.addEventListener("input", renderModels);
  tierFilter.addEventListener("change", renderModels);

  modelList.addEventListener("change", (e) => {
    const box = e.target.closest('input[data-model]');
    if (!box) return;
    const id = box.dataset.model;

    if (box.checked && state.selected.size >= 12) {
      box.checked = false;
      toast("Up to 12 models per run.", "warn");
      return;
    }

    if (box.checked) state.selected.add(id);
    else state.selected.delete(id);
    persistSelected();
    updateModelCount();
    updateRunEnabled();
  });

  selectVisibleBtn.addEventListener("click", () => {
    for (const m of filteredModels()) {
      if (state.selected.size >= 12) break;
      state.selected.add(m.id);
    }
    persistSelected();
    renderModels();
    updateModelCount();
    updateRunEnabled();
  });

  clearModelsBtn.addEventListener("click", () => {
    state.selected.clear();
    persistSelected();
    renderModels();
    updateModelCount();
    updateRunEnabled();
  });

  $("#taskTabs").addEventListener("click", (e) => {
    const tab = e.target.closest(".tab");
    if (!tab) return;
    applyTask(tab.dataset.task);
  });

  runBtn.addEventListener("click", startRun);
  stopBtn.addEventListener("click", stopRun);

  exportCsvBtn.addEventListener("click", exportCsv);
  exportJsonBtn.addEventListener("click", exportJson);

  clearHistoryBtn.addEventListener("click", () => {
    if (!state.history.length) return;
    if (!confirm("Clear all saved sessions?")) return;
    state.history = [];
    localStorage.removeItem(LS.history);
    renderHistory();
    toast("History cleared", "success");
  });

  historyList.addEventListener("click", (e) => {
    const load = e.target.closest("[data-history-load]");
    const del = e.target.closest("[data-history-del]");
    if (load) loadHistory(load.dataset.historyLoad);
    if (del) {
      state.history = state.history.filter((h) => h.id !== del.dataset.historyDel);
      try {
        localStorage.setItem(LS.history, JSON.stringify(state.history));
      } catch {
        /* ignore */
      }
      renderHistory();
    }
  });

  resultsBody.addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-row-id]");
    if (tr) openDetail(tr.dataset.rowId);
  });

  detailClose.addEventListener("click", () => detailDialog.close());
  detailDialog.addEventListener("click", (e) => {
    if (e.target === detailDialog) detailDialog.close();
  });

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderCharts, 140);
  });
}

function init() {
  apiKeyEl.value = state.key;
  baseUrlEl.value = state.base;

  const savedTask = localStorage.getItem(LS.task);
  applyTask(savedTask && TASKS[savedTask] ? savedTask : "chat");

  bindEvents();
  renderHistory();
  renderResults();
  updateStats();
  renderModels();
  updateModelCount();
  updateRunEnabled();

  requestAnimationFrame(() => renderCharts());

  if (state.key) connect();
}

init();
