import { reset } from 'cloudflare:test';
import { afterEach } from 'vitest';

// Every test starts with empty storage.
afterEach(() => reset());
