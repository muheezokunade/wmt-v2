import { notLoaded } from '../../lib/loaded';
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { LoadError, Button, SubHeader, Toggle } from "../../components/ui";
import { useSpace } from "../../app/space";
import { useSpaceRules } from "../../lib/onboarding";
import { beltFor } from "../../lib/belts";
import {
  adminMembersKey,
  endSupportPlan,
  membershipLabel,
  startSupportPlan,
  supportPlanKey,
  useSupportPlan,
  moveFamilyMember,
  memberOption,
  pairBuddies,
  setMemberSolo,
  setPardonReviewer,
  byNeed,
  needsLine,
  statusChip,
  useAdminMembers,
  isUnpaired,
  isExisting,
  isNew,
  isPaused,
  isNothingToTick,
  nothingToTickReason,
  pausedToLabel,
  numberLabel,
  whatsappLink,
  type AdminMember,
  type MemberStatus,
  type Tone,
} from "../../lib/adminMembers";
import {
  familyMessage,
  familyName,
  familyTitle,
  initials,
  pairsEnded,
  setBuddyPair,
  useFamiliesAdmin,
} from "../../lib/families";
import { MemberGender } from "./MemberGender";
import { useAuth } from "../../lib/auth";
import { DeactivateMember, ReactivateMember } from "./MemberActive";
import { ROLE_WORD } from "../../lib/memberRole";
import { MemberRole } from "./MemberRole";
import { MemberFee } from "./MemberFee";
import { MemberPosts } from "./MemberPosts";
import { MemberWhatsapp } from "./MemberWhatsapp";
import s from "./Admin.module.css";
import { ScreenSkeleton } from '../../components/ui';

/**
 * Admin · Members (A-02; 07 C21; canvas AdminMembers): everyone in the Space with their family,
 * 7-day average, status and membership. Select a member to move them to another family (with a
 * reason, audited), change their same-gender buddy (DEC-25) or put them on the pardon panel
 * (DEC-18). Families are built on /admin/families and free days on /admin/free-days.
 */

type Filter = "all" | Exclude<MemberStatus, "on_track"> | "trial" | "unpaired" | "setup" | "new" | "existing" | "paused" | "nothing";

// Dec-57 (#27, 12 Dec): admins pair the beta families' unpaired members by hand, so each family
// lists its members without a buddy first, with Brother/Sister; families in name order.
const unpaired = isUnpaired;
function byFamily(a: AdminMember, b: AdminMember): number {
  const fa = a.family_name ? familyName(a.family_name) : "\uffff";
  const fb = b.family_name ? familyName(b.family_name) : "\uffff";
  return fa.localeCompare(fb) || Number(unpaired(b)) - Number(unpaired(a)) || (a.gender ?? "~").localeCompare(b.gender ?? "~")
    || (a.first_name ?? "").localeCompare(b.first_name ?? "");
}
const TONE: Record<Tone, string | undefined> = { bad: s.chipBad, warn: s.chipWarn, good: s.chipGood, quiet: s.chipQuiet };
const fmt = (n: number) => n.toLocaleString("en-GB");
const sinceLabel = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" }).format(
    new Date(iso),
  );

export function Component() {
  const space = useSpace();
  const queryClient = useQueryClient();
  // MEMBERS-FILTERS: the owner's list carries each member's WhatsApp number (the read is logged).
  const owner = space.role === "owner";
  const members = useAdminMembers(space.id, true, owner);
  const lock = useSpaceRules(space.id).data?.lockTime;   // PAID-UP-TO: "access until" by the group's own lock
  const families = useFamiliesAdmin(space.id);
  const me = useAuth().user?.id;
  // N-119: /admin/members?member=… (from Problems) opens that member. ADMIN-WAITING: ?show=unpaired (from Admin home) opens on "No buddy".
  const [params] = useSearchParams();
  // NEWCOMERS: ?show=setup (from Admin home) opens on those who haven't finished setting up.
  // ADMIN-WORDS: ?show=blocked (from Admin home and Missed days) opens on "Blocked".
  const [filter, setFilter] = useState<Filter>(() => (params.get("show") === "unpaired" ? "unpaired" : params.get("show") === "setup" ? "setup" : params.get("show") === "blocked" ? "blocked" : "all"));
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(() => params.get("member"));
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
      unpaired: c(unpaired),
      setup: c((m) => m.status !== "inactive" && m.set_up === false),
      new: c((m) => isNew(m)),
      existing: c((m) => isExisting(m)),
      paused: c(isPaused),
      nothing: c(isNothingToTick),
    };
  }, [all]);

  if (space.role !== "owner" && space.role !== "admin") {
    return (
      <>
        <SubHeader title="Members" backTo="/you" />
        <p className={s.empty} style={{ padding: "0 var(--page-x)" }}>
          Only the group owner and admins can see the members list.
        </p>
      </>
    );
  }

  // Not "0 active" when the list couldn't be read.
  if (notLoaded(members)) {
    return (
      <>
        <SubHeader title="Members" backTo="/you" />
        <div className={s.body}><LoadError what="the members" reads={[members]} /></div>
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
          : filter === "unpaired"
            ? !unpaired(m)
            : filter === "setup"
              ? m.status === "inactive" || m.set_up !== false
              : filter === "new"
                ? !isNew(m)
                : filter === "existing"
                  ? !isExisting(m)
                  : filter === "paused"
                    ? !isPaused(m)
                    : filter === "nothing"
                      ? !isNothingToTick(m)
                      : m.status !== filter
    )
      return false;
    return (
      !q ||
      // OWNER-ONLY: an admin searches by name or family, never by an email, even typed in full.
      [m.first_name, space.role === "owner" ? m.email : null, m.family_name, m.family_name && familyTitle(m.family_name)].some((v) =>
        v?.toLowerCase().includes(q),
      )
    );
  });
  // M-58: whoever needs the admin first. "No buddy" keeps Dec-57's order, family by family, which is for pairing.
  shown.sort(filter === "unpaired" ? byFamily : byNeed);
  const current = all.find((m) => m.user_id === selected) ?? null;

  // MEMBERS-FILTERS (Reviewer, 08:47): the ones Muheez looks for first, the same for admins.
  const FILTERS: Array<[Filter, string, number]> = [
    ["all", "Active", counts.all],
    ["new", "New", counts.new],
    ["existing", "Existing", counts.existing],
    ["paused", "Paused", counts.paused],
    ["nothing", "Nothing to tick", counts.nothing],
    ["inactive", "Inactive", counts.inactive],
    ["at_risk", "At risk", counts.at_risk],
    ["blocked", "Blocked", counts.blocked],
    ["quiet", "Quiet", counts.quiet],
    ["trial", "On trial", counts.trial],
    ["unpaired", "No buddy", counts.unpaired],
    ...(counts.setup || filter === "setup" ? [["setup", "Not set up", counts.setup] as [Filter, string, number]] : []),
  ];

  return (
    <>
      <SubHeader
        title="Members"
        subline={members.data ? `${counts.all} active · ${counts.trial} on trial · ${counts.inactive} inactive` : "\u00a0"}
        backTo="/you"
      />
      <div className={`${s.body} ${s.wide} ${s.members}`}>
        <input
          className={s.input}
          type="search"
          aria-label="Search members"
          placeholder={space.role === "owner" ? "Name, email or family" : "Name or family"}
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
              {label} {members.isPending ? '\u2007' : n}
            </button>
          ))}
        </div>


        {members.data && <p className={s.needLine} role="status">{needsLine(all)}</p>}

        <div className={`${s.split} ${s.membersSplit}`}>
          <div className={`${s.lookList} ${s.membersList}`}>
            <div
              className={`${s.memberRow} ${s.memberHead}`}
              aria-hidden="true"
            >
              <span>MEMBER</span>
              <span>FAMILY</span>
              <span>LAST 7 DAYS</span>
              <span>STATUS</span>
              <span>MEMBERSHIP</span>
            </div>
            {members.isPending && <ScreenSkeleton label="Loading members" hero={false} rows={6} />}
            {!members.isPending && shown.length === 0 && (
              <p className={s.empty}>Nobody here.</p>
            )}
            {shown.map((m) => (
              <div key={m.user_id} className={s.memberWrap}>
              <button
                type="button"
                className={`${s.item} ${s.memberRow} ${m.user_id === selected ? s.itemOn : ""}`}
                aria-pressed={m.user_id === selected}
                onClick={() => setSelected(m.user_id)}
              >
                <span className={s.memberWho}>
                  <span className={s.ini}>{initials(m.first_name)}</span>
                  <span className={s.itemBody}>
                    <span className={s.itemName} title={m.first_name ?? undefined}>
                      {m.first_name ?? "No name yet"}
                    </span>
                    <span className={`${s.itemLine} ${s.dotted}`}>
                      <span>{m.gender === "sister" ? "Sister" : m.gender === "brother" ? "Brother" : "Not set"}</span>{" "}
                      {unpaired(m) && <><span>No buddy</span>{" "}</>}
                      {/* MEMBERS-FILTERS: a pause, or why there's nothing to tick where admins may know it. Never excused days. */}
                      {isPaused(m) && m.paused_until && <><span>{pausedToLabel(m.paused_until)}</span>{" "}</>}
                      {isNothingToTick(m) && nothingToTickReason(m) && <><span>{nothingToTickReason(m)}</span>{" "}</>}
                      <span>Joined {sinceLabel(m.joined_at)}</span>
                    </span>
                    {owner && <span className={s.numberSpace} aria-hidden="true" />}
                  </span>
                </span>
                <span className={s.itemLine} title={m.family_name ? familyName(m.family_name) : undefined}>
                  {m.family_name ? familyName(m.family_name) : m.solo ? "Solo" : "No family"}
                </span>
                <span className={s.memberPct}>
                  {m.avg7 === null ? "—" : `${m.avg7}%`}
                </span>
                <span className={s.badge}>
                  <span className={`${s.status} ${TONE[statusChip(m).tone]}`}>{statusChip(m).label}</span>
                </span>
                <span className={s.badge}>{membershipLabel(m, undefined, lock).short}</span>
              </button>
              {/* MEMBERS-FILTERS: the owner's only. Beside the row, not in it: a link can't sit inside a button. */}
              {owner && (m.whatsapp
                ? <a className={s.memberNumber} href={whatsappLink(m.whatsapp)} target="_blank" rel="noreferrer"
                    aria-label={`WhatsApp ${m.first_name ?? "this member"}: ${numberLabel(m.whatsapp)}`}>{numberLabel(m.whatsapp)}</a>
                : <span className={`${s.memberNumber} ${s.memberNoNumber}`}>No number</span>)}
              </div>
            ))}
            {!members.isPending && <p className={s.summary}>
              {filter === "all" && !q && counts.inactive > 0 && `${counts.inactive} inactive ${counts.inactive === 1 ? "member is" : "members are"} under Inactive. `}
              At risk = 3 or more missed days in the last 7 (blocked days count). Quiet = no tick for 3 days or more. The % is the average of the last 7 days that counted.
            </p>}
          </div>
          <div ref={detailRef} style={{ scrollMarginTop: 12 }}>
            {current ? (
              <MemberDetail
                key={current.user_id}
                member={current}
                everyone={all}
                spaceId={space.id}
                me={current.user_id === me}
                mayDeactivate={space.role === "owner" && current.user_id !== me && current.role !== "owner"}
                owner={space.role === "owner"}
                canSetRole={space.role === "owner"}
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
            ) : !members.isPending && (
              <p className={`${s.empty} ${s.wideOnly}`}>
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

/** D-06: a member's support plan, with a mentor, started and ended by owners and admins (audited). */
function SupportPlanSection({ member: m, everyone, spaceId }: { member: AdminMember; everyone: AdminMember[]; spaceId: string }) {
  const queryClient = useQueryClient();
  const plan = useSupportPlan(spaceId, m.user_id);
  const [mentor, setMentor] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mentors = everyone.filter((x) => x.user_id !== m.user_id && x.membership_status === "active");
  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: supportPlanKey(spaceId, m.user_id) });
    } catch {
      setError("That didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  const started = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
  return (
    <div style={{ marginTop: 18 }}>
      <div className={s.detailLabel}>SUPPORT PLAN</div>
      {plan.isLoading ? (
        <ScreenSkeleton label="Loading the member" hero={false} rows={3} />
      ) : plan.data ? (
        <>
          <p className={s.detailLine}>
            Since {started(plan.data.started_on)}
            {plan.data.mentor?.first_name ? `, with ${plan.data.mentor.first_name}` : ", no mentor yet"}.
          </p>
          <div style={{ marginTop: 8 }}>
            <Button variant="secondary" disabled={busy} onClick={() => void act(() => endSupportPlan(plan.data!.id))}>
              End support plan
            </Button>
          </div>
        </>
      ) : (
        <>
          <label className={s.label} htmlFor={`mentor-${m.user_id}`}>Mentor</label>
          <select id={`mentor-${m.user_id}`} className={s.select} value={mentor} onChange={(e) => setMentor(e.target.value)}>
            <option value="">No mentor</option>
            {mentors.map((x) => (
              <option key={x.user_id} value={x.user_id}>{x.first_name ?? "No name yet"}</option>
            ))}
          </select>
          <div style={{ marginTop: 8 }}>
            <Button variant="secondary" disabled={busy} onClick={() => void act(() => startSupportPlan(spaceId, m.user_id, mentor || null))}>
              Start a support plan
            </Button>
          </div>
        </>
      )}
      {error && <p className={s.detailLine} role="alert" style={{ color: "var(--danger)" }}>{error}</p>}
    </div>
  );
}

function MemberDetail({
  member: m,
  everyone,
  spaceId,
  me,
  mayDeactivate,
  owner,
  canSetRole,
  families,
  onChanged,
}: {
  member: AdminMember;
  everyone: AdminMember[];
  spaceId: string;
  /** HIDE-ALL: nobody hides everything of their own. */
  me: boolean;
  /** DEACTIVATE, OWNER-ONLY: the owner's to do, never to themselves. */
  mayDeactivate: boolean;
  /** OWNER-ONLY: the owner sees every email and number; an admin shows one number at a time. */
  owner: boolean;
  canSetRole: boolean;
  families: Families;
  onChanged: () => Promise<void>;
}) {
  const lock = useSpaceRules(spaceId).data?.lockTime;   // PAID-UP-TO: "access until" by the group's own lock
  const [moveTo, setMoveTo] = useState("");
  const [reason, setReason] = useState("");
  const [buddy, setBuddy] = useState("");
  // SOLO: moving them keeps their buddy pair only if the admin says so. A solo member chose that buddy, so for them it's ticked
  // to begin with: losing the buddy is the admin's decision, not an oversight (Reviewer, #830 08:12).
  const keepAtFirst = Boolean(m.solo && m.buddy_id);
  const [keepPair, setKeepPair] = useState(keepAtFirst);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const family = families.find((f) => f.id === m.family_id);
  const to = families.find((f) => f.id === moveTo);
  const buddyOf = new Map(everyone.map((x) => [x.user_id, x.buddy_name ?? (x.buddy_id ? "someone" : null)]));
  // SOLO: a buddy can be anyone of the same kind in the group, in this family, another, or solo. Their own family first, then
  // (Dec-57) those without a buddy, so pairing the unpaired takes minutes.
  const buddyOptions = everyone
    .filter((x) => x.user_id !== m.user_id && x.membership_status === "active" && x.gender && x.gender === m.gender
      && x.user_id !== m.buddy_id && (x.family_id !== null || x.solo))
    .map((x) => ({ userId: x.user_id, firstName: x.first_name, familyId: x.family_id, label: memberOption(x, everyone) }))
    .sort((a, b) => Number(a.familyId !== m.family_id || !m.family_id) - Number(b.familyId !== m.family_id || !m.family_id)
      || Number(Boolean(buddyOf.get(a.userId))) - Number(Boolean(buddyOf.get(b.userId))));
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
      // Another admin was here first: show the buddies as they are now.
      if (err instanceof Error && /pair_changed|member_changed/.test(err.message)) await onChanged();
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
            · {m.family_name ? familyTitle(m.family_name) : m.solo ? "Solo" : "No family"} ·{" "}
            {m.time_zone}
            {m.email ? ` · ${m.email}` : ""}
          </span>
        </span>
      </div>

      {/* DEACTIVATE: nothing counts while they're away, so there is no average to show. */}
      {m.membership_status !== "deactivated" && (
        <>
          <div className={s.detailLabel} style={{ marginTop: 18 }}>
            7-DAY AVERAGE
          </div>
          <div className={s.tileNum}>{m.avg7 === null ? "—" : `${m.avg7}%`}</div>
          <p className={s.detailLine} style={{ marginTop: 0 }}>
            {m.missed7} missed {m.missed7 === 1 ? "day" : "days"} in 7
            {m.blocked ? " · ticking blocked" : ""}
            {m.quiet_days >= 3 ? ` · no tick for ${m.quiet_days} days` : ""}
          </p>
        </>
      )}

      <dl className={s.facts}>
        <dt>Role</dt>
        <dd>{ROLE_WORD[m.role]}</dd>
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
        <dd>{membershipLabel(m, undefined, lock).long}</dd>
      </dl>
      {!me && <MemberWhatsapp spaceId={spaceId} userId={m.user_id} name={m.first_name ?? "This member"} owner={owner} />}

      {active && (
        <>
          <div style={{ marginTop: 12 }}>
            <Toggle
              title="On the pardon panel"
              subline="Votes on pardon requests"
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

          {/* SOLO (Muheez, 25 Dec): a buddy and no family, by choice. Not counted as waiting for a family. */}
          <div style={{ marginTop: 8 }}>
            <Toggle
              title="Solo: a buddy, no family"
              subline={m.solo ? "Not waiting for a family. Their buddy sees their day; no family does." : "Takes them out of their family from tomorrow. Their buddy pair stays."}
              checked={Boolean(m.solo)}
              disabled={busy}
              onChange={(on) =>
                void run(
                  () => setMemberSolo(spaceId, m.user_id, on),
                  on ? "Solo from tomorrow. Their buddy pair stays." : "No longer solo: they wait for a family, and keep their buddy.",
                )
              }
            />
          </div>

          <SupportPlanSection member={m} everyone={everyone} spaceId={spaceId} />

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
                  {familyName(f.name)} ({f.members.length} of 10)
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
          {/* SOLO: one question, as when taking someone out of a family. */}
          <label className={s.check}>
            <input type="checkbox" checked={keepPair} onChange={(e) => setKeepPair(e.target.checked)} disabled={!m.buddy_id} />{" "}
            Keep them as buddies{m.buddy_name ? ` (with ${m.buddy_name})` : ""}
          </label>
          <p className={s.muted}>
            They join the new family tomorrow. {keepPair ? "Their buddy pair stays." : "Their buddy pair ends."}
          </p>
          <div style={{ marginTop: 8 }}>
            <Button
              variant="secondary"
              disabled={busy || !moveTo || reason.trim().length < 3}
              onClick={() =>
                void run(
                  async () => {
                    await moveFamilyMember(m.user_id, moveTo, reason.trim(), keepPair);
                    setMoveTo("");
                    setReason("");
                    setKeepPair(keepAtFirst);
                  },
                  `Moving to ${to ? familyName(to.name) : "the new family"} from tomorrow.`,
                )
              }
            >
              Move
            </Button>
          </div>

          <MemberGender member={m} spaceId={spaceId} onChanged={onChanged} />

          {/* ADMIN-ROLE: the owner only, and never the owner's own role. */}
          {canSetRole && m.role !== "owner" && (
            <MemberRole member={m} spaceId={spaceId} onChanged={onChanged} />
          )}

          {/* NO-FEE: "No fee" for everyone who opens the sheet; the reason and the change are the owner's. */}
          <MemberFee member={m} spaceId={spaceId} owner={owner} onChanged={onChanged} />

          {active && (family || m.solo) && (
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
                      ? `Choose a ${m.gender ?? "member"}`
                      : `No other ${m.gender ?? "member"}`}
                  </option>
                  {buddyOptions.map((x) => (
                    <option key={x.userId} value={x.userId}>
                      {x.label}
                      {buddyOf.get(x.userId) ? ` (buddy: ${buddyOf.get(x.userId)})` : " (no buddy)"}
                    </option>
                  ))}
                </select>
                <Button
                  variant="secondary"
                  disabled={busy || !buddy}
                  onClick={() =>
                    void run(async () => {
                      // SOLO: in one family, the family's own pair (it keeps its family); anywhere else, a pair across the group.
                      const other = everyone.find((x) => x.user_id === buddy);
                      if (family && other?.family_id === family.id) await setBuddyPair(family.id, m.user_id, buddy, 'buddy', pairsEnded(family, m.user_id, buddy));
                      else await pairBuddies(spaceId, m.user_id, buddy, [m.buddy_id, other?.buddy_id].filter((x): x is string => Boolean(x)));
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
      {!me && <MemberPosts member={m} spaceId={spaceId} />}
      {active && mayDeactivate && <DeactivateMember member={m} spaceId={spaceId} onChanged={onChanged} />}
      {m.membership_status === "deactivated" && (
        <ReactivateMember member={m} spaceId={spaceId} families={families} allowed={mayDeactivate} onChanged={onChanged} />
      )}
    </section>
  );
}
