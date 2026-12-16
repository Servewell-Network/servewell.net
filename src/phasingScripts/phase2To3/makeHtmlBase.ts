
import fs from 'node:fs';


export function makeHtmlBase(title: string, description = '') {
    const indexHtml = fs.readFileSync('public/index.html', { encoding: 'utf8' });
    if (!indexHtml) {
        console.error(`No html`);
        process.exit(1);
    }

    const initialHtml = indexHtml.split('<title>')[0];
    return {
        topOfHead: [
            initialHtml,
            `<title>${title}</title>`,
            `<meta name="description" content="${description}">`,
            `<script>`,
            `(function () {`,
            `  // A cookie shared by servewell.net and words.servewell.net holds the latest choice;`,
            `  // localStorage is the fallback. Keep in step with SHARED_PREF_COOKIES in sharedPrefs.ts.`,
            `  function pref(storageKey, cookieName) {`,
            `    const match = document.cookie.match(new RegExp('(?:^|;\\\\s*)' + cookieName + '=([^;]*)'));`,
            `    if (match) return decodeURIComponent(match[1]);`,
            `    try { return localStorage.getItem(storageKey); } catch (_error) { return null; }`,
            `  }`,
            `  try {`,
            `    const savedTheme = pref('servewell-theme', 'sw-theme');`,
            `    if (savedTheme === 'dark' || savedTheme === 'light') {`,
            `      document.documentElement.dataset.theme = savedTheme;`,
            `    }`,
            `    // Reverential capitalization (off by default): apply a saved choice before the page is drawn.`,
            `    if (pref('servewell-module-reverent-capitals', 'sw-reverent-capitals') === '1') {`,
            `      document.documentElement.classList.add('reverent-capitals');`,
            `    }`,
            `    // New Testament text: the Eclectic text unless another choice was saved (createNtTextSetting).`,
            `    const ntText = pref('servewell-nt-text', 'sw-nt-text');`,
            `    if (ntText === 'common' || ntText === 'both') document.documentElement.classList.add('nt-' + ntText);`,
            `  } catch (_error) {`,
            `    // Ignore storage access failures (private mode, disabled storage).`,
            `  }`,
            `})();`,
            `</script>`,
            `<style>`,
            `body {`,
            `   font-family: sans-serif;`,
            `	font-size: large;`,
            `}`,
            `details :not(summary) {`,
            `   padding-left: 0.5rem;`,
            `}`
        ],
        headToBody: [
            `</style>`,
            `</head>`,
            `<body>`,
            `<h1>${title}</h1>`,
        ],
        bottom: [
            `</body>`,
            `</html>`
        ]
    }
}