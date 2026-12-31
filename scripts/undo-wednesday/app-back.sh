#!/bin/bash
# UNDO-WEDNESDAY, part 2 (Reviewer, #830 28 Dec 16:16 and 29 Dec 07:13): the app's own way back, to go with the page
# (docs/runbooks/undo-wednesday.sql). Makes a branch from main that takes Wednesday's release back in the app and Workers,
# keeping the six update files (they stay released: never renumbered, never deleted) and the undo files.
#
#   scripts/undo-wednesday/app-back.sh everything|solah <release commit on main> [base branch, default origin/main]
#
#   everything  every file the release changed, as it was before it: the app, the Workers, e2e, the scripts and checks
#               that test them. The release's update files, their database tests, scripts/oneoff and docs/runbooks stay.
#   solah       only the Solah rule: #987's, #992's and #998's files (listed below, as the page's header names them) and
#               #988's words, all as they were. Terms.tsx also carries #1015's line, so there only #988's own change
#               (terms-988.patch, from its branch) is taken back, keeping #1015's. PAUSE-FEE, SAME-DATE and the coach's
#               report stay as released. (Taking #988 back whole is plainer than moving PRAYERS_APART_FROM to 2099: its
#               words and their tests go together, and nothing is left to say a date that never comes.)
#
# The release is one commit on main (the Reviewer squashes). It's reversed with git apply -R --3way, so anything main has
# changed since in the same files is kept; a clash stops the script and leaves the branch for a person to read.
# Prints the branch's name. Proof: scripts/undo-wednesday/app-prove.sh.
set -euo pipefail
way=${1:?everything or solah}; release=${2:?the release commit on main}; base=${3:-origin/main}
[ "$way" = everything ] || [ "$way" = solah ] || { echo "way must be everything or solah" >&2; exit 2; }
cd "$(dirname "$0")/../.."
git rev-parse --verify -q "$release^{commit}" >/dev/null || { echo "no such commit: $release" >&2; exit 2; }
git merge-base --is-ancestor "$release" "$base" || { echo "$release isn't on $base" >&2; exit 2; }
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "the working tree has changes; commit or set them aside first" >&2; exit 2; }
# What stays, either way: the released updates and what proves and undoes them.
keep='^(supabase/migrations/|supabase/tests/|scripts/oneoff/|docs/runbooks/|scripts/undo-wednesday/|scripts/fee-watch/)'
# solah: the Solah rule's own files (#987's, #992's and #998's, outside what stays), as they were in the release.
solah_files() { cat <<'LIST'
.github/workflows/race-tests.yml
.github/workflows/rules-shown.yml
docs/engineering/architecture.md
e2e/second-tap.iphone.spec.ts
e2e/share-cards.spec.ts
scripts/pretend-day/day.sql
scripts/pretend-day/run.sh
scripts/races/run.sh
scripts/security/rules-shown.mjs
src/components/ui/StoryCircle.module.css
src/components/ui/StoryCircle.tsx
src/lib/adminMissed.test.tsx
src/lib/adminMissed.ts
src/lib/history.ts
src/lib/missedDay.ts
src/lib/monthReview.ts
src/lib/prayersApartDay.test.ts
src/lib/prayersApartDay.ts
src/lib/shareCard.ts
src/lib/sleptOff.ts
src/lib/today.ts
src/lib/undoMissed.ts
src/lib/weeklyStory.ts
src/lib/weeklyStoryCard.ts
src/lib/youFacts.ts
src/routes/admin/Space.tsx
src/routes/admin/missedWords.ts
src/routes/community/FamilySpace.module.css
src/routes/community/FamilySpace.tsx
src/routes/community/FamilyStrip.module.css
src/routes/community/FamilyStrip.tsx
src/routes/community/familyStandard.test.tsx
src/routes/dev/CommunityPreview.tsx
src/routes/dev/FamilyPreview.tsx
src/routes/dev/GoalsPreview.tsx
src/routes/dev/ShareCardsPreview.tsx
src/routes/dev/StoryPreview.tsx
src/routes/dev/TodayPreview.tsx
src/routes/dev/YouPreview.tsx
src/routes/dev/missedDaySample.ts
src/routes/dev/shareCardSamples.ts
src/routes/goals/MonthReview.tsx
src/routes/goals/Wrapped.tsx
src/routes/grace/Grace.tsx
src/routes/grace/SleptOffButton.tsx
src/routes/grace/SleptOffDay.tsx
src/routes/missed/MissedDayView.tsx
src/routes/story/Story.tsx
src/routes/story/story.test.tsx
src/routes/tabs/Community.tsx
src/routes/tabs/You.tsx
src/routes/today/BuddyCard.tsx
src/routes/today/DayArc.tsx
src/routes/today/PrayersRow.module.css
src/routes/today/PrayersRow.tsx
src/routes/today/SleptOffSheet.tsx
src/routes/today/TickSheet.test.tsx
src/routes/today/TickSheet.tsx
src/routes/today/Today.module.css
src/routes/today/Today.tsx
src/routes/you/HowTo.tsx
src/routes/you/Settings.tsx
src/lib/acceptCovenant.test.ts
src/lib/onboarding.ts
src/lib/prayersApart.test.ts
src/lib/prayersApart.ts
src/routes/public/termsDay.test.tsx
src/routes/website/EventPage.tsx
src/routes/website/Landing.tsx
src/routes/website/Website.tsx
src/routes/website/prayersApartWords.test.tsx
src/routes/welcome/Welcome.tsx
src/routes/welcome/welcome.test.tsx
LIST
}
changed=$(git diff --name-only "$release^" "$release" | grep -Ev "$keep" || true)
if [ "$way" = solah ]; then files=$(comm -12 <(printf '%s\n' "$changed" | sort) <(solah_files | sort)); else files=$changed; fi
branch="undo-wednesday-app-$way"
git switch -q -c "$branch" "$base"
if [ -n "$files" ]; then
  # shellcheck disable=SC2086
  git diff --binary "$release^" "$release" -- $files | git apply -R --3way --index
fi
if [ "$way" = solah ]; then
  # Terms.tsx: #988's own change back, #1015's kept. Where the two touch the same lines, #988's side goes (merge-file --theirs).
  t=src/routes/public/Terms.tsx
  if ! git apply -R --3way --index scripts/undo-wednesday/terms-988.patch 2>/dev/null; then
    git show ":1:$t" > /tmp/undo-terms.base; git show ":2:$t" > /tmp/undo-terms.ours; git show ":3:$t" > /tmp/undo-terms.theirs
    git merge-file --theirs -p /tmp/undo-terms.ours /tmp/undo-terms.base /tmp/undo-terms.theirs > "$t"
    git add "$t"
  fi
fi
git -c user.name="${GIT_AUTHOR_NAME:-Undo Wednesday}" -c user.email="${GIT_AUTHOR_EMAIL:-noreply@example.test}" \
  commit -q -m "UNDO-WEDNESDAY ($way): the app's way back from $(git rev-parse --short "$release")" -m "Made by scripts/undo-wednesday/app-back.sh $way $release. The six update files and their undo files stay."
echo "$branch"
