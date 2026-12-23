import { describe, expect, it } from 'vitest';
import { isChosen, isCloseButton, isMenuButton, isSafeToFill, isSafeToPress, isSendButton, mayDoNothing } from '../../src/scanner/use-words';

describe('buttons that are never pressed', () => {
  it.each(['Buy now', 'Add to cart', 'Delete account', 'Log out', 'Logout', 'Sign up', 'Send message', 'Submit', 'Accept all', 'Subscribe', 'खरीदें', 'Удалить', '', '→'])(
    'skips "%s"', (name) => expect(isSafeToPress(name, '')).toBe(false));
  it('reads the code name too', () => {
    expect(isSafeToPress('Yes', 'deleteAccount')).toBe(false);
    expect(isSafeToPress('OK then', 'btn cart-button')).toBe(false);
  });
  it.each(['View gallery', 'Show more', 'Menu', 'Details', 'Ver más'])('allows "%s"', (name) => expect(isSafeToPress(name, '')).toBe(true));
  it('is not fooled by styling classes', () => {
    expect(isSafeToPress('View gallery', 'btn btn-block md:order-1 inline-block clearfix')).toBe(true);
  });
});

it('never fills in forms about money, accounts or changes', () => {
  expect(['Pay now', 'Log in', 'Place order', 'Save profile', 'Delete account', 'cardNumber', 'Search', 'Apply coupon'].some(isSafeToFill)).toBe(false);
  expect(['Send message name email', 'Subscribe', 'Contact us phone'].every(isSafeToFill)).toBe(true);
});

it('knows send buttons', () => {
  expect(['Send', 'Submit', 'Get in touch', 'Book a call'].every(isSendButton)).toBe(true);
  expect(['Show password', 'More options'].some(isSendButton)).toBe(false);
});

it('knows buttons for which doing nothing can be right', () => {
  expect(mayDoNothing('Next', '', '')).toBe(true);
  expect(mayDoNothing('Go', 'searchButton', '')).toBe(true);
  expect(mayDoNothing('Photos', '', 'swiper-button')).toBe(true);
  expect(mayDoNothing('View gallery', '', 'top-0 flex')).toBe(false);
});

it('knows the choice that is already chosen', () => {
  expect(['tab active', 'tab--selected', 'is-active'].every(isChosen)).toBe(true);
  expect(['active:scale-95', 'text-current', 'activeless'].some(isChosen)).toBe(false);
});

it('knows menu and close buttons', () => {
  expect(['Menu', 'navbar-toggler', 'openMenu', 'hamburger'].every(isMenuButton)).toBe(true);
  expect(['Gallery', 'documentation'].some(isMenuButton)).toBe(false);
  expect(['Close', '×', 'X', 'closeMenu'].every(isCloseButton)).toBe(true);
  expect(['Enclosed', 'Next'].some(isCloseButton)).toBe(false);
});
