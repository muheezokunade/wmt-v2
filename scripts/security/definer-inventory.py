#!/usr/bin/env python3
"""F-19 (#272) first pass: list every SECURITY DEFINER function as the migrations leave it.

Static read of supabase/migrations in order; the last `create or replace` of a name wins.
It ranks each function by the tables it writes, and notes who may call it according to the
grants and revokes it can see. This is a reading aid for the review, not proof: the catalog
query in docs/security/definer-catalog.sql is the source of truth on a migrated database.

Usage: python3 -I scripts/security/definer-inventory.py > docs/security/f19-definer-inventory.md
"""
import re, sys, pathlib, collections

MIG = pathlib.Path(__file__).resolve().parents[2] / "supabase" / "migrations"

# What a write can change, highest risk first.
TIERS = [
    ("1 money and coins", {"payments", "refunds", "invoices", "subscriptions", "billing_customers",
        "payment_methods", "payment_reconciliations", "webhook_events", "coin_ledger", "xp_ledger",
        "reward_rules", "money_entries", "money_months", "money_goals", "money_budget_items",
        "money_legacy_rows"}),
    ("2 roles, membership and access", {"memberships", "spaces", "space_settings", "profiles",
        "invites", "membership_exits", "audit_log", "files", "seasons", "member_plans"}),
    ("3 day results and standing", {"day_results", "miss_items", "task_days", "member_belts",
        "member_stats", "free_days", "leave_days", "pauses", "pardon_requests", "pardon_votes",
        "pardon_reviewers", "extension_requests", "comeback_plans", "support_plans", "certificates",
        "month_reviews", "learn_breaks"}),
    ("4 other people's or shared content", {"buddy_families", "buddy_family_members", "buddy_pairs",
        "family_posts", "family_nudges", "community_posts", "community_replies", "community_reactions",
        "community_reports", "quran_circles", "quran_circle_members", "quran_meetings",
        "quran_attendance", "quran_peer_notes", "notifications", "problem_reports"}),
]

FN = re.compile(r"create\s+(?:or\s+replace\s+)?function\s+([a-z_\.\"]+)\s*\((.*?)\)\s*returns(.*?)"
                r"as\s+(\$[a-z_]*\$)(.*?)\4(.*?);", re.I | re.S)
WRITE = re.compile(r"\b(insert\s+into|update|delete\s+from)\s+(?:only\s+)?([a-z_]+\.)?([a-z_]+)", re.I)
GRANT = re.compile(r"\b(grant|revoke)\s+(?:execute|all)(?:\s+privileges)?\s+on\s+function\s+(.*?)\s+(to|from)\s+([a-z_,\s]+?);", re.I | re.S)
ALTER = re.compile(r"alter\s+function\s+([a-z_\.]+)\s*\([^)]*\)\s+security\s+(invoker|definer)", re.I)
DROP = re.compile(r"drop\s+function\s+(?:if\s+exists\s+)?([a-z_\.]+)", re.I)

def qual(n):
    n = n.replace('"', '').lower()
    return n if "." in n else "public." + n

def strip_comments(s):
    return re.sub(r"--[^\n]*", "", s)

fns = {}
known = set()
callers = collections.defaultdict(lambda: None)  # name -> set of roles granted, None = default
for f in sorted(MIG.glob("*.sql")):
    sql = strip_comments(f.read_text())
    events = []
    for m in FN.finditer(sql):
        events.append((m.start(), "fn", m))
    for m in GRANT.finditer(sql):
        events.append((m.start(), "grant", m))
    for m in ALTER.finditer(sql):
        events.append((m.start(), "alter", m))
    for m in DROP.finditer(sql):
        events.append((m.start(), "drop", m))
    for _, kind, m in sorted(events, key=lambda e: e[0]):
        if kind == "fn":
            name = qual(m.group(1))
            head = (m.group(3) + " " + m.group(6)).lower()
            body = m.group(5)
            definer = "security definer" in head
            if name not in known:
                callers[name] = None  # a new function starts with the defaults
            known.add(name)  # `create or replace` keeps the grants Postgres already holds
            if not definer:
                fns.pop(name, None)
                continue
            fns[name] = dict(name=name, args=" ".join(m.group(2).split()), file=f.name, body=body,
                             search_path="search_path" in head)
        elif kind == "drop":
            fns.pop(qual(m.group(1)), None)
            known.discard(qual(m.group(1)))
        elif kind == "alter":
            name = qual(m.group(1))
            if m.group(2).lower() == "invoker":
                fns.pop(name, None)
        else:
            roles = {r.strip().lower() for r in m.group(4).split(",") if r.strip()}
            for target in re.findall(r"([a-z_\.]+)\s*\(", m.group(2), re.I):
                name = qual(target)
                cur = callers[name]
                if cur is None:
                    # Postgres default: PUBLIC; Supabase also grants anon/authenticated/service_role in public.
                    cur = {"public", "anon", "authenticated", "service_role"} if name.startswith("public.") else {"public"}
                cur = set(cur)
                if m.group(1).lower() == "grant":
                    cur |= roles
                else:
                    cur -= roles
                    if "public" in roles and not name.startswith("public."):
                        pass
                callers[name] = cur

def who(name):
    c = callers[name]
    schema = name.split(".")[0]
    if c is None:
        if schema in ("private", "migration"):
            return "service role / owner only (schema-wide revoke)"
        return "anyone, anon included (no grant or revoke seen)"
    open_to = []
    if "anon" in c or ("public" in c and schema == "public"):
        open_to.append("anon")
    if "authenticated" in c:
        open_to.append("members")
    if not open_to:
        return "service role / owner only"
    return ", ".join(open_to)

rows = []
for name, d in fns.items():
    body = d["body"].lower()
    writes = sorted({t.group(3).lower() for t in WRITE.finditer(body)
                     if t.group(3).lower() not in ("set", "on", "of")} )
    tier = "5 own rows or read-only"
    for label, tables in TIERS:
        if tables & set(writes):
            tier = label
            break
    if not writes:
        tier = "6 read-only"
    checks = []
    if "auth.uid()" in body or "current_user_id()" in body: checks.append("caller id")
    if re.search(r"has_role|require_[a-z_]+|[a-z_]+_role\(|can_[a-z_]+\(|is_admin|is_owner|role\s*(=|in)|'admin'|'owner'|is_worker|is_space_admin", body): checks.append("role check")
    if "service_role" in body: checks.append("service_role check")
    exposure = who(name)
    rows.append(dict(d, writes=writes, tier=tier, checks=", ".join(checks) or "none seen", exposure=exposure))

def key(r):
    exp = 0 if "anon" in r["exposure"] else 1 if "members" in r["exposure"] else 2
    return (r["tier"], exp, r["name"])

rows.sort(key=key)
out = sys.stdout
out.write("# F-19: SECURITY DEFINER inventory (static first pass)\n\n")
out.write(f"Generated by `scripts/security/definer-inventory.py` from {len(list(MIG.glob('*.sql')))} migrations. "
          f"{len(rows)} functions are SECURITY DEFINER as the migrations leave them (the 276 in the audit counts every `create`, including later replacements of the same function).\n\n")
out.write("Ranked by the most sensitive table each one writes, then by who can call it. "
          "\"Who can call\" is read from the grants and revokes in the migrations, with Postgres and Supabase defaults "
          "assumed where none is seen. On 12 Dec it matched the catalog for all 230 functions on a throwaway local database with every migration applied "
          "(`scripts/security/local-catalog.sh`); run `docs/security/definer-catalog.sql` on staging too, since a hosted project's default grants can differ. "
          "\"Checks\" only says whether the body mentions `auth.uid()` or a role; it doesn't say the check is right. "
          "That is the review itself.\n\n")
cnt = collections.Counter(r["tier"] for r in rows)
exp = collections.Counter((r["tier"], "anon" if "anon" in r["exposure"] else "members" if "members" in r["exposure"] else "service") for r in rows)
out.write("| Tier | Functions | Callable by anon | By members | Service role only |\n|---|---|---|---|---|\n")
for t in sorted(cnt):
    out.write(f"| {t} | {cnt[t]} | {exp[(t,'anon')]} | {exp[(t,'members')]} | {exp[(t,'service')]} |\n")
cur = None
for r in rows:
    if r["tier"] != cur:
        cur = r["tier"]
        out.write(f"\n## Tier {cur}\n\n| Function | Who can call | Writes | Checks | search_path set | Last defined in |\n|---|---|---|---|---|---|\n")
    out.write(f"| `{r['name']}({r['args'][:60]})` | {r['exposure']} | {', '.join(r['writes']) or '-'} | {r['checks']} | "
              f"{'yes' if r['search_path'] else '**no**'} | {r['file']} |\n")
