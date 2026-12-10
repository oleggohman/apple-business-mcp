import { describe, expect, it } from 'vitest';
import { NAME } from '../src/index.js';

describe('sanity', () => {
  it('exposes the package name', () => {
    expect(NAME).toBe('abm-mcp');
  });
});
