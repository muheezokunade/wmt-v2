-- DUE-DAY (Reviewer, 24 Dec): "Your membership is due tomorrow" goes out 12 to 36 hours ahead, so for a payment due at midnight it
-- arrives a day early: at midday on 30 December for 1 January. The reminder now names the day, on the member's own clock, which is the
-- day Membership shows. When it's sent, who gets it, the rest of its words and its key are the same, so nobody is told twice.
-- It replaces one function and holds no table. (The last-day-to-pay notice works out "today" or "tomorrow" itself, and is right.)
do $$
declare
  fn constant regprocedure := 'private.renewal_reminders()';
  def text := pg_get_functiondef(fn);
  day constant text := ' || to_char(r.next_charge_at at time zone r.tz, ''FMDay FMDD FMMonth'')';
  said text;
begin
  foreach said in array array['Your membership renews', 'Your membership is due'] loop
    if (length(def) - length(replace(def, '''' || said || ' tomorrow''', ''))) <> length(said) + 11 then
      raise exception 'DUE-DAY: % has changed; update this migration', fn;
    end if;
    def := replace(def, '''' || said || ' tomorrow''', '''' || said || ' on ''' || day);
  end loop;
  execute def;
end $$;
