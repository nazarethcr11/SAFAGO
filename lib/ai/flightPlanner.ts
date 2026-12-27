import type { ConversationState } from '@/types';
import { locateAirport, nearbyAirports, type Airport } from './airports';
import { searchFlights, type FlightSearchResult } from './flightSearch';
import { formatLongDate, resolveTravelDates } from './travelDates';

/** Elige entre `options`; si la lista está vacía, propone uno según lo que sabe el modelo. */
export type ChooseAirport = (
  destination: string,
  country: string,
  excluded: string[],
  options: Airport[]
) => Promise<Airport | null>;

/** Tiempo total para comprobar el aeropuerto y buscar. */
const BUDGET_MS = 38000;
const SEARCH_TIMEOUT_MS = 25000;
/** Con menos tiempo no se intenta una segunda búsqueda. */
const MIN_RETRY_MS = 15000;
/** A menos distancia, el aeropuerto es el de la propia ciudad y no hace falta avisar. */
const LOCAL_AIRPORT_KM = 45;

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

function describeTrip(state: ConversationState, airport: Airport | null): string {
  const dates = [`📅 Salida: ${formatLongDate(state.departureDate!)}`];
  if (state.returnDate) dates.push(`Regreso: ${formatLongDate(state.returnDate)}`);
  const lines = [dates.join(' · ')];
  const km = airport?.distanceKm;
  if (airport && (km === undefined || km > LOCAL_AIRPORT_KM)) {
    const distance = km === undefined ? '' : `, a unos ${Math.round(km)} km en línea recta`;
    lines.push(
      `🛬 Llegas a **${airport.name} (${airport.iata})**${distance}. Desde ahí te falta el último tramo hasta ${state.confirmedDestination?.name}.`
    );
  }
  return lines.join('\n');
}

const logError = (step: string, err: unknown) =>
  console.error(`[SAFAGO] ${step}:`, err instanceof Error ? err.message : err);

/** Busca aeropuertos reales cerca del destino y deja que el modelo elija entre ellos. */
async function findAirport(
  state: ConversationState,
  excluded: string[],
  chooseAirport: ChooseAirport
): Promise<Airport | null> {
  const { name, country, coordinates } = state.confirmedDestination!;
  const skip = [...excluded, state.preferences.originIata ?? ''].filter(Boolean);
  let options: Airport[] = [];
  if (coordinates) {
    try {
      options = await nearbyAirports(coordinates, country, skip);
    } catch (err) {
      logError('Aeropuertos cercanos', err);
    }
  }
  try {
    const chosen = await chooseAirport(name, country, skip, options);
    const valid = options.length
      ? options.find((option) => option.iata === chosen?.iata)
      : chosen && !skip.includes(chosen.iata) && chosen;
    if (valid) return valid;
  } catch (err) {
    logError('Elección de aeropuerto', err);
  }
  return options[0] ?? null;
}

/**
 * Prepara la búsqueda con fechas y aeropuerto comprobados. El código que propone el
 * modelo se contrasta con la ubicación del destino; si queda lejos, no existe o no
 * tiene vuelos, se busca otro aeropuerto cercano.
 */
export async function planFlightSearch(
  state: ConversationState,
  chooseAirport: ChooseAirport,
  now: Date = new Date()
): Promise<FlightSearchResult> {
  const deadline = Date.now() + BUDGET_MS;
  const roundTrip = state.tripType === 1;
  const dates = resolveTravelDates(state.departureDate, roundTrip ? state.returnDate : null, now);
  if (dates.status === 'too_far') {
    return askForAnotherDate(state, dates.departureDate, dates.wasPast, dates.lastBookable);
  }

  const search: ConversationState = {
    ...state,
    departureDate: dates.departureDate,
    returnDate: dates.returnDate,
  };
  const destination = state.confirmedDestination;
  // Faltan datos: searchFlights explica cuáles sin gastar consultas.
  if (!destination || !state.preferences.originIata || !dates.departureDate) {
    return searchFlights(search);
  }

  const proposed = state.destinationIata;
  let airport: Airport | null = null;
  let trusted = Boolean(proposed);
  if (proposed && destination.coordinates) {
    try {
      airport = await locateAirport(proposed, destination.coordinates);
      trusted = airport !== null;
    } catch (err) {
      // Sin comprobación se usa el código del modelo.
      logError('Comprobación del aeropuerto', err);
    }
  }
  if (!trusted) airport = await findAirport(state, proposed ? [proposed] : [], chooseAirport);

  const searchTo = (iata: string | undefined) =>
    searchFlights(
      { ...search, destinationIata: iata },
      Math.max(5000, Math.min(SEARCH_TIMEOUT_MS, deadline - Date.now()))
    );
  const first = airport?.iata ?? proposed;
  let result = await searchTo(first);

  if (!result.flights.length && first && deadline - Date.now() > MIN_RETRY_MS) {
    try {
      const other = await findAirport(state, [...new Set([proposed ?? first, first])], chooseAirport);
      const second = other && (await searchTo(other.iata));
      if (second?.flights.length) {
        airport = other;
        result = second;
      }
    } catch (err) {
      // La primera respuesta ("no encontré vuelos") sigue siendo válida.
      logError('Segunda búsqueda', err);
    }
  }

  if (!result.flights.length) return result;
  return { ...result, content: `${result.content}\n\n${describeTrip(search, airport)}` };
}
