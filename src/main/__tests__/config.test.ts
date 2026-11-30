import { describe, expect, it } from 'vitest';
import { DEFAULT_BACKEND_BASE_URL, resolveBackendBaseUrl } from '../config';

describe('resolveBackendBaseUrl', () => {
  it('falls back to the default backend URL when no env override is provided', () => {
    expect(resolveBackendBaseUrl({}, {})).toBe(DEFAULT_BACKEND_BASE_URL);
  });

  it('prefers process.env.BACKEND_BASE_URL and strips trailing slashes', () => {
    expect(
      resolveBackendBaseUrl(
        {
          BACKEND_BASE_URL: 'https://api.example.com///',
          LOL_SKIN_BACKEND_URL: 'https://secondary.example.com'
        },
        { VITE_BACKEND_BASE_URL: 'https://vite.example.com' }
      )
    ).toBe('https://api.example.com');
  });

  it('falls back to LOL_SKIN_BACKEND_URL and import.meta.env overrides in order', () => {
    expect(
      resolveBackendBaseUrl(
        { LOL_SKIN_BACKEND_URL: ' https://alt.example.com/ ' },
        { VITE_BACKEND_BASE_URL: 'https://vite.example.com' }
      )
    ).toBe('https://alt.example.com');

    expect(
      resolveBackendBaseUrl({}, { MAIN_VITE_BACKEND_BASE_URL: 'https://main-vite.example.com/' })
    ).toBe('https://main-vite.example.com');

    expect(
      resolveBackendBaseUrl({}, { VITE_BACKEND_BASE_URL: 'https://vite.example.com/' })
    ).toBe('https://vite.example.com');
  });

  it('ignores blank or whitespace-only overrides', () => {
    expect(resolveBackendBaseUrl({ BACKEND_BASE_URL: '   ' }, { VITE_BACKEND_BASE_URL: '' })).toBe(
      DEFAULT_BACKEND_BASE_URL
    );
  });
});
