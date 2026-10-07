/** Preserve insertion order while selecting the latest saved row per stable reference. */
export function latestRecords<T>(rows: readonly T[], ref: (row: T) => string): T[] {
  return [...new Map(rows.map(row => [ref(row), row])).values()];
}
