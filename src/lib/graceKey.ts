/** The query key for leave and grace. Its own file so the slept-off button can refresh it without loading all of
 *  lib/grace with Today (Today's size, #27, 23 Dec). */
export const graceKey = (spaceId: string) => ['grace', spaceId] as const;
