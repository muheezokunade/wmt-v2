/**
 * A signal that gives up after `ms`. AbortSignal.timeout isn't on iPhones before iOS 16 or on older Chrome, and there it
 * throws: every request that used it would fail before it was sent. Where it's missing, a timer does the same.
 */
export function timeLimit(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException('The request took too long.', 'TimeoutError')), ms);
  return controller.signal;
}
