import type { ConversationState } from '@/types';

export function createInitialState(): ConversationState {
  return {
    stage: 'discovery',
    preferences: {
      region: null,
      climate: null,
      budget: null,
      mainActivity: null,
      travelStyle: null,
      luxuryLevel: null,
      interestTags: [],
      travelers: 1,
      month: null,
      tripDuration: null,
      originCity: null,
      originIata: null,
    },
    shortlistedDestinations: [],
    rejectedDestinationIds: [],
    confirmedDestination: null,
    departureDate: null,
    returnDate: null,
    turnCount: 0,
  };
}
