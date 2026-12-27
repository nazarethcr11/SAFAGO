import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '@/lib/conversationState';
import type { ConversationState } from '@/types';

vi.mock('axios', () => ({ default: { get: vi.fn() } }));
vi.mock('@/lib/ai/airports', () => ({ locateAirport: vi.fn(), nearbyAirports: vi.fn() }));

import axios from 'axios';
import { locateAirport, nearbyAirports } from '@/lib/ai/airports';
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
      coordinates: { lat: 62.59, lon: 9.69 },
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
  const choose = vi.fn();
  const TRONDHEIM = { iata: 'TRD', name: 'Aeropuerto de Trondheim-Værnes', distanceKm: 119, passengers: 4e6 };
  const MOLDE = { iata: 'MOL', name: 'Aeropuerto de Molde', distanceKm: 121, passengers: 4e5 };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    process.env.SERPAPI_KEY = 'clave-secreta';
    vi.mocked(axios.get).mockResolvedValue(FLIGHTS);
    vi.mocked(locateAirport).mockResolvedValue(null);
    vi.mocked(nearbyAirports).mockResolvedValue([TRONDHEIM, MOLDE]);
    choose.mockResolvedValue({ iata: 'TRD', name: 'Trondheim' });
  });

  it('caso real: del 12 de diciembre al 5 de febrero pide otra fecha sin gastar búsquedas', async () => {
    const r = await planFlightSearch(trip('Oppdal', 'ODD', '2026-12-12', '2027-02-05'), choose, NOW);
    expect(axios.get).not.toHaveBeenCalled();
    expect(r.content).toContain('ya pasó');
    expect(r.content).toContain('22 de noviembre de 2027');
    expect(r.conversationState).toMatchObject({ stage: 'date_selection', departureDate: null, returnDate: null });
  });

  it('cambia un código inventado por un aeropuerto real y cercano, y lo explica', async () => {
    const r = await planFlightSearch(trip('Oppdal', 'ODD', '2027-01-12', '2027-02-05'), choose, NOW);
    expect(nearbyAirports).toHaveBeenCalledWith({ lat: 62.59, lon: 9.69 }, 'Noruega', ['ODD', 'LIM']);
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(params(0)).toMatchObject({ arrival_id: 'TRD', outbound_date: '2027-01-12', return_date: '2027-02-05' });
    expect(r.content).toContain('Trondheim-Værnes (TRD)');
    expect(r.content).toContain('119 km');
    expect(r.content).toContain('12 de enero de 2027');
  });

  it('usa el código del modelo si está cerca, sin avisos cuando es el de la ciudad', async () => {
    vi.mocked(locateAirport).mockResolvedValue({ iata: 'MAD', name: 'Madrid-Barajas', distanceKm: 13 });
    const r = await planFlightSearch(trip('Madrid', 'MAD', '2027-01-12', null), choose, NOW);
    expect(params(0).arrival_id).toBe('MAD');
    expect(nearbyAirports).not.toHaveBeenCalled();
    expect(r.content).not.toContain('Llegas a');
  });

  it('el modelo solo puede elegir de la lista', async () => {
    choose.mockResolvedValue({ iata: 'XXX', name: 'Inventado' });
    await planFlightSearch(trip('Oppdal', 'ODD', '2027-01-12', null), choose, NOW);
    expect(params(0).arrival_id).toBe('TRD');
  });

  it('si el aeropuerto correcto no tiene vuelos, prueba una vez con otro', async () => {
    vi.mocked(locateAirport).mockResolvedValue(MOLDE);
    vi.mocked(axios.get).mockResolvedValueOnce(NO_FLIGHTS).mockResolvedValueOnce(FLIGHTS);
    const r = await planFlightSearch(trip('Oppdal', 'MOL', '2027-01-12', null), choose, NOW);
    expect(vi.mocked(axios.get)).toHaveBeenCalledTimes(2);
    expect(params(1).arrival_id).toBe('TRD');
    expect(r.flights).toHaveLength(1);
    expect(r.content).toContain('(TRD)');
  });

  it('si Wikidata no responde, busca con el código del modelo', async () => {
    vi.mocked(locateAirport).mockRejectedValue(new Error('sin red'));
    const r = await planFlightSearch(trip('Madrid', 'MAD', '2027-01-12', null), choose, NOW);
    expect(params(0).arrival_id).toBe('MAD');
    expect(r.flights).toHaveLength(1);
  });

  it('si fallan la lista y el modelo, mantiene la respuesta de la primera búsqueda', async () => {
    vi.mocked(locateAirport).mockResolvedValue(MOLDE);
    vi.mocked(axios.get).mockResolvedValue(NO_FLIGHTS);
    vi.mocked(nearbyAirports).mockRejectedValue(new Error('sin red'));
    choose.mockRejectedValue(new Error('sin red'));
    const r = await planFlightSearch(trip('Oppdal', 'MOL', '2027-01-12', null), choose, NOW);
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(r.content).toContain('No encontré vuelos');
  });

  it('distingue la cuota agotada de un fallo temporal y no filtra la clave', async () => {
    const axiosError = (response?: object) =>
      Object.assign(new Error('timeout'), { response, config: { params: { api_key: 'clave-secreta' } } });
    const run = () => planFlightSearch(trip('Madrid', 'MAD', '2027-01-12', null), choose, NOW).catch((e) => e);

    vi.mocked(axios.get).mockRejectedValueOnce(axiosError({ status: 429, data: { error: 'run out of searches' } }));
    const quota = await run();
    expect(quota).toBeInstanceOf(FlightServiceError);
    expect(quota.unavailable).toBe(true);
    expect(JSON.stringify(quota) + quota.message).not.toContain('clave-secreta');

    vi.mocked(axios.get).mockRejectedValueOnce(axiosError());
    expect((await run()).unavailable).toBe(false);
  });
});

describe('prompt', () => {
  it('compara el día, no solo el mes', () => {
    const prompt = buildSystemPrompt(createInitialState(), new Date('2026-05-25T12:00:00'));
    expect(prompt).toContain('"20 de mayo" => 2027-05-20');
  });
});
