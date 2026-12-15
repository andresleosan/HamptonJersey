// BUS-09: how a reader says a page could not be read, as the sweep records it. Its own file so the readers carry no other
// part of the server (BUS-27 phase 3 runs them on the VPS as they are).
const CODES = new Set(['rate_limited', 'access_denied', 'unavailable', 'invalid_response']);
export class SourceReadError extends Error {
  constructor(code, retryAfterS = null) {
    super(code);
    this.code = CODES.has(code) ? code : 'unavailable';
    this.retryAfterS = retryAfterS;
  }
}
