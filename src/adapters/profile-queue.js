import {createRequestQueue} from './request-lifetime.js';

// Different profile IDs can still use the same provider account.
export const runProfileRequest = createRequestQueue({limit: 1, maxPending: Infinity});
