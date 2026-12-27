import { DESTINATION_DB } from '@/lib/destinationDB';

export interface Airport {
  iata: string;
  city: string;
}

/**
 * Destinos sin aeropuerto comercial propio y el aeropuerto recomendado para llegar.
 * El modelo suele inventar un código para ellos (p. ej. "ODD" para Oppdal).
 */
const GATEWAYS: Array<[RegExp, Airport]> = [
  [/\boppdal\b/, { iata: 'TRD', city: 'Trondheim' }],
  [/\b(trysil|hemsedal|geilo|hafjell|kvitfjell|lillehammer|beitostolen)\b/, { iata: 'OSL', city: 'Oslo' }],
  [/\b(chamonix|courchevel|val thorens|meribel|tignes|megeve|verbier)\b|\bval d.?isere\b/, { iata: 'GVA', city: 'Ginebra' }],
  [/\b(zermatt|davos|engelberg|grindelwald|interlaken|st\.? anton|ischgl)\b|\b(st\.?|saint|sankt) moritz\b/, { iata: 'ZRH', city: 'Zúrich' }],
  [/\bkitzbuhel\b/, { iata: 'MUC', city: 'Múnich' }],
  [/\bcortina\b|\bdolomit|\bval gardena\b/, { iata: 'VCE', city: 'Venecia' }],
  [/\b(livigno|cervinia)\b/, { iata: 'MXP', city: 'Milán' }],
  [/\bwhistler\b/, { iata: 'YVR', city: 'Vancouver' }],
  [/\b(banff|lake louise)\b/, { iata: 'YYC', city: 'Calgary' }],
  [/\bmont[- ]tremblant\b/, { iata: 'YUL', city: 'Montreal' }],
  [/\b(vail|breckenridge)\b/, { iata: 'DEN', city: 'Denver' }],
  [/\bpark city\b/, { iata: 'SLC', city: 'Salt Lake City' }],
  [/\b(niseko|furano)\b/, { iata: 'CTS', city: 'Sapporo' }],
  [/\b(hakuba|nozawa onsen)\b/, { iata: 'NRT', city: 'Tokio' }],
  [/\b(valle nevado|portillo|farellones|la parva)\b/, { iata: 'SCL', city: 'Santiago' }],
  [/\blas lenas\b/, { iata: 'MDZ', city: 'Mendoza' }],
  [/\bmachu picchu\b/, { iata: 'CUZ', city: 'Cusco' }],
];

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function findGateway(destinationName: string): Airport | null {
  const name = normalize(destinationName);
  return GATEWAYS.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

const KNOWN_IATAS = new Set([
  ...DESTINATION_DB.map((d) => d.iata).filter(Boolean),
  ...GATEWAYS.map(([, airport]) => airport.iata),
]);

/** true si el código es de un aeropuerto comprobado, no uno propuesto por el modelo. */
export function isKnownAirport(iata: string): boolean {
  return KNOWN_IATAS.has(iata);
}
