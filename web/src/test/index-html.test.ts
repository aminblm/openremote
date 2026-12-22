import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The web test script runs with the `web` directory as its working directory.
const html = readFileSync('index.html', 'utf8');

describe('static index.html', () => {
  it('includes the Twelve Tools badge as plain HTML', () => {
    expect(html).toContain('href="https://twelve.tools"');
    expect(html).toContain('src="https://twelve.tools/badge2-dark.svg"');
  });
});
