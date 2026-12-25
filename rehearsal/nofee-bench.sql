-- pgbench: one made-up member ticks, then (a third of them) starts paying their fee. Refusals that are rules come back as words.
\set n random(1, :members)
select rehearsal.tick(:n);
select rehearsal.pay(:n) where :n % 3 = 0;
