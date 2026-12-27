import { describe, it, expect } from 'vitest';
import { applyHardConstraintFilter } from '@/lib/ai/hardConstraintFilter';
import { createInitialState } from '@/lib/conversationState';
import type { ParsedAiResult } from '@/lib/ai/parseAiResponse';
import type { Destination } from '@/types';

function makeResult(
  recs: Partial<Destination & { region?: string }>[],
  region: string | null = null
): ParsedAiResult {
  return {
    type: 'text',
    content: 'respuesta',
    recommendations: recs as Destination[],
    shouldSearchFlights: false,
    conversationState: {
      ...createInitialState(),
      preferences: { ...createInitialState().preferences, region },
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
describe('applyHardConstraintFilter — sin región objetivo', () => {
  it('pasa todas las recomendaciones sin filtrar cuando no hay región', () => {
    const recs = [
      { id: 'r1', name: 'Bali',   country: 'Indonesia', region: 'asia' },
      { id: 'r2', name: 'París',  country: 'Francia',   region: 'europe' },
    ];
    const result = applyHardConstraintFilter(makeResult(recs, null));
    expect(result.recommendations).toHaveLength(2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('applyHardConstraintFilter — filtro de región', () => {
  it('filtra recomendaciones de región incorrecta', () => {
    const recs = [
      { id: 'bali',  name: 'Bali',  country: 'Indonesia', region: 'asia' },
      { id: 'paris', name: 'París', country: 'Francia',   region: 'europe' },
      { id: 'bkk',   name: 'Bangkok', country: 'Tailandia', region: 'asia' },
    ];
    const result = applyHardConstraintFilter(makeResult(recs, 'asia'));
    expect(result.recommendations).toHaveLength(2);
    expect(result.recommendations.map((r) => r.name)).not.toContain('París');
  });

  it('mantiene todas cuando todas coinciden con la región', () => {
    const recs = [
      { id: 'cdg', name: 'París',    country: 'Francia',   region: 'europe' },
      { id: 'mad', name: 'Madrid',   country: 'España',    region: 'europe' },
      { id: 'rom', name: 'Roma',     country: 'Italia',    region: 'europe' },
    ];
    const result = applyHardConstraintFilter(makeResult(recs, 'europe'));
    expect(result.recommendations).toHaveLength(3);
  });

  it('vacía las recomendaciones cuando TODAS son de región incorrecta', () => {
    const recs = [
      { id: 'bali', name: 'Bali', country: 'Indonesia', region: 'asia' },
    ];
    const result = applyHardConstraintFilter(makeResult(recs, 'europe'));
    expect(result.recommendations).toHaveLength(0);
  });

  it('conserva las que no indican región: no se adivina con una lista de países', () => {
    const recs = [{ id: 'x', name: 'Oppdal', country: 'Noruega' }];
    expect(applyHardConstraintFilter(makeResult(recs, 'europe')).recommendations).toHaveLength(1);
  });

  it('no depende de cómo se escriba la región', () => {
    const recs = [{ id: 'x', name: 'Cusco', country: 'Perú', region: 'South America' }];
    expect(applyHardConstraintFilter(makeResult(recs, 'south_america')).recommendations).toHaveLength(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('applyHardConstraintFilter — tipo de respuesta', () => {
  it('cambia type a "destinations" cuando hay recomendaciones', () => {
    const recs = [{ id: 'x', name: 'Bali', country: 'Indonesia', region: 'asia' }];
    const result = applyHardConstraintFilter(makeResult(recs, null));
    expect(result.type).toBe('destinations');
  });

  it('mantiene type original cuando no hay recomendaciones', () => {
    const result = applyHardConstraintFilter(makeResult([], null));
    expect(result.type).toBe('text');
  });
});
