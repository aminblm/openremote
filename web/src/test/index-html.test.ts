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

    const productHunt = badge(
      doc,
      'https://www.producthunt.com/products/openremote?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-openremote',
    );
    expect(productHunt.getAttribute('src')).toBe(
      'https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1376874&theme=dark&t=1797959486329',
    );
    expect(productHunt.getAttribute('alt')).toBe(
      'Openremote - remote jobs from companies that hire remotely | Product Hunt',
    );
    expect(productHunt.getAttribute('width')).toBe('250');
    expect(productHunt.getAttribute('height')).toBe('54');

    const indieTool = badge(doc, 'https://www.indietool.io');
    expect(indieTool.getAttribute('src')).toBe('https://www.indietool.io/badge.svg');
    expect(indieTool.getAttribute('alt')).toBe('Featured on IndieTool');
    expect(indieTool.getAttribute('width')).toBe('236');
    expect(indieTool.getAttribute('height')).toBe('54');

    const fazier = badge(doc, 'https://fazier.com/launches/openremote.boulouma.com');
    expect(fazier.getAttribute('src')).toBe(
      'https://fazier.com/api/v1//public/badges/launch_badges.svg?badge_type=featured&theme=dark',
    );
    expect(fazier.getAttribute('alt')).toBe('Fazier badge');
    expect(fazier.getAttribute('width')).toBe('250');

    const turbo0 = badge(doc, 'https://turbo0.com/item/openremote');
    expect(turbo0.getAttribute('src')).toBe('https://img.turbo0.com/badge-listed-light.svg');
    expect(turbo0.getAttribute('alt')).toBe('Listed on Turbo0');
    expect(turbo0.getAttribute('style')).toContain('height: 54px');

    const peerPush = badge(doc, 'https://peerpush.com/p/openremote');
    expect(peerPush.getAttribute('src')).toBe('https://peerpush.com/p/openremote/badge.png');
    expect(peerPush.getAttribute('alt')).toBe('Openremote on PeerPush');
    expect(peerPush.getAttribute('width')).toBe('230');
    expect(peerPush.getAttribute('height')).toBe('65');
    expect(peerPush.getAttribute('loading')).toBe('lazy');

    const smolLaunch = badge(doc, 'https://smollaunch.com');
    expect(smolLaunch.getAttribute('src')).toBe('https://smollaunch.com/badges/featured.svg');
    expect(smolLaunch.getAttribute('alt')).toBe('openremote — Featured on Smol Launch');
    expect(smolLaunch.getAttribute('loading')).toBe('lazy');
    expect(smolLaunch.getAttribute('width')).toBe('250');
    expect(smolLaunch.getAttribute('height')).toBe('60');

    const startupBase = badge(
      doc,
      'https://startupbase.io/products/openremote?utm_source=startupbase&utm_medium=badge&utm_campaign=launch-badge-light',
    );
    expect(startupBase.getAttribute('src')).toBe('https://statics.startupbase.io/site/badges/launched-on-sb.svg');
    expect(startupBase.getAttribute('alt')).toBe('Launched on StartupBase');
    expect(startupBase.getAttribute('height')).toBe('55');
    expect(startupBase.getAttribute('style')).toContain('height:55px');

    const openHunts = badge(doc, 'https://openhunts.com');
    expect(doc.querySelector('a[href="https://openhunts.com"]')?.getAttribute('title')).toBe('OpenHunts Club');
    expect(openHunts.getAttribute('src')).toBe('https://cdn.openhunts.com/badges/club.webp');
    expect(openHunts.getAttribute('alt')).toBe('OpenHunts Club Member');
    expect(openHunts.getAttribute('width')).toBe('486');
    expect(openHunts.getAttribute('height')).toBe('105');
    expect(openHunts.getAttribute('style')).toContain('width: 195px');

    const tinyShelfLink = doc.querySelector('a[href="https://www.tinyshelf.co/?ref=openremote.boulouma.com"]');
    expect(tinyShelfLink).not.toBeNull();
    expect(tinyShelfLink?.getAttribute('title')).toBe('Featured on TinyShelf');
    const tinyShelf = tinyShelfLink?.querySelector('img');
    expect(tinyShelf?.getAttribute('src')).toBe('https://www.tinyshelf.co/badge/tinyshelf-badge-dark-f4d1216a.svg');
    expect(tinyShelf?.getAttribute('alt')).toBe('Featured on TinyShelf');
    expect(tinyShelf?.getAttribute('width')).toBe('216');
    expect(tinyShelf?.getAttribute('height')).toBe('64');

    const startupFame = badge(doc, 'https://startupfa.me/s/openremote?utm_source=openremote.boulouma.com');
    expect(startupFame.getAttribute('src')).toBe('https://startupfa.me/badges/featured-badge-small.webp');
    expect(startupFame.getAttribute('alt')).toBe('openremote - Featured on Startup Fame');
    expect(startupFame.getAttribute('width')).toBe('224');
    expect(startupFame.getAttribute('height')).toBe('36');
  });

  it('includes the SaaSCity verification meta tag', () => {
    const doc = new DOMParser().parseFromString(html, 'text/html');

    expect(doc.querySelector('meta[name="saascity-verify"]')?.getAttribute('content')).toBe(
      'a1d944b41581f54d8700f523088beb3e',
    );
  });
});
