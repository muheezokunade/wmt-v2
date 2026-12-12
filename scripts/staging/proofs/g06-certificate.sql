-- G-06 (Builder (Claude 3), #27, 12 Dec): issues a TEST certificate to a STAGING member and prints
-- its code for /verify/ (tracker Done when: "A certificate PDF verifies at /verify/WMT-XXXX-XX").
-- Issued with private.issue_certificate, as belts and streaks issue theirs: kind 'service', a subject
-- of its own each run, titled "Staging test certificate", so it can't be taken for a real one.
-- Audited. An admin can revoke it (You → Certificates for the member; revoke_certificate).
--   psql -v first_name=<who> -f ...
\set ON_ERROR_STOP on
begin;
\ir pick-member.sql
select private.issue_certificate(t.space_id, t.user_id, 'service',
         'staging-proof-' || to_char(now(), 'YYYYMMDDHH24MISS'), 'Staging test certificate',
         'Issued by the staging proofs workflow to check /verify/') as cert_id
  from target t \gset
select code from public.certificates where id = :'cert_id' \gset
insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
select space_id, null, 'staging_proofs.g06_certificate', 'certificates', :'cert_id'::uuid,
       jsonb_build_object('by', 'staging-proofs', 'staging_only', true)
  from target;
commit;

\echo 'The certificate, as /verify/ shows it to anyone (signed out):'
-- The certificate is issued already: a hiccup showing it as anon mustn't hide the code below.
\set ON_ERROR_STOP off
-- One transaction, so the role holds on the transaction pooler too.
begin;
set local role anon;
select public.verify_certificate(:'code') as verify;
rollback;
\echo 'VERIFY CODE:' :code
