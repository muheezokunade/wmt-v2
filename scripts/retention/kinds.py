"""How long each kind of file is kept. One line for every kind the database allows (files_kind_check).

A kind that isn't here stops the job and turns CI red (kinds.test.mjs): nobody has decided on it, and a guess could
delete something a member still uses.

The date alone can't decide. files_before_insert gives every new file except a donation proof a date 90 days on, whatever
it is. Only some kinds were promised to go by then; the rest stay until someone takes them down.
"""
from collections import namedtuple

ON_ITS_DATE = 'on its date'
UNLESS_STARRED = 'on its date, unless its owner starred it'
ONCE_TAKEN_DOWN = 'once it was taken down (removed_at is set)'

Kind = namedtuple('Kind', 'goes needs_switch')

# needs_switch: waits for the environment's own variable (see docs/runbooks/nightly-checks.md). False: goes on its date
# every night, whatever that variable says.
KINDS = {
    # Promised in the Privacy page: 90 days.
    'reflection_note':      Kind(UNLESS_STARRED, needs_switch=True),
    'buddy_note':           Kind(UNLESS_STARRED, needs_switch=True),
    'donation_proof':       Kind(ON_ITS_DATE, needs_switch=True),
    # Kept for as long as the post, the journal entry or the request is there.
    'post_voice_note':      Kind(ONCE_TAKEN_DOWN, needs_switch=True),
    'community_voice_note': Kind(ONCE_TAKEN_DOWN, needs_switch=True),
    'post_image':           Kind(ONCE_TAKEN_DOWN, needs_switch=True),
    'journal_note':         Kind(ONCE_TAKEN_DOWN, needs_switch=True),
    'journal_image':        Kind(ONCE_TAKEN_DOWN, needs_switch=True),
    'pause_photo':          Kind(ONCE_TAKEN_DOWN, needs_switch=True),
}


def that_go(rule, kinds=None):
    return [name for name, kind in (kinds or KINDS).items() if kind.goes == rule]
