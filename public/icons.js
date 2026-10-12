const paths = {
  check:'m5 12 4 4L19 6', monitor:'M3 4h18v13H3z M8 21h8 M12 17v4', grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  layers:'m12 3 10 6-10 6L2 9z M2 14l10 6 10-6 M2 18l10 6 10-6', history:'M3 11a9 9 0 1 1 2 7 M3 4v7h7 M12 7v5l3 2',
  shield:'m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z m-4 9 3 3 5-6', settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2',
  lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3', download:'M12 3v12 m-5-5 5 5 5-5 M4 16v5h16v-5', spark:'m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',
  scan:'M8 3H3v5 M16 3h5v5 M21 16v5h-5 M8 21H3v-5 M7 12h10', arrow:'M4 12h16 m-6-6 6 6-6 6', clock:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2',
  alert:'m12 3 10 18H2z M12 9v5 M12 17v.1', search:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 m5 12 6 6', bookmark:'M6 3h12v18l-6-4-6 4z',
  info:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 11v6 M12 7v.1', hand:'M8 12V5a2 2 0 0 1 4 0v7 M12 10V4a2 2 0 0 1 4 0v9 M16 10V7a2 2 0 0 1 4 0v9c0 5-3 6-6 6H9l-6-8a2 2 0 0 1 3-2l2 2',
  close:'m6 6 12 12 M6 18 18 6', app:'M3 4h18v16H3z M3 9h18 M6 6.5h.1 M9 6.5h.1', update:'M20 8a8 8 0 0 0-14-3L3 8 M3 3v5h5 M4 16a8 8 0 0 0 14 3l3-3 M21 21v-5h-5',
  service:'M4 5h16v5H4z M4 14h16v5H4z M7 7.5h.1 M7 16.5h.1 M13 7.5h4 M13 16.5h4', folder:'M3 6h7l2 3h9v12H3z', file:'M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8 M8 17h6', repeat:'M4 7h14l3 3 M18 4l3 3-3 3 M20 17H6l-3-3 M6 20l-3-3 3-3'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.info}"/></svg>`;
export { icon };
