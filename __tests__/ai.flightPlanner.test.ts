import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '@/lib/conversationalEngine';
import type { ConversationState } from '@/types';

vi.mock('axios', () => ({ default: { get: vi.fn() } }));

import axios from 'axios';
import { findGateway } from '@/lib/ai/airports';
import { planFlightSearch } from '@/lib/ai/flightPlanner';
import { FlightServiceError } from '@/lib/ai/flightSearch';
import { buildSystemPrompt } from '@/lib/ai/systemPrompt';
import { resolveTravelDates, todayInLima } from '@/lib/ai/travelDates';

const NOW = new Date('2026-12-27T17:00:00Z');
const NO_FLIGHTS = { data: { best_flights: [], other_flights: [] } };
const FLIGHTS = {
  data: {
    best_flights: [{
      price: 2079, total_duration: 1260,
      flights: [{
        airline: 'KLM', flight_number: 'KL744',
        departure_airport: { id: 'LIM', time: '2027-01-12 20:00' },
        arrival_airport: { id: 'TRD', time: '2027-01-13 23:00' },
      }],
    }],
  },
};

function trip(name: string, iata: string, departure: string, back: string | null): ConversationState {
  const base = createInitialState();
  return {
    ...base,
    confirmedDestination: {
      id: 'x', iata, name, country: 'Noruega', climate: '', estimatedPrice: 0,
      currency: 'USD', tags: [], imageUrl: '', description: '',
    },
    destinationIata: iata, departureDate: departure, returnDate: back, tripType: back ? 1 : 2,
    preferences: { ...base.preferences, originCity: 'Lima', originIata: 'LIM' },
  };
}

const params = (call: number) =>
  vi.mocked(axios.get).mock.calls[call][1]?.params as Record<string, string>;

describe('resolveTravelDates', () => {
  it('mueve al año siguiente una fecha que ya pasó en el mes actual', () => {
    const r = resolveTravelDates('2026-12-12', null, NOW);
    expect(r).toMatchObject({ status: 'too_far', departureDate: '2027-12-12', wasPast: true });
  });

  it('conserva las fechas futuras y acepta el mismo día', () => {
    expect(resolveTravelDates('2027-01-12', '2027-02-05', NOW))
      .toEqual({ status: 'ok', departureDate: '2027-01-12', returnDate: '2027-02-05' });
    expect(resolveTravelDates('2026-12-27', null, NOW)).toMatchObject({ departureDate: '2026-12-27' });
  });

  it('pone el regreso después de la salida aunque cruce de año', () => {
    expect(resolveTravelDates('2026-12-29', '2026-01-05', NOW))
      .toEqual({ status: 'ok', departureDate: '2026-12-29', returnDate: '2027-01-05' });
  });

  it('descarta fechas mal formadas', () => {
    for (const bad of ['diciembre', '2027-02-30', null]) {
      expect(resolveTravelDates(bad, null, NOW)).toMatchObject({ departureDate: null });
    }
  });

  it('usa el día de Lima, no el de UTC', () => {
    expect(todayInLima(new Date('2026-12-28T03:00:00Z'))).toBe('2026-12-27');
  });
});

describe('planFlightSearch', () => {
  const suggest = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    process.env.SERPAPI_KEY = 'clave-secreta';
  });

  it('caso real: del 12 de diciembre al 5 de febrero pide otra fecha sin gastar búsquedas', async () => {
    const r = await planFlightSearch(trip('Oppdal', 'ODD', '2026-12-12', '2027-02-05'), suggest, NOW);
    expect(axios.get).not.toHaveBeenCalled();
    expect(r.content).toContain('ya pasó');
    expect(r.content).toContain('22 de noviembre de 2027');
    expect(r.conversationState).toMatchObject({ stage: 'date_selection', departureDate: null, returnDate: null });
  });

  it('busca Oppdal por Trondheim aunque el modelo invente el código, y lo explica', async () => {
    vi.mocked(axios.get).mockResolvedValue(FLIGHTS);
    const r = await planFlightSearch(trip('Oppdal', 'ODD', '2027-01-12', '2027-02-05'), suggest, NOW);
    expect(params(0)).toMatchObject({ arrival_id: 'TRD', outbound_date: '2027-01-12', return_date: '2027-02-05' });
    expect(suggest).not.toHaveBeenCalled();
    expect(r.content).toContain('Trondheim (TRD)');
    expect(r.content).toContain('12 de enero de 2027');
  });

  it('si un código desconocido no tiene vuelos, prueba una vez con otro aeropuerto', async () => {
    vi.mocked(axios.get).mockResolvedValueOnce(NO_FLIGHTS).mockResolvedValueOnce(FLIGHTS);
    suggest.mockResolvedValue({ iata: 'KTT', city: 'Kittilä' });
    const r = await planFlightSearch(trip('Pueblo Nevado', 'PNV', '2027-01-12', null), suggest, NOW);
    expect(suggest).toHaveBeenCalledWith('Pueblo Nevado', 'Noruega', 'PNV');
    expect(params(1).arrival_id).toBe('KTT');
    expect(r.flights).toHaveLength(1);
    expect(r.content).toContain('Kittilä (KTT)');
  });

  it('no repite la búsqueda con un aeropuerto conocido', async () => {
    vi.mocked(axios.get).mockResolvedValue(NO_FLIGHTS);
    const r = await planFlightSearch(trip('Madrid', 'MAD', '2027-01-12', null), suggest, NOW);
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(suggest).not.toHaveBeenCalled();
    expect(r.type).toBe('text');
  });

  it('si falla la sugerencia, mantiene la respuesta de la primera búsqueda', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(axios.get).mockResolvedValue(NO_FLIGHTS);
    suggest.mockRejectedValue(new Error('sin red'));
    const r = await planFlightSearch(trip('Pueblo', 'PNV', '2027-01-12', null), suggest, NOW);
    expect(r.content).toContain('No encontré vuelos');
  });

  it('distingue la cuota agotada de un fallo temporal y no filtra la clave', async () => {
    const axiosError = (response?: object) =>
      Object.assign(new Error('timeout'), { response, config: { params: { api_key: 'clave-secreta' } } });
    const run = () => planFlightSearch(trip('Madrid', 'MAD', '2027-01-12', null), suggest, NOW).catch((e) => e);

    vi.mocked(axios.get).mockRejectedValueOnce(axiosError({ status: 429, data: { error: 'run out of searches' } }));
    const quota = await run();
    expect(quota).toBeInstanceOf(FlightServiceError);
    expect(quota.unavailable).toBe(true);
    expect(JSON.stringify(quota) + quota.message).not.toContain('clave-secreta');

    vi.mocked(axios.get).mockRejectedValueOnce(axiosError());
    expect((await run()).unavailable).toBe(false);
  });
});

describe('findGateway', () => {
  it('ignora acentos y mayúsculas, y no toca ciudades con aeropuerto', () => {
    expect(findGateway('Kitzbühel')?.iata).toBe('MUC');
    expect(findGateway("Val d'Isère")?.iata).toBe('GVA');
    expect(findGateway('Machu Picchu')?.iata).toBe('CUZ');
    for (const city of ['Madrid', 'Tokio', 'Bariloche', 'Punta Cana']) expect(findGateway(city)).toBeNull();
  });
});

describe('prompt', () => {
  it('compara el día, no solo el mes', () => {
    const prompt = buildSystemPrompt(createInitialState(), new Date('2026-05-25T12:00:00'));
    expect(prompt).toContain('"20 de mayo" => 2027-05-20');
  });
});
