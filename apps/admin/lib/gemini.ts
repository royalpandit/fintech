const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/**
 * Google Search grounding, enabled for every agent.
 *
 * Several agent prompts instruct the model to look things up — the Earnings
 * Predictor says "MANDATORY LIVE EVENT SCRUB: You must perform an immediate
 * live web search". With no tools declared, the model still tried to call one
 * and the request died with finishReason MALFORMED_FUNCTION_CALL and zero text
 * parts, so the chat returned an empty reply.
 *
 * Grounding also fixes the quieter problem: ungrounded, the same agent answered
 * with a fabricated earnings date and spot price (Feb 2025 / $138.25) more than
 * a year out of date. For a finance product, confidently stale numbers are the
 * worse of the two failures.
 *
 * The model only searches when it decides to, so this costs nothing for agents
 * that don't need it.
 */
const GROUNDING_TOOLS = [{ google_search: {} }];

/*
 * Remember when search grounding is not on offer.
 *
 * Grounding is metered separately from generation and a free-tier key has none
 * of it, so every turn tried the grounded call, took a 429, and retried without
 * tools — two upstream round trips per message, for ever, plus a warning in the
 * log that reads like a fault.
 *
 * The first 429 parks grounding for half an hour and the retry carries the
 * turn. Nothing has to be configured, and a key that gains grounding later
 * picks it back up on its own once the window lapses.
 */
const GROUNDING_COOLDOWN_MS = 30 * 60_000;
let groundingBlockedUntil = 0;

function groundingAvailable(): boolean {
  return Date.now() >= groundingBlockedUntil;
}

function noteGroundingRefused(): void {
  const first = groundingAvailable();
  groundingBlockedUntil = Date.now() + GROUNDING_COOLDOWN_MS;
  if (first) {
    console.warn(
      "[Gemini] search grounding refused (429) — answering from the model's own knowledge for the next %d minutes",
      GROUNDING_COOLDOWN_MS / 60_000,
    );
  }
}

/**
 * Thinking tokens count against maxOutputTokens on these models, and grounding
 * adds a retrieval round trip, so 2048 left very little for the answer itself.
 */
const MAX_OUTPUT_TOKENS = 8192;

export type GeminiRole = "user" | "model";

export interface GeminiMessage {
  role: GeminiRole;
  content: string;
}

function apiKey() {
  const k = process.env.GEMINI_API_KEY;
  if (!k) throw new Error("GEMINI_API_KEY not set");
  return k;
}

function buildContents(history: GeminiMessage[], userMessage: string) {
  const contents = history.map(m => ({
    role: m.role,
    parts: [{ text: m.content }],
  }));
  contents.push({ role: "user", parts: [{ text: userMessage }] });
  return contents;
}

/** Stream Gemini response as SSE. Returns a ReadableStream of SSE lines. */
export function streamGeminiChat(opts: {
  model: string;
  systemPrompt: string;
  temperature: number;
  history: GeminiMessage[];
  userMessage: string;
}): ReadableStream<Uint8Array> {
  const { model, systemPrompt, temperature, history, userMessage } = opts;
  const url = `${BASE}/${model}:streamGenerateContent?alt=sse&key=${apiKey()}`;

  const payload = (grounded: boolean) =>
    JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: buildContents(history, userMessage),
      generationConfig: { temperature, maxOutputTokens: MAX_OUTPUT_TOKENS },
      ...(grounded ? { tools: GROUNDING_TOOLS } : {}),
    });

  const encoder = new TextEncoder();

  return new ReadableStream({
    async start(controller) {
      let fullText = "";
      let finishReason = "";
      try {
        const send = (grounded: boolean) =>
          fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: payload(grounded),
          });

        /*
         * Grounding has its own quota, and it is small.
         *
         * Search grounding is metered separately from generation, so once it is
         * spent every chat returned 429 and the assistant was simply down —
         * while the identical request without tools answered fine. An answer
         * from the model's own knowledge is worth having; no answer is not.
         */
        let res = await send(groundingAvailable());
        if (res.status === 429 && groundingAvailable()) {
          noteGroundingRefused();
          res = await send(false);
        }

        if (!res.ok || !res.body) {
          const errText = await res.text();
          console.error(`[Gemini] ${res.status} error for model ${model}:`, errText);
          let errMsg = `Gemini error (${res.status})`;
          try {
            const parsed = JSON.parse(errText);
            const msg: string = parsed?.error?.message ?? "";
            if (res.status === 429) errMsg = `Quota exceeded (${model}): ${msg || "check billing/limits"}`;
            else if (res.status === 401 || res.status === 403) errMsg = "Invalid Gemini API key.";
            else if (msg) errMsg = msg.slice(0, 200);
          } catch { errMsg = `Gemini error (${res.status}): ${errText.slice(0, 150)}`; }
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: errMsg })}\n\n`));
          controller.close();
          return;
        }

        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });

          const lines = buf.split("\n");
          buf = lines.pop() ?? "";

          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            const raw = line.slice(6).trim();
            if (!raw || raw === "[DONE]") continue;
            try {
              const parsed = JSON.parse(raw);
              const cand = parsed.candidates?.[0];
              if (cand?.finishReason) finishReason = cand.finishReason;
              // Join every part: a grounded turn can interleave parts, so
              // reading only parts[0] silently drops the rest.
              const text: string = (cand?.content?.parts ?? [])
                .map((part: { text?: string }) => part.text ?? "")
                .join("");
              if (text) {
                fullText += text;
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ text })}\n\n`));
              }
            } catch { /* skip malformed chunk */ }
          }
        }

        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true, full: fullText })}\n\n`));
      } catch (e) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: String(e) })}\n\n`));
      }
      controller.close();
    },
  });
}

/** Non-streaming single response for simple use cases. */
export async function geminiChat(opts: {
  model: string;
  systemPrompt: string;
  temperature: number;
  history: GeminiMessage[];
  userMessage: string;
}): Promise<string> {
  const { model, systemPrompt, temperature, history, userMessage } = opts;
  const url = `${BASE}/${model}:generateContent?key=${apiKey()}`;

  const send = (grounded: boolean) =>
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: buildContents(history, userMessage),
        generationConfig: { temperature, maxOutputTokens: MAX_OUTPUT_TOKENS },
        ...(grounded ? { tools: GROUNDING_TOOLS } : {}),
      }),
    });

  // Grounding is metered separately and runs out well before generation does.
  // See the note beside GROUNDING_TOOLS.
  let res = await send(groundingAvailable());
  if (res.status === 429 && groundingAvailable()) {
    noteGroundingRefused();
    res = await send(false);
  }

  const data = await res.json();
  return joinParts(data);
}

/**
 * Every text part, not just the first.
 *
 * A grounded answer frequently arrives split across parts, and reading
 * `parts[0]` alone returned the opening sentence and dropped the rest.
 */
function joinParts(data: unknown): string {
  const parts = (data as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  })?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts.map(p => p?.text ?? "").join("").trim();
}

/**
 * Same call, but it throws instead of returning an empty string.
 *
 * The scheduled writers record why a run produced nothing, and "" cannot say
 * whether the key was rejected, the model refused, or grounding timed out.
 */
export async function geminiGenerateStrict(opts: {
  model: string;
  systemPrompt: string;
  temperature: number;
  userMessage: string;
  signal?: AbortSignal;
}): Promise<{ text: string; grounded: boolean }> {
  const { model, systemPrompt, temperature, userMessage, signal } = opts;
  const res = await fetch(`${BASE}/${model}:generateContent?key=${apiKey()}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userMessage }] }],
      generationConfig: { temperature, maxOutputTokens: MAX_OUTPUT_TOKENS },
      tools: GROUNDING_TOOLS,
    }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (data as { error?: { message?: string } })?.error?.message;
    throw new Error(`Gemini HTTP ${res.status}: ${msg ?? "unknown error"}`);
  }

  const text = joinParts(data);
  if (!text) {
    const reason = (data as { candidates?: { finishReason?: string }[] })
      ?.candidates?.[0]?.finishReason;
    throw new Error(`Gemini returned no text${reason ? ` (finishReason ${reason})` : ""}`);
  }

  /*
   * Whether the model actually searched, rather than answering from memory.
   *
   * Grounding is offered but not compelled — the model decides. Asked for a
   * commodities post it once skipped the search and still produced "gold
   * $4,160/oz" and a US 10-year at 5.27%, against a real $4,185.80 and 5.217%.
   * Close enough to pass a reading, wrong enough to publish, and pure luck
   * either way. Callers that assert current facts check this.
   */
  const grounded = Boolean(
    (data as { candidates?: { groundingMetadata?: unknown }[] })?.candidates?.[0]?.groundingMetadata,
  );

  return { text, grounded };
}
