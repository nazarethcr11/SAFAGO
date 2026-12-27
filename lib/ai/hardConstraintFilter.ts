import type { ParsedAiResult } from './parseAiResponse';

const normalizeRegion = (region: string): string =>
  region.trim().toLowerCase().replace(/[\s-]+/g, '_');

/**
 * Quita las recomendaciones que el propio modelo sitúa fuera de la región elegida.
 * Las que no indican región se conservan.
 */
export function applyHardConstraintFilter(data: ParsedAiResult): ParsedAiResult {
  const target = data.conversationState.preferences.region;
  const recommendations = target
    ? data.recommendations.filter(
        (r) => !r.region || normalizeRegion(r.region) === normalizeRegion(target)
      )
    : data.recommendations;

  return {
    ...data,
    // If we ended up with destination recs, force type = 'destinations'
    type: recommendations.length > 0 ? 'destinations' : data.type,
    recommendations,
  };
}
