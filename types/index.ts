export type MessageRole = 'user' | 'assistant';
export type MessageType = 'text' | 'destinations' | 'flights' | 'question' | 'details' | 'error';

export type ConversationStage =
  | 'discovery'
  | 'refinement'
  | 'destination_selection'
  | 'date_selection'
  | 'flight_search';

export interface ConversationPreferences {
  // HARD CONSTRAINTS — once set, all recommendations must respect these
  region: string | null;        // 'asia' | 'europe' | 'south_america' | 'caribbean' | 'central_america' | 'north_america' | 'oceania' | 'africa'
  climate: string | null;       // 'warm' | 'cold' | 'temperate'
  budget: number | null;        // max USD per person for flight
  mainActivity: string | null;  // 'skiing' | 'beach' | 'diving' | 'trekking' | 'city' | 'wildlife' | 'culture' | 'wellness' | 'adventure'
  // SOFT PREFERENCES — influence ranking but don't exclude
  travelStyle: string | null;   // 'active' | 'relax' | 'party' | 'romantic' | 'family' | 'solo'
  luxuryLevel: string | null;   // 'budget' | 'midrange' | 'premium'
  interestTags: string[];       // e.g. ['gastronomia', 'fotografía', 'surf', 'yoga']
  // LOGISTICS
  travelers: number;
  month: string | null;         // YYYY-MM
  tripDuration: string | null;  // 'weekend' | 'week' | 'twoweeks' | 'month'
  originCity: string | null;
  originIata: string | null;
}

export interface ConversationState {
  stage: ConversationStage;
  preferences: ConversationPreferences;
  shortlistedDestinations: Destination[];
  rejectedDestinationIds: string[];
  confirmedDestination: Destination | null;
  departureDate: string | null;   // YYYY-MM-DD
  returnDate: string | null;      // YYYY-MM-DD
  tripType?: number;              // 1 = ida y vuelta | 2 = solo ida (SerpAPI)
  destinationIata?: string;       // IATA del aeropuerto del destino confirmado
  turnCount: number;
}

export interface Coordinates {
  lat: number;
  lon: number;
}

export interface Destination {
  id: string;
  iata?: string;
  name: string;
  country: string;
  climate: string;
  /** Estimación de la IA; 0 si no la dio. */
  estimatedPrice: number;
  currency: string;
  tags: string[];
  /** Foto de Wikimedia; vacío si no se encontró ninguna. */
  imageUrl: string;
  /** Autor y licencia de la foto. */
  imageCredit?: string;
  imageLink?: string;
  description: string;
  region?: string;
  coordinates?: Coordinates;
}

/** Ficha que ayuda a decidir. Los costos son estimaciones de la IA, sin vuelos. */
export interface DestinationDetails {
  name: string;
  country: string;
  summary: string;
  pros: string[];
  cons: string[];
  bestMonths: string;
  avoidMonths: string;
  costs: { item: string; range: string }[];
}

export interface FlightSegment {
  flightNumber: string;
  airline: string;
  airlineLogo?: string;
  departureAirport: string;      // IATA code e.g. "LIM"
  departureAirportName: string;  // full name
  departureTime: string;         // "YYYY-MM-DD HH:mm"
  arrivalAirport: string;
  arrivalAirportName: string;
  arrivalTime: string;
  durationMinutes: number;
  airplane?: string;
  cabinClass?: string;
  overnight?: boolean;
}

export interface FlightLayover {
  airport: string;       // IATA code
  airportName: string;
  durationMinutes: number;
  overnight?: boolean;
}

export interface Flight {
  flightNumber: string;
  airline: string;
  airlineLogo?: string;
  route: string;
  originAirport?: string;
  destinationAirport?: string;
  departureTime: string;
  arrivalTime: string;
  durationMinutes: number;
  stops: number;
  nonstop: boolean;
  price: number;
  currency: string;
  cabinClass?: string;
  searchDate?: string;
  returnDate?: string;
  // Verified booking URL from SerpAPI (price guaranteed to match Google Flights)
  bookingUrl?: string;
  // Per-segment detail for connections
  segments?: FlightSegment[];
  layovers?: FlightLayover[];
  fareDifference?: number;
  percentageChange?: number;
}

export interface Message {
  id: string;
  role: MessageRole;
  content: string;
  timestamp: Date;
  type?: MessageType;
  recommendations?: Destination[];
  flights?: Flight[];
  details?: DestinationDetails;
  isLoading?: boolean;
  loadingVariant?: 'thinking' | 'searching_flights';
}

export interface MessageHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  message: string;
  sessionId: string;
  conversationState: ConversationState;
  messageHistory?: MessageHistoryItem[];  // últimos N mensajes para memoria conversacional
}

export interface ChatResponse {
  type: MessageType;
  content: string;
  recommendations?: Destination[];
  flights?: Flight[];
  details?: DestinationDetails;
  conversationState?: ConversationState;
}

export interface QuickPrompt {
  text: string;
  emoji: string;
}
