import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The web test script runs with the `web` directory as its working directory.
const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');

describe('static index.html', () => {
  it('includes the Twelve Tools badge as plain HTML', () => {
    const doc = new DOMParser().parseFromString(html, 'text/html');

    const link = doc.querySelector('a[href="https://twelve.tools"]');
    expect(link).not.toBeNull();
    expect(link?.getAttribute('target')).toBe('_blank');

    const img = link?.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe('https://twelve.tools/badge2-dark.svg');
    expect(img?.getAttribute('alt')).toBe('Featured on Twelve Tools');
    expect(img?.getAttribute('width')).toBe('148');
    expect(img?.getAttribute('height')).toBe('40');
  });
});
