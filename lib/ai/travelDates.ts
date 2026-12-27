/**
 * Fechas de viaje: el modelo a veces devuelve una fecha que ya pasó, y Google
 * Flights la rechaza. Aquí se corrigen antes de buscar, sin depender del modelo.
 */

/** Las aerolíneas abren la venta unos 11 meses antes. */
export const BOOKING_WINDOW_DAYS = 330;

export type TravelDates =
  | { status: 'ok'; departureDate: string | null; returnDate: string | null }
  | { status: 'too_far'; departureDate: string; wasPast: boolean; lastBookable: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isValid(date: string | null | undefined): date is string {
  if (!date || !ISO_DATE.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function addYears(date: string, years: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Primera repetición anual de `date` que no es anterior a `min`. */
function nextOccurrence(date: string, min: string): string {
  let years = Math.max(0, Number(min.slice(0, 4)) - Number(date.slice(0, 4)));
  if (addYears(date, years) < min) years += 1;
  return addYears(date, years);
}

/** Hoy en Lima (el servidor corre en UTC y se adelanta por la noche). */
export function todayInLima(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

export function resolveTravelDates(
  departure: string | null | undefined,
  returning: string | null | undefined,
  now: Date
): TravelDates {
  if (!isValid(departure)) return { status: 'ok', departureDate: null, returnDate: null };

  const today = todayInLima(now);
  const departureDate = nextOccurrence(departure, today);
  const returnDate = isValid(returning) ? nextOccurrence(returning, departureDate) : null;

  const lastBookable = addDays(today, BOOKING_WINDOW_DAYS);
  if ((returnDate ?? departureDate) > lastBookable) {
    return { status: 'too_far', departureDate, wasPast: departure < today, lastBookable };
  }
  return { status: 'ok', departureDate, returnDate };
}

/** "2027-01-12" → "12 de enero de 2027" */
export function formatLongDate(date: string): string {
  return new Intl.DateTimeFormat('es', {
    timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date(`${date}T00:00:00Z`));
}
