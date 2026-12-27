import type { ConversationState, DestinationDetails } from '@/types';

/** Destino mostrado antes que coincide con el nombre pedido. */
export function findShownDestination(name: string, state: ConversationState) {
  const wanted = name.toLowerCase();
  return [state.confirmedDestination, ...(state.shortlistedDestinations ?? [])].find(
    (d) => d?.name.toLowerCase() === wanted
  ) ?? null;
}

export function buildDetailsPrompt(name: string, country: string, state: ConversationState): string {
  const { mainActivity, travelStyle, luxuryLevel } = state.preferences;
  // 1 es el valor por defecto: no significa que viaje solo.
  const travelers = state.preferences.travelers > 1 ? state.preferences.travelers : undefined;
  return `Eres un asesor de viajes honesto. Describe el destino para ayudar a decidir, sin exagerar.
Destino: ${JSON.stringify(country ? `${name}, ${country}` : name)}
Perfil del viajero: ${JSON.stringify({ mainActivity, travelStyle, luxuryLevel, travelers })}

Responde SOLO JSON, en español:
{
  "summary": "2 o 3 frases: cómo es y para quién conviene",
  "pros": ["3 o 4 ventajas concretas"],
  "cons": ["2 o 3 desventajas reales"],
  "bestMonths": "Los mejores meses son… (frase completa, con el motivo)",
  "avoidMonths": "Los meses menos recomendables son… (frase completa, con el motivo)",
  "costs": [{ "item": "Alojamiento por noche", "range": "USD 90-180" }]
}
En costs incluye de 3 a 5 conceptos por persona en USD: alojamiento por noche, comida por día, transporte local y la actividad principal si aplica. NO incluyas vuelos: se buscan aparte con precios reales.`;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(text).filter(Boolean).slice(0, 5) : [];

/** Lanza un error si faltan datos: es mejor avisar que mostrar una ficha a medias. */
export function parseDetails(raw: string, name: string, country: string): DestinationDetails {
  const data = JSON.parse(raw) as Record<string, unknown>;
  const costs = (Array.isArray(data.costs) ? data.costs : [])
    .map((c: { item?: unknown; range?: unknown } | null) => ({ item: text(c?.item), range: text(c?.range) }))
    .filter((c) => c.item && c.range)
    .slice(0, 5);
  const details: DestinationDetails = {
    name,
    country,
    summary: text(data.summary),
    pros: list(data.pros),
    cons: list(data.cons),
    bestMonths: text(data.bestMonths),
    avoidMonths: text(data.avoidMonths),
    costs,
  };
  if (!details.summary || !details.pros.length || !details.cons.length || !details.bestMonths || !costs.length) {
    throw new Error('Ficha de destino incompleta');
  }
  return details;
}
