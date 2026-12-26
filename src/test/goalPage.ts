// GOAL-TIME: on the goal page an action is added on a page of its own: "Add an action", its name, "Add this action".
import { screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

export async function addActionOnPage(user: UserEvent, title: string, more?: () => Promise<void> | void) {
  await user.click(await screen.findByRole('button', { name: /^Add (an|another) action$/ }));
  await user.type(screen.getByLabelText('What will you do?'), title);
  await more?.();
  await user.click(screen.getByRole('button', { name: 'Add this action' }));
}
