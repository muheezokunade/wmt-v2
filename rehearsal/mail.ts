// SATURDAY (Reviewer, #830 25 Dec): the sign-in code from the local mail catcher that `supabase start` runs.
// Local stack only: it refuses any address that isn't 127.0.0.1 or localhost. Prints no code.
const MAIL = process.env.MAIL_URL ?? 'http://127.0.0.1:54324';

function local(url: string) {
  const host = new URL(url).hostname;
  if (!['127.0.0.1', 'localhost'].includes(host)) throw new Error('Local mail catcher only: refusing ' + host);
}

type Found = { id: string; at: number };

/** The newest message to this address, as Mailpit (newer CLIs) or Inbucket (older ones) lists it. */
async function newest(email: string): Promise<{ text: string; at: number } | null> {
  local(MAIL);
  const search = await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`).catch(() => null);
  if (search?.ok) {
    const body = (await search.json()) as { messages?: { ID: string; Created: string }[] };
    const list: Found[] = (body.messages ?? []).map((m) => ({ id: m.ID, at: Date.parse(m.Created) }));
    list.sort((a, b) => b.at - a.at);
    if (!list[0]) return null;
    const message = (await (await fetch(`${MAIL}/api/v1/message/${list[0].id}`)).json()) as { Text?: string; HTML?: string };
    return { text: `${message.Text ?? ''}\n${message.HTML ?? ''}`, at: list[0].at };
  }
  const box = email.split('@')[0];
  const inbox = await fetch(`${MAIL}/api/v1/mailbox/${encodeURIComponent(box)}`).catch(() => null);
  if (!inbox?.ok) return null;
  const items = ((await inbox.json()) as { id: string; date: string }[]).map((m) => ({ id: m.id, at: Date.parse(m.date) }));
  items.sort((a, b) => b.at - a.at);
  if (!items[0]) return null;
  const message = (await (await fetch(`${MAIL}/api/v1/mailbox/${encodeURIComponent(box)}/${items[0].id}`)).json()) as {
    body?: { text?: string; html?: string };
  };
  return { text: `${message.body?.text ?? ''}\n${message.body?.html ?? ''}`, at: items[0].at };
}

/** Waits up to `ms` for an email to this address that came after `since`, and returns its 8-digit (or 6-digit) code. */
export async function codeFromEmail(email: string, since: number, ms = 60_000): Promise<string> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const found = await newest(email);
    if (found && found.at >= since - 2_000) {
      const code = /\b(\d{8})\b/.exec(found.text)?.[1] ?? /\b(\d{6})\b/.exec(found.text)?.[1];
      if (code) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error('No sign-in email arrived in the local mail catcher');
}
