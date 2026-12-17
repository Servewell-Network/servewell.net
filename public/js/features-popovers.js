/**
 * Features page popover system
 * Handles all interactive popovers for Task, Votes, Funds, Why, and Status columns
 * Only loads on Features, What's Next, and Home pages
 */

(function() {
  // Only load on specific pages
  const pathname = window.location.pathname.replace(/\.html$/, '');
  const allowedPages = ['/', '/features', '/whats-next'];
  if (!allowedPages.some(p => pathname === p || pathname.startsWith(p + '/'))) {
    return;
  }
  const taskHeaderLabel = pathname === '/whats-next' ? 'Next Task/Feature' : 'Feature';

  // --- Popover Management ---
  const popoverOverlay = document.getElementById('popoverOverlay');
  const popoverPanel = document.getElementById('popoverPanel');
  const popoverTitle = document.getElementById('popoverTitle');
  const popoverContent = document.getElementById('popoverContent');
  const popoverClose = document.getElementById('popoverClose');

  function closePopover() {
    if (popoverPanel) {
      popoverPanel.style.display = 'none';
      popoverOverlay?.classList.remove('active');
    }
  }

  function showPopover(title, content, x, y) {
    popoverTitle.innerHTML = title;
    popoverContent.innerHTML = content;
    popoverPanel.style.display = 'block';
    popoverOverlay?.classList.add('active');
    
    // Position popover near click point but keep within viewport
    let left = x - 190; // Center-ish positioning
    let top = y + 20;
    
    if (left + 380 > window.innerWidth) {
      left = window.innerWidth - 400;
    }
    if (left < 10) left = 10;
    
    if (top + (window.innerHeight * 0.7) > window.innerHeight) {
      top = Math.max(100, window.innerHeight - (window.innerHeight * 0.7) - 20);
    }
    
    popoverPanel.style.left = left + 'px';
    popoverPanel.style.top = top + 'px';
  }

  let authState = { authenticated: false, email: '' };

  function getVotesIntroHtml() {
    if (authState.authenticated) {
      const emailLine = authState.email
        ? `<p style="font-size:0.9em;margin-top:0.35rem;">Signed in as ${authState.email}.</p>`
        : '';
      return `<p style="font-size:1.05rem;font-weight:600;margin-top:0;">Your votes count as verified.</p>${emailLine}`;
    }

    return '<p style="font-size:1.05rem;font-weight:600;margin-top:0;">Sign in so your votes count as verified.</p><p><button id="headerVotesSignInBtn" type="button" style="border:1px solid var(--border,#d9d9de);border-radius:0.35rem;padding:0.4rem 0.65rem;background:var(--bar,#f4f4f5);color:var(--fg);cursor:pointer;">Sign in</button></p>';
  }

  function getHeaderVotesContent() {
    return `${getVotesIntroHtml()}<p>Community votes on feature importance. The first number is verified user votes. The second number (gray) is unverified votes, which may include spam.</p><p style="font-size:0.9em;margin-bottom:0;">Total = Upvotes - Downvotes.</p>`;
  }

  function getVoteActionsContent() {
    return `${getVotesIntroHtml()}<p>Use upvote or downvote for this row. Clicking an active vote removes it.</p><div class="vote-buttons"><button class="vote-btn" id="voteUpBtn" type="button">👍 Upvote</button><button class="vote-btn" id="voteDownBtn" type="button">👎 Downvote</button></div><div id="voteFeedbackPopover" style="position: fixed; left: -9999px; top: -9999px; z-index: 2000; border: 1px solid var(--border,#d9d9de); background: var(--panel,#fff); color: var(--fg,#111); border-radius: 0.45rem; padding: 0.35rem 0.55rem; box-shadow: 0 8px 24px rgba(0,0,0,0.18); font-size: 0.85rem; pointer-events: none; display: none; max-width: min(280px, calc(100vw - 24px));"></div><p class="vote-action-hint" id="voteActionHint" style="font-size: 0.85em; margin-top: 0.5rem;"></p>`;
  }

  async function refreshVoteAuthState() {
    try {
      const response = await fetch('/api/auth/me', {
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) {
        throw new Error('Could not refresh vote auth state');
      }
      const data = await response.json();
      authState = {
        authenticated: Boolean(data.authenticated),
        email: typeof data.email === 'string' ? data.email.trim().toLowerCase() : ''
      };
    } catch (error) {
      console.warn('Could not refresh vote auth state', error);
      authState = { authenticated: false, email: '' };
    }
  }

  // --- Popover Content Definitions ---
  const popovers = {
    headerTask: {
      title: taskHeaderLabel,
      content: 'Click on any task or feature name to see additional details, including why it exists and its current state.'
    },
    headerVotes: {
      title: 'Votes',
      content: ''
    },
    voteActions: {
      title: 'Vote on this item',
      content: ''
    },
    headerFunds: {
      title: 'Funds',
      content: '<p>Funds show donations tracked for that specific feature row. If there is just one value, it is how much has been donated for that feature.</p><p>Parent features and subfeatures are tracked separately. A parent row only reflects donations for the general parent feature, and does not include donations given to subfeatures.</p><p style="margin-top: 0.5rem;">💡 Donation opportunities coming soon!</p>'
    },
    headerWhy: {
      title: 'Why',
      content: 'Parent task or reason this feature matters. Click linked items to jump to that task in What\'s Next or Features page. Top level features have Bible passage links as their "Why."'
    }
  };

  const taskPopovers = {
    'need-comparative-bible': {
      title: 'Comparative Bible',
      content: '<p><strong>Value</strong><br>A unified study environment where you can explore Scripture across Literal, Traditional, and Interlinear translation views — without switching apps or tabs. Navigation, bookmarks, and word popovers are shared across all views.</p><p><strong>Status</strong><br>Stable</p><p><strong>Steps</strong><br>Use the Bible button in the top bar to open any chapter. Switch between Literal and Traditional using the mode selector at the top. Each chapter URL is shareable — click the address bar and copy it to share any passage.</p>'
    },
    'need-literal': {
      title: 'Literal translation',
      content: '<p><strong>Value</strong><br>Word-for-word rendering that stays as close as possible to the Greek or Hebrew source. Useful for studying translation choices and seeing what the original text says — without needing the original languages.</p><p><strong>Credit</strong><br>Builds on data from <a href="https://github.com/STEPBible/STEPBible-Data" target="_blank" rel="noopener noreferrer" style="color:var(--fg);text-decoration:underline;">STEPBible.org</a> (CC BY). Huge thanks to so many who gave so much to make that available.</p><p><strong>Status</strong><br>Stable</p><p><strong>Steps</strong><br>Open any chapter and select Literal view. Each ALL-CAPS English word corresponds to one original-language word. Tap any word to see its lemma, morphology, transliteration, and definition.</p>'
    },
    'need-traditional': {
      title: 'Traditional translation',
      content: '<p><strong>Value</strong><br>Readable, natural-English rendering suitable for devotional reading, study, and sharing. Based on established translation traditions.</p><p><strong>Credit</strong><br>Built on the <a href="https://berean.bible/licensing.htm" target="_blank" rel="noopener noreferrer" style="color:var(--fg);text-decoration:underline;">Berean Standard Bible</a> (BSB) — freely available public domain text. Huge thanks to so many who gave so much to make that available.</p><p><strong>Status</strong><br>Stable</p><p><strong>Steps</strong><br>Open any chapter and select Traditional view. The BSB text appears verse by verse. Tap any word to see translator notes, the underlying original, and alternate renderings.</p>'
    },
    'need-word-popover-literal': {
      title: 'Word popover (Literal)',
      content: '<p><strong>Value</strong><br>Tap any word in Literal view to see the original Greek or Hebrew source — lemma, morphology, transliteration, and definition — without leaving your reading flow. Closest thing to having a language tutor beside you.</p><p><strong>Status</strong><br>Experimental — coverage and data quality continue to improve.</p><p><strong>Steps</strong><br>In Literal view, tap or click any highlighted word. The popover shows: the original script, phonetic pronunciation, grammatical function (e.g. &ldquo;verb, aorist, third person plural&rdquo;), and core meaning. Dismiss with ✕ or tap elsewhere.</p>'
    },
    'need-word-popover-traditional': {
      title: 'Word popover (Traditional)',
      content: '<p><strong>Value</strong><br>Tap any word in Traditional view to see the original-language word behind the English, how other traditions translate it, and why translators made specific choices. Understand the <em>why</em> behind the text, not just the <em>what</em>.</p><p><strong>Status</strong><br>Experimental — alternate renderings and translator notes are incrementally expanded.</p><p><strong>Steps</strong><br>In Traditional view, tap or click any word. The popover shows: the underlying Greek or Hebrew, alternate renderings, translator notes, and related cross-references. Dismiss with ✕ or tap elsewhere.</p>'
    },
    'need-interlinear': {
      title: 'Transliteration interlinear',
      content: '<p><strong>Value</strong><br>Optionally displays the original Greek or Hebrew word directly beneath each English word. Colors help to correlate traditional words with literal words and to notice when there\'s a one-to-many match or no match. Phonetic transliteration lets you approximate original pronunciation — no prior language knowledge required.</p><p><strong>Credit</strong><br>Builds on data from <a href="https://github.com/STEPBible/STEPBible-Data" target="_blank" rel="noopener noreferrer" style="color:var(--fg);text-decoration:underline;">STEPBible.org</a> (CC BY).</p><p><strong>Status</strong><br>Experimental — layout and coverage are actively improving.</p><p><strong>Steps</strong><br>Tap the three-stroke hamburger menu in the top-left corner and select the checkbox labeled "Transliteration interlinear". It is on unless you turn it off, and your choice is remembered in this browser.</p>'
    },
    'need-alternate-words': {
      title: 'Alternate words interlinear',
      content: '<p><strong>Value</strong><br>Shows how another translation puts a word, directly beneath that word in the Traditional text. It is an alternate translation for that word in that specific verse, not just a synonym. Sometimes it is not a synonym at all, such as when translators understood the original word differently, so it may not fit in other verses.</p><p>The colors are the same as in Transliteration interlinear: the same color in Traditional and Literal means the same original word. With both options selected, the alternate comes first, as in "oven | tan.nur".</p><p><strong>Credit</strong><br>The alternates come from three public-domain translations: the World English Bible (WEB), the American Standard Version (ASV), and the King James Version (KJV). The most modern one is shown first. Tap a word to see which translation it came from, and any others.</p><p><strong>Status</strong><br>Experimental. Many words have no alternate: the translations agree, or we were not sure enough of the match. The words were matched automatically and then checked against dictionaries and the usage of each translation, so a few may still be wrong. The Literal text has no alternates yet and shows the transliteration instead.</p><p><strong>Steps</strong><br>Tap the three-stroke hamburger menu in the top-left corner and select the checkbox labeled "Alternate words interlinear". It is on unless you turn it off, and your choice is remembered in this browser.</p>'
    },
    'need-reverent-capitals': {
      title: 'Reverential capitalization',
      content: '<p><strong>Value</strong><br>The Bible\'s original languages do not start any words with capital letters. English does so for names (including God, the Lord, and the Holy Spirit when used as names). Some people also prefer reverential capitalization for divine pronouns, such as "He" and "His", and similar references such as "Father" in "my Father\'s house", so this option applies that rule.</p><p><strong>Status</strong><br>Experimental. See <a href="/reverential-capitalization" style="color:var(--fg);text-decoration:underline;">how each kind of word is capitalized</a>, with examples.</p><p><strong>Steps</strong><br>Tap the three-stroke hamburger menu in the top-left corner and select the checkbox labeled "Reverential capitalization". Your choice is remembered in this browser.</p>'
    },
    'need-nt-text': {
      title: 'New Testament text: Eclectic, Majority, or both',
      content: '<p><strong>Value</strong><br>The Greek manuscripts of the New Testament differ in some places. Most modern translations follow an Eclectic text, which gives more weight to the earliest manuscripts. Some others, such as the King James Version, are closer to the Majority text, the form found in most manuscripts. This option lets you read the Traditional translation either way, or see where the two differ. See <a href="/about#manuscript-types" style="color:var(--fg);text-decoration:underline;">manuscript types</a>.</p><p><strong>Reading both</strong><br>When you choose "Both", the differences are gray:</p><ul><li><span style="color:var(--muted);">⟦Gray words in double brackets⟧</span> are only in the Majority text.</li><li><span style="color:var(--muted);">Gray words without brackets</span> are only in the Eclectic text. Tap one to see the Majority wording, if any, next to "Majority Text".</li></ul><p>Some other words also have a "Majority Text" note. Their Greek is in both texts, but the two translations word it differently.</p><p><strong>Credit</strong><br>The Majority wording comes from the Majority Standard Bible (MSB), public domain text from <a href="https://berean.bible/licensing.htm" target="_blank" rel="noopener noreferrer" style="color:var(--fg);text-decoration:underline;">berean.bible</a>.</p><p><strong>Status</strong><br>Experimental. It changes the Traditional translation in New Testament chapters. The Literal translation, search results, and word study pages do not follow it yet.</p><p><strong>Steps</strong><br>Tap the three-stroke hamburger menu in the top-left corner and choose under "New Testament text". Your choice is remembered in this browser.</p>'
    },
    'need-bible-navigation': {
      title: 'Bible navigation',
      content: '<p><strong>Value</strong><br>Move freely between books, chapters, and verses. Every passage has its own URL — copy and share it anytime. Navigation state is shared across Literal, Traditional, and Interlinear views so you stay in sync when switching.</p><p><strong>Status</strong><br>Stable</p><p><strong>Steps</strong><br>Use the arrow buttons at the top of any chapter to move forward or back. Click a book or chapter name to jump directly. Copy the URL from your browser to share or bookmark any passage.</p>'
    },
    'need-bookmarks': {
      title: 'Bookmarks for reading progress',
      content: '<p><strong>Value</strong><br>Save your reading position and favorite passages across the Bible. Bookmarks survive page refreshes and browser restarts.</p><p><strong>Status</strong><br>Stable — sync across devices is on the <a href="/whats-next" style="color:var(--fg);text-decoration:underline;">roadmap</a>.</p><p><strong>Steps</strong><br>While reading any chapter, tap the bookmark icon to save it. Access saved bookmarks from the bookmarks menu in the top bar. Tap a bookmark to return to that passage.</p>'
    },
    'need-wcag-aa': {
      title: 'Accessibility compliance',
      content: '<p><strong>Value</strong><br>Ensures ServeWell.Net meets the WCAG 2.1 AA standard — a well-recognized benchmark that covers color contrast, keyboard access, screen-reader compatibility, and more. Passing it means a much wider range of people can use the site without workarounds.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Audit existing pages against WCAG 2.1 AA criteria, fix contrast ratios in light and dark themes, add proper ARIA labels and landmark roles, and verify with common screen readers and keyboard-only navigation.</p>'
    },
    'need-dark-mode': {
      title: 'Dark mode',
      content: '<p><strong>Value</strong><br>Reduces eye strain in low-light environments. All pages — Bible, Features, and What&#39;s Next — respect your dark mode preference.</p><p><strong>Status</strong><br>Stable</p><p><strong>Steps</strong><br>Tap the theme toggle in the top bar (sun/moon icon) to switch between light and dark mode. Your preference is saved and applied automatically on future visits.</p>'
    },
    'need-cc0-public-domain-license': {
      title: 'CC0 public domain license',
      content: '<p><strong>Value</strong><br>Makes feature content openly reusable without legal friction, so people can copy, adapt, and redistribute material to serve others more freely under <a href="https://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener noreferrer" style="color:var(--fg);text-decoration:underline;">CC0 public domain dedication</a>.</p><p><strong>Status</strong><br>Experimental</p><p><strong>Steps</strong><br>Go to the <a href="https://github.com/Servewell-Network/servewell.net" target="_blank" rel="noopener noreferrer" style="color:var(--fg);text-decoration:underline;">ServeWell GitHub repository</a>, open the LICENSE file, and review the CC0 wording there so you can confirm exactly what is covered.</p>'
    },
    'need-community-edits': {
      title: 'Community edits',
      content: '<p><strong>Value</strong><br>Creates an early path for the community to help shape what gets built and improved, instead of leaving product direction isolated to one person or one moment.</p><p><strong>Status</strong><br>Experimental</p><p><strong>Steps</strong><br>Use voting to signal which features matter most. Use GitHub when you want to suggest a specific change, explain a problem, or discuss implementation details. Over time, those two paths can expand into richer contribution and moderation workflows.</p>'
    },
    'need-task-feature-voting': {
      title: 'Task/feature voting',
      content: '<p><strong>Value</strong><br>Lets people register support or concern directly on Features and What\'s Next items, making product direction more visible and easier to prioritize together.</p><p><strong>Status</strong><br>Experimental</p><p><strong>Steps</strong><br>Open the Votes cell for any row, cast an upvote or downvote, and sign in if you want your vote counted as verified.</p>'
    },
    'need-logins': {
      title: 'Magic-link logins',
      content: '<p><strong>Value</strong><br>Account sign-in works without passwords and now unlocks more than voting, including contribution workflows and role-based tools such as moderation access where permitted.</p><p><strong>Status</strong><br>Experimental</p><p><strong>Steps</strong><br>Click Sign in in the top bar, enter your email, and open the magic link from your inbox to complete sign-in.</p>'
    },
    'need-new-feature-marker': {
      title: 'New feature marker',
      content: '<p><strong>Value</strong><br>As features (existing and next) become more numerous, it becomes difficult to see which ones are new versus which ones have already been seen. A new feature marker makes it easy to find which features are new since last reading.</p><p><strong>Status</strong><br>Experimental</p><p><strong>Steps to use</strong><br>When you scroll a feature into view and pause for more than five seconds, that feature is saved in your browser (localStorage). On your next visit to Features or What\'s Next, any features you haven\'t yet viewed appear with a bright blue &ldquo;New&rdquo; label, making recently added content easy to spot.</p>'
    },
    'need-search-all': {
      title: 'Search across all chapters',
      content: '<p><strong>Value</strong><br>Find verses, names, and themes quickly across the full Bible corpus instead of searching chapter by chapter.</p><p><strong>Status</strong><br>Experimental</p><p><strong>Steps</strong><br>Use the Search button in the top bar to enter a word or phrase. Results include matches from every chapter across the full Bible &mdash; click any result to jump directly to that verse. Coverage and ranking are still being refined.</p>'
    },
    'need-basic-search': {
      title: 'Basic search',
      content: '<p><strong>Value</strong><br>Search for any word across the full corpus and see every verse that contains it — ranked in canonical Bible order. Results include the verse reference and, optionally, the literal or traditional text in context.</p><p><strong>Status</strong><br>Experimental</p><p><strong>Steps</strong><br>Click the Search button in the top bar. Type a word or phrase and press Enter. Results show up to 50 matching verses sorted by book and chapter. Check the &ldquo;Literal&rdquo; or &ldquo;Traditional&rdquo; boxes to see verse text inline. Click any result to go directly to that chapter.</p>'
    },
    'need-settings-in-links': {
      title: 'Settings in links',
      content: '<p><strong>Value</strong><br>Lets people share links that preserve meaningful on-screen settings and states so friends can open the same passage and immediately see the same important context.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Define which settings are safe and useful to encode in URLs, add copy-link controls that include those settings, and ensure incoming links restore view state predictably across supported pages. As examples, people should be able to share a chapter page with an open popover, and they should be able to share a word study page with a certain grouping.</p>'
    },
    'need-clarified-bible-column': {
      title: 'Clarified Bible column',
      content: '<p><strong>Value</strong><br>Adds a companion reading column focused on plain-language clarification so readers can quickly grasp meaning without losing connection to the underlying text.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Establish editorial guidelines to keep it faithful, helpful, clear, and concise. Use simple vocabulary as defined by authorities such as the <a href="https://www.eapfoundation.com/vocab/general/ngsl/" target="_blank" rel="noopener noreferrer" style="color:var(--fg);text-decoration:underline;">New General Word List</a>. Keep sentence structure easy to comprehend. Freely license the resulting text.</p>'
    },
    'need-comparison-view': {
      title: 'Comparison view (2+ translations)',
      content: '<p><strong>Value</strong><br>Place multiple translations side by side so readers can compare wording, theology-adjacent nuances, and readability in one workspace.</p><p><strong>Status</strong><br>In progress</p><p><strong>Steps</strong><br>Align verses across selected translations, preserve shared navigation state, and add quick toggle controls for mobile/desktop layouts.</p>'
    },
    'need-bookmark-sync': {
      title: 'Bookmark sync across devices',
      content: '<p><strong>Value</strong><br>Keeps reading progress consistent across phone, tablet, and desktop so users can resume instantly.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Add authenticated bookmark storage, conflict-safe merge behavior, and transparent sync indicators in the Bible navigation UI.</p>'
    },
    'need-offline': {
      title: 'Offline mode',
      content: '<p><strong>Value</strong><br>Ensures Scripture remains usable in low-connectivity settings, travel, and constrained regions.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Cache core reading assets and selected books, provide clear offline availability badges, and gracefully queue non-critical writes.</p>'
    },
    'need-mobile-app': {
      title: 'Mobile app for iOS / Android',
      content: '<p><strong>Value</strong><br>Improves daily engagement with native navigation, notifications, and stronger offline behavior.</p><p><strong>Status</strong><br>Backlog</p><p><strong>Steps</strong><br>Stabilize web capabilities first, define shared APIs, then choose native or hybrid implementation based on performance and maintenance cost.</p>'
    },
    'need-audio': {
      title: 'Audio narrations',
      content: '<p><strong>Value</strong><br>Helps people absorb Scripture while commuting, walking, or resting, and supports learners who retain more through listening than reading alone.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Create per-chapter narration tracks with timestamp alignment to verses. Provide simple playback controls in chapter view.</p>'
    },
    'need-accessibility': {
      title: 'Reasonable accessibility',
      content: '<p><strong>Value</strong><br>ServeWell.Net should be usable by everyone, regardless of ability or device. That means clear layouts, readable text, keyboard-friendly navigation, and enough contrast so nothing gets lost in the design.</p><p><strong>Status</strong><br>In progress</p><p><strong>Steps</strong><br>Identify and fix the most impactful barriers first — focus management, contrast, touch target size — and continue improving from there based on real user feedback.</p>'
    },
    'need-inspire-equip': {
      title: 'Inspire and equip',
      content: '<p><strong>Value</strong><br>Resources and tools that help people encourage, teach, and build up those around them — turning personal study into something that can be shared, taught, and multiplied.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Start with verse-level commentaries as the first building block. Expand to include other formats that support teaching, small groups, and mentoring.</p>'
    },
    'need-friend-list': {
      title: 'Contacts (Friend list)',
      content: '<p><strong>Value</strong><br>Part of the goal of ServeWell.Net is to help people focus on service, and remembering others contributes to that goal. None of us has a perfect memory, so Contacts gives you a place to keep notes about the people you meet and get to know better. One way to use it is as a prayer list. Your list is visible only to your account.</p><p><strong>Status</strong><br>Experimental &mdash; currently available to people with the Ambassador role, which you can request from your <a href="/my/" style="color:var(--fg);text-decoration:underline;">Account page</a>.</p><p><strong>Steps</strong><br>Sign in, open Account from the menu, and choose Contacts. (If you don\'t see it, tap &ldquo;Ask for the Ambassador role&rdquo;.) Add people one at a time or import a spreadsheet, then add birthdates, groups, friends, and notes. Use the filter box to find someone by name, group, or words in your notes.</p>'
    },
    'need-footnotes': {
      title: 'Verse-level Commentaries',
      content: '<p><strong>Value</strong><br>Short, encouraging, and practical mini-articles attached to individual verses should be easy to share with a friend or to use as the foundation for a class or lesson.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Draw on public domain sources for a first draft, but reword with modern language according to a formula for being inspiring, practical and concise. Once published, the article link should be accessible by tapping on the verse number.</p>'
    },
    'need-topical-index': {
      title: 'Topical index generation',
      content: '<p><strong>Value</strong><br>Lets readers discover related passages by theme without needing to know exact references in advance. Also informs the clarified Bible column and verse-level commentaries.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Generate a curated topic map tied to verse references, expose topic browsing and search, and connect each indexed topic to chapter links that open directly at the relevant verse.</p>'
    },
    'need-literal-consistency': {
      title: 'Literal consistency',
      content: '<p><strong>Value</strong><br>The literal translation should be consistent so that it reveals at a glance whether two English words represent the same original word or different original words.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>We should improve how we build the literal version so that improving the translation of a word happens in one place, in its word study page, which shows how the original word is currently translated in the literal version. We should narrow the variance to a minimum and disambiguate the literal word translations. We should provide optional ways to display that disambiguation, probably using interlinear text and/or subscripts.</p>'
    },
    'need-compare-popular-translations': {
      title: 'Compare popular translations',
      content: '<p><strong>Value</strong><br>Comparing different translations is helpful by providing deeper insight into the text and into our faith heritage, but it can be labor intensive, so the goal is to save people time and provide quick snapshots of a few popular traditional renderings of Bible words and sentences.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Compare popular translations of the Bible with the traditional translation provided, and provide alternate renderings for each word that can be found in the popover or optionally displayed under each word. Either way, there should be attribution to its source. When there are significant sentence rearrangements that cannot be compared word for word, those can be accessed by tapping on the verse number. There would need to be checks in place to ensure that we do not plagiarize. The shorthand attributions should be links to the full copyright information required by law.</p>'
    },
    'need-divide-some-verses': {
      title: 'Divide some verses',
      content: '<p><strong>Value</strong><br>The original texts generally did not have verse divisions. They were added later and became popular, but those that created them did not always do the best job. Subdividing some verses can alleviate the problem. Sometimes it allows the early part of the verse to be associated with what came before, and the latter part with what comes after. Sometimes it helps commentary to address one theme in an earlier part and another theme in a later part. It also allows us to get some distance from the term "verse," which can be misleading to a person coming from a background where "verse" means a section of a song that is much longer than a typical Bible verse.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Start by analyzing traditional translation(s) that are already giving indication of the problems with current verse markings by putting verse numbers in the middle of sentences or by putting paragraph breaks in the middle of certain verses. Provide the basic infrastructure so that later community edits can build on it to separate even more verses if necessary. Find some term like "snippet" that can be a clear and helpful way to refer to these improved segments.</p>'
    },
    'need-ability-to-donate': {
      title: 'Ability to donate',
      content: '<p><strong>Value</strong><br>Sometimes people may want to participate in the ministry of this website by contributing financially. This allows the love of Christ to spread more rapidly, which is what the world needs.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>There should be the ability to donate from the dollar estimate on each feature. Within the donation form there should be the ability to select all or multiple or zero features. There should a few disclaimers, but not too many. The total income estimate for a feature should immediately go up for all users as soon as someone contributes to that feature. This provides some accountability to those that run the website. There should be an animation to emphasize this and make it somewhat tangible and satisfying. There should also be a similar way of donating to the general fund.</p>'
    },
    'need-recent-settings': {
      title: 'Recent settings',
      content: '<p><strong>Value</strong><br>Often after someone tries a feature, the next thing they want to do is try a different setting. The goal is to make that easy. Sometimes people do not realize that they accidentally turned a feature on or off, and they have no idea why things suddenly changed, so this helps provide awareness and the ability to undo unwanted changes.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>When someone toggles or uses a feature from the menu, that feature should have a small button, often including a checkbox, that appears in a well-defined part of the top bar. This should provide a fast way to undo or reuse that feature.</p>'
    },
    'need-better-use-of-space': {
      title: 'Better use of space',
      content: '<p><strong>Value</strong><br>Currently there are two significant space issues. One is that to keep the translations aligned, we have to introduce space between the verses, which is misleading because the original text did not even have the concept of verses. The other is that on a narrow screen it is better to divide the screen horizontally rather than vertically.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Both of these issues can theoretically be solved by a nuanced scrolling mechanism. The idea is to dynamically adjust the scrolling speed of each column to keep parallel content aligned.</p>'
    },
    'need-septuagint': {
      title: 'Septuagint',
      content: '<p><strong>Value</strong><br>The New Testament reveals that the Septuagint, the Greek translation of the Hebrew Scriptures, represented a text tradition that was deeply respected by the followers of God. Comparing it with what we currently call the traditional Hebrew manuscripts helps us with many details regarding how to understand the Bible.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>We would ideally find freely licensed data tagging Septuagint words with translations, and then provide the ability to reveal those along with existing translations.</p>'
    },
    'need-second-batch-ancient-texts': {
      title: 'Add 2nd batch of ancient texts',
      content: '<p><strong>Value</strong><br>Additional revered texts on this platform will facilitate meaningful conversations between faith communities and allow more people to discover a bigger view of God. There will also be language and culture insights.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>We would ideally find freely licensed data tagging original words of ancient texts with their translations, and then build on those.</p>'
    },
    'need-link-related-words': {
      title: 'Link related words',
      content: '<p><strong>Value</strong><br>Words that share a root or are otherwise etymologically related illuminate each other — for example, understanding the Hebrew word for ground (<em>adamah</em>) enriches the study of Adam. Surfacing these connections on word study pages gives readers a richer picture of meaning and how ideas develop across Scripture.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Incorporate a source that maps etymological relationships between original-language words. Use those relationships to add cross-references on word study pages linking related entries.</p>'
    },
    'need-improve-page-load-performance': {
      title: 'Improve page load performance',
      content: '<p><strong>Value</strong><br>Reducing the size of the underlying page data can help people in countries where internet data is monitored and expensive.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Much of the page bulk is in information that is not revealed on page load, so it can be transferred more purely as data without all of the bulky HTML that currently surrounds it. Then that HTML can be quickly recreated after the page is displayed.</p>'
    },
    'need-swn-swan-logo': {
      title: 'SWN swan logo',
      content: '<p><strong>Value</strong><br>Adding a swan logo with the letters SWN inside it can make the site more interesting and memorable, and it can also make it easier to find because when people search the internet for something in the Bible, they should be able to append the acronym "swn" and be more likely to find our site.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Create an SVG that is fairly lightweight for performance and easy to scale to any size, starting with the sizes that are needed for the web and for progressive web apps. Keep it fairly simple so it is adaptable to different backgrounds.</p>'
    },
    'need-concordance-word-studies': {
      title: 'Concordance word studies',
      content: '<p><strong>Value</strong><br>One of the best ways to discover the meaning of a word is to look at the different places where it is used across the full corpus.</p><p><strong>Status</strong><br>Stable</p><p><strong>Steps</strong><br>Click any word token in a chapter page to open its popover. Click the link next to &ldquo;Root&rdquo; to open a word study page listing every verse where that original word appears. Each occurrence shows the verse reference and both the literal and traditional renderings in context.</p>'
    },
    'need-improved-search': {
      title: 'Improved search',
      content: '<p><strong>Value</strong><br>Better search accuracy, ranking, and convenience make it significantly easier to find what you are looking for.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Improve ranking to surface the most relevant results first. Refine query parsing to handle partial words, phrases, and common Bible names. Consider autocomplete suggestions for frequently searched terms.</p>'
    },
    'need-receiving-suggestions': {
      title: 'Receiving suggestions',
      content: '<p><strong>Value</strong><br>Gives the community a clear path to share ideas and report problems without needing a GitHub account.</p><p><strong>Status</strong><br>Experimental</p><p><strong>Steps</strong><br>Sign in to access the suggestion form via the "Make a suggestion" button on Features or What\'s Next, or from the side menu. Select whether your suggestion is about content (goes to moderators) or code (goes to developers) or both.</p>'
    },
    'need-optional-spelling': {
      title: 'Optional non-US spelling',
      content: '<p><strong>Value</strong><br>Lets readers in the UK, Australia, and other regions read content in the spelling conventions they are most comfortable with.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Identify the most common spelling differences in the content. Add a setting to toggle between US and non-US spelling. Apply the preference consistently across all reading views.</p>'
    },
    'need-second-language': {
      title: 'Add features in a second language',
      content: '<p><strong>Value</strong><br>Extends the reach of the site to communities whose primary language is not English, allowing more people to benefit from the tools and content available here.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Choose a second language based on community interest and available freely licensed Bible data. Adapt the data pipeline and UI for that language. Launch with a subset of core features and expand from there.</p>'
    },
    'need-notify-developers': {
      title: 'Notify developers and moderators',
      content: '<p><strong>Value</strong><br>Keeps contributors aware of new submissions, votes, and content changes so that important updates are not missed and response time stays short.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Define notification triggers for key events such as new suggestions, flagged content, and voting milestones. Implement email or in-app delivery for authorized roles. Add preferences so contributors can control notification frequency.</p>'
    },
    'need-progress-percentages': {
      title: 'Progress Percentages',
      content: '<p><strong>Value</strong><br>Shows how far along a feature or content goal is, giving the community a tangible sense of momentum and making it easier to direct contributions where they have the most impact.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Define measurable completion criteria for key features and content areas. Calculate and display percentage progress next to relevant items. Update automatically as underlying data changes.</p>'
    },
    'need-home-server': {
      title: 'Home or church server',
      content: '<p><strong>Value</strong><br>Allows individuals or small groups to run their own instance of the site locally for offline use or private community study, without depending on external hosting.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Package the site so it can run on common local server environments. Document the setup process clearly for non-technical users. Test on representative low-cost hardware.</p>'
    },
    'need-advanced-search': {
      title: 'Advanced search',
      content: '<p><strong>Value</strong><br>Enables precise queries using filters for book, chapter, original language, grammar attributes, or translation, helping researchers and serious students find exactly what they need.</p><p><strong>Status</strong><br>On the roadmap</p><p><strong>Steps</strong><br>Design a query interface that exposes useful filters without overwhelming casual users. Support common search operators such as exact phrase and exclusion. Connect results to existing chapter and word study views.</p>'
    },
    'need-copy-simplification': {
      title: 'Copy simplification',
      content: '<p><strong>Value</strong><br>Makes it easier to copy Bible text in a clean, readable format \u2014 without stray formatting, reference numbers, or interlinear annotations \u2014 suitable for pasting into messages, notes, or presentations.</p><p><strong>Status</strong><br>Experimental</p><p><strong>Steps to use</strong><br>Select any verse text and use the browser copy action, or use the dedicated copy button where available. The text is formatted to include just the reference and readable verse text.</p>'
    },
    'need-word-dictionary': {
      title: 'Dictionary on word study pages',
      content: '<p><strong>Value</strong><br>Shows what the original Hebrew, Aramaic, or Greek word means, and which verses use it in each sense, right where you can read those verses.</p><p><strong>Status</strong><br>Experimental. Some very common Hebrew words, such as &ldquo;all&rdquo;, &ldquo;for&rdquo;, and &ldquo;not&rdquo;, and most prefixes and endings, have no Dictionary box yet.</p><p><strong>Steps to use</strong><br>Open any <a href="https://words.servewell.net/grace">word study page</a> and open &ldquo;Dictionary&rdquo; near the top. The most common meaning comes first. Open the verses under a meaning to read them. The definitions are adapted from the dictionaries of the United Bible Societies; see <a href="/about#sources">Sources</a>.</p>'
    },
    'need-word-study-groupings': {
      title: 'Word study groupings',
      content: '<p><strong>Value</strong><br>Lets readers reorganize word study results by translation rendering, grammatical slot, or Bible book \u2014 making it easier to see patterns and compare usage across contexts.</p><p><strong>Status</strong><br>Experimental</p><p><strong>Steps to use</strong><br>Open any word study page. Use the group-by radio buttons to switch between Translation, Grammar, and Document groupings. Your last choice is remembered across visits.</p>'
    },
    'need-recent-changes': {
      title: 'Recent Changes page',
      content: '<p><strong>Value</strong><br>Shows what has changed on the site recently so returning visitors can quickly catch up on content and feature updates without reviewing everything manually.</p><p><strong>Status</strong><br>Experimental</p><p><strong>Steps to use</strong><br>Visit the <a href="/recent-changes" style="color:var(--fg);text-decoration:underline;">Recent Changes</a> page from the navigation menu. Each entry shows the date, what changed, and a link to the affected content.</p>'
    },
    'memorize-bible-facts': {
      title: 'Bible Facts page',
      content: '<p><strong>Value</strong><br>Provides questions and answers and related functionality so that a person can memorize enough facts to comprehend the overview of the history that is addressed by the Bible.</p><p><strong>Status</strong><br>Experimental</p><p><strong>Steps to use</strong><br>Visit the home page by clicking ServeWell.Net, then follow the link to &lsquo;Bible Facts Study Guide&rsquo;, then tap questions to see answers, mark answers as familiar or unfamiliar if desired, and you can also filter questions to skip the familiar ones.</p>'
    },

  };

  function wireSignInCta() {
    const signInBtn = document.getElementById('headerVotesSignInBtn');
    if (!signInBtn) return;
    signInBtn.addEventListener('click', function() {
      closePopover();
      const authButton = document.querySelector('[data-auth-button]');
      if (authButton instanceof HTMLButtonElement) {
        authButton.click();
      }
    });
  }

  // --- Event Listeners ---
  
  if (popoverClose) {
    popoverClose.addEventListener('click', closePopover);
  }
  
  if (popoverOverlay) {
    popoverOverlay.addEventListener('click', closePopover);
  }

  // Close on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePopover();
  });

  // Header popovers
  document.querySelectorAll('.features-table th').forEach(th => {
    th.addEventListener('click', async function(e) {
      e.stopPropagation();
      const id = this.id;
      const popoverData = popovers[id];
      if (popoverData) {
        if (id === 'headerVotes') {
          await refreshVoteAuthState();
        }
        const rect = this.getBoundingClientRect();
        const content = id === 'headerVotes' ? getHeaderVotesContent() : popoverData.content;
        showPopover(popoverData.title, content, rect.left + rect.width / 2, rect.top + rect.height);
        if (id === 'headerVotes') {
          setTimeout(wireSignInCta, 0);
        }
      }
    });
  });

  // Task name popovers
  function buildFallbackTaskPopover(taskEl) {
    const row = taskEl.closest('tr');
    if (!row) return null;

    const cells = row.querySelectorAll('td');
    if (cells.length < 4) return null;

    const task = (cells[0].textContent || '').trim();
    const votes = (cells[1].textContent || '').trim();
    const funds = (cells[2].textContent || '').trim();
    const whyCell = cells[3];
    const whyLink = whyCell.querySelector('a');
    const whyText = whyLink ? whyLink.textContent.trim() : (whyCell.textContent || '').trim();
    const whyHref = whyLink ? whyLink.getAttribute('href') : null;

    const whyHtml = whyHref
      ? `<a href="${whyHref}" style="color:var(--fg);text-decoration:underline;">${whyText}</a>`
      : whyText;

    return {
      title: task || taskHeaderLabel,
      content:
        `<p><strong>Value</strong><br>${task || 'Roadmap item in progress.'}</p>` +
        `<p><strong>Votes</strong><br>${votes || '(+0)'}</p>` +
        `<p><strong>Funds</strong><br>${funds || '$0'}</p>` +
        `<p><strong>Why</strong><br>${whyHtml || 'Roadmap alignment.'}</p>`
    };
  }

  function applyStepsLabel(content, taskId) {
    if (!content) return content;
    const stepsLabel = pathname === '/whats-next'
      ? 'Steps to implement'
      : 'Steps to use';
    return content.replace(/<strong>Steps<\/strong>/g, `<strong>${stepsLabel}</strong>`);
  }

  document.querySelectorAll('.task-name').forEach(task => {
    task.addEventListener('click', function(e) {
      e.stopPropagation();
      const taskId = this.getAttribute('data-task-id');
      const popoverData = taskPopovers[taskId] || buildFallbackTaskPopover(this);
      if (popoverData) {
        const rect = this.getBoundingClientRect();
        showPopover(popoverData.title, applyStepsLabel(popoverData.content, taskId), rect.left + rect.width / 2, rect.top + rect.height);
      }
    });
  });

  // Votes cell popovers (click to show voting UI)
  document.querySelectorAll('.votes-cell').forEach(cell => {
    cell.addEventListener('click', async function(e) {
      e.stopPropagation();
      const featureId = this.getAttribute('data-feature-id');
      const popoverData = popovers.voteActions;
      await refreshVoteAuthState();
      const rect = this.getBoundingClientRect();
      showPopover(popoverData.title, getVoteActionsContent(), rect.left + rect.width / 2, rect.top + rect.height);
      
      // Wire up vote buttons with feature ID context
      setTimeout(() => {
        wireSignInCta();
        const upBtn = document.getElementById('voteUpBtn');
        const downBtn = document.getElementById('voteDownBtn');
        renderVoteButtonState(featureId);
        if (upBtn) upBtn.addEventListener('click', () => handleVote(featureId, 'up'));
        if (downBtn) downBtn.addEventListener('click', () => handleVote(featureId, 'down'));
      }, 0);
    });
  });

  // Funds cell popovers
  document.querySelectorAll('.funds-cell').forEach(cell => {
    cell.addEventListener('click', function(e) {
      e.stopPropagation();
      const popoverData = popovers.headerFunds;
      const rect = this.getBoundingClientRect();
      showPopover(popoverData.title, popoverData.content, rect.left + rect.width / 2, rect.top + rect.height);
    });
  });

  // --- Filter Functionality ---
  const filterInput = document.getElementById('featureFilter');
  if (filterInput) {
    filterInput.addEventListener('input', function() {
      const query = this.value.toLowerCase();
      document.querySelectorAll('.features-table tbody tr').forEach(row => {
        const text = row.textContent.toLowerCase();
        row.style.display = text.includes(query) ? '' : 'none';
      });
    });
  }

  // --- Suggest Button ---
  const suggestButton = document.getElementById('suggestButton');
  if (suggestButton) {
    suggestButton.addEventListener('click', function(e) {
      e.stopPropagation();
      window.dispatchEvent(new CustomEvent('servewell-open-suggestion-form'));
    });
  }

  // --- Vote Handler (Phase 2 integrates with server) ---
  // Track current votes to enable toggling - persisted to localStorage
  const userVotes = {}; // { [featureId]: 'up' | 'down' | null }
  let voteStorageKey = 'servewell-user-votes:anon';

  function ensureVoteMarkerStyle() {
    if (document.getElementById('vote-you-marker-style')) return;
    const style = document.createElement('style');
    style.id = 'vote-you-marker-style';
    style.textContent = `.votes-you-marker { display: inline-block; width: 1.1em; margin-right: 0.35rem; text-align: center; font-weight: 700; line-height: 1; }
      .votes-you-marker.up { color: #17823b; }
      .votes-you-marker.down { color: #b3362f; }
      .votes-you-marker.none { color: transparent; }`;
    document.head.appendChild(style);
  }

  function updatePersonalVoteMarker(featureId) {
    const cell = document.querySelector(`[data-feature-id="${featureId}"]`);
    if (!cell) return;

    const currentVote = userVotes[featureId] || null;
    let marker = cell.querySelector('.votes-you-marker');

    if (!marker) {
      marker = document.createElement('span');
      marker.className = 'votes-you-marker';
      marker.setAttribute('aria-hidden', 'true');
      cell.prepend(marker);
    } else if (cell.firstElementChild !== marker) {
      cell.prepend(marker);
    }

    marker.classList.toggle('up', currentVote === 'up');
    marker.classList.toggle('down', currentVote === 'down');
    marker.classList.toggle('none', !currentVote);
    marker.textContent = currentVote === 'up' ? '✔' : currentVote === 'down' ? '×' : '\u00a0';
    marker.title = currentVote === 'up' ? 'You upvoted this' : currentVote === 'down' ? 'You downvoted this' : '';
  }

  function renderPersonalVoteMarkers() {
    ensureVoteMarkerStyle();
    document.querySelectorAll('.votes-cell').forEach((cell) => {
      const featureId = cell.getAttribute('data-feature-id');
      if (!featureId) return;
      updatePersonalVoteMarker(featureId);
    });
  }

  function loadStoredVotes() {
    Object.keys(userVotes).forEach(key => {
      delete userVotes[key];
    });

    try {
      const stored = localStorage.getItem(voteStorageKey);
      if (stored) Object.assign(userVotes, JSON.parse(stored));
    } catch (e) {
      console.warn('Could not load stored votes');
    }

    renderPersonalVoteMarkers();
  }

  loadStoredVotes();

  function saveVotes() {
    localStorage.setItem(voteStorageKey, JSON.stringify(userVotes));
  }

  window.addEventListener('servewell-auth-changed', (event) => {
    const email = event.detail && typeof event.detail.email === 'string'
      ? event.detail.email.trim().toLowerCase()
      : '';
    authState = {
      authenticated: Boolean(event.detail && event.detail.authenticated),
      email
    };
    voteStorageKey = email ? `servewell-user-votes:${email}` : 'servewell-user-votes:anon';
    loadStoredVotes();
  });

  function renderVoteButtonState(featureId) {
    const currentVote = userVotes[featureId] || null;
    const upBtn = document.getElementById('voteUpBtn');
    const downBtn = document.getElementById('voteDownBtn');
    const hint = document.getElementById('voteActionHint');

    if (!upBtn || !downBtn) {
      return;
    }

    const upActive = currentVote === 'up';
    const downActive = currentVote === 'down';

    upBtn.classList.toggle('active', upActive);
    downBtn.classList.toggle('active', downActive);
    upBtn.setAttribute('aria-pressed', String(upActive));
    downBtn.setAttribute('aria-pressed', String(downActive));
    upBtn.textContent = upActive ? '👍 Remove upvote' : '👍 Upvote';
    downBtn.textContent = downActive ? '👎 Remove downvote' : '👎 Downvote';

    if (hint) {
      hint.textContent = upActive || downActive
        ? 'Click the active button to remove your vote, or click the other button to switch sides.'
        : 'Choose upvote or downvote.';
    }
  }

  let voteFeedbackTimer = 0;

  function showVoteFeedback(message, tone) {
    const feedback = document.getElementById('voteFeedbackPopover');
    const upBtn = document.getElementById('voteUpBtn');
    const downBtn = document.getElementById('voteDownBtn');
    if (!feedback || !upBtn || !downBtn) return;

    const anchor = downBtn;
    const rect = anchor.getBoundingClientRect();
    feedback.textContent = message;
    feedback.style.display = 'block';
    feedback.style.borderColor = tone === 'error' ? '#b35a00' : 'var(--border,#d9d9de)';
    feedback.style.color = tone === 'error' ? '#8a3f00' : 'var(--fg,#111)';

    const feedbackRect = feedback.getBoundingClientRect();
    const margin = 8;
    let left = rect.left + rect.width / 2 - feedbackRect.width / 2;
    let top = rect.bottom + 8;
    if (left < margin) left = margin;
    if (left + feedbackRect.width > window.innerWidth - margin) {
      left = window.innerWidth - feedbackRect.width - margin;
    }
    if (top + feedbackRect.height > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - feedbackRect.height - 8);
    }
    feedback.style.left = `${Math.round(left)}px`;
    feedback.style.top = `${Math.round(top)}px`;

    window.clearTimeout(voteFeedbackTimer);
    voteFeedbackTimer = window.setTimeout(() => {
      feedback.style.display = 'none';
      feedback.style.left = '-9999px';
      feedback.style.top = '-9999px';
    }, 3000);
  }

  async function handleVote(featureId, direction) {
    try {
      // Direct voting: up always sets +1, down always sets -1.
      // Clicking the active vote removes it.
      const currentVote = userVotes[featureId] || null;
      
      // Clicking the currently active vote clears it.
      if (currentVote === direction) {
        direction = 'neutral';
      }

      const response = await fetch(`/api/vote/${featureId}/${direction}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      if (!response.ok) {
        let errorMessage = 'Failed to record vote';
        try {
          const error = await response.json();
          errorMessage = error.error || errorMessage;
        } catch (_parseError) {
        }
        showVoteFeedback(errorMessage, 'error');
        return;
      }

      const data = await response.json();
      if (data.success) {
        // Update vote display for this feature
        updateVoteDisplay(featureId, data.votes);
        
        // Track the vote state
        if (data.direction === 'neutral') {
          userVotes[featureId] = null;
        } else {
          userVotes[featureId] = data.direction;
        }
        saveVotes();
        updatePersonalVoteMarker(featureId);
        
        closePopover();
        
        // Optionally show feedback
        if (data.direction === 'neutral') {
          console.log(`Removed vote for ${featureId}`);
        } else {
          console.log(`Voted ${data.direction} on ${featureId}`);
        }
      }
    } catch (e) {
      console.error('Vote error:', e);
      showVoteFeedback('Error recording vote: ' + (e && e.message ? e.message : 'Unknown error'), 'error');
    }
  }

  // Update vote counts in the table
    function formatVoteDisplay(count) {
      if (count > 0) return `(+${count})`;
      if (count < 0) return `(${count})`;
      return `(+0)`;
    }

    function updateVoteDisplay(featureId, votes) {
    const votersCell = document.querySelector(`[data-feature-id="${featureId}"]`);
    if (votersCell) {
      const mainSpan = votersCell.querySelector('.votes-main');
      const unverifiedSpan = votersCell.querySelector('.votes-unverified');
      if (mainSpan) mainSpan.textContent = votes.main;
        if (unverifiedSpan) unverifiedSpan.textContent = formatVoteDisplay(votes.unverified);
    }
  }

  // Load initial vote counts from server
  async function loadVoteCounts() {
    try {
      const response = await fetch('/api/votes');
      if (!response.ok) return;

      const allVotes = await response.json();
      
      // Update all vote cells in the table
      document.querySelectorAll('.votes-cell').forEach(cell => {
        const featureId = cell.getAttribute('data-feature-id');
        const voteData = allVotes[featureId];
        if (voteData) {
          const main = voteData.verified_up - voteData.verified_down;
          const unverified = voteData.unverified_up - voteData.unverified_down;
          
          const mainSpan = cell.querySelector('.votes-main');
          const unverifiedSpan = cell.querySelector('.votes-unverified');
          if (mainSpan) mainSpan.textContent = main;
          if (unverifiedSpan) unverifiedSpan.textContent = formatVoteDisplay(unverified);
        }
      });
    } catch (e) {
      console.error('Error loading vote counts:', e);
    }
  }

  // Load votes when page initializes
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      void refreshVoteAuthState();
      renderPersonalVoteMarkers();
      loadVoteCounts();
    });
  } else {
    void refreshVoteAuthState();
    renderPersonalVoteMarkers();
    loadVoteCounts();
  }

  window.addEventListener('focus', () => {
    void refreshVoteAuthState();
  });

  window.addEventListener('pageshow', () => {
    void refreshVoteAuthState();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void refreshVoteAuthState();
    }
  });

  console.log('Features popovers initialized');

  // --- New Feature Marker Tracking ---
  // Track when features have been viewed (in viewport for 5+ seconds)
  // and mark newly added features with a bright blue "New" badge

  const VIEWED_FEATURES_KEY = `servewell-viewed-features:${pathname || '/'}`;
  const VISIBILITY_THRESHOLD_MS = 5000; // 5 seconds
  
  // Track active visibility timers per feature row
  const visibilityTimers = new Map();

  function getViewedFeatures() {
    try {
      const stored = localStorage.getItem(VIEWED_FEATURES_KEY);
      return stored ? new Set(JSON.parse(stored)) : new Set();
    } catch (e) {
      console.warn('Could not load viewed features', e);
      return new Set();
    }
  }

  function saveViewedFeatures(featureSet) {
    try {
      localStorage.setItem(VIEWED_FEATURES_KEY, JSON.stringify(Array.from(featureSet)));
    } catch (e) {
      console.warn('Could not save viewed features', e);
    }
  }

  function addNewBadge(taskEl) {
    // Check if badge already exists
    if (taskEl.querySelector('.new-badge')) return;
    
    const badge = document.createElement('span');
    badge.className = 'new-badge';
    badge.textContent = 'New';
    taskEl.insertBefore(badge, taskEl.firstChild);
  }

  function initializeNewFeatureMarkers() {
    // Get all feature rows from the table
    const taskNameElements = Array.from(document.querySelectorAll('.task-name'));
    const currentTaskIds = taskNameElements
      .map((taskEl) => taskEl.getAttribute('data-task-id'))
      .filter((taskId) => Boolean(taskId));

    // First load on this page should establish a baseline of "already known" items.
    // This prevents marking everything as New when this page has no prior viewed list yet.
    const hasStoredList = localStorage.getItem(VIEWED_FEATURES_KEY) !== null;
    let viewed = getViewedFeatures();
    if (!hasStoredList || viewed.size === 0) {
      viewed = new Set(currentTaskIds);
      saveViewedFeatures(viewed);
    }
    
    // Set up Intersection Observer to track visibility
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        const taskEl = entry.target;
        const taskId = taskEl.getAttribute('data-task-id');
        if (!taskId) return;
        
        if (entry.isIntersecting) {
          // Element is visible - start timer if not already running
          if (!visibilityTimers.has(taskId)) {
            const timer = setTimeout(() => {
              // Mark as viewed in localStorage, but don't update UI
              viewed.add(taskId);
              saveViewedFeatures(viewed);
              visibilityTimers.delete(taskId);
            }, VISIBILITY_THRESHOLD_MS);
            visibilityTimers.set(taskId, timer);
          }
        } else {
          // Element is not visible - clear timer if running
          const timer = visibilityTimers.get(taskId);
          if (timer) {
            clearTimeout(timer);
            visibilityTimers.delete(taskId);
          }
        }
      });
    }, {
      threshold: 0.5 // Element must be at least 50% visible
    });

    // Initialize badges based on localStorage and set up observers
    taskNameElements.forEach(taskEl => {
      const taskId = taskEl.getAttribute('data-task-id');
      if (!taskId) return;
      
      // Badge decisions happen only during page initialization.
      if (!viewed.has(taskId)) {
        addNewBadge(taskEl);
      }
      
      // Start observing this element for visibility
      observer.observe(taskEl);
    });
  }

  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeNewFeatureMarkers);
  } else {
    initializeNewFeatureMarkers();
  }
})();
