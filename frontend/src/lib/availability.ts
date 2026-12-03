import { call } from './transport';
export type Availability = 'available' | 'in_use' | 'out_of_service' | 'unknown';
export interface AvailabilityResult { state: 'connected' | 'not_configured' | 'unavailable' | 'refreshing'; source: string; fetchedAt: string | null; machines: Record<string, Availability> }
export const fetchAvailability = (roomId: string) => call<AvailabilityResult>('GET', '/rooms/' + encodeURIComponent(roomId) + '/availability');
export const availabilityText = (value?: Availability) => ({ available:'Available', in_use:'In use', out_of_service:'Out of service', unknown:'Unknown' }[value || 'unknown']);
