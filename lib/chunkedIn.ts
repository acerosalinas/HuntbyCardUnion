/**
 * Runs an "id IN (...)" lookup in batches. A long list of ids goes into the request address, and past a few hundred of them the database
 * rejects the whole request ("Bad Request"); a page that ignored that error showed blanks instead (the Proofs page named every card "Card").
 * This splits the ids into batches, joins the results, and throws if any batch fails, so a problem is loud instead of silent.
 */
export async function selectIn<T>(
  ids: readonly string[],
  run: (batch: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  batchSize = 100,
): Promise<T[]> {
  const unique = [...new Set(ids)];
  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += batchSize) batches.push(unique.slice(i, i + batchSize));
  // All batches go out together (one after another made a long list cost one round trip per hundred ids); results are joined in order.
  const results = await Promise.all(batches.map((batch) => run(batch)));
  const out: T[] = [];
  for (const { data, error } of results) {
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
  }
  return out;
}
