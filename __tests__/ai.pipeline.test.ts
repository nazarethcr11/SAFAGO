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
