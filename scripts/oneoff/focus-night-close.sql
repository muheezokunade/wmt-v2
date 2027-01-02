-- FOCUS-NIGHT: closes tonight's recitation to everyone at once. Nothing anyone read is deleted; the app just stops showing it.
-- focus-night-open-owner.sql opens it to the owner again. Prints counts only.
begin;
update private.focus_night_settings set everyone = false where everyone;
delete from private.focus_night_people;
commit;
select (select count(*) from private.focus_night_people) as people, (select everyone from private.focus_night_settings) as everyone;
