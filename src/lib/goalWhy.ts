/** Why a goal couldn't be saved (GoalError's reasons), in the words both goal pages show. */
export const WHY: Record<string, string> = {
  needs_an_action: 'Add at least one daily action.',
  month_closed: 'That month has ended, so its goals can no longer change.',
  goal_not_found: 'This goal is no longer there. It may have been dropped.',
  not_a_member: "You're not a member of this group.",
  invalid: 'Something in the goal was refused. Check the target and the actions.',
  space_paused: 'This group is closed or paused, so nothing can change until it opens again.',
  network: 'No connection. Check your internet and try again.',
  server: "We couldn't save your goal just now. Everything you typed is still here. Try again.",
  not_signed_in: 'Your sign-in has run out. Please sign in again, then try.',
  edit_window_closed: 'Goal setting is closed, so this wasn’t saved. What you wrote is still here. Goals can be changed or dropped only from noon on the last day of the month to noon on the 1st.',
  already_there: 'That action is already on this goal.',
  no_days_left: 'This month has no days left. Add it when you plan next month.',
  plan_no_days: 'One of the actions has no days left this month. Use fewer days, or start it sooner.',
  plan_refused: 'Something in the plan was refused. Check when each action starts and for how many days.',
};
