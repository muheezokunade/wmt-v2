// e2e reliability (#27, 12 Dec): the staging Auth and REST calls the e2e setup scripts make, with
// a retry when staging is busy. STAGING ONLY: the scripts that use this refuse production first.
//
// While many pull requests ran their previews at once, staging's gateway answered some admin calls
// with "upstream request timeout" (HTTP 504, plain text), and the setup stopped on a JSON parse
// error before Playwright ran. Here a busy answer (a network error, 429, 5xx, or a body that isn't
// JSON) is retried after a pause, up to RETRIES more times; any other answer comes back at once.
// Bodies are never printed, so no code, token or key reaches the log.

export const RETRIES = 2;
const PAUSES_MS = [5_000, 15_000];
const BUSY = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parse(text) {
  if (!text) return { json: true, data: null };
  try {
    return { json: true, data: JSON.parse(text) };
  } catch {
    return { json: false, data: null };
  }
}

/** One answer: { ok, status, data, busy }. busy means staging didn't really answer. */
async function once(input, init) {
  let res;
  try {
    res = await fetch(input, init);
  } catch (error) {
    return { ok: false, status: 0, data: null, busy: true, why: error?.cause?.code ?? error?.name ?? 'network error' };
  }
  const { json, data } = parse(await res.text());
  const busy = BUSY.has(res.status) || !json;
  return { ok: res.ok && json, status: res.status, data, busy, why: json ? `HTTP ${res.status}` : `HTTP ${res.status}, not JSON` };
}

/**
 * fetch with a retry while staging is busy. Returns { ok, status, data, retried }.
 * label names the call in the log (method and path only).
 */
export async function stagingFetch(input, init = {}, label = 'staging call') {
  let answer = await once(input, init);
  let retried = 0;
  while (answer.busy && retried < RETRIES) {
    const pause = PAUSES_MS[retried] ?? PAUSES_MS.at(-1);
    console.log(`${label}: staging was busy (${answer.why}); trying again in ${pause / 1000}s.`);
    await sleep(pause);
    retried += 1;
    answer = await once(input, init);
  }
  return { ok: answer.ok, status: answer.status, data: answer.data, retried, busy: answer.busy };
}

/**
 * Runs a whole step again while it fails because staging was busy. For steps that can't simply be
 * repeated call by call, such as a one-use sign-in token: the step makes a fresh one each time.
 */
export async function retryStep(label, step) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await step();
    } catch (error) {
      if (!error?.busy || attempt >= RETRIES) throw error;
      const pause = PAUSES_MS[attempt] ?? PAUSES_MS.at(-1);
      console.log(`${label}: staging was busy; starting the step again in ${pause / 1000}s.`);
      await sleep(pause);
    }
  }
}

/** An error that says whether staging was busy, for retryStep. */
export function callError(method, path, answer) {
  const detail = answer.data?.msg ?? answer.data?.message ?? answer.data?.error_code ?? answer.data?.code ?? '';
  const error = new Error(`${method} ${path.split('?')[0]} failed with HTTP ${answer.status}${answer.busy ? ' (staging busy)' : ''}: ${JSON.stringify(detail)}`);
  // Busy, or a call that was retried: the first try may have gone through (a one-use token spent,
  // an account made) before the gateway gave up, so the whole step is worth starting again.
  error.busy = Boolean(answer.busy || answer.retried);
  error.status = answer.status;
  error.code = answer.data?.error_code ?? answer.data?.code;
  return error;
}
