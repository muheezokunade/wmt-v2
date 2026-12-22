# Deactivate a member, and bring them back

Admin → Members → the member → **Deactivate**. For someone who asked for a break or has gone quiet. There is no separate
"remove": their history always stays, and only they can have it deleted.

| | While away | When they come back |
|---|---|---|
| Days | None closes; no streak is lost | The days away are recorded as a pause; days count from the next day |
| Owed | Nothing new; what was owed isn't chased | Still owed. A deadline that hadn't passed keeps the time it had left |
| Fee | Never charged | Carries on with the paid, trial or grace days that were left |
| Family | The place is freed; the buddy is told only that the pair has ended | The old family is offered if it has room; pair them again by hand |
| The app | "Your membership is inactive", contact WMT, download data, delete account | Opens as usual, with one "Welcome back" notice |

- **Who:** an admin or the owner. Only the owner can do it to an admin. Nobody can do it to themselves or the owner.
- **Refused** while a payment is going through (try again the next day), and for a member who has already cancelled (their
  access ends by itself).
- An old invite link doesn't let them back in; an admin does (Members → Inactive → **Reactivate**).
- Every change is in the audit log with its reason: `membership.deactivated`, `membership.reactivated`.
- A bank transfer started before that clears while they are away still counts as a month paid. Nothing is charged after it.
