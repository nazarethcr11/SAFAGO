import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '@/lib/conversationalEngine';
import type { ConversationState } from '@/types';

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('openai', () => ({
  default: class {
    chat = { completions: { create } };
  },
}));

import { runConversationPipeline } from '@/lib/ai/pipeline';

const base = createInitialState();
/** Conversación lista para buscar: aquí el motor de ejemplo devolvería vuelos. */
const readyToFly: ConversationState = {
  ...base,
  stage: 'date_selection',
  confirmedDestination: {
    id: 'eur-mad', iata: 'MAD', name: 'Madrid', country: 'España', climate: '', estimatedPrice: 800,
    currency: 'USD', tags: [], imageUrl: '', description: '',
  },
  preferences: { ...base.preferences, originCity: 'Lima', originIata: 'LIM' },
};
const ask = () => runConversationPipeline('del 10 de febrero al 20 de febrero desde Lima', readyToFly, []);

const DETAILS = {
  summary: 'Resort tranquilo.', pros: ['Pistas para principiantes', 42, ''], cons: ['Caro'],
  bestMonths: 'Enero a marzo', avoidMonths: 'Mayo',
  costs: [{ item: 'Alojamiento por noche', range: 'USD 120-200' }, { item: 'Sin rango' }, null],
};
const reply = (body: unknown) =>
  create.mockResolvedValue({ choices: [{ message: { content: JSON.stringify(body) } }] });
const browsing: ConversationState = {
  ...base,
  stage: 'refinement',
  shortlistedDestinations: [{ ...readyToFly.confirmedDestination!, id: 'geilo', name: 'Geilo', country: 'Noruega' }],
};

describe('ficha de un destino', () => {
  beforeEach(() => {
    create.mockReset();
    vi.stubEnv('OPENAI_API_KEY', 'prueba');
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('devuelve datos limpios y no elige el destino', async () => {
    reply(DETAILS);
    const r = await runConversationPipeline('Ver más información de Geilo', browsing, []);
    expect(r.type).toBe('details');
    expect(r.details).toMatchObject({ name: 'Geilo', country: 'Noruega', pros: ['Pistas para principiantes'] });
    expect(r.details?.costs).toEqual([{ item: 'Alojamiento por noche', range: 'USD 120-200' }]);
    expect(r.conversationState).toEqual({ ...browsing, turnCount: browsing.turnCount + 1 });
  });

  it('también responde si se escribe a mano', async () => {
    reply(DETAILS);
    expect((await runConversationPipeline('más info sobre geilo?', browsing, [])).details?.name).toBe('Geilo');
  });

  it('no confunde otras preguntas con un destino', async () => {
    reply({ type: 'text', content: 'Sobre visas…' });
    const r = await runConversationPipeline('más información sobre visas', browsing, []);
    expect(r.type).toBe('text');
    expect(r.details).toBeUndefined();
  });

  it('si la ficha llega incompleta, avisa en lugar de mostrarla', async () => {
    reply({ summary: 'Solo resumen' });
    const r = await runConversationPipeline('Ver más información de Geilo', browsing, []);
    expect(r.type).toBe('error');
    expect(r.conversationState).toBe(browsing);
  });
});

describe('runConversationPipeline sin modelo', () => {
  beforeEach(() => {
    create.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('si OpenAI falla, avisa y no muestra vuelos ni cambia el estado', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'prueba');
    create.mockRejectedValue(new Error('429 You exceeded your current quota'));
    const r = await ask();
    expect(r.type).toBe('error');
    expect(r.flights).toEqual([]);
    expect(r.conversationState).toBe(readyToFly);
  });

  it('en producción sin clave también avisa', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.stubEnv('NODE_ENV', 'production');
    const r = await ask();
    expect(r.type).toBe('error');
    expect(r.flights).toEqual([]);
  });

  it('en desarrollo sin clave etiqueta los vuelos de ejemplo', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.stubEnv('NODE_ENV', 'development');
    const r = await ask();
    expect(r.flights?.length).toBeGreaterThan(0);
    expect(r.content).toContain('no reales');
  });
});
