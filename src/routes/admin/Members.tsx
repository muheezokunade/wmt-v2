import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button, SubHeader, Toggle } from "../../components/ui";
import { useSpace } from "../../app/space";
import { beltFor } from "../../lib/belts";
import {
  adminMembersKey,
  membershipLabel,
  moveFamilyMember,
  setPardonReviewer,
  statusLabel,
  useAdminMembers,
  type AdminMember,
  type MemberStatus,
} from "../../lib/adminMembers";
import {
  familyMessage,
  familyTitle,
  initials,
  setBuddyPair,
  useFamiliesAdmin,
} from "../../lib/families";
import s from "./Admin.module.css";

/**
 * Admin · Members (A-02; 07 C21; canvas AdminMembers): everyone in the Space with their family,
 * 7-day average, status and membership. Select a member to move them to another family (with a
 * reason, audited), change their same-gender buddy (DEC-25) or put them on the pardon panel
 * (DEC-18). Families are built on /admin/families and free days on /admin/free-days.
 */

type Filter = "all" | Exclude<MemberStatus, "on_track"> | "trial";
const BAD: MemberStatus[] = ["at_risk", "blocked"];
const fmt = (n: number) => n.toLocaleString("en-GB");
const sinceLabel = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" }).format(
    new Date(iso),
  );

export function Component() {
  const space = useSpace();
  const queryClient = useQueryClient();
  const members = useAdminMembers(space.id);
  const families = useFamiliesAdmin(space.id);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  // On a phone the member opens below the list: bring it into view.
  useEffect(() => {
    if (selected)
      detailRef.current?.scrollIntoView?.({
        block: "start",
        behavior: "smooth",
      });
  }, [selected]);

  const all = useMemo(() => members.data ?? [], [members.data]);
  const counts = useMemo(() => {
    const c = (f: (m: AdminMember) => boolean) => all.filter(f).length;
    return {
      all: c((m) => m.status !== "inactive"),
      at_risk: c((m) => m.status === "at_risk"),
      blocked: c((m) => m.status === "blocked"),
      quiet: c((m) => m.status === "quiet"),
      trial: c(
        (m) => m.status !== "inactive" && m.subscription_status === "trialing",
      ),
      inactive: c((m) => m.status === "inactive"),
    };
  }, [all]);

  if (space.role !== "owner" && space.role !== "admin") {
    return (
      <>
        <SubHeader title="Members" backTo="/you" />
        <p className={s.empty} style={{ padding: "0 var(--page-x)" }}>
          Only the Space owner and admins can see the members list.
        </p>
      </>
    );
  }

  const q = search.trim().toLowerCase();
  const shown = all.filter((m) => {
    if (
      filter === "all"
        ? m.status === "inactive"
        : filter === "trial"
          ? m.status === "inactive" || m.subscription_status !== "trialing"
          : m.status !== filter
    )
      return false;
    return (
      !q ||
      [m.first_name, m.email, m.family_name].some((v) =>
        v?.toLowerCase().includes(q),
      )
    );
  });
  const current = all.find((m) => m.user_id === selected) ?? null;

  const FILTERS: Array<[Filter, string, number]> = [
    ["all", "All", counts.all],
    ["at_risk", "At risk", counts.at_risk],
    ["blocked", "Blocked", counts.blocked],
    ["quiet", "Quiet", counts.quiet],
    ["trial", "On trial", counts.trial],
    ["inactive", "Inactive", counts.inactive],
  ];

  return (
    <>
      <SubHeader
        title="Members"
        subline={`${counts.all} active · ${counts.trial} on trial · ${counts.inactive} inactive`}
        backTo="/you"
      />
      <div className={`${s.body} ${s.wide} ${s.members}`}>
        <input
          className={s.input}
          type="search"
          aria-label="Search members"
          placeholder="Name, email or family"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className={s.filters} role="group" aria-label="Show">
          {FILTERS.map(([id, label, n]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              className={`${s.filter} ${filter === id ? s.filterOn : ""}`}
              onClick={() => setFilter(id)}
            >
              {label} {n}
            </button>
          ))}
        </div>

        {members.isError && (
          <p className={s.errors}>
            Couldn&apos;t load the members. Check your connection and try again.
          </p>
        )}

        <div className={s.split}>
          <div>
            <div
              className={`${s.memberRow} ${s.memberHead}`}
              aria-hidden="true"
            >
              <span>MEMBER</span>
              <span>FAMILY</span>
              <span>7-DAY</span>
              <span>STATUS</span>
              <span>MEMBERSHIP</span>
            </div>
            {members.isPending && <p className={s.empty}>Loading…</p>}
            {!members.isPending && shown.length === 0 && (
              <p className={s.empty}>Nobody here.</p>
            )}
            {shown.map((m) => (
              <button
                key={m.user_id}
                type="button"
                className={`${s.item} ${s.memberRow} ${m.user_id === selected ? s.itemOn : ""}`}
                aria-pressed={m.user_id === selected}
                onClick={() => setSelected(m.user_id)}
              >
                <span className={s.memberWho}>
                  <span className={s.ini}>{initials(m.first_name)}</span>
                  <span className={s.itemBody}>
                    <span className={s.itemName}>
                      {m.first_name ?? "No name yet"}
                    </span>
                    <span className={s.itemLine} style={{ display: "block" }}>
                      {m.gender === "sister"
                        ? "Sister"
                        : m.gender === "brother"
                          ? "Brother"
                          : "Not set"}{" "}
                      · {sinceLabel(m.joined_at)}
                    </span>
                  </span>
                </span>
                <span className={s.itemLine}>
                  {m.family_name ?? "No family"}
                </span>
                <span className={s.memberPct}>
                  {m.avg7 === null ? "—" : `${m.avg7}%`}
                </span>
                <span
                  className={`${s.badge} ${BAD.includes(m.status) ? s.badgeBad : m.status === "on_track" ? s.badgeOk : ""}`}
                >
                  {statusLabel(m)}
                </span>
                <span className={s.badge}>{membershipLabel(m).short}</span>
              </button>
            ))}
            <p className={s.summary}>
              Showing {shown.length} of {all.length}. Select a member to open
              them. At risk = 3 or more missed days in 7; blocked days count as
              missed (DEC-21).
            </p>
          </div>
          <div ref={detailRef} style={{ scrollMarginTop: 12 }}>
            {current ? (
              <MemberDetail
                key={current.user_id}
                member={current}
                spaceId={space.id}
                families={families.data?.families ?? []}
                onChanged={async () => {
                  await queryClient.invalidateQueries({
                    queryKey: adminMembersKey(space.id),
                  });
                  await queryClient.invalidateQueries({
                    queryKey: ["families-admin", space.id],
                  });
                }}
              />
            ) : (
              <p className={s.empty}>
                Select a member to see their week, family, buddy and membership.
              </p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

type Families = NonNullable<
  ReturnType<typeof useFamiliesAdmin>["data"]
>["families"];

function MemberDetail({
  member: m,
  spaceId,
  families,
  onChanged,
}: {
  member: AdminMember;
  spaceId: string;
  families: Families;
  onChanged: () => Promise<void>;
}) {
  const [moveTo, setMoveTo] = useState("");
  const [reason, setReason] = useState("");
  const [buddy, setBuddy] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const family = families.find((f) => f.id === m.family_id);
  const buddyOptions = (family?.members ?? []).filter(
    (x) =>
      x.userId !== m.user_id &&
      x.gender &&
      x.gender === m.gender &&
      x.userId !== m.buddy_id,
  );
  const belt = beltFor(m.xp).belt;
  const active = m.membership_status === "active";

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      await onChanged();
      setNotice(done);
    } catch (err) {
      setError(familyMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={s.detail} aria-label={`${m.first_name ?? "Member"}`}>
      <div className={s.memberWho}>
        <span className={s.ini}>{initials(m.first_name)}</span>
        <span>
          <h2 className={s.detailTitle} style={{ margin: 0 }}>
            {m.first_name ?? "No name yet"}
          </h2>
          <span className={s.itemLine}>
            {m.gender === "sister"
              ? "Sister"
              : m.gender === "brother"
                ? "Brother"
                : "Not set"}{" "}
            · {m.family_name ? familyTitle(m.family_name) : "No family"} ·{" "}
            {m.time_zone}
            {m.email ? ` · ${m.email}` : ""}
          </span>
        </span>
      </div>

      <div className={s.detailLabel} style={{ marginTop: 18 }}>
        7-DAY AVERAGE
      </div>
      <div className={s.tileNum}>{m.avg7 === null ? "—" : `${m.avg7}%`}</div>
      <p className={s.detailLine} style={{ marginTop: 0 }}>
        {m.missed7} missed {m.missed7 === 1 ? "day" : "days"} in 7
        {m.blocked ? " · ticking blocked" : ""}
        {m.quiet_days >= 3 ? ` · no tick for ${m.quiet_days} days` : ""}
      </p>

      <dl className={s.facts}>
        <dt>Buddy</dt>
        <dd>{m.buddy_name ?? "None"}</dd>
        <dt>Belt and XP</dt>
        <dd>
          {belt.name} · {fmt(m.xp)} XP
        </dd>
        <dt>Coins</dt>
        <dd>{fmt(m.coins)}</dd>
        <dt>Leave left</dt>
        <dd>
          {m.leave_left === null
            ? "—"
            : `${m.leave_left} ${m.leave_left === 1 ? "day" : "days"}`}
        </dd>
        <dt>Membership</dt>
        <dd>{membershipLabel(m).long}</dd>
      </dl>

      {active && (
        <>
          <div style={{ marginTop: 12 }}>
            <Toggle
              title="On the pardon panel"
              subline="Votes on pardon requests (DEC-18)."
              checked={m.pardon_reviewer}
              disabled={busy}
              onChange={(on) =>
                void run(
                  () => setPardonReviewer(spaceId, m.user_id, on),
                  on
                    ? "Added to the pardon panel."
                    : "Taken off the pardon panel.",
                )
              }
            />
          </div>

          <label className={s.label} htmlFor="move-to">
            Move family
          </label>
          <select
            id="move-to"
            className={s.select}
            value={moveTo}
            onChange={(e) => setMoveTo(e.target.value)}
          >
            <option value="">Choose a family</option>
            {families
              .filter((f) => f.id !== m.family_id)
              .map((f) => (
                <option
                  key={f.id}
                  value={f.id}
                  disabled={f.members.length >= 10}
                >
                  {f.name} ({f.members.length} of 10)
                </option>
              ))}
          </select>
          <textarea
            className={s.textarea}
            aria-label="Reason for the move"
            placeholder="Why? This goes in the audit log."
            value={reason}
            maxLength={300}
            onChange={(e) => setReason(e.target.value)}
          />
          <p className={s.muted}>
            They join the new family tomorrow; their buddy pair ends.
          </p>
          <div style={{ marginTop: 8 }}>
            <Button
              variant="secondary"
              disabled={busy || !moveTo || reason.trim().length < 3}
              onClick={() =>
                void run(
                  async () => {
                    await moveFamilyMember(m.user_id, moveTo, reason.trim());
                    setMoveTo("");
                    setReason("");
                  },
                  `Moving to ${families.find((f) => f.id === moveTo)?.name ?? "the new family"} from tomorrow.`,
                )
              }
            >
              Move
            </Button>
          </div>

          {family && (
            <>
              <label className={s.label} htmlFor="buddy">
                Change buddy
              </label>
              <div className={s.inline}>
                <select
                  id="buddy"
                  className={s.select}
                  value={buddy}
                  onChange={(e) => setBuddy(e.target.value)}
                >
                  <option value="">
                    {buddyOptions.length
                      ? `Choose a ${m.gender ?? "member"} in ${family.name}`
                      : `No other ${m.gender ?? "member"} in ${family.name}`}
                  </option>
                  {buddyOptions.map((x) => (
                    <option key={x.userId} value={x.userId}>
                      {x.firstName ?? "No name yet"}
                    </option>
                  ))}
                </select>
                <Button
                  variant="secondary"
                  disabled={busy || !buddy}
                  onClick={() =>
                    void run(async () => {
                      await setBuddyPair(family.id, m.user_id, buddy);
                      setBuddy("");
                    }, "Buddy changed.")
                  }
                >
                  Pair
                </Button>
              </div>
            </>
          )}
        </>
      )}

      {error && (
        <p className={s.errors} role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className={s.summary} role="status">
          {notice}
        </p>
      )}
      <p className={s.muted} style={{ marginTop: 16 }}>
        Moves, buddy changes and the pardon panel each go to the audit log.
      </p>
    </section>
  );
}
