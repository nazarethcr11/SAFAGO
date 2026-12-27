import { ConversationState, ConversationPreferences, Destination } from '@/types';

export interface ParsedAiResult {
  type: string;
  content: string;
  recommendations: Destination[];
  shouldSearchFlights: boolean;
  conversationState: ConversationState;
}

// ── Climate / activity fallback keywords ────────────────────────────
// Mirrors the inline detection in "Parse Conversation Response" (v3).

const CLIMATE_PATTERNS: Array<[RegExp, string]> = [
  [/calido|tropical|calor|playa|sol|warm/i, 'warm'],
  [/frio|nieve|ski|esqui|cold|invierno/i, 'cold'],
  [/templado|temperate|primavera/i, 'temperate'],
];

const ACTIVITY_PATTERNS: Array<[RegExp, string]> = [
  [/ski|esqui|nieve|snowboard/i, 'skiing'],
  [/playa|beach|arena/i, 'beach'],
  [/buceo|diving|snorkel/i, 'diving'],
  [/trekking|senderismo|hiking/i, 'trekking'],
  [/safari|wildlife/i, 'wildlife'],
  [/cultura|museos|historia/i, 'culture'],
  [/bienestar|wellness|yoga|spa/i, 'wellness'],
];

function detectFromMessage(msg: string, patterns: Array<[RegExp, string]>): string | null {
  for (const [re, value] of patterns) {
    if (re.test(msg)) return value;
  }
  return null;
}

// ── Destinos ─────────────────────────────────────────────────────────────────

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const slug = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-');

/**
 * Solo conserva lo que el modelo puede aportar. La foto y la ubicación se buscan después,
 * y lo que falta queda vacío: no se rellena con valores inventados.
 */
function toDestination(raw: unknown): Destination | null {
  const data = (raw ?? {}) as Record<string, unknown>;
  const name = text(data.name);
  if (!name) return null;
  const price = Number(data.estimatedPrice);
  return {
    id: text(data.id) || slug(name),
    iata: text(data.iata) || undefined,
    name,
    country: text(data.country),
    climate: text(data.climate),
    region: text(data.region) || undefined,
    estimatedPrice: Number.isFinite(price) && price > 0 ? price : 0,
    currency: text(data.currency) || 'USD',
    tags: Array.isArray(data.tags) ? data.tags.map(text).filter(Boolean) : [],
    imageUrl: '',
    description: text(data.description),
  };
}

/** El modelo confirma con { name, iata }: se completa con la tarjeta que ya se mostró. */
function enrichConfirmedDestination(
  aiConfirmed: { name?: string; iata?: string } | null,
  shortlisted: Destination[],
  previousConfirmed: Destination | null
): Destination | null {
  if (!aiConfirmed) return previousConfirmed;
  const known = [...shortlisted, ...(previousConfirmed ? [previousConfirmed] : [])];

  // Por nombre antes que por aeropuerto: Hemsedal y Geilo comparten OSL.
  const name = text(aiConfirmed.name).toLowerCase();
  return (
    known.find((d) => name && d.name.toLowerCase() === name) ??
    toDestination(aiConfirmed) ??
    known.find((d) => aiConfirmed.iata && d.iata === aiConfirmed.iata) ??
    previousConfirmed
  );
}

// ── Main parser ───────────────────────────────────────────────────────────────

/**
 * Parses the raw LLM text, merges preferences, and builds the new
 * ConversationState. Mirrors "Parse Conversation Response" from v3.
 *
 * @param rawText    Raw string returned by OpenAI
 * @param incoming   Current ConversationState (before this turn)
 * @param userMsg    The user's message (for keyword fallback detection)
 */
export function parseAiResponse(
  rawText: string,
  incoming: ConversationState,
  userMsg: string
): ParsedAiResult {
  const incomingPrefs = incoming.preferences ?? {};
  const fallbackResult: ParsedAiResult = {
    type: 'text',
    content: 'Lo siento, tuve un error. ¿Puedes repetirme qué tipo de viaje buscas?',
    recommendations: [],
    shouldSearchFlights: false,
    conversationState: incoming,
  };

  // ── 1. Clean and parse the JSON ───────────────────────────────────────────
  let parsed: Record<string, unknown>;
  try {
    const cleaned = rawText
      .replace(/```json\s*/gi, '')
      .replace(/```\s*/g, '')
      .replace(/^json\s*/i, '')
      .trim();
    parsed = JSON.parse(cleaned);
  } catch {
    return fallbackResult;
  }

  // ── 2. Merge preferences (accumulative — never overwrite with null) ────────
  const newPrefs = (parsed.updatedPreferences ?? {}) as Partial<ConversationPreferences> & { tripType?: number };

  const mergedPrefs: ConversationPreferences = {
    region:       newPrefs.region       ?? incomingPrefs.region       ?? null,
    climate:      newPrefs.climate      ?? incomingPrefs.climate      ?? null,
    budget:       newPrefs.budget       ?? incomingPrefs.budget       ?? null,
    mainActivity: newPrefs.mainActivity ?? incomingPrefs.mainActivity ?? null,
    travelStyle:  newPrefs.travelStyle  ?? incomingPrefs.travelStyle  ?? null,
    luxuryLevel:  newPrefs.luxuryLevel  ?? incomingPrefs.luxuryLevel  ?? null,
    interestTags: (newPrefs.interestTags as string[] | undefined)?.length
      ? (newPrefs.interestTags as string[])
      : (incomingPrefs.interestTags ?? []),
    travelers:    newPrefs.travelers    ?? incomingPrefs.travelers    ?? 1,
    month:        newPrefs.month        ?? incomingPrefs.month        ?? null,
    tripDuration: newPrefs.tripDuration ?? incomingPrefs.tripDuration ?? null,
    originCity:   newPrefs.originCity   ?? incomingPrefs.originCity   ?? null,
    originIata:   newPrefs.originIata   ?? incomingPrefs.originIata   ?? null,
  };

  // ── 3. Keyword fallback (from user message) if AI missed it ───────────────
  const lowerMsg = userMsg.toLowerCase();
  if (!mergedPrefs.climate)      mergedPrefs.climate      = detectFromMessage(lowerMsg, CLIMATE_PATTERNS);
  if (!mergedPrefs.mainActivity) mergedPrefs.mainActivity = detectFromMessage(lowerMsg, ACTIVITY_PATTERNS);

  // ── 4. Extract AI-level fields ────────────────────────────────────────────
  const aiConfirmedRaw = parsed.confirmedDestination as { name?: string; iata?: string } | null | undefined;
  const tripType = (parsed.tripType as number | undefined) ?? (incoming.tripType ?? 2);

  // ── 5. Build shortlistedDestinations (kept if AI sent none) ──────────────
  const rawRecs = (Array.isArray(parsed.recommendations) ? parsed.recommendations : [])
    .map(toDestination)
    .filter((d): d is Destination => d !== null);
  const shortlisted = rawRecs.length > 0 ? rawRecs : (incoming.shortlistedDestinations ?? []);

  // ── 6. Enrich confirmedDestination to full Destination object ─────────────
  const confirmedDestination = enrichConfirmedDestination(
    aiConfirmedRaw ?? null,
    shortlisted,
    incoming.confirmedDestination
  );

  const sameDestination = confirmedDestination?.name === incoming.confirmedDestination?.name;
  const destinationIata =
    (text(aiConfirmedRaw?.iata) || confirmedDestination?.iata) ??
    (sameDestination ? incoming.destinationIata : undefined);

  // ── 7. Build new ConversationState ────────────────────────────────────────
  const newState: ConversationState = {
    stage: (parsed.nextStage as ConversationState['stage']) || incoming.stage || 'discovery',
    preferences: mergedPrefs,
    shortlistedDestinations: shortlisted,
    rejectedDestinationIds: incoming.rejectedDestinationIds ?? [],
    confirmedDestination,
    destinationIata,
    departureDate: (parsed.departureDate as string | null) ?? incoming.departureDate ?? null,
    tripType,
    returnDate:    (parsed.returnDate    as string | null) ?? incoming.returnDate    ?? null,
    turnCount: (incoming.turnCount ?? 0) + 1,
  };

  return {
    type: (parsed.type as string) || 'text',
    content: (parsed.content as string) || '',
    recommendations: rawRecs,
    shouldSearchFlights: parsed.shouldSearchFlights === true,
    conversationState: newState,
  };
}
