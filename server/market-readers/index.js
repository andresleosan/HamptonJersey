// BUS-09: the automatic readers the daily sweep (BUS-08) may use, by source_ref. A channel is read only when BUS-19
// reviewed it as allowed over HTTP; a source with no reader here is recorded as no_reader. Deferred channels: BUS-24.
import { gaudinReader } from './gaudin.js';
import { keysReader } from './keys.js';
import { findersKeepersReader } from './finderskeepers.js';

// The factories, by source_ref: BUS-27 phase 3 (hermes/lector-mercado.mjs) gives each its own fetch.
export const READER_FACTORIES = Object.freeze({ 'src-gaudin-co': gaudinReader, 'src-keys-properties': keysReader,
  'src-finders-keepers': findersKeepersReader });
export const MARKET_READERS = Object.freeze(Object.fromEntries(Object.entries(READER_FACTORIES).map(([ref, make]) => [ref, make()])));
