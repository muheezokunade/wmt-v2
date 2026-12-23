// MAIL-FALLBACK: copies the two sign-in email templates and their subjects (supabase/templates, supabase/auth.json) into
// src/templates.ts, so the Worker sends exactly what Supabase sends by SMTP today. templates.test.ts fails if they drift:
// after changing a template, run `node workers/mail/make-templates.mjs`.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
export function templatesSource() {
  const auth = JSON.parse(readFileSync(`${root}supabase/auth.json`, 'utf8'));
  const file = (setting) => readFileSync(`${root}supabase/${auth[setting].replace(/^@/, '')}`, 'utf8');
  const templates = {
    code: { subject: auth.mailer_subjects_magic_link, html: file('mailer_templates_magic_link_content') },
    signup: { subject: auth.mailer_subjects_confirmation, html: file('mailer_templates_confirmation_content') },
  };
  return `// Made by workers/mail/make-templates.mjs from supabase/templates and supabase/auth.json. Don't edit by hand.\n`
    + `export const TEMPLATES = ${JSON.stringify(templates, null, 2)} as const;\n`;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(`${root}workers/mail/src/templates.ts`, templatesSource());
