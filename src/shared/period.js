// MetaGroove period: how the chosen years become a question YouTube can
// answer. A filter alone only empties a page of recent videos; YouTube's own
// search understands "before:" and "after:", so asking inside the years
// brings the videos of that time instead. Pure functions, used by the
// YouTube content script and the popup.

'use strict';

globalThis.MG = globalThis.MG || {};

(() => {

  // Videos only, most watched first (YouTube's own search parameter).
  const TOP_VIDEOS = 'CAMSAhAB';
  const USER_DATES = /(^|\s)(before|after):\S/i;

  // The years as search words, '' when they exclude nothing.
  function operators(year, currentYear = new Date().getFullYear()) {
    if (!year || !year.enabled) return '';
    const words = [];
    if (year.max !== null && year.max !== undefined && year.max < currentYear) words.push(`before:${year.max + 1}-01-01`);
    if (year.min > MG.schema.YEAR_FLOOR) words.push(`after:${year.min}-01-01`);
    return words.join(' ');
  }

  function join(query, words) {
    return `${query} ${words}`.trim().replace(/\s+/g, ' ');
  }

  // Takes out the words MetaGroove added earlier, wherever they ended up.
  function strip(query, added) {
    const ours = new Set((added || '').split(' ').filter(Boolean));
    return query.split(/\s+/).filter(word => word && !ours.has(word)).join(' ');
  }

  // The query this search should have. `added` is what MetaGroove put into it
  // before ('' for none); a query that already ends with the words of these
  // years came from one of our own links. Dates the user typed themselves are
  // left alone.
  function searchQuery(query, added, year, currentYear) {
    const words = operators(year, currentYear);
    const ours = words && query.endsWith(` ${words}`) ? `${added} ${words}` : added;
    const plain = ours ? strip(query, ours) : query;
    if (!plain || USER_DATES.test(plain)) return { query: plain || query, added: '' };
    return { query: words ? join(plain, words) : plain, added: words };
  }

  // A YouTube page with the most watched videos about a topic from the years.
  function topUrl(topic, year, currentYear) {
    const params = new URLSearchParams({ search_query: join(topic, operators(year, currentYear)), sp: TOP_VIDEOS });
    return `https://www.youtube.com/results?${params}`;
  }

  MG.period = { operators, searchQuery, strip, topUrl };

})();
