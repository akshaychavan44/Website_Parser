import { describe, expect, it } from 'vitest';
import { CrawlQueue } from '../../src/crawl';
import { toSafeSameSiteUrl } from '../../src/urls';

const origin = 'https://shop.example';

describe('toSafeSameSiteUrl', () => {
  it.each([
    'https://other.example/', 'http://shop.example/', 'https://sub.shop.example/', 'https://shop.example:8443/',
    'mailto:a@shop.example', 'javascript:alert(1)', 'https://user:pw@shop.example/', 'not a url',
  ])('rejects %s', (href) => expect(toSafeSameSiteUrl(href, origin)).toBeNull());

  it.each([
    '/logout', '/log-out', '/account/sign_out', '/users/5/delete', '/?action=delete&id=4', '/cart?add-to-cart=12',
    '/unsubscribe', '/checkout', '/%6Cogout', '/item/remove/3',
  ])('never visits %s', (path) => expect(toSafeSameSiteUrl(origin + path, origin)).toBeNull());

  it.each(['/about', '/blog/deleted-scenes', '/products/voters-guide', '/presets'])('allows %s', (path) =>
    expect(toSafeSameSiteUrl(origin + path, origin)).toBe(origin + path));

  it('drops the section and tracking parts', () => {
    expect(toSafeSameSiteUrl(`${origin}/a?utm_source=x&id=2#top`, origin)).toBe(`${origin}/a?id=2`);
  });
});

describe('CrawlQueue', () => {
  const drain = (queue: CrawlQueue) => {
    const urls: string[] = [];
    for (let url = queue.next(); url; url = queue.next()) urls.push(url);
    return urls;
  };

  it('visits each page once and not the starting page', () => {
    const queue = new CrawlQueue(`${origin}/`);
    queue.add([`${origin}/`, `${origin}/a`, `${origin}/a/`, `${origin}/a#x`, `${origin}/b`]);
    expect(drain(queue)).toEqual([`${origin}/a`, `${origin}/b`]);
  });

  it('stops at the limit, counting the starting page', () => {
    const queue = new CrawlQueue(`${origin}/`);
    queue.add(Array.from({ length: 100 }, (_, index) => `${origin}/p${index}`));
    expect(queue.total).toBe(25);
    expect(drain(queue)).toHaveLength(24);
    expect(queue.current).toBe(25);
  });

  it('skips files, broken pages and endless filter links', () => {
    const queue = new CrawlQueue(`${origin}/`);
    queue.add([`${origin}/menu.pdf`, `${origin}/gone`, ...[1, 2, 3, 4].map((page) => `${origin}/list?page=${page}`)]);
    expect(queue.next((url) => url.endsWith('/gone'))).toBe(`${origin}/list?page=1`);
    expect(drain(queue)).toEqual([`${origin}/list?page=2`]);
  });
});
