/* Keys the page may use in the open (each restricted by Google to this site's address). The deploy (pages.yml) puts
 * the repository secret in place of the placeholder; left as a placeholder (local runs, tests, no secret), the
 * features that need it stay off and their outside links remain.
 * GMAPS_EMBED_KEY: Google Maps Embed API, for Street View photos in an area's card and in Street (street.js).
 * MAPILLARY_TOKEN: Mapillary client token (public by design, free), for street photos in Street when Google can't show
 * them (street.js). Secret MAPILLARY_TOKEN.
 */
window.GMAPS_EMBED_KEY = '__GMAPS_EMBED_KEY__';
window.MAPILLARY_TOKEN = '__MAPILLARY_TOKEN__';
