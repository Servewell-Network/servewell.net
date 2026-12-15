import type { AppModule } from './createModuleRegistry';

// Reverential capitalization: off by default. Chapter pages mark words capitalized only out of reverence
// (class "reverent-capital"); CSS shows them in lowercase unless <html> has the class "reverent-capitals".
// The registry saves the choice in localStorage (servewell-module-reverent-capitals), and the page head
// applies a saved "on" before the page is drawn (makeHtmlBase), so there is no flash of lowercase.
export const REVERENT_CAPITALS_CLASS = 'reverent-capitals';

export function createReverentCapitalsModule(): AppModule {
  return {
    id: 'reverent-capitals',
    label: 'Reverential capitalization',
    active: false,
    includeInMenu: true,
    activate() {
      this.active = true;
      document.documentElement.classList.add(REVERENT_CAPITALS_CLASS);
    },
    deactivate() {
      this.active = false;
      document.documentElement.classList.remove(REVERENT_CAPITALS_CLASS);
    }
  };
}
