import { allowedOrigin, checkUser, cors, notSignedIn, reply, UUID } from './checkout';
import { rpc, verify, type Env } from './backend';

const requestFormat = /^wmt_refund_[0-9a-f]{32}$/;
const states = ['pending', 'processing', 'needs-attention', 'failed', 'processed'];
type Reserved = {
  request: string;
  payment_reference: string;
  payment_id: number;
  amount: number;
  currency: string;
  provider_status: string | null;
};
type Refund = {
  id?: number;
  reference?: string;
  refund_reference?: string;
  domain?: string;
  amount?: number;
  currency?: string;
  status?: string;
  transaction?: number | { id?: number; reference?: string };
};

async function paystack(env: Env, path: string, body?: Record<string, unknown>) {
  const response = await fetch('https://api.paystack.co/refund' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + env.PAYSTACK_SECRET_KEY, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!response?.ok) return null;
  const answer = await response.json().catch(() => null) as { status?: boolean; data?: Refund | Refund[] } | null;
  if (!answer?.status || !answer.data) return null;
  return Array.isArray(answer.data) ? answer.data.find((item) => (item.reference ?? item.refund_reference) === path.split('=').at(-1)) ?? null
    : answer.data;
}

export async function refundProgress(env: Env, state: string, data: Refund): Promise<string> {
  const request = data.refund_reference ?? data.reference;
  if (typeof data.id !== 'number') return 'ignored';
  await rpc(env, 'record_admin_refund_update', {
    p_request: request && requestFormat.test(request) ? request : null,
    p_provider_id: data.id, p_state: state,
  });
  return 'applied';
}

/**
 * F-10 (#263): a refund moves money, so like every admin function in the database since #307 it needs
 * the second step. Auth has already checked this token (checkUser), so its claims can be read here.
 * A token that isn't the user Auth checked, or that hasn't passed an authenticator code (aal2), is refused.
 */
export function passedSecondStep(token: string, userId: string): boolean {
  const part = token.split('.')[1];
  if (!part) return false;
  try {
    const bytes = Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as { sub?: unknown; aal?: unknown } | null;
    return claims?.sub === userId && claims.aal === 'aal2';
  } catch {
    return false;
  }
}

export async function adminRefund(request: Request, env: Env): Promise<Response> {
  const origin = allowedOrigin(request.headers.get('Origin'), env);
  if (request.method === 'OPTIONS') return new Response(null, { status: origin ? 204 : 403, headers: cors(origin) });
  if (!origin) return reply(403, { error: 'origin_not_allowed' }, null);
  if (!env.PAYSTACK_SECRET_KEY.startsWith('sk_test_')) return reply(503, { error: 'test_refund_only' }, origin);

  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) return reply(401, { error: 'not_signed_in' }, origin);
  const form = await request.json().catch(() => null) as { space?: unknown; payment?: unknown; reason?: unknown } | null;
  if (typeof form?.space !== 'string' || !UUID.test(form.space) || typeof form.payment !== 'string' ||
      !UUID.test(form.payment) || typeof form.reason !== 'string' || form.reason.trim().length < 3 || form.reason.length > 20_000) {
    return reply(400, { error: 'invalid_refund_request' }, origin);
  }
  const check = await checkUser(env, token);
  if (!check.user) return notSignedIn(check, '/v1/admin/refunds', origin);
  const user = check.user;
  if (!passedSecondStep(token, user.id)) return reply(403, { error: 'second_step_required' }, origin);

  let reservation: Reserved;
  try {
    reservation = await rpc<Reserved>(env, 'reserve_admin_refund', {
      p_space: form.space, p_payment: form.payment, p_actor: user.id, p_reason: form.reason,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const status = message.includes('not_allowed') ? 403 : message.includes('payment_not_refundable') ? 409 : 502;
    return reply(status, { error: 'refund_unavailable' }, origin);
  }
  if (reservation.provider_status) return reply(200, { status: reservation.provider_status }, origin);

  // The reservation keeps the same reference through timeouts or duplicate submits. Lookup by
  // reference after an ambiguous response so a retry cannot refund the same payment twice.
  const refund = await paystack(env, '', {
    transaction: reservation.payment_reference, amount: reservation.amount, currency: reservation.currency,
    reference: reservation.request,
  }) ?? await paystack(env, '?reference=' + reservation.request);

  const transaction = typeof refund?.transaction === 'number' ? refund.transaction : refund?.transaction?.id;
  if (!refund || transaction !== reservation.payment_id || refund.domain !== 'test' || refund.amount !== reservation.amount ||
    refund.currency !== reservation.currency || (refund.reference ?? refund.refund_reference) !== reservation.request ||
    typeof refund.id !== 'number' || !refund.status || !states.includes(refund.status)) {
    return reply(502, { error: 'provider_confirmation_unavailable' }, origin);
  }

  try {
    if (refund.status === 'processed') {
      const verified = await verify(env, reservation.payment_reference);
      if (verified?.status === 'reversed') {
        const status = await rpc<string>(env, 'apply_payment_reversal', {
          p_reference: reservation.payment_reference, p_kind: 'refund', p_amount_kobo: refund.amount, p_refund_id: refund.id,
        });
        if (status === 'applied' || status === 'already') return reply(200, { status: 'processed' }, origin);
      }
    }
    const status = refund.status === 'processed' ? 'processing' : refund.status;
    await refundProgress(env, status, refund);
    return reply(200, { status }, origin);
  } catch {
    return reply(502, { error: 'provider_confirmation_unavailable' }, origin);
  }
}
