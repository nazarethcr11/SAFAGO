import type { Coordinates } from '@/types';
import { fetchOpenData } from './openData';
import { distanceKm, normalizeName } from './places';

export interface Airport {
  iata: string;
  name: string;
  /** Distancia en línea recta al destino. */
  distanceKm?: number;
}

interface NearbyAirport extends Airport {
  distanceKm: number;
  passengers: number;
}

interface SparqlResponse {
  results: { bindings: Record<string, { value: string } | undefined>[] };
}

const WIKIDATA = 'https://query.wikidata.org/sparql';
const MAX_KM = 300;
const LABEL = `OPTIONAL { ?a rdfs:label ?es FILTER(LANG(?es) = "es") } OPTIONAL { ?a rdfs:label ?en FILTER(LANG(?en) = "en") }`;

export const isIata = (code: unknown): code is string =>
  typeof code === 'string' && /^[A-Z]{3}$/.test(code);

function parsePoint(wkt = ''): Coordinates | null {
  const match = /Point\((-?[\d.]+) (-?[\d.]+)\)/i.exec(wkt);
  return match ? { lon: Number(match[1]), lat: Number(match[2]) } : null;
}

/**
 * Comprueba en Wikidata que el código que propuso el modelo queda cerca del destino.
 * Ejemplo real: para Oppdal (Noruega) propuso ODD, que es Oodnadatta (Australia).
 * Devuelve null si no existe o queda lejos.
 */
export async function locateAirport(iata: string, destination: Coordinates): Promise<Airport | null> {
  if (!isIata(iata)) return null;
  const data = await fetchOpenData<SparqlResponse>(
    WIKIDATA,
    {
      format: 'json',
      query: `SELECT ?loc ?es ?en WHERE { ?a wdt:P238 "${iata}"; wdt:P625 ?loc. ${LABEL} }`,
    },
    5000
  );
  const matches = data.results.bindings.flatMap((row) => {
    const point = parsePoint(row.loc?.value);
    return point
      ? [{ iata, name: row.es?.value ?? row.en?.value ?? iata, distanceKm: distanceKm(point, destination) }]
      : [];
  });
  return matches.filter((a) => a.distanceKm <= MAX_KM).sort((a, b) => a.distanceKm - b.distanceKm)[0] ?? null;
}

/** Aeropuertos con pasajeros cerca del destino; primero los más grandes y cercanos. */
export async function nearbyAirports(
  destination: Coordinates,
  country: string,
  excluded: string[]
): Promise<NearbyAirport[]> {
  const data = await fetchOpenData<SparqlResponse>(
    WIKIDATA,
    {
      format: 'json',
      query: `SELECT ?iata (SAMPLE(?d) AS ?dist) (MAX(?p) AS ?pax) (SAMPLE(?cl) AS ?country) (SAMPLE(?es) AS ?nameEs) (SAMPLE(?en) AS ?nameEn) WHERE {
        hint:Query hint:optimizer "None".
        SERVICE wikibase:around { ?a wdt:P625 ?loc. bd:serviceParam wikibase:center "Point(${Number(destination.lon)} ${Number(destination.lat)})"^^geo:wktLiteral; wikibase:radius "250"; wikibase:distance ?d. }
        ?a wdt:P238 ?iata. ?a wdt:P3872 ?p. OPTIONAL { ?a wdt:P17 ?c. ?c rdfs:label ?cl FILTER(LANG(?cl) = "es") } ${LABEL}
      } GROUP BY ?iata`,
    },
    8000
  );
  // Cruzar una frontera suele complicar el traslado, así que pesa menos.
  const score = (a: NearbyAirport & { country?: string }) =>
    (a.passengers / (a.distanceKm + 60) ** 2) *
    (a.country && normalizeName(a.country) !== normalizeName(country) ? 0.3 : 1);
  return data.results.bindings
    .flatMap((row) => {
      const iata = row.iata?.value;
      if (!isIata(iata) || excluded.includes(iata)) return [];
      return [{
        iata,
        name: row.nameEs?.value ?? row.nameEn?.value ?? iata,
        distanceKm: Number(row.dist?.value),
        passengers: Number(row.pax?.value),
        country: row.country?.value,
      }];
    })
    .filter((a) => a.passengers >= 100_000)
    .sort((a, b) => score(b) - score(a))
    .slice(0, 6);
}
