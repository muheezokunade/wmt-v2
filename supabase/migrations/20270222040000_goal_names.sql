-- GOAL-NAMES (Muheez, 22 Dec): "(moved from old app)" stays out of goal names. The move called a member's goals "Faith (moved from
-- old app)", and keeping one for the next month copied the name. Now the move says "Faith", and Keep drops the words
-- from a goal the move named. Changes how new goals are named only: no goal already there is touched.
do $$
declare
  f record;
  def text;
begin
  for f in select * from (values
    ('migration.run_steps(text)', 'initcap(r.pillar) || '' (moved from old app)''', 'initcap(r.pillar)'),
    ('public.confirm_month_plan(uuid,date,jsonb)', 'v_old.pillar, v_old.title, v_old.why',
     'v_old.pillar, regexp_replace(v_old.title, ''^(Faith|Health|Learning|Work) \(moved from old app\)$'', ''\1''), v_old.why')
  ) as v (fn, old, new)
  loop
    def := pg_get_functiondef(f.fn::regprocedure);
    if position(f.old in def) = 0 then raise exception 'GOAL-NAMES: % has changed; update this migration', f.fn; end if;
    execute replace(def, f.old, f.new);
  end loop;
end $$;
