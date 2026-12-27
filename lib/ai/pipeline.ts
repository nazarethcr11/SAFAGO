import OpenAI from 'openai';
import { ConversationState, ChatResponse, Destination, MessageHistoryItem } from '@/types';
import { buildSystemPrompt } from './systemPrompt';
import { infoMessage, parseInfoRequest } from '@/lib/destinationMessages';
import { buildDetailsPrompt, findShownDestination, parseDetails } from './destinationDetails';
import { parseAiResponse, type ParsedAiResult } from './parseAiResponse';
import { applyHardConstraintFilter } from './hardConstraintFilter';
import { enrichDestinations } from './places';
import { FlightParamError, FlightServiceError } from './flightSearch';
import { planFlightSearch } from './flightPlanner';
import { isIata, type Airport } from './airports';

// Lazy-init OpenAI client (only instantiated when API key is present)
let _openai: OpenAI | null = null;
function getOpenAI(): OpenAI {
  if (!_openai) {
    _openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return _openai;
}

// ── OpenAI call ───────────────────────────────────────────────────────────────

async function callOpenAI(
  userMessage: string,
  state: ConversationState,
  history: MessageHistoryItem[]
): Promise<string> {
  const systemPrompt = buildSystemPrompt(state, new Date());

  // Build messages array: system + recent history + current user turn
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: 'system', content: systemPrompt },
    ...history.map((h) => ({
      role: h.role as 'user' | 'assistant',
      content: h.content,
    })),
    { role: 'user', content: userMessage },
  ];

  const completion = await getOpenAI().chat.completions.create({
    model: 'gpt-4o-mini',
    messages,
    temperature: 0.7,
    max_tokens: 1500,
    response_format: { type: 'json_object' },
  });

  return completion.choices[0]?.message?.content ?? '';
}

/** Elige el aeropuerto más práctico, de una lista real si la hay. */
async function chooseAirport(
  destination: string,
  country: string,
  excluded: string[],
  options: Airport[]
): Promise<Airport | null> {
  const choices = options.map((a) => `${a.iata}: ${a.name}, a ${Math.round(a.distanceKm ?? 0)} km`);
  const completion = await getOpenAI().chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [
      {
        role: 'system',
        content:
          'Respondes solo JSON: {"iata": "XXX", "name": "nombre del aeropuerto en español"}. Indica el aeropuerto con vuelos comerciales regulares más práctico para llegar al destino, sin cruzar el mar si se puede evitar.' +
          (choices.length ? ` Elige uno de esta lista:\n${choices.join('\n')}` : ''),
      },
      {
        role: 'user',
        content: `Destino: ${destination}${country ? `, ${country}` : ''}.${
          excluded.length ? ` No sirven: ${excluded.join(', ')}.` : ''
        }`,
      },
    ],
    temperature: 0,
    max_tokens: 60,
    response_format: { type: 'json_object' },
  });
  const { iata, name } = JSON.parse(completion.choices[0]?.message?.content ?? '{}');
  return isIata(iata) ? { iata, name: typeof name === 'string' && name ? name : iata } : null;
}

// ── Sin modelo ────────────────────────────────────────────────────────────────

/** El estado no cambia: el usuario puede reenviar el mismo mensaje. */
function assistantUnavailable(state: ConversationState): ChatResponse {
  return {
    type: 'error',
    content: 'El asistente no está disponible en este momento. Intenta de nuevo en unos minutos.',
    recommendations: [],
    flights: [],
    conversationState: state,
  };
}

// ── Foto y ubicación ──────────────────────────────────────────────────────────

/** El destino elegido y el resto de la lista reciben los mismos datos que las tarjetas. */
async function addPlaceInfo(data: ParsedAiResult): Promise<ParsedAiResult> {
  const { conversationState: state, recommendations } = data;
  const { mainActivity, interestTags } = state.preferences;
  const confirmed = state.confirmedDestination;
  const { complete, unknown } = await enrichDestinations(
    confirmed ? [...recommendations, confirmed] : recommendations,
    [mainActivity, ...interestTags].filter(Boolean).join(' ') || null
  );
  // El modelo a veces recomienda lugares que no existen: no se muestran.
  const isReal = ({ name }: Destination) => !unknown.has(name);
  const real = recommendations.filter(isReal);
  const allInvented = recommendations.length > 0 && real.length === 0;
  return {
    ...data,
    ...(allInvented && {
      type: 'text',
      content: 'No pude confirmar que existan los destinos que iba a recomendarte. ¿Me das algún detalle más, como el país o la actividad que buscas?',
    }),
    recommendations: real.map(complete),
    conversationState: {
      ...state,
      shortlistedDestinations: state.shortlistedDestinations.filter(isReal).map(complete),
      confirmedDestination: confirmed && complete(confirmed),
    },
  };
}

// ── Ficha de un destino ───────────────────────────────────────────────────────

/** Pedir información no elige el destino: el estado se conserva. */
async function describeDestination(
  requested: string,
  state: ConversationState
): Promise<ChatResponse> {
  const shown = findShownDestination(requested, state);
  const name = shown?.name ?? requested;
  const country = shown?.country ?? '';

  const completion = await getOpenAI().chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [{ role: 'user', content: buildDetailsPrompt(name, country, state) }],
    temperature: 0.3,
    max_tokens: 900,
    response_format: { type: 'json_object' },
  });
  const details = parseDetails(completion.choices[0]?.message?.content ?? '', name, country);
  return {
    type: 'details',
    content: details.summary,
    details,
    recommendations: [],
    flights: [],
    conversationState: { ...state, turnCount: state.turnCount + 1 },
  };
}

// ── Main pipeline ─────────────────────────────────────────────────────────────

/**
 * Runs the full conversation pipeline, replacing the N8N workflow:
 *   1. Call GPT-4o-mini with system prompt + message history
 *   2. Parse AI response + merge preferences (parseAiResponse)
 *   3. Apply hard constraint filter and look up photo + location of each destination
 *   4. If shouldSearchFlights → call SerpAPI and process results
 *   5. Return ChatResponse
 *
 * If the model is missing or fails it says so: there are no canned answers.
 */
export async function runConversationPipeline(
  message: string,
  state: ConversationState,
  history: MessageHistoryItem[]
): Promise<ChatResponse> {
  if (!process.env.OPENAI_API_KEY) {
    console.error('[SAFAGO] Falta OPENAI_API_KEY.');
    const unavailable = assistantUnavailable(state);
    return process.env.NODE_ENV === 'production'
      ? unavailable
      : { ...unavailable, content: 'Falta OPENAI_API_KEY. Añádela en .env.local y reinicia el servidor.' };
  }

  try {
    const requested = parseInfoRequest(message);
    // Escrito a mano solo cuenta si el destino ya se mostró ("más información sobre visas" no).
    if (requested && (message.trim() === infoMessage(requested) || findShownDestination(requested, state))) {
      return await describeDestination(requested, state);
    }

    // ── Step 1: call the LLM ─────────────────────────────────────────────────
    const rawText = await callOpenAI(message, state, history);

    // ── Step 2: parse + build new state ─────────────────────────────────────
    const parsed = parseAiResponse(rawText, state, message);

    // ── Step 3: hard constraint filter ──────────────────────────────────────
    // y foto y ubicación de cada destino, buscadas en Wikipedia
    const filtered = await addPlaceInfo(applyHardConstraintFilter(parsed));

    // ── Step 4: flight search (if needed) ───────────────────────────────────
    if (filtered.shouldSearchFlights) {
      try {
        const flightResult = await planFlightSearch(filtered.conversationState, chooseAirport);
        return {
          type:               flightResult.type,
          content:            flightResult.content,
          flights:            flightResult.flights,
          recommendations:    flightResult.recommendations,
          conversationState:  flightResult.conversationState,
        };
      } catch (err) {
        if (err instanceof FlightParamError) {
          // Missing params — return a text response asking for missing info
          return {
            type: 'text',
            content: `Para buscar vuelos necesito: ${err.message}`,
            recommendations: filtered.recommendations,
            flights: [],
            conversationState: { ...filtered.conversationState, stage: 'date_selection' },
          };
        }
        const unavailable = err instanceof FlightServiceError && err.unavailable;
        console.error('[SAFAGO] SerpAPI error:', err instanceof Error ? err.message : err);
        return {
          type: 'text',
          content: unavailable
            ? '😔 La búsqueda de vuelos no está disponible por ahora. Mientras tanto, puedo seguir ayudándote con el destino y el itinerario.'
            : '😔 El buscador de vuelos no respondió a tiempo. ¿Quieres que lo intentemos de nuevo?',
          recommendations: filtered.recommendations,
          flights: [],
          conversationState: filtered.conversationState,
        };
      }
    }

    // ── Step 5: conversational response ─────────────────────────────────────
    return {
      type:              filtered.type as ChatResponse['type'],
      content:           filtered.content,
      recommendations:   filtered.recommendations,
      flights:           [],
      conversationState: filtered.conversationState,
    };

  } catch (err) {
    console.error('[SAFAGO] Pipeline error:', err instanceof Error ? err.message : err);
    return assistantUnavailable(state);
  }
}
