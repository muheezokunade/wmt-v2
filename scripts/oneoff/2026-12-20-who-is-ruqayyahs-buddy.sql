-- Read-only (Muheez 20 Dec: "Who is Sumy?"): Ruqayyah's current buddy on the new app, and the old app's
-- names for the old buddy relationship "ruqayyah + Sumy". First names and old display names only.
select p_r.first_name as ruqayyah, p_b.first_name as buddy_first_name_v2, bp.started_on,
       (select pr.display_name from migration.old_user_profiles pr
          join migration.id_map m on m.old_table = 'users' and m.old_id = pr.user_id::text and m.new_id = p_b.id) as buddy_old_display_name
  from public.profiles p_r
  join public.buddy_pairs bp on bp.kind = 'buddy' and bp.ended_on is null and p_r.id in (bp.member_a, bp.member_b)
  join public.profiles p_b on p_b.id = case when bp.member_a = p_r.id then bp.member_b else bp.member_a end
 where lower(p_r.first_name) like 'ruqayyah%';
select pr.display_name as old_display_name, u_o.first_name as v2_first_name_if_moved
  from migration.old_user_profiles pr
  left join migration.id_map m on m.old_table = 'users' and m.old_id = pr.user_id::text
  left join public.profiles u_o on u_o.id = m.new_id
 where lower(pr.display_name) like 'sumy%';
