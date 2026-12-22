/** Groups of axe-core rules that are run: the common legal standard, WCAG 2.1 level A and AA. */
export const RULE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

export interface PlainWords {
  title: string;
  why: string;
  fix: string;
}

/** Everyday wording for every rule in those groups. A unit test fails if one is missing. */
export const PLAIN_WORDS: Record<string, PlainWords> = {
  'image-alt': {
    title: 'Images have no description',
    why: 'Blind visitors use screen readers, which cannot tell them what these images show.',
    fix: 'Add alt="short description" to each image, or alt="" if it is only decoration.',
  },
  'color-contrast': {
    title: 'Text is hard to read',
    why: 'The text colour is too close to its background, which is hard for many people, mostly in sunlight.',
    fix: 'Make the text darker or the background lighter. Normal text needs a contrast of at least 4.5 to 1.',
  },
  label: {
    title: 'Form boxes have no label',
    why: 'Screen reader users cannot tell what to type.',
    fix: 'Add a <label for="..."> that matches the id of each box.',
  },
  'select-name': {
    title: 'Dropdowns have no label',
    why: 'Screen reader users cannot tell what the choice is for.',
    fix: 'Add a <label for="..."> that matches the id of each dropdown.',
  },
  'button-name': {
    title: 'Buttons have no name',
    why: 'Screen readers only say "button", with no hint of what it does.',
    fix: 'Put text in the button, or add aria-label="what it does" to icon buttons.',
  },
  'link-name': {
    title: 'Logo, picture or icon links have no name in the code',
    why: 'The link itself works fine. But screen readers, which read the page aloud, only say "link", so blind visitors do not know where it goes.',
    fix: 'Add aria-label="where it goes" to the link. For a logo, use aria-label="Home page".',
  },
  'html-has-lang': {
    title: 'Page language is not set',
    why: 'Screen readers may read the page with the wrong pronunciation.',
    fix: 'Add the language to the first tag, for example <html lang="en">.',
  },
  'document-title': {
    title: 'Page has no title',
    why: 'Visitors cannot recognise it in browser tabs, bookmarks or search results.',
    fix: 'Add a short, clear <title> to the page.',
  },
  'label-content-name-mismatch': {
    title: 'Hidden name does not match the text you see',
    why: 'Some people use a website by speaking. They say the words they see on a button, but this one has a different hidden name, so nothing happens.',
    fix: 'In the code, find its aria-label (the hidden name). Make it start with the same words shown on screen, or delete it.',
  },
  'aria-allowed-attr': {
    title: 'Accessibility settings used in the wrong place',
    why: 'Screen readers may ignore them or read something confusing.',
    fix: 'Remove aria- attributes that do not belong on that kind of element, or give it the right role.',
  },
  'meta-viewport': {
    title: 'Zooming is blocked',
    why: 'People with weak eyesight cannot enlarge the page on a phone.',
    fix: 'Remove user-scalable=no and maximum-scale from the viewport tag.',
  },
  'area-alt': {
    title: 'Clickable parts of a picture have no name',
    why: 'Blind visitors use a screen reader, which reads the page aloud. It cannot say where these parts lead.',
    fix: 'Add alt="where it goes" to each <area>.',
  },
  'aria-braille-equivalent': {
    title: 'Braille text has no normal version',
    why: 'Only braille users get this information. Other blind visitors miss it.',
    fix: 'Add a normal aria-label next to the braille one.',
  },
  'aria-command-name': {
    title: 'A button, link or menu item has no name',
    why: 'Screen readers cannot tell blind visitors what it does.',
    fix: 'Put text inside it, or add aria-label="what it does".',
  },
  'aria-conditional-attr': {
    title: 'An accessibility setting does not fit this item',
    why: 'Screen readers may describe the item wrongly.',
    fix: 'Remove the aria- setting that does not match the item, or use a normal HTML element.',
  },
  'aria-deprecated-role': {
    title: 'Uses an outdated accessibility label',
    why: 'Newer screen readers may ignore it.',
    fix: 'Replace the old role value with a current one, or use a normal HTML element.',
  },
  'aria-hidden-body': {
    title: 'The whole page is hidden from blind visitors',
    why: 'One setting tells screen readers to skip everything, so they hear nothing at all.',
    fix: 'Remove aria-hidden="true" from the <body> tag.',
  },
  'aria-hidden-focus': {
    title: 'A hidden item can still be reached with the keyboard',
    why: 'People using the Tab key land on something their screen reader will not describe, so they get lost.',
    fix: 'Remove aria-hidden="true", or add tabindex="-1" to the buttons and links inside.',
  },
  'aria-input-field-name': {
    title: 'A form box has no name',
    why: 'Screen readers cannot tell blind visitors what to enter.',
    fix: 'Add aria-label="what to enter" or connect a label to it.',
  },
  'aria-meter-name': {
    title: 'A level indicator has no name',
    why: 'Screen readers say a number, but not what it measures.',
    fix: 'Add aria-label="what it measures".',
  },
  'aria-progressbar-name': {
    title: 'A progress bar has no name',
    why: 'Screen readers say a percentage, but not what is loading.',
    fix: 'Add aria-label="what is loading".',
  },
  'aria-prohibited-attr': {
    title: 'A hidden name is on an item that cannot have one',
    why: 'Screen readers ignore it, so blind visitors miss the information.',
    fix: 'Move the aria-label to a button, link or picture, or write it as normal text.',
  },
  'aria-required-attr': {
    title: 'An accessibility setting is missing',
    why: 'Screen readers cannot say what state the item is in, for example open or closed.',
    fix: 'Add the missing aria- setting for that role, or use a normal HTML element.',
  },
  'aria-required-children': {
    title: 'A menu, list or tab group is missing its items',
    why: 'Screen readers announce a group but cannot find the items in it.',
    fix: 'Give each item inside the right role, or remove the role from the group.',
  },
  'aria-required-parent': {
    title: 'An item is outside the group it belongs to',
    why: 'Screen readers cannot say which menu, list or tab group it is part of.',
    fix: 'Put the item inside a parent with the matching role.',
  },
  'aria-roledescription': {
    title: 'A custom description is in the wrong place',
    why: 'Screen readers may ignore it or read something confusing.',
    fix: 'Remove aria-roledescription from that item.',
  },
  'aria-roles': {
    title: 'An item type is misspelled or does not exist',
    why: 'Screen readers do not know what the item is.',
    fix: 'Correct the role value, or remove it.',
  },
  'aria-tab-name': {
    title: 'A tab has no name',
    why: 'Screen readers cannot say what the tab shows.',
    fix: 'Put text in the tab, or add aria-label.',
  },
  'aria-toggle-field-name': {
    title: 'A switch or tick box has no name',
    why: 'Screen readers say "on" or "off", but not what it controls.',
    fix: 'Add a label, or aria-label="what it controls".',
  },
  'aria-tooltip-name': {
    title: 'A hint bubble is empty',
    why: 'Screen readers have nothing to read out.',
    fix: 'Put text in the hint, or remove it.',
  },
  'aria-valid-attr-value': {
    title: 'An accessibility setting has a wrong value',
    why: 'Screen readers may ignore it. Often it points to something that is not on the page.',
    fix: 'Correct the value. If it holds an id, make sure an item with that id exists.',
  },
  'aria-valid-attr': {
    title: 'An accessibility setting is misspelled',
    why: 'Screen readers ignore it, so it does nothing.',
    fix: 'Correct the spelling of the aria- setting.',
  },
  'audio-caption': {
    title: 'Sound has no written version',
    why: 'Deaf visitors cannot follow it.',
    fix: 'Add a written version of what is said.',
  },
  'autocomplete-valid': {
    title: 'Browsers cannot fill in this form box automatically',
    why: 'Visitors have to type their details by hand, which is hard for some people.',
    fix: 'Use a correct autocomplete value, such as "email", "name" or "tel".',
  },
  'avoid-inline-spacing': {
    title: 'Text spacing cannot be changed',
    why: 'Some people with dyslexia need wider spacing, and this page blocks it.',
    fix: 'Remove !important from letter, word and line spacing in style="...".',
  },
  'blink': {
    title: 'Text is blinking',
    why: 'It is distracting, hard to read and can make some people unwell.',
    fix: 'Remove the <blink> tag.',
  },
  'bypass': {
    title: 'No quick way to skip the menu',
    why: 'Keyboard users must press Tab through the whole menu on every page.',
    fix: 'Wrap the main content in <main>, or add a "Skip to content" link at the top.',
  },
  'css-orientation-lock': {
    title: 'Page is locked to one screen direction',
    why: 'People whose phone or tablet is fixed in place cannot turn it.',
    fix: 'Remove the CSS that rotates the page.',
  },
  'definition-list': {
    title: 'A list of names and details is built wrongly',
    why: 'It may look fine to you, but screen readers cannot tell which detail belongs to which name.',
    fix: 'Inside <dl>, use only <dt> for each name followed by <dd> for its detail.',
  },
  'dlitem': {
    title: 'Name and detail pairs are missing their list wrapper',
    why: 'For example "Fabric: Lace". It looks fine to you, but screen readers cannot tell blind visitors that these belong together.',
    fix: 'Put <dl> before the first pair and </dl> after the last one.',
  },
  'duplicate-id-aria': {
    title: 'Two items share the same id',
    why: 'A label may be connected to the wrong item, so blind visitors hear the wrong name.',
    fix: 'Give each item its own id.',
  },
  'form-field-multiple-labels': {
    title: 'A form box has more than one label',
    why: 'Screen readers may read only one of them, or both in a confusing order.',
    fix: 'Keep one label for each box.',
  },
  'frame-focusable-content': {
    title: 'Embedded content cannot be reached with the keyboard',
    why: 'People who do not use a mouse cannot click anything inside it.',
    fix: 'Remove tabindex="-1" from the <iframe>.',
  },
  'frame-title-unique': {
    title: 'Embedded items have the same name',
    why: 'Blind visitors cannot tell them apart.',
    fix: 'Give each <iframe> a different title.',
  },
  'frame-title': {
    title: 'Embedded content has no name',
    why: 'For example a map or video. Screen readers cannot say what it is.',
    fix: 'Add title="what it shows" to the <iframe>.',
  },
  'html-lang-valid': {
    title: 'Page language is written wrongly',
    why: 'Screen readers may read the page with the wrong pronunciation.',
    fix: 'Use a correct language code, for example <html lang="en">.',
  },
  'html-xml-lang-mismatch': {
    title: 'Page says it is in two different languages',
    why: 'Screen readers do not know which pronunciation to use.',
    fix: 'Make lang and xml:lang the same, or remove xml:lang.',
  },
  'input-button-name': {
    title: 'Form buttons have no text',
    why: 'Visitors using a screen reader cannot tell what the button does.',
    fix: 'Add value="what it does" to the button.',
  },
  'input-image-alt': {
    title: 'A picture button has no name',
    why: 'Screen readers cannot tell blind visitors what it does.',
    fix: 'Add alt="what it does" to the button.',
  },
  'link-in-text-block': {
    title: 'Links look like normal text',
    why: 'Only the colour is different, so colour-blind visitors may not notice them.',
    fix: 'Underline links that are inside sentences.',
  },
  'list': {
    title: 'A list contains things that are not list items',
    why: 'It may look fine to you, but screen readers count and read the list wrongly.',
    fix: 'Put only <li> items directly inside <ul> or <ol>.',
  },
  'listitem': {
    title: 'List items are missing their list wrapper',
    why: 'It may look fine to you, but screen readers cannot say that these items are one list.',
    fix: 'Put <ul> before the first <li> and </ul> after the last one.',
  },
  'marquee': {
    title: 'Text keeps moving',
    why: 'Moving text is hard to read, and hard to click.',
    fix: 'Remove the <marquee> tag.',
  },
  'meta-refresh': {
    title: 'Page reloads or changes by itself',
    why: 'Visitors can lose their place before they finish reading.',
    fix: 'Remove <meta http-equiv="refresh"> and let visitors choose when to move on.',
  },
  'nested-interactive': {
    title: 'A button or link is inside another one',
    why: 'Screen readers may skip the inner one, and a click may do the wrong thing.',
    fix: 'Place them side by side instead of one inside the other.',
  },
  'no-autoplay-audio': {
    title: 'Sound plays by itself',
    why: 'It talks over the screen readers that blind visitors depend on.',
    fix: 'Remove autoplay, start it muted, or add a clear stop button.',
  },
  'object-alt': {
    title: 'Embedded content has no description',
    why: 'Screen readers cannot say what it is.',
    fix: 'Add aria-label="what it shows" to the <object>.',
  },
  'p-as-heading': {
    title: 'Bold text is used as a heading',
    why: 'It looks like a heading, but screen readers read it as normal text, so blind visitors cannot jump to it.',
    fix: 'Use a real heading tag, such as <h2>.',
  },
  'role-img-alt': {
    title: 'A picture has no description',
    why: 'Screen readers cannot tell blind visitors what it shows.',
    fix: 'Add aria-label="what it shows".',
  },
  'scrollable-region-focusable': {
    title: 'A scrolling area does not work with the keyboard',
    why: 'People who do not use a mouse cannot see the rest of its content.',
    fix: 'Add tabindex="0" to the scrolling area.',
  },
  'server-side-image-map': {
    title: 'A clickable picture works only with a mouse',
    why: 'Keyboard and screen reader users cannot use it.',
    fix: 'Use normal links instead of ismap.',
  },
  'summary-name': {
    title: 'An open/close row has no text',
    why: 'Screen readers cannot say what it opens.',
    fix: 'Put text inside the <summary> tag.',
  },
  'svg-img-alt': {
    title: 'Icons or drawings have no description',
    why: 'Screen readers cannot tell blind visitors what they show.',
    fix: 'Add aria-label="what it shows", or aria-hidden="true" if it is only decoration.',
  },
  'table-fake-caption': {
    title: 'A table title is written inside a table cell',
    why: 'Screen readers read it as data, not as the title.',
    fix: 'Move the title into a <caption> tag.',
  },
  'td-has-header': {
    title: 'Table columns or rows have no heading',
    why: 'Blind visitors hear the values, but not what they mean.',
    fix: 'Use <th> for the heading cells.',
  },
  'td-headers-attr': {
    title: 'Table cells point to the wrong heading',
    why: 'Screen readers read out the wrong heading for a value.',
    fix: 'Correct the headers="..." value so it matches the id of a heading in the same table.',
  },
  'th-has-data-cells': {
    title: 'A table heading has no data under it',
    why: 'Screen readers announce a heading that belongs to nothing.',
    fix: 'Add the missing cells, or change the <th> to <td>.',
  },
  'valid-lang': {
    title: 'A language code is written wrongly',
    why: 'Screen readers may read that part with the wrong pronunciation.',
    fix: 'Use a correct code, such as lang="en" or lang="fr".',
  },
  'video-caption': {
    title: 'Video has no captions',
    why: 'Deaf visitors, and people watching without sound, cannot follow it.',
    fix: 'Add a captions file with <track kind="captions">.',
  },
};
