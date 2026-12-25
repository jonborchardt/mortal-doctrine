/** `record[id]` as an own key only: an id such as `constructor` reads no inherited property. */
export const own = <T>(
  record: Readonly<Record<string, T>> | undefined,
  id: string,
): T | undefined => (record && Object.hasOwn(record, id) ? record[id] : undefined);
