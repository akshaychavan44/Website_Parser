import { describe, expect, it } from 'vitest';
import { focusOn } from '../../src/picture';
import { addressesIn } from '../../src/scanner/backgrounds';
import { endedPhp } from '../../src/scanner/security';
import { isCode } from '../../src/scanner/visible-code';

describe('code that visitors can read', () => {
  it.each([
    "import Script from 'next/script';", 'import Script from ‘next/script’;', 'import { useState, useEffect } from "react"', 'const price = 5;',
    'window.dataLayer = window.dataLayer || [];', "gtag('config', 'G-1');", '<?php echo $name; ?>', '<%= name %>', '{% if user %}',
    '<b>Sale</b> today', 'Hello<br>', '</div>', '<a href="/shop">', '.button { color: red; }', '[vc_row full_width="yes"]', '[/vc_column]',
    '[contact-form-7 id="12" title="Contact"]', 'Warning: Undefined variable $a in /home/shop/index.php on line 3',
  ])('flags %s', (text) => expect(isCode(text)).toBe(true));
  it.each([
    'We import tea from "Assam" and Ceylon', 'Import and export since 1998', 'Let us know = we call you', '5 < 10 and 20 > 15', 'I <3 lace', '[Read more]',
    '[e-mail us]', 'Offer {limited}', 'Opening hours: 9:00; closed on Sunday', 'Warning: slippery floor in the hall', 'Notice: closed in May', 'Save 20% <today>',
    'Our variables: price, size', "Ask for 'const' at the desk",
  ])('leaves %s alone', (text) => expect(isCode(text)).toBe(false));
  it('is quick on very long texts', () => {
    const started = performance.now();
    for (const text of ['word '.repeat(40_000), '<a '.repeat(20_000), '{ a: b '.repeat(20_000), '<'.repeat(50_000)]) isCode(text);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});

describe('old server software', () => {
  const today = new Date('2026-12-24T12:00:00Z');
  it('knows when official safety updates ended', () => {
    expect(endedPhp('PHP/7.4.33', today)).toMatchObject({ version: '7.4.33' });
    expect(endedPhp('Apache/2.4 (Unix) PHP/5.6.40 OpenSSL/1.1', today)?.ended.getUTCFullYear()).toBe(2018);
    expect(endedPhp('PHP/8.1.2, PleskLin', today)?.version).toBe('8.1.2');
  });
  it.each(['PHP/8.2.1', 'PHP/8.4.1', 'PHP/9.0.0', 'PHP', 'nginx/1.18.0', 'Express', ''])('says nothing about %s', (header) =>
    expect(endedPhp(header, today)).toBeNull());
  it('trusts makers that repair old versions themselves', () => {
    expect(endedPhp('PHP/7.4.3-4ubuntu2.29', today)).toBeNull();
    expect(endedPhp('PHP/7.4.33+deb11u5', today)).toBeNull();
  });
  it('counts the last day as safe', () => {
    expect(endedPhp('PHP/8.2.1', new Date('2026-12-31T12:00:00Z'))).toBeNull();
    expect(endedPhp('PHP/8.2.1', new Date('2027-01-01T12:00:00Z'))).not.toBeNull();
  });
});

it('reads picture addresses from a background', () => {
  expect(addressesIn('linear-gradient(red, blue), url("https://a.example/x (1).png"), url("data:image/png;base64,AA")')).toEqual(['https://a.example/x (1).png']);
  expect(addressesIn('none')).toEqual([]);
});

describe('the part of a picture shown in a card', () => {
  const whole = { x: 0, y: 0, width: 1200, height: 800 };
  const inside = ({ x, y, width, height }: typeof whole) => x >= 0 && y >= 0 && x + width <= 1.0001 && y + height <= 1.0001;
  it('puts the problem in the middle with some page around it', () => {
    const part = focusOn({ x: 580, y: 390, width: 40, height: 20 }, whole);
    expect(part.x + part.width / 2).toBeCloseTo(0.5);
    expect(part.y + part.height / 2).toBeCloseTo(0.5);
    expect(part.width * whole.width).toBeCloseTo(440);
  });
  it('stays inside the picture at the edges, and for very large or partly hidden items', () => {
    for (const spot of [{ x: 0, y: 790, width: 200, height: 20 }, { x: -20, y: -50, width: 1300, height: 3000 }, { x: 1190, y: 0, width: 5, height: 5 }]) {
      expect(inside(focusOn(spot, whole)), JSON.stringify(spot)).toBe(true);
    }
  });
  it('allows for a view that does not start at the corner of the window', () => {
    const phone = { x: 300, y: 50, width: 300, height: 700 };
    const part = focusOn({ x: 400, y: 640, width: 60, height: 20 }, phone);
    expect(part.width).toBe(1);
    expect(inside(part)).toBe(true);
    expect(part.y * phone.height + phone.y).toBeLessThan(640);
    expect((part.y + part.height) * phone.height + phone.y).toBeGreaterThan(660);
  });
});
