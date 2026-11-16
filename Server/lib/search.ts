/**
 * One definition of "search the catalogue" for every place a shopper types words.
 *
 * A term matches when the stored search vector matches it as words (so "shirt" finds
 * "shirts", and "blue shirt" needs both), when it appears inside the text as a
 * substring, or when it is close enough to the title to be an obvious typo
 * ("bussiness card"). Results come back best-first instead of in table order.
 *
 * `alias` is the table alias the caller used for `products`; `placeholder` is the
 * numbered parameter holding the term (e.g. '$1'). Callers must pass the term
 * through escapeLike first so a shopper cannot use % or _ to mean "everything".
 */
export const searchMatch = (alias: string, placeholder: string): string => `(
  ${alias}.search_vector @@ websearch_to_tsquery('english', ${placeholder})
  OR ${alias}.title ILIKE '%' || ${placeholder} || '%'
  OR ${alias}.description ILIKE '%' || ${placeholder} || '%'
  OR ${alias}.tags ILIKE '%' || ${placeholder} || '%'
  OR ${alias}.title % ${placeholder}
)`;

/**
 * Widened matching used only when the phrase as a whole found nothing: any of the
 * words may match. This is a word-boundary match (an OR tsquery), deliberately not
 * a substring match — otherwise a word like "at" would drag in half the catalogue.
 */
export const searchMatchAnyWord = (alias: string, words: string[]): { sql: string; params: string[] } => {
  const params: string[] = [];
  const clauses = words.map(w => {
    params.push(w);
    return `${alias}.search_vector @@ plainto_tsquery('english', $${params.length})`;
  });
  // Typo tolerance for the whole phrase, so "bussiness card holder" still lands.
  return { sql: clauses.length ? `(${clauses.join(' OR ')})` : 'false', params };
};

/** Strongest match first: word relevance, then how close the title is, then an exact prefix. */
export const searchRank = (alias: string, placeholder: string): string => `GREATEST(
  ts_rank_cd(${alias}.search_vector, websearch_to_tsquery('english', ${placeholder})),
  similarity(${alias}.title, ${placeholder}) * 0.5
) DESC, (${alias}.title ILIKE ${placeholder} || '%') DESC, (${alias}.stock > 0) DESC`;

/**
 * Escapes the wildcard characters that would otherwise make a substring check match
 * everything. Values are always bound as parameters, so this is not about injection —
 * it is about a search for "%%" meaning nothing rather than the whole catalogue.
 */
export const escapeLike = (term: string): string => term.replace(/[%_\\]/g, m => '\\' + m);
