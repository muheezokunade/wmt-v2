-- Undo EVENT-RECORDING (20270222997565). DELETES EVERY FEEDBACK ANSWER and the recording links: export the CSV first if it's wanted.
-- Take the app's page and the Worker's route away first, or they answer "try again". A second run changes nothing.
begin;
do $$
declare
  r record;
  def text;
begin
  if to_regprocedure('public.submit_event_feedback(text, text, text, boolean, integer, text, text, text)') is null then
    raise notice 'EVENT-RECORDING isn''t here: nothing to undo';
    return;
  end if;
  for r in select * from (values
    ('public.admin_events()', '''whatsapp_link'', e.whatsapp_link, ''recording_url'', e.recording_url,', '''whatsapp_link'', e.whatsapp_link,'),
    ('public.admin_save_event(text, jsonb)', 'published, created_by, recording_url)', 'published, created_by)'),
    ('public.admin_save_event(text, jsonb)', E'            private.current_user_id(),\n            nullif(btrim(coalesce(p_fields ->> ''recording_url'', '''')), ''''))',
      '            private.current_user_id())'),
    ('public.admin_save_event(text, jsonb)', E'\n           recording_url = case when p_fields ? ''recording_url'' then excluded.recording_url else e.recording_url end,', ''),
    ('public.admin_save_event(text, jsonb)', ', ''recording_url'', v_row.recording_url);', ');'),
    ('private.delete_sign_ups(uuid)', E'\n  delete from public.event_feedback where email = v_email;', '')
  ) as x (fn, was, becomes) loop
    def := pg_get_functiondef(r.fn::regprocedure);
    if (length(def) - length(replace(def, r.was, ''))) / length(r.was) <> 1 then
      raise exception 'EVENT-RECORDING undo: % has changed; take that piece out by hand first', r.fn;
    end if;
    execute replace(def, r.was, r.becomes);
  end loop;
  execute $f$create or replace function public.event_page(p_key text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $b$
  select private.event_public(e) from public.events e where e.key = p_key and e.published
$b$ $f$;
  drop function public.admin_event_feedback(text);
  drop function public.submit_event_feedback(text, text, text, boolean, integer, text, text, text);
  drop table public.event_feedback;
  alter table public.events drop column recording_url;
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    delete from supabase_migrations.schema_migrations where version = '20270222997565';
  end if;
end $$;
commit;
