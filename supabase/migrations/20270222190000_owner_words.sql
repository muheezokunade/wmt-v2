-- OWNER-WORDS (Reviewer's list, #27 22 Dec): say "group", never "Space". When WMT pauses or reopens a group, its owner
-- and admins were told "Your Space is paused" and "Your Space is open again", and the days it was paused were free days
-- named "Space paused". New notices and free days now say "group". Nothing already stored is changed.
--
-- The words are patched wherever they are, so this works whether SPACES-EXIT (20270222116000) has moved the pause into
-- private.park_space and private.unpark_space or not. Each must be found at least once, or this stops.
do $$
declare
  words constant text[][] := array[
    array['''Your Space is paused''', '''Your group is paused'''],
    array['''Your Space is open again''', '''Your group is open again'''],
    array['''Space paused''', '''Group paused''']];
  f record;
  def text;
  i int;
  found_at int[] := array[0, 0, 0];
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private') and p.prokind = 'f'
       and (p.prosrc like '%''Your Space is paused''%' or p.prosrc like '%''Your Space is open again''%' or p.prosrc like '%''Space paused''%')
  loop
    def := pg_get_functiondef(f.oid);
    for i in 1 .. 3 loop
      if position(words[i][1] in def) > 0 then
        found_at[i] := found_at[i] + 1;
        def := replace(def, words[i][1], words[i][2]);
      end if;
    end loop;
    execute def;
  end loop;
  for i in 1 .. 3 loop
    if found_at[i] = 0 then
      raise exception 'OWNER-WORDS: % is in no function any more; look again', words[i][1];
    end if;
  end loop;
end $$;
