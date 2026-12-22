-- SIGN-IN, M-68 (UX audit, 22 Dec): an invite link opened by someone who isn't signed in showed the ordinary "Welcome
-- back", and a bad link looked just the same. The sign-in screen can now ask about the link it was opened with.
-- It answers only whether the link works and the name of the group it opens. Not who made it, not who is in it, and
-- nothing is used up. A code is 12 random bytes, so it can't be guessed. join_space still decides at the join itself.
create function public.invite_status(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select case
              when i.revoked_at is not null then jsonb_build_object('status', 'invite_not_found')
              when i.expires_at is not null and i.expires_at <= now() then jsonb_build_object('status', 'invite_expired')
              when s.status <> 'active' then jsonb_build_object('status', 'space_closed')
              when i.max_uses is not null and i.use_count >= i.max_uses then jsonb_build_object('status', 'invite_used_up')
              else jsonb_build_object('status', 'ok', 'name', s.name)
            end
       from public.invites i
       join public.spaces s on s.id = i.space_id
      where i.code = p_code),
    jsonb_build_object('status', 'invite_not_found'));
$$;
revoke execute on function public.invite_status(text) from public;
grant execute on function public.invite_status(text) to anon, authenticated;
comment on function public.invite_status(text) is 'Whether an invite link works, and the name of the group it opens. For the sign-in screen (M-68).';
