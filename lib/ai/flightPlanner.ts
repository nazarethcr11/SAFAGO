import type { ConversationState } from '@/types';
import { findGateway, isKnownAirport, type Airport } from './airports';
import { searchFlights, type FlightSearchResult } from './flightSearch';
import { formatLongDate, resolveTravelDates } from './travelDates';

export type SuggestAirport = (
  destination: string,
  country: string,
  excluded: string
) => Promise<Airport | null>;

/** Solo hay segunda búsqueda si la primera respondió rápido. */
const RETRY_BUDGET_MS = 15000;
const RETRY_TIMEOUT_MS = 20000;

function askForAnotherDate(
  state: ConversationState,
  departureDate: string,
  wasPast: boolean,
  lastBookable: string
): FlightSearchResult {
  const reason = wasPast
    ? `Esa fecha de este año ya pasó, y para el ${formatLongDate(departureDate)} las aerolíneas todavía no venden todos los pasajes`
    : `Para el ${formatLongDate(departureDate)} las aerolíneas todavía no venden todos los pasajes`;
  return {
    type: 'text',
    content: `📅 ${reason}: suelen abrirlos unos 11 meses antes. Puedo buscar viajes que terminen hasta el **${formatLongDate(lastBookable)}**. ¿Qué fechas te servirían?`,
    flights: [],
    recommendations: [],
    conversationState: { ...state, stage: 'date_selection', departureDate: null, returnDate: null },
  };
}

function describeTrip(state: ConversationState, gateway: Airport | null): string {
  const dates = [`📅 Salida: ${formatLongDate(state.departureDate!)}`];
  if (state.returnDate) dates.push(`Regreso: ${formatLongDate(state.returnDate)}`);
  const lines = [dates.join(' · ')];
  if (gateway) {
    lines.push(
      `🛬 Llegas a **${gateway.city} (${gateway.iata})**, el aeropuerto recomendado para ir a ${state.confirmedDestination?.name}. El último tramo es por tierra.`
    );
  }
  return lines.join('\n');
}

/**
 * Prepara la búsqueda con fechas y aeropuerto comprobados, y la repite una vez con
 * otro aeropuerto si el código que propuso el modelo no tiene vuelos.
 */
export async function planFlightSearch(
  state: ConversationState,
  suggestAirport: SuggestAirport,
  now: Date = new Date()
): Promise<FlightSearchResult> {
  const roundTrip = state.tripType === 1;
  const dates = resolveTravelDates(state.departureDate, roundTrip ? state.returnDate : null, now);
  if (dates.status === 'too_far') {
    return askForAnotherDate(state, dates.departureDate, dates.wasPast, dates.lastBookable);
  }

  const destination = state.confirmedDestination;
  let gateway = destination ? findGateway(destination.name) : null;
  let search: ConversationState = {
    ...state,
    departureDate: dates.departureDate,
    returnDate: dates.returnDate,
    destinationIata: gateway?.iata ?? state.destinationIata,
  };

  const startedAt = Date.now();
  let result = await searchFlights(search);

  const tried = search.destinationIata;
  if (
    !result.flights.length && destination && tried && !isKnownAirport(tried) &&
    Date.now() - startedAt < RETRY_BUDGET_MS
  ) {
    try {
      const airport = await suggestAirport(destination.name, destination.country, tried);
      if (airport && airport.iata !== tried && airport.iata !== search.preferences.originIata) {
        const retry = { ...search, destinationIata: airport.iata };
        const second = await searchFlights(retry, RETRY_TIMEOUT_MS);
        if (second.flights.length) {
          gateway = airport;
          search = retry;
          result = second;
        }
      }
    } catch (err) {
      // La primera respuesta ("no encontré vuelos") sigue siendo válida.
      console.error('[SAFAGO] Segunda búsqueda:', err instanceof Error ? err.message : err);
    }
  }

  if (!result.flights.length) return result;
  return { ...result, content: `${result.content}\n\n${describeTrip(search, gateway)}` };
}
