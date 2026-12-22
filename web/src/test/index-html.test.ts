import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The web test script runs with the `web` directory as its working directory.
const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');

function badge(doc: Document, href: string): HTMLImageElement {
  const link = doc.querySelector(`a[href="${href}"]`);
  expect(link).not.toBeNull();
  expect(link?.getAttribute('target')).toBe('_blank');
  const img = link?.querySelector('img');
  expect(img).not.toBeNull();
  return img as HTMLImageElement;
}

describe('static index.html', () => {
  it('includes the LaunchIt and Twelve Tools badges as plain HTML', () => {
    const doc = new DOMParser().parseFromString(html, 'text/html');

    const launchit = badge(doc, 'https://launchit.fast');
    expect(launchit.getAttribute('src')).toBe('https://launchit.fast/img/launching.svg');
    expect(launchit.getAttribute('alt')).toBe('Featured on LaunchIt');

    const twelveTools = badge(doc, 'https://twelve.tools');
    expect(twelveTools.getAttribute('src')).toBe('https://twelve.tools/badge2-dark.svg');
    expect(twelveTools.getAttribute('alt')).toBe('Featured on Twelve Tools');
    expect(twelveTools.getAttribute('width')).toBe('148');
    expect(twelveTools.getAttribute('height')).toBe('40');

    const saasCity = badge(doc, 'https://saascity.io');
    expect(saasCity.getAttribute('src')).toBe('https://saascity.io/badges/featured-dark.svg');
    expect(saasCity.getAttribute('alt')).toBe('Featured on SaaSCity');
    expect(saasCity.getAttribute('width')).toBe('150');
    expect(saasCity.getAttribute('height')).toBe('54');
  });

  it('includes the SaaSCity verification meta tag', () => {
    const doc = new DOMParser().parseFromString(html, 'text/html');

    expect(doc.querySelector('meta[name="saascity-verify"]')?.getAttribute('content')).toBe(
      'a1d944b41581f54d8700f523088beb3e',
    );
  });
});
