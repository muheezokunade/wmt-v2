"""Fresh local Supabase after the existing CI file check. No object storage calls."""
import psycopg2
from production import process

db = psycopg2.connect('postgresql://postgres:postgres@127.0.0.1:54322/postgres')
cur = db.cursor()
with db:
    cur.execute("""
      insert into public.files(space_id,owner_id,kind,mime,size_bytes,duration_seconds)
      select '00000000-0000-4000-8000-00000000ce02','00000000-0000-4000-8000-00000000ce01',
             kind, case when kind='donation_proof' then 'image/png' else 'audio/webm' end,
             4, case when kind='donation_proof' then null else 1 end
      from unnest(array['reflection_note','buddy_note','donation_proof','donation_proof']) kind
      returning id,kind
    """)
    rows = cur.fetchall()
    proof = next(i for i,k in rows if k == 'donation_proof')
    cur.execute("""update public.files set retention_until=now()-interval '1 day',
                   starred=(kind='buddy_note') where kind in ('reflection_note','buddy_note')""")
    cur.execute("select private.set_file_retention_from_confirmation(%s,now()-interval '91 days')", (proof,))

removed = []
assert process(db, False, removed.append) == 2 and not removed
assert process(db, True, removed.append) == 2
assert sorted(key.split('/')[1] for key in removed) == ['donation_proof','reflection_note']
assert process(db, True, removed.append) == 0
cur.execute('select kind from public.files order by kind')
assert cur.fetchall() == [('buddy_note',), ('donation_proof',)]
db.close()
print('A-06 kept the starred note and unconfirmed proof, removed two expired fixtures once.')
