import type { AppModule } from './createModuleRegistry';
import { REVERENT_CAPITALS_CLASS, REVERENT_CAPITALS_EVENT } from './reverentCapitalsText';

// Reverential capitalization: off by default. Chapter pages mark words capitalized only out of reverence
// (class "reverent-capital"); CSS shows them in lowercase unless <html> has the class "reverent-capitals".
// The registry saves the choice (localStorage plus a cookie shared with words.servewell.net, see sharedPrefs), and the page head
// applies a saved "on" before the page is drawn (makeHtmlBase), so there is no flash of lowercase.
// Plain-text views (search results) listen for REVERENT_CAPITALS_EVENT and redraw.
function set(on: boolean) {
  document.documentElement.classList.toggle(REVERENT_CAPITALS_CLASS, on);
  window.dispatchEvent(new CustomEvent(REVERENT_CAPITALS_EVENT, { detail: { on } }));
}

export function createReverentCapitalsModule(): AppModule {
  return {
    id: 'reverent-capitals',
    label: 'Reverential capitalization',
    infoHref: '/features#need-reverent-capitals',
    active: false,
    includeInMenu: true,
    activate() {
      this.active = true;
      set(true);
    },
    deactivate() {
      this.active = false;
      set(false);
    }
  };
}
