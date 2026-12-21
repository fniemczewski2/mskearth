import { describe, expect, it } from 'vitest';

import { isOAuthToken } from '../_lib/adminAuth.js';

const token = (claims) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;

describe('isOAuthToken', () => {
  it('przyjmuje tylko sesje OAuth', () => {
    expect(isOAuthToken(token({ amr: [{ method: 'oauth', timestamp: 1 }] }))).toBe(true);
    expect(isOAuthToken(token({ amr: [{ method: 'password', timestamp: 1 }] }))).toBe(false);
    expect(isOAuthToken(token({}))).toBe(false);
    expect(isOAuthToken('zly-token')).toBe(false);
  });
});
