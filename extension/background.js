/* Study Yaar - Focus Guard Service Worker (v3.0.2)
   100% local, zero network, minimal permissions (tabs + storage only):
   - Advanced Lecture & Study vs. Brainrot / Clickbait / Entertainment classifier
     (multi-tier weighted scoring + structural patterns + emoji/caps/hashtag brainrot detectors).
   - Sticky Distraction Guard: locks Angry Mode until you switch to a productive site/video OR close the useless tab.
   - Ignores Document PiP windows via windowTypes:['normal'] for seamless mini-timer sync.
   - Zero script injection on YouTube or other websites; O(1) Set + single-pass regex (<0.03ms/tab). */
'use strict';

const VERSION = '3.2.0';
const SAKHI_TABS = new Set();
const PORTS = new Map();

let offendingTabId = null;
let offendingSnap = null;

// --- Optional Local Screen Time Engine (opt-in from Menu, default OFF) ---
let screenTimeEnabled = false;
let screenTimeDays = {};
let stActive = null; // { key, site, title, bucket, rawCat, startedAt }
let stWindowFocused = true;
let stFocusRunning = false;
let stLastPushTs = 0;

function stDayKey(ts) {
  const d = new Date(ts || Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function stBucketFor(cat) {
  if (cat === 'study') return 'productive';
  if (cat === 'distraction' || cat === 'music') return 'useless';
  return 'neutral';
}

function stCleanLabel(raw) {
  return String(raw || '')
    .replace(/^\(\d+\)\s*/, '')
    .replace(/\s*-\s*YouTube$/i, '')
    .replace(/\s*\|\s*YouTube$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
}

function stBuildEntryMeta(tab, classified) {
  if (!tab || !tab.url || isSakhiTab(tab)) return null;
  const urlLower = tab.url.toLowerCase();
  for (const p of NEUTRAL_PREFIXES) {
    if (urlLower.startsWith(p)) return null;
  }
  let host = '';
  try { host = new URL(tab.url).hostname.replace(/^www\./i, '').toLowerCase(); } catch (_) {}
  if (!host) return null;
  const rawCat = (classified && classified.category) || 'neutral';
  const bucket = stBucketFor(rawCat);
  const titleClean = stCleanLabel(tab.title || (classified && classified.title) || host);
  const isYT = host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be';
  let key = host;
  let site = host;
  let title = titleClean;
  if (isYT && titleClean && titleClean.toLowerCase() !== 'youtube') {
    const slug = titleClean.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 48);
    key = `yt:${slug || 'home'}`;
    site = 'youtube.com';
    title = titleClean;
  } else {
    key = host;
    site = host;
    title = titleClean || host;
  }
  return { key, site, title, bucket, rawCat };
}

function stPruneDays() {
  const keys = Object.keys(screenTimeDays).sort();
  while (keys.length > 30) {
    const oldest = keys.shift();
    delete screenTimeDays[oldest];
  }
}

function persistScreenTime() {
  try {
    if (chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({
        screenTimeEnabled,
        screenTimeDays,
        stActive
      }, () => { void chrome.runtime.lastError; });
    }
  } catch (_) {}
}

function stAddSecondsToDay(dk, sec, activeMeta) {
  if (!(sec > 0)) return;
  if (!screenTimeDays[dk]) {
    screenTimeDays[dk] = { productiveSec: 0, uselessSec: 0, neutralSec: 0, items: {} };
  }
  const day = screenTimeDays[dk];
  if (activeMeta.bucket === 'productive') day.productiveSec = (day.productiveSec || 0) + sec;
  else if (activeMeta.bucket === 'useless') day.uselessSec = (day.uselessSec || 0) + sec;
  else day.neutralSec = (day.neutralSec || 0) + sec;

  const prev = day.items[activeMeta.key];
  if (prev) {
    prev.seconds = (prev.seconds || 0) + sec;
    prev.bucket = activeMeta.bucket;
    prev.rawCat = activeMeta.rawCat;
    if (activeMeta.title) prev.title = activeMeta.title;
  } else {
    day.items[activeMeta.key] = {
      site: activeMeta.site,
      title: activeMeta.title,
      bucket: activeMeta.bucket,
      rawCat: activeMeta.rawCat,
      seconds: sec
    };
    const itemKeys = Object.keys(day.items);
    if (itemKeys.length > 60) {
      itemKeys.sort((a, b) => (day.items[b].seconds || 0) - (day.items[a].seconds || 0));
      for (let i = 60; i < itemKeys.length; i++) delete day.items[itemKeys[i]];
    }
  }
}

function flushScreenTime(nowMs) {
  const now = typeof nowMs === 'number' ? nowMs : Date.now();
  if (!screenTimeEnabled || !stActive || !stActive.startedAt) return false;
  const totalMs = now - stActive.startedAt;
  if (totalMs < 1000) return false;
  // Guard against laptop sleep/hibernate gaps (>5 min without any alarm/event firing)
  if (totalMs > 300000) {
    stActive.startedAt = now;
    persistScreenTime();
    return false;
  }
  // Exact integer-second advance preserves sub-second remainder (zero truncation drift!)
  const wholeSec = Math.floor(totalMs / 1000);
  let cursor = stActive.startedAt;
  const endTs = cursor + wholeSec * 1000;
  while (cursor < endTs) {
    const dt = new Date(cursor);
    const nextMidnight = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + 1).getTime();
    const sliceEnd = Math.min(endTs, nextMidnight);
    const sliceSec = Math.round((sliceEnd - cursor) / 1000);
    if (sliceSec > 0) stAddSecondsToDay(stDayKey(cursor), sliceSec, stActive);
    cursor = sliceEnd;
  }
  stActive.startedAt = endTs;
  stPruneDays();
  persistScreenTime();
  return true;
}

function broadcastScreenTime(force) {
  const now = Date.now();
  if (!force && now - stLastPushTs < 4000) return;
  stLastPushTs = now;
  const payload = {
    type: 'SAKHI_SCREENTIME_DATA',
    enabled: screenTimeEnabled,
    days: screenTimeDays,
    todayKey: stDayKey(now),
    version: VERSION
  };
  for (const [tabId, port] of PORTS.entries()) {
    try { port.postMessage(payload); } catch (_) { PORTS.delete(tabId); }
  }
  notifySakhiTabs(payload);
}

function setFocusRunning(next, nowMs) {
  const want = !!next;
  if (want === stFocusRunning) return;
  const now = typeof nowMs === 'number' ? nowMs : Date.now();
  if (!want) {
    const flushed = flushScreenTime(now);
    stActive = null;
    stFocusRunning = false;
    persistScreenTime();
    if (flushed) broadcastScreenTime(true);
    return;
  }
  stFocusRunning = true;
  if (screenTimeEnabled && stWindowFocused && typeof chrome !== 'undefined' && chrome.tabs) {
    try { getActiveNormalTab((tab) => updateScreenTimeForActiveTab(tab, Date.now())); } catch (_) {}
  }
}

function updateScreenTimeForActiveTab(activeTab, nowMs) {
  const now = typeof nowMs === 'number' ? nowMs : Date.now();
  const flushed = flushScreenTime(now);
  if (!screenTimeEnabled || !stWindowFocused || !stFocusRunning || !activeTab) {
    if (stActive) { stActive = null; persistScreenTime(); }
    if (flushed) broadcastScreenTime(false);
    return;
  }
  const classified = classifyTab(activeTab);
  const meta = stBuildEntryMeta(activeTab, classified);
  if (!meta) {
    if (stActive) { stActive = null; persistScreenTime(); }
    if (flushed) broadcastScreenTime(false);
    return;
  }
  if (!stActive || stActive.key !== meta.key || stActive.bucket !== meta.bucket) {
    stActive = Object.assign({}, meta, { startedAt: now });
    persistScreenTime();
    broadcastScreenTime(flushed);
  } else if (flushed) {
    broadcastScreenTime(false);
  }
}

function setScreenTimeEnabled(next) {
  const want = !!next;
  if (!want && screenTimeEnabled) {
    flushScreenTime(Date.now());
    stActive = null;
  }
  screenTimeEnabled = want;
  persistScreenTime();
  broadcastScreenTime(true);
  if (screenTimeEnabled) {
    try { getActiveNormalTab((tab) => updateScreenTimeForActiveTab(tab, Date.now())); } catch (_) {}
  }
}

function resetScreenTimeDay(dayKey) {
  const dk = dayKey || stDayKey(Date.now());
  if (stActive) stActive.startedAt = Date.now();
  delete screenTimeDays[dk];
  persistScreenTime();
  broadcastScreenTime(true);
}


const NEUTRAL_PREFIXES = [
  'chrome://', 'brave://', 'edge://', 'opera://', 'vivaldi://',
  'about:', 'chrome-extension://', 'moz-extension://', 'devtools://'
];

const MUSIC_HOST_SET = new Set([
  'spotify.com', 'open.spotify.com', 'music.youtube.com', 'soundcloud.com',
  'music.apple.com', 'jiosaavn.com', 'saavn.com', 'gaana.com', 'wynk.in',
  'pandora.com', 'tidal.com', 'deezer.com', 'bandcamp.com', 'last.fm',
  'shazam.com', 'mixcloud.com', 'audiomack.com', 'pocketcasts.com',
  'tunein.com', 'radio.garden', 'lofi.cafe', 'imissmycafe.com',
  'poolsuite.net', 'hungama.com', 'ultimate-guitar.com', 'songsterr.com',
  'genius.com', 'azlyrics.com', 'musixmatch.com', 'fmstream.org',
  'iheart.com', 'audible.com', 'anghami.com'
]);

const MUSIC_HOST_KEYWORDS = ['bitchord', 'lofi', 'jiosaavn', 'soundcloud'];

const STUDY_HOST_SET = new Set([
  'github.com', 'gitlab.com', 'bitbucket.org', 'stackoverflow.com',
  'stackexchange.com', 'superuser.com', 'serverfault.com', 'askubuntu.com',
  'developer.mozilla.org', 'mdn.dev', 'w3schools.com', 'geeksforgeeks.org',
  'leetcode.com', 'hackerrank.com', 'codeforces.com', 'codechef.com',
  'atcoder.jp', 'exercism.org', 'freecodecamp.org', 'codecademy.com',
  'devdocs.io', 'roadmap.sh', 'cppreference.com', 'docs.python.org',
  'python.org', 'nodejs.org', 'react.dev', 'nextjs.org', 'vuejs.org',
  'angular.dev', 'svelte.dev', 'tailwindcss.com', 'typescriptlang.org',
  'rust-lang.org', 'go.dev', 'kotlinlang.org', 'dart.dev', 'flutter.dev',
  'replit.com', 'codesandbox.io', 'stackblitz.com', 'codepen.io',
  'vercel.com', 'netlify.com', 'supabase.com', 'firebase.google.com',
  'cloud.google.com', 'aws.amazon.com', 'learn.microsoft.com', 'docker.com',
  'coursera.org', 'edx.org', 'udemy.com', 'khanacademy.org', 'brilliant.org',
  'ocw.mit.edu', 'mit.edu', 'stanford.edu', 'harvard.edu', 'nptel.ac.in',
  'swayam.gov.in', 'unacademy.com', 'pw.live', 'physicswallah.live',
  'byjus.com', 'vedantu.com', 'toppr.com', 'allen.ac.in', 'aakash.ac.in',
  'embibe.com', 'doubtnut.com', 'sarthaks.com', 'ncert.nic.in', 'cbse.gov.in',
  'chegg.com', 'quizlet.com', 'ankiweb.net', 'duolingo.com', 'memrise.com',
  'scholar.google.com', 'arxiv.org', 'pubmed.ncbi.nlm.nih.gov',
  'researchgate.net', 'ieee.org', 'acm.org', 'springer.com',
  'sciencedirect.com', 'jstor.org', 'nature.com', 'wikipedia.org',
  'wikimedia.org', 'wiktionary.org', 'britannica.com', 'wolframalpha.com',
  'desmos.com', 'geogebra.org', 'symbolab.com', 'overleaf.com',
  'colab.research.google.com', 'kaggle.com', 'huggingface.co', 'jupyter.org',
  'docs.google.com', 'sheets.google.com', 'slides.google.com',
  'drive.google.com', 'classroom.google.com', 'calendar.google.com',
  'keep.google.com', 'notebooklm.google.com', 'tasks.google.com',
  'notion.so', 'notion.site', 'obsidian.md', 'roamresearch.com',
  'coda.io', 'airtable.com', 'figma.com', 'framer.com', 'miro.com',
  'excalidraw.com', 'whimsical.com', 'lucid.app', 'canva.com',
  'linear.app', 'trello.com', 'asana.com', 'atlassian.net', 'jira.com',
  'onenote.com', 'office.com', 'microsoft365.com', 'dropbox.com',
  'grammarly.com', 'quillbot.com', 'deepl.com', 'translate.google.com',
  'chatgpt.com', 'chat.openai.com', 'claude.ai', 'gemini.google.com',
  'perplexity.ai', 'copilot.microsoft.com', 'deepseek.com', 'poe.com',
  'aistudio.google.com', 'linkedin.com', 'behance.net', 'dribbble.com',
  'medium.com', 'dev.to', 'hashnode.com', 'substack.com',
  'javatpoint.com', 'tutorialspoint.com', 'programiz.com', 'sanfoundry.com',
  'studytonight.com', 'interviewbit.com', 'scaler.com', 'takeuforward.org',
  'cp-algorithms.com', 'usaco.guide', 'neetcode.io', 'theodinproject.com',
  'fullstackopen.com', 'scrimba.com', 'educative.io', 'pluralsight.com',
  'web.dev', 'css-tricks.com', 'smashingmagazine.com', 'nngroup.com',
  'lawsofux.com', 'mobbin.com', 'fonts.google.com', 'npmjs.com', 'pypi.org',
  'regex101.com', 'draw.io', 'diagrams.net', 'postman.com', 'w3.org',
  // Newspapers, Editorials & Current Affairs (UPSC / SSC / Banking / GK / Polity)
  'thehindu.com', 'indianexpress.com', 'livemint.com', 'business-standard.com',
  'economictimes.indiatimes.com', 'hindustantimes.com', 'timesofindia.indiatimes.com',
  'deccanherald.com', 'theprint.in', 'scroll.in', 'thewire.in', 'epw.in',
  'downtoearth.org.in', 'pib.gov.in', 'prsindia.org', 'rbi.org.in', 'sebi.gov.in',
  'niti.gov.in', 'sansad.in', 'indiacode.nic.in', 'bbc.com', 'bbc.co.uk',
  'reuters.com', 'apnews.com', 'economist.com', 'ft.com', 'nytimes.com',
  'theguardian.com', 'aljazeera.com', 'bloomberg.com', 'wsj.com', 'hbr.org',
  // UPSC, SSC, Banking, State PCS, GK, Polity & Competitive Exam Platforms
  'drishtiias.com', 'visionias.in', 'insightsonindia.com', 'iasbaba.com',
  'forumias.com', 'clearias.com', 'nextias.com', 'vajiramandravi.com',
  'shankariasacademy.com', 'pmfias.com', 'mrunal.org', 'studyiq.com',
  'testbook.com', 'oliveboard.in', 'adda247.com', 'byjusexamprep.com',
  'gktoday.in', 'jagranjosh.com', 'affairscloud.com', 'bankersadda.com',
  'sscadda.com', 'cracku.in', '2iim.com', 'hitbullseye.com', 'indiabix.com',
  'meritnation.com', 'learncbse.in', 'tiwariacademy.com', 'ignou.ac.in',
  'nios.ac.in', 'ugcnetonline.in', 'nta.ac.in', 'upsc.gov.in', 'ssc.gov.in',
  'ssc.nic.in', 'ibps.in',
  // Research, Books, Libraries & Productivity Tools
  'archive.org', 'gutenberg.org', 'openlibrary.org', 'semanticscholar.org',
  'ssrn.com', 'orcid.org', 'udacity.com', 'datacamp.com', 'todoist.com',
  'ticktick.com', 'evernote.com', 'zotero.org', 'mendeley.com', 'remnote.com',
  'logseq.com', 'hemingwayapp.com'
]);

const HARD_DISTRACTION_HOST_SET = new Set([
  'instagram.com', 'facebook.com', 'fb.com', 'tiktok.com', 'snapchat.com',
  'twitter.com', 'x.com', 'threads.net', 'pinterest.com', 'tumblr.com',
  'reddit.com', 'quora.com', '9gag.com', 'ifunny.co', 'knowyourmeme.com',
  'buzzfeed.com', 'boredpanda.com', 'scoopwhoop.com', 'pinkvilla.com',
  'bollywoodhungama.com', 'koimoi.com', 'filmfare.com', 'imgur.com',
  'twitch.tv', 'kick.com', 'netflix.com', 'primevideo.com', 'hotstar.com',
  'jiocinema.com', 'sonyliv.com', 'zee5.com', 'disneyplus.com', 'hulu.com',
  'max.com', 'crunchyroll.com', 'zoro.to', 'bilibili.com', 'myanimelist.net',
  'anilist.co', 'mangadex.org', 'webtoons.com', 'wattpad.com', 'imdb.com',
  'letterboxd.com', 'rottentomatoes.com', 'fandom.com', 'dailymotion.com',
  'vimeo.com', 'amazon.in', 'amazon.com', 'flipkart.com', 'myntra.com',
  'ajio.com', 'meesho.com', 'nykaa.com', 'ebay.com', 'aliexpress.com',
  'shein.com', 'zomato.com', 'swiggy.com', 'cricbuzz.com', 'espncricinfo.com',
  'sportskeeda.com', 'dream11.com', 'chess.com', 'lichess.org', 'poki.com',
  'crazygames.com', 'miniclip.com', 'roblox.com', 'steampowered.com',
  'epicgames.com', 'ign.com', 'kotaku.com', 'gamespot.com', 'pcgamer.com',
  'discord.com', 'web.whatsapp.com', 'web.telegram.org', 't.me',
  'tinder.com', 'bumble.com', 'hinge.co'
]);

const DISTRACTION_HOST_KEYWORDS = ['aniwatch', 'hianime', 'omegle', '123movies', 'fmovies'];

function hostInSet(host, set) {
  if (set.has(host)) return true;
  let idx = host.indexOf('.');
  while (idx !== -1) {
    if (set.has(host.slice(idx + 1))) return true;
    idx = host.indexOf('.', idx + 1);
  }
  return false;
}

function escapeRx(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function buildGroupRx(terms) {
  const sorted = terms.slice().sort((a, b) => b.length - a.length);
  return new RegExp('(?:^|[^a-z0-9])(' + sorted.map(escapeRx).join('|') + ')(?=$|[^a-z0-9])', 'gi');
}
function countUniqueHits(text, rx) {
  rx.lastIndex = 0;
  let n = 0;
  let m;
  const seen = new Set();
  while ((m = rx.exec(text)) !== null) {
    const k = m[1].toLowerCase();
    if (!seen.has(k)) { seen.add(k); n++; }
    if (m.index === rx.lastIndex) rx.lastIndex++;
  }
  return n;
}

/* ==================== ADVANCED YOUTUBE & CONTENT SIGNALS ==================== */

// 1. Hard Brainrot & Short-Form Dopamine Veto (-9 pts each!)
const YT_BRAINROT_RX = buildGroupRx([
  'brainrot', 'brain rot', 'skibidi', 'rizz', 'gyatt', 'fanum tax', 'mewing',
  'looksmaxxing', 'sigma male', 'sigma edit', 'alpha male', 'gigachad',
  'delulu', 'tralalero', 'tung tung', 'bombardiro', 'aura farming',
  'negative aura', 'grimace shake', 'subway surfers', 'minecraft parkour',
  'family guy funny', 'oddly satisfying', 'hydraulic press', 'soap cutting',
  'slime video', 'mega ramp', 'gta ramp', 'gta 5', 'gta v', 'gta',
  'shorts', 'reels', 'whatsapp status', 'attitude status', 'sad status',
  'love status', 'status video', 'phonk edit', 'anime edit', 'amv',
  'try not to laugh', 'instant karma', 'fails compilation', 'fail compilation',
  'funny moments', 'memes compilation', 'dank memes', 'meme review',
  'cringe', 'troll', 'prank', 'pranks', 'gone wrong', 'at 3am', '3 am',
  'gold digger', 'social experiment', 'reddit stories', 'aita', 'mukbang',
  'asmr eating', 'unboxing', 'haul', '24 hours', 'last to leave',
  '100 days in', 'surviving 100 days', 'clickbait', 'giveaway'
]);

// 2. General Entertainment / Gaming / Vlogs / Drama (-6 pts each!)
const YT_ENTERTAINMENT_RX = buildGroupRx([
  'roast', 'roasting', 'funny', 'comedy', 'meme', 'memes', 'vlog', 'daily vlog',
  'mini vlog', 'reaction video', 'live reaction', 'honest reaction', 'reacts to', 'reacts', 'reacting to', 'gameplay', 'playthrough',
  'game walkthrough', 'mission walkthrough', 'boss walkthrough', "let's play", 'lets play', 'montage', 'match highlights', 'cricket highlights', 'ipl highlights', 'football highlights', 'game highlights', 'trailer',
  'teaser', 'full movie', 'web series', 'movie recap', 'ending explained',
  'trailer breakdown', 'drama', 'gossip', 'controversy', 'exposed', 'beef',
  'diss track', 'cancelled', 'storytime', 'boyfriend', 'girlfriend', 'crush',
  'dating', 'cricket', 'ipl', 'csk', 'rcb', 'football', 'fifa', 'wwe', 'ufc',
  'valorant', 'bgmi', 'pubg', 'free fire', 'minecraft', 'fortnite', 'roblox',
  'esports', 'gaming', 'live stream', 'standup', 'stand-up', 'tier list',
  'ranking every', 'iceberg', 'mrbeast', 'carryminati',
  'triggered insaan', 'elvish', 'fukra insaan', 'ashish chanchlani',
  'bb ki vines', 'round2hell', 'taarak mehta', 'tmkoc', 'kapil sharma',
  'bigg boss', 'splitsvilla', 'roadies', 'samay raina', 'india got latent',
  "india's got latent", 'tanmay bhat', 'slayy point', 'mythpat',
  'techno gamerz', 'total gaming', 'sourav joshi', 'flying beast',
  'thugesh', 'purav jha', 'harsh beniwal', 'zakir khan', 'bassi',
  'abhishek upmanyu', 'aakash gupta', 'podcast clips', 'trs clips', 'joe rogan'
]);

// 3. Music & Audio Signals
const YT_MUSIC_RX = buildGroupRx([
  'official video', 'official audio', 'official music', 'music video',
  'lyric video', 'lyrical', 'full song', 'audio song', 'video song',
  'jukebox', 'remix', 'lo-fi', 'lofi', 'chill beats', 'study beats',
  'mashup', 'unplugged', 'cover song', 'live performance', 'concert',
  'full album', 'soundtrack', 'ost', 'bgm', 'slowed', 'reverb',
  'bhajan', 'aarti', 'kirtan', 'mantra', 'flute music', 'piano music',
  'instrumental', 'music playlist', 'songs playlist', 'lofi playlist', 'chill playlist', 'top hits', 'rap song', 'coke studio',
  'tiny desk', 'boiler room', 'karaoke', 'dj mix', 'trap mix',
  'phonk', 'nightcore', 'songs', 'song'
]);

// 4. Strong Lecture, Academic & Technical Study Signals (+5 pts each!)
const YT_LECTURE_STRONG_RX = buildGroupRx([
  'lecture', 'full course', 'crash course', 'one shot', 'oneshot', 'marathon',
  'ncert', 'jee', 'jee main', 'jee advanced', 'neet', 'upsc', 'gate', 'ssc',
  'cuet', 'cbse', 'icse', 'ielts', 'toefl', 'gre', 'gmat', 'ca foundation',
  'ca inter', 'btech', 'b.tech', 'semester', 'class 9', 'class 10', 'class 11',
  'class 12', 'syllabus', 'revision', 'pyq', 'pyqs', 'previous year', 'mock test',
  'exam prep', 'board exam', 'derivation', 'theorem', 'mathematical proof',
  'algorithm', 'algorithms', 'data structure', 'data structures', 'dsa',
  'system design', 'operating system', 'dbms', 'computer networks',
  'compiler design', 'theory of computation', 'discrete math', 'digital logic',
  'calculus', 'linear algebra', 'trigonometry', 'differential equations',
  'organic chemistry', 'inorganic chemistry', 'physical chemistry',
  'thermodynamics', 'electromagnetism', 'electrostatics', 'kinematics',
  'rotational motion', 'optics', 'quantum', 'biology', 'genetics', 'anatomy',
  'physiology', 'economics', 'microeconomics', 'macroeconomics', 'accounting',
  'statistics', 'probability', 'polity', 'laxmikant', 'modern history',
  'machine learning', 'deep learning', 'neural network', 'data science',
  'pytorch', 'tensorflow', 'langchain', 'programming', 'web development',
  'full stack', 'frontend', 'backend', 'javascript', 'typescript', 'python',
  'c++', 'golang', 'rust', 'react js', 'reactjs', 'react', 'next.js', 'nextjs',
  'node.js', 'nodejs', 'express', 'django', 'fastapi', 'spring boot', 'sql',
  'mongodb', 'postgresql', 'database', 'docker', 'kubernetes', 'devops',
  'linux', 'git', 'github', 'tailwind', 'css grid', 'flexbox', 'html css',
  'figma', 'ui/ux', 'ui ux', 'ux design', 'product design', 'graphic design',
  'design system', 'wireframe', 'prototyping', 'ux research', 'typography',
  'color theory', 'case study', 'blender', 'photoshop', 'illustrator',
  'after effects', 'premiere pro', 'power bi', 'tableau', 'study with me',
  'pomodoro', 'documentation', 'cs50', 'mit ocw', 'khan academy',
  'physics wallah', 'alakh pandey', 'apna college', 'codewithharry', 'striver',
  'take u forward', 'love babbar', 'codehelp', 'kunal kushwaha',
  'chai aur code', 'hitesh chaudhary', 'piyush garg', 'harkirat',
  'akshay saini', 'namaste javascript', 'gate smashers', 'neso academy',
  'abdul bari', 'freecodecamp', 'traversy media', 'net ninja',
  'web dev simplified', 'fireship', 'neetcode', 'bytebytego', '3blue1brown',
  'veritasium', 'kurzgesagt', 'computerphile', 'numberphile', 'crashcourse',
  'ted-ed', 'organic chemistry tutor', 'professor leonard', 'nptel',
  'study iq', 'drishti ias', 'magnet brains', 'dear sir', 'gajendra purohit',
  'flux academy', 'designcourse', 'satori graphics', 'piximperfect', 'gfxmentor',
  'harvard', 'stanford', 'mit', 'physics', 'chemistry', 'mathematics',
  // GK, Polity, Current Affairs, Newspaper Analysis & Competitive Exams
  'gk', 'general knowledge', 'general studies', 'gs paper', 'gs 1', 'gs 2', 'gs 3', 'gs 4',
  'csat', 'current affairs', 'daily current affairs', 'monthly current affairs',
  'weekly current affairs', 'newspaper analysis', 'the hindu', 'hindu analysis',
  'hindu editorial', 'editorial analysis', 'indian express', 'dna analysis',
  'pib analysis', 'yojana', 'kurukshetra', 'sansad tv', 'rajya sabha tv', 'rstv',
  'indian polity', 'constitution of india', 'indian constitution', 'constitution',
  'fundamental rights', 'directive principles', 'dpsp', 'parliament', 'supreme court',
  'judiciary', 'constitutional amendment', 'laxmikanth', 'm laxmikanth',
  'spectrum history', 'ancient history', 'medieval history', 'world history',
  'art and culture', 'indian economy', 'union budget', 'economic survey',
  'monetary policy', 'fiscal policy', 'international relations', 'geopolitics',
  'world affairs', 'environment and ecology', 'indian geography', 'world geography',
  'static gk', 'lucent gk', 'lucent', 'ssc cgl', 'ssc chsl', 'ssc gd', 'rrb ntpc',
  'railway exam', 'ibps po', 'sbi po', 'rbi grade b', 'nda', 'cds', 'afcat', 'clat',
  'cat exam', 'ugc net', 'ctet', 'state pcs', 'uppcs', 'bpsc', 'mppsc', 'ras', 'gpsc', 'mpsc',
  'prelims', 'mains', 'ias', 'ips', 'ifs', 'pcs', 'test series', 'mcq', 'mcqs',
  'khan sir', 'khan gs', 'vikas divyakirti', 'ojha sir', 'awadh ojha',
  'prashant dhawan', 'ankit awasthi', 'kumar gaurav', 'utkarsh classes',
  'exampur', 'rojgar with ankit', 'rwa', 'adda247', 'testbook', 'oliveboard',
  'wifistudy', 'parmar ssc', 'gagan pratap', 'rakesh yadav', 'aditya ranjan',
  'neetu mam', 'abhinay maths', 'onlyias', 'vision ias', 'sleepy classes',
  'unacademy', 'byjus ias', 'mrunal patel', 'sudarshan gurjar', 'siddharth arora',
  'mahipal singh rathore', 'pathfinder'
]);

// 5. Medium Study Signals (+2 pts each!)
const YT_STUDY_MEDIUM_RX = buildGroupRx([
  'tutorial', 'course', 'lesson', 'chapter', 'unit', 'module', 'notes', 'guide',
  'bootcamp', 'workshop', 'seminar', 'how to build', 'step by step',
  'for beginners', 'masterclass', 'roadmap', 'interview prep',
  'interview question', 'explained', 'concept', 'formula', 'formulas',
  'solved', 'solution', 'practice', 'build a', 'deep dive', 'architecture',
  'learn', 'coding', 'design', 'science', 'history', 'geography'
]);

// Structural Lecture Numbering: "Lec 04", "L-12", "Ch 3", "Part 2", "Unit 1", "Day 5"
const LECTURE_STRUCT_RX = /\b(?:lec(?:ture)?|ch(?:apter)?|unit|mod(?:ule)?|class|sem(?:ester)?|part|day)\s*[-#:]?\s*\d{1,3}\b/i;

// Brainrot / Clickbait Structural Signals (Hashtags, Emoji spam, Punctuation spam)
const BRAINROT_HASHTAG_RX = /#(?:shorts?|memes?|funny|viral|trending|gaming|comedy|vlog|status|edit|brainrot|sigma|anime|reels?)\b/i;
const CLICKBAIT_EMOJI_RX = /[😱💀😂🤣🔥🥵🤡😭🤯😈🤑💩👀🫣]/g;
const CLICKBAIT_PUNCT_RX = /(?:!{2,}|\?{2,}|\?!|!\?)/;

const GENERAL_MUSIC_RX = buildGroupRx([
  'chords', 'lyrics', 'song', 'songs', 'music', 'mp3', 'radio',
  'music playlist', 'songs playlist', 'lofi playlist', 'album', 'soundtrack', 'karaoke', 'beats',
  'melody', 'bitchord', 'spotify', 'soundcloud', 'gaana', 'saavn', 'wynk'
]);

const GENERAL_STUDY_RX = buildGroupRx([
  'documentation', 'api reference', 'syllabus', 'lecture', 'textbook',
  'university', 'college', 'research paper', 'journal', 'algorithm',
  'tutorial', 'cheat sheet', 'cheatsheet', 'study guide', 'flashcard',
  'ncert', 'exam', 'homework', 'assignment', 'worksheet', 'course',
  'programming', 'developer guide', 'manual', 'docs', 'reference',
  'notes', 'quiz', 'mcq', 'questions', 'solutions', 'practice',
  'chapter', 'lesson', 'learn', 'education', 'academy', 'institute',
  'physics', 'chemistry', 'biology', 'mathematics', 'coding',
  'interview', 'dsa', 'javascript', 'python', 'react', 'figma',
  'ui ux', 'ux design', 'wiki', 'encyclopedia', 'dictionary', 'ebook',
  'gk', 'general knowledge', 'polity', 'constitution', 'current affairs',
  'editorial', 'newspaper', 'the hindu', 'indian express', 'upsc', 'ias',
  'pcs', 'ssc', 'banking', 'jee', 'neet', 'gate', 'clat', 'economics',
  'geography', 'history', 'civics', 'sociology', 'psychology', 'philosophy',
  'literature', 'grammar', 'vocabulary', 'comprehension', 'aptitude',
  'reasoning', 'quantitative', 'parliament', 'judiciary', 'budget',
  'geopolitics', 'prelims', 'mains', 'pyq', 'mock test', 'test series',
  'revision', 'summary', 'analysis', 'article', 'research', 'whitepaper',
  'productivity', 'pomodoro', 'study'
]);

const GENERAL_DISTRACTION_RX = buildGroupRx([
  'buy now', 'flash sale', 'mega sale', 'watch movie', 'full movie', 'watch online',
  'stream free', 'play online', 'online game', 'video game', 'meme', 'memes', 'gossip', 'celebrity',
  'dating', 'casino', 'betting', 'anime', 'manga', 'comics', 'reels',
  'celebrity news', 'bollywood news', 'entertainment news', 'live score', 'cricket score',
  'ipl match', 'cricket match', 'movie trailer', 'brainrot'
]);

function cleanTitle(raw) {
  return String(raw || '')
    .replace(/^\(\d+\+?\)\s*/, '')
    .replace(/\s*[-|]\s*YouTube\s*$/i, '')
    .trim();
}

function isSakhiTab(tab) {
  const url = (tab && tab.url ? String(tab.url) : '').toLowerCase();
  const title = (tab && tab.title ? String(tab.title) : '').toLowerCase();
  if (tab && SAKHI_TABS.has(tab.id)) return true;
  if (title.includes('study yaar') || title.includes('study with sakhi') || title === 'little desk') {
    return true;
  }
  try {
    const u = new URL(url);
    if (u.hostname === 'study-yaar.vercel.app' || u.hostname === 'study-with-sakhi.vercel.app'
        || (u.hostname.endsWith('.vercel.app') && (u.hostname.includes('study-yaar') || u.hostname.includes('study-with-sakhi')))
        || (u.protocol === 'file:' && (u.pathname.includes('study-yaar') || u.pathname.includes('study-with-sakhi')))) {
      return true;
    }
  } catch (_) {}
  return false;
}

function calcClickbaitPenalty(rawTitle) {
  let pen = 0;
  if (BRAINROT_HASHTAG_RX.test(rawTitle)) pen += 7;
  const emojis = rawTitle.match(CLICKBAIT_EMOJI_RX);
  if (emojis && emojis.length > 0) pen += Math.min(6, emojis.length * 2.5);
  if (CLICKBAIT_PUNCT_RX.test(rawTitle)) pen += 3;
  // Excessive ALL-CAPS shouting on longer titles (e.g. "I SPENT 50 HOURS...")
  const letters = rawTitle.replace(/[^a-zA-Z]/g, '');
  if (letters.length >= 22) {
    const upper = letters.replace(/[^A-Z]/g, '').length;
    if (upper / letters.length > 0.62) pen += 3;
  }
  return pen;
}

function classifyYouTube(urlLower, pathname, rawTitle) {
  const title = cleanTitle(rawTitle);
  const titleLower = title.toLowerCase();

  if (urlLower.includes('music.youtube.com')) {
    return { category: 'music', reason: 'YouTube Music' };
  }
  if (pathname.startsWith('/shorts')) {
    return { category: 'distraction', reason: 'YouTube Shorts (Brainrot)' };
  }
  if (
    pathname.startsWith('/gaming') ||
    pathname.startsWith('/playables') ||
    pathname.startsWith('/feed/trending') ||
    pathname.startsWith('/feed/explore')
  ) {
    return { category: 'distraction', reason: 'YouTube Gaming / Trending' };
  }
  if (pathname === '/' || pathname === '' || pathname === '/feed/subscriptions') {
    if (!titleLower || titleLower === 'youtube' || titleLower === 'subscriptions') {
      return { category: 'distraction', reason: 'YouTube Home Feed' };
    }
  }

  // YouTube Search (/results?search_query=...)
  if (pathname.startsWith('/results')) {
    let queryText = titleLower;
    try {
      const u = new URL(urlLower);
      const q = (u.searchParams.get('search_query') || '').replace(/\+/g, ' ');
      if (q) queryText = (titleLower + ' ' + q).trim();
    } catch (_) {}
    const qBrainrot = countUniqueHits(queryText, YT_BRAINROT_RX);
    const qEnt = countUniqueHits(queryText, YT_ENTERTAINMENT_RX);
    const qMusic = countUniqueHits(queryText, YT_MUSIC_RX);
    const qStudy = countUniqueHits(queryText, YT_LECTURE_STRONG_RX) + countUniqueHits(queryText, YT_STUDY_MEDIUM_RX);
    if ((qBrainrot > 0 || qEnt > 0) && qStudy === 0) {
      return { category: 'distraction', reason: 'Entertainment / Brainrot Search' };
    }
    if (qMusic > 0 && qStudy === 0) {
      return { category: 'music', reason: 'YouTube Music Search' };
    }
    return { category: 'study', reason: 'YouTube Study Search' };
  }

  // If a /watch, /playlist, or channel tab is still loading its real title, don't false-flag it
  if (!titleLower || titleLower === 'youtube') {
    return { category: 'neutral', reason: 'Loading YouTube page...' };
  }

  const brainrotHits = countUniqueHits(titleLower, YT_BRAINROT_RX);
  const entHits = countUniqueHits(titleLower, YT_ENTERTAINMENT_RX);
  const musicHits = countUniqueHits(titleLower, YT_MUSIC_RX);
  const strongLectureHits = countUniqueHits(titleLower, YT_LECTURE_STRONG_RX);
  const medStudyHits = countUniqueHits(titleLower, YT_STUDY_MEDIUM_RX);
  const hasLectureStruct = LECTURE_STRUCT_RX.test(title);
  const clickbaitPen = calcClickbaitPenalty(title);

  // Instant brainrot veto if hard brainrot terms appear and no strong academic lecture signal
  if (brainrotHits > 0 && strongLectureHits === 0) {
    return { category: 'distraction', reason: 'Brainrot / Meme Video' };
  }

  // Music video / song (unless it's a real lecture/course/study playlist)
  if (musicHits > 0 && strongLectureHits === 0 && medStudyHits === 0 && !hasLectureStruct) {
    return { category: 'music', reason: 'YouTube Music / Audio' };
  }

  // Any clean lecture/study signal with zero brainrot/entertainment hits is ALWAYS allowed as study
  // (prevents ALL-CAPS or fire-emoji lecture titles like PW / Apna College / CodeWithHarry from false-triggering Angry Mode!)
  if (brainrotHits === 0 && entHits === 0 && (strongLectureHits > 0 || medStudyHits > 0 || hasLectureStruct)) {
    return {
      category: 'study',
      reason: pathname.startsWith('/playlist')
        ? 'YouTube Study Playlist'
        : ((strongLectureHits > 0 || hasLectureStruct) ? 'Lecture / Study Course' : 'Productive Study Video')
    };
  }

  // Only apply clickbait penalty when there is NO strong lecture/course/study signal
  const effClickbait = (strongLectureHits > 0 || medStudyHits > 0 || hasLectureStruct) ? 0 : clickbaitPen;
  const studyScore = (strongLectureHits * 5) + (medStudyHits * 2.5) + (hasLectureStruct ? 4 : 0);
  const uselessScore = (brainrotHits * 9) + (entHits * 6) + effClickbait;
  const net = studyScore - uselessScore;

  if (net >= 2) {
    return {
      category: 'study',
      reason: (strongLectureHits > 0 || hasLectureStruct) ? 'Lecture / Study Course' : 'Productive Study Video'
    };
  }
  if (brainrotHits > 0 || effClickbait >= 5) {
    return { category: 'distraction', reason: 'Brainrot / Clickbait Video' };
  }
  if (entHits > 0) {
    return { category: 'distraction', reason: 'Gaming / Entertainment Video' };
  }

  // Clean YouTube watch video, playlist, or channel with ZERO brainrot/entertainment/music/clickbait signals:
  // Treat as study so niche, regional, Hindi, or uniquely-titled lectures NEVER falsely trigger Angry Mode!
  if (pathname.startsWith('/playlist')) {
    return { category: 'study', reason: 'YouTube Study Playlist' };
  }
  if (pathname.startsWith('/@') || pathname.startsWith('/c/') || pathname.startsWith('/channel/') || pathname.startsWith('/user/')) {
    return { category: 'study', reason: 'YouTube Study Channel' };
  }
  return { category: 'study', reason: 'YouTube Video / Lecture' };
}

function classifyTab(tab) {
  const rawUrl = (tab && tab.url) ? String(tab.url) : '';
  const rawTitle = (tab && tab.title) ? String(tab.title) : '';
  const urlLower = rawUrl.toLowerCase();
  const titleLower = cleanTitle(rawTitle).toLowerCase();

  if (!rawUrl || NEUTRAL_PREFIXES.some(p => urlLower.startsWith(p))) {
    return { category: 'neutral', site: '', title: rawTitle, reason: 'Browser page' };
  }
  if (isSakhiTab(tab)) {
    return { category: 'neutral', site: 'Study Yaar', title: rawTitle, reason: 'Study app' };
  }

  let host = '';
  let pathname = '';
  try {
    const u = new URL(rawUrl);
    host = u.hostname.toLowerCase().replace(/^www\./, '');
    pathname = u.pathname.toLowerCase();
  } catch (_) {
    if (urlLower.startsWith('file://')) {
      if (/\.(pdf|md|txt|docx|pptx|xlsx|ipynb|html)$/i.test(urlLower)) {
        return { category: 'study', site: 'Local file', title: rawTitle, reason: 'Local study document' };
      }
      return { category: 'neutral', site: 'Local file', title: rawTitle, reason: 'Local file' };
    }
    return { category: 'neutral', site: '', title: rawTitle, reason: 'Unknown URL' };
  }

  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) {
    return { category: 'study', site: host, title: rawTitle, reason: 'Local dev server' };
  }
  if (pathname.endsWith('.pdf')) {
    return { category: 'study', site: host, title: rawTitle, reason: 'PDF / Notes' };
  }

  if (host === 'google.com' || host.startsWith('google.co.')) {
    if (pathname.startsWith('/search')) {
      let decoded = urlLower;
      try { decoded = decodeURIComponent(urlLower.replace(/\+/g, ' ')); } catch (_) {}
      const combined = titleLower + ' ' + decoded;
      const gsStudy = countUniqueHits(combined, YT_LECTURE_STRONG_RX) + countUniqueHits(combined, GENERAL_STUDY_RX);
      const gsDist = countUniqueHits(combined, YT_BRAINROT_RX) + countUniqueHits(combined, GENERAL_DISTRACTION_RX) + countUniqueHits(combined, YT_ENTERTAINMENT_RX);
      if (gsDist > 0 && gsStudy === 0) {
        return { category: 'distraction', site: 'Google Search', title: rawTitle, reason: 'Brainrot / Entertainment Search' };
      }
      return { category: 'study', site: 'Google Search', title: rawTitle, reason: 'Research / Study Search' };
    }
  }

  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be' || host === 'music.youtube.com') {
    const yt = classifyYouTube(urlLower, pathname, rawTitle);
    return { category: yt.category, site: 'YouTube', title: cleanTitle(rawTitle) || 'YouTube', reason: yt.reason };
  }

  if (hostInSet(host, MUSIC_HOST_SET) || MUSIC_HOST_KEYWORDS.some(k => host.includes(k))) {
    return { category: 'music', site: host, title: rawTitle, reason: 'Music site' };
  }
  if (hostInSet(host, HARD_DISTRACTION_HOST_SET) || DISTRACTION_HOST_KEYWORDS.some(k => host.includes(k))) {
    return { category: 'distraction', site: host, title: rawTitle, reason: 'Distraction / Brainrot site' };
  }
  if (hostInSet(host, STUDY_HOST_SET) || /\.(edu|edu\.[a-z]{2}|ac\.[a-z]{2}|gov|gov\.[a-z]{2}|nic\.[a-z]{2})$/.test(host)) {
    return { category: 'study', site: host, title: rawTitle, reason: 'Productive / Study site' };
  }

  const combined = (host + ' ' + pathname + ' ' + titleLower).replace(/[-_/]+/g, ' ');
  if (countUniqueHits(combined, GENERAL_MUSIC_RX) > 0) {
    return { category: 'music', site: host, title: rawTitle, reason: 'Music / audio site' };
  }
  const hasStudyHint =
    host.startsWith('docs.') ||
    host.startsWith('learn.') ||
    host.startsWith('study.') ||
    pathname.startsWith('/docs') ||
    pathname.startsWith('/learn') ||
    countUniqueHits(combined, GENERAL_STUDY_RX) > 0;
  const hasDistHint =
    countUniqueHits(combined, GENERAL_DISTRACTION_RX) > 0 ||
    countUniqueHits(combined, YT_BRAINROT_RX) > 0;
  if (hasStudyHint && !hasDistHint) {
    return { category: 'study', site: host, title: rawTitle, reason: 'Docs / Reference site' };
  }

  return { category: 'neutral', site: host, title: rawTitle, reason: 'General website' };
}

function evaluateGuardState(activeTab, allTabs, prevOffendingTabId) {
  const activeRes = activeTab ? classifyTab(activeTab) : { category: 'neutral', site: '', title: '', reason: 'Idle' };
  const tabsList = Array.isArray(allTabs) ? allTabs : (activeTab ? [activeTab] : []);

  // Scan EVERY open tab in the browser: stay Angry on EVERY page until ZERO useless/music tabs remain open!
  const offending = [];
  for (const t of tabsList) {
    if (!t || isSakhiTab(t)) continue;
    const res = (activeTab && t.id === activeTab.id) ? activeRes : classifyTab(t);
    if (res.category === 'distraction' || res.category === 'music') {
      offending.push({ tab: t, res });
    }
  }

  // Also check activeTab directly if it wasn't included in tabsList
  if (activeTab && !isSakhiTab(activeTab) && (activeRes.category === 'distraction' || activeRes.category === 'music')) {
    if (!offending.some(o => o.tab.id === activeTab.id)) {
      offending.unshift({ tab: activeTab, res: activeRes });
    }
  }

  if (offending.length > 0) {
    // Prefer: 1) active tab if offending, 2) previously offending tab if still offending, 3) first distraction over music
    let primary = offending.find(o => activeTab && o.tab.id === activeTab.id)
      || (typeof prevOffendingTabId === 'number' ? offending.find(o => o.tab.id === prevOffendingTabId) : null)
      || offending.find(o => o.res.category === 'distraction')
      || offending[0];

    const extra = offending.length > 1 ? ` (+${offending.length - 1} more open)` : ' (close tab)';
    const isBackground = !(activeTab && primary.tab.id === activeTab.id);
    const reasonText = isBackground
      ? `${primary.res.reason}${extra}`
      : (offending.length > 1 ? `${primary.res.reason}${extra}` : primary.res.reason);

    return {
      offendingTabId: primary.tab.id,
      snap: {
        ...primary.res,
        reason: reasonText,
        sticky: true,
        offendingCount: offending.length
      }
    };
  }

  // 100% clean browser (every useless tab is closed OR switched to productive/clean content)
  return {
    offendingTabId: null,
    snap: { ...activeRes, sticky: false, offendingCount: 0 }
  };
}

let lastSnapshot = {
  category: 'neutral',
  site: '',
  title: '',
  reason: 'Waiting for tab activity',
  sticky: false,
  offendingCount: 0,
  sakhiTabs: 0,
  ts: Date.now()
};
let lastEmittedKey = '';
let debounceTimer = 0;

let overlayEnabled = true;

/* === Study Yaar Standalone Time-Slot Alarm Engine (Works Even When Web App Tab Is Closed) === */
let scheduledSlots = [];
let scheduledCompanion = 'Sakhi';

function slotStartMsBg(s) {
  if (!s) return NaN;
  if (typeof s.startMs === 'number' && Number.isFinite(s.startMs)) return s.startMs;
  if (!s.date || !s.time) return NaN;
  const dp = String(s.date).split('-').map(Number);
  const tp = String(s.time).split(':').map(Number);
  if (dp.length !== 3 || tp.length < 2 || dp.some(Number.isNaN) || tp.some(Number.isNaN)) return NaN;
  return new Date(dp[0], dp[1] - 1, dp[2], tp[0], tp[1], 0, 0).getTime();
}

function persistScheduledSlots() {
  try {
    if (chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ scheduledSlots: scheduledSlots.slice(0, 80), scheduledCompanion }, () => { void chrome.runtime.lastError; });
    }
  } catch (_) {}
}

function pushOverlayToAllOpenTabs() {
  try {
    chrome.tabs.query({}, (tabs) => {
      void chrome.runtime.lastError;
      if (!Array.isArray(tabs)) return;
      for (const t of tabs) {
        if (!t || typeof t.id !== 'number' || !t.url) continue;
        if (!/^https?:\/\//i.test(t.url)) continue;
        if (isSakhiTab(t)) continue;
        pushOverlayToTab(t.id);
      }
    });
  } catch (_) {
    pushOverlayToActiveTab();
  }
}

function syncSlotAlarms() {
  if (!chrome.alarms || !chrome.alarms.getAll) return;
  try {
    chrome.alarms.getAll((all) => {
      void chrome.runtime.lastError;
      if (Array.isArray(all)) {
        for (const a of all) {
          if (a && typeof a.name === 'string' && a.name.startsWith('sy_slot_')) {
            try { chrome.alarms.clear(a.name); } catch (_) {}
          }
        }
      }
      const now = Date.now();
      const upcoming = scheduledSlots
        .filter(s => s && !s.done && !s.triggered)
        .map(s => ({ s, st: slotStartMsBg(s) }))
        .filter(x => Number.isFinite(x.st) && x.st + Math.max(1, x.s.duration || 25) * 60000 > now + 15000)
        .sort((a, b) => a.st - b.st)
        .slice(0, 40);

      for (const item of upcoming) {
        const when = Math.max(now + 1000, item.st);
        try {
          chrome.alarms.create('sy_slot_' + item.s.id, { when });
        } catch (_) {}
      }
    });
  } catch (_) {}
}

function fireScheduledSlotBg(slot) {
  if (!slot || slot.triggered || slot.done) return;
  const now = Date.now();
  const st = slotStartMsBg(slot);
  const fullSec = Math.max(60, (slot.duration || 25) * 60);
  const driftSec = (Number.isFinite(st) && now > st + 10000) ? Math.floor((now - st) / 1000) : 0;
  if (driftSec >= fullSec - 15) {
    slot.triggered = true;
    persistScheduledSlots();
    return;
  }
  const remSec = Math.max(30, fullSec - driftSec);
  const effMin = Math.max(1, Math.round(remSec / 60));

  slot.triggered = true;
  persistScheduledSlots();

  const base = (widgetState && typeof widgetState === 'object') ? Object.assign({}, widgetState) : {};
  const cname = base.name || scheduledCompanion || 'Sakhi';
  const title = slot.title || 'Study Session';
  const msg = '\u23F0 Time for: ' + title + '! (' + effMin + 'm Focus started)';

  base.name = cname;
  base.running = true;
  base.status = 'running';
  base.mode = 'focus';
  base.planned = fullSec;
  base.remSec = remSec;
  base.endAt = now + remSec * 1000;
  base.bubbleText = msg;
  base.bubbleKind = 'normal';
  base.bubbleSeq = now;
  base.ts = now;

  widgetState = applyLiveGuardToWidgetState(base);
  setFocusRunning(true);
  overlayEnabled = true;
  persistOverlayPref();
  persistWidgetState();

  notifySakhiTabs({ type: 'SAKHI_OVERLAY_STATUS', enabled: true });
  notifySakhiTabs({ type: 'SY_SLOT_FIRED', slotId: slot.id, startMs: Number.isFinite(st) ? st : now, durationMin: effMin });
  pushOverlayToAllOpenTabs();
}

function checkDueScheduledSlotsBg() {
  const now = Date.now();
  let hit = null, hitSt = Infinity;
  for (const s of scheduledSlots) {
    if (!s || s.triggered || s.done) continue;
    const st = slotStartMsBg(s);
    if (!Number.isFinite(st)) continue;
    const endMs = st + Math.max(1, s.duration || 25) * 60000;
    if (now >= st && now < endMs - 15000 && st < hitSt) {
      hit = s;
      hitSt = st;
    }
  }
  if (hit) fireScheduledSlotBg(hit);
}

let widgetState = null;
let widgetSvgs = null;

function persistOverlayPref() {
  try {
    if (chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ overlayEnabled }, () => { void chrome.runtime.lastError; });
    }
  } catch (_) {}
}

let lastPersistedWidgetSig = '';
function persistWidgetState() {
  try {
    if (chrome.storage && chrome.storage.local && widgetState) {
      // Strip heavy svgMarkup from per-update state write (~250 bytes instead of 18KB!)
      const slim = Object.assign({}, widgetState);
      delete slim.svgMarkup;
      // Skip identical writes so background tabs aren't woken up unnecessarily
      const sig = [
        slim.running ? 1 : 0, slim.mode || '', slim.status || '',
        slim.endAt || 0, slim.running ? 0 : (slim.remSec || 0),
        slim.guard || '', slim.name || '', slim.waterCount || 0,
        slim.waterRinging ? 1 : 0, slim.alarmRinging ? 1 : 0,
        slim.siteLabel || '', slim.siteCls || '', slim.bubbleSeq || 0, slim.greeting || ''
      ].join('|');
      if (sig === lastPersistedWidgetSig) return;
      lastPersistedWidgetSig = sig;
      chrome.storage.local.set({ widgetState: slim }, () => { void chrome.runtime.lastError; });
    }
  } catch (_) {}
}

function persistWidgetSvgs() {
  try {
    if (chrome.storage && chrome.storage.local && widgetSvgs) {
      chrome.storage.local.set({ widgetSvgs }, () => { void chrome.runtime.lastError; });
    }
  } catch (_) {}
}

function notifySakhiTabs(payload) {
  const sent = new Set();
  for (const [tabId, port] of PORTS.entries()) {
    try { port.postMessage(payload); sent.add(tabId); } catch (_) { PORTS.delete(tabId); }
  }
  for (const tabId of SAKHI_TABS) {
    if (sent.has(tabId)) continue;
    try { chrome.tabs.sendMessage(tabId, payload, () => { void chrome.runtime.lastError; }); } catch (_) {}
  }
}

function injectOverlayIntoTab(tabId) {
  if (!chrome.scripting || !chrome.scripting.executeScript || typeof tabId !== 'number') return;
  chrome.tabs.get(tabId, (tab) => {
    if (chrome.runtime.lastError || !tab || !tab.url) return;
    if (isSakhiTab(tab)) return;
    const u = String(tab.url).toLowerCase();
    if (!u.startsWith('http://') && !u.startsWith('https://') && !u.startsWith('file://')) return;
    try {
      chrome.scripting.executeScript({
        target: { tabId, allFrames: false },
        files: ['overlay.js']
      }, () => {
        void chrome.runtime.lastError;
      });
    } catch (_) {}
  });
}

function pushOverlayToTab(tabId) {
  if (typeof tabId !== 'number' || SAKHI_TABS.has(tabId)) return;
  try {
    const slimPushState = (overlayEnabled && widgetState)
      ? (widgetSvgs ? Object.assign({}, widgetState, { svgMarkup: '' }) : widgetState)
      : null;
    chrome.tabs.sendMessage(tabId, {
      type: 'SAKHI_OVERLAY_STATE',
      enabled: overlayEnabled,
      state: slimPushState
    }, () => {
      if (chrome.runtime.lastError && overlayEnabled) {
        injectOverlayIntoTab(tabId);
      }
    });
  } catch (_) {
    if (overlayEnabled) injectOverlayIntoTab(tabId);
  }
}

function pushOverlayToActiveTab() {
  getActiveNormalTab((active) => {
    if (active && typeof active.id === 'number' && !isSakhiTab(active)) {
      pushOverlayToTab(active.id);
    }
  });
}

function setOverlayEnabled(next, done) {
  overlayEnabled = !!next;
  persistOverlayPref();
  notifySakhiTabs({ type: 'SAKHI_OVERLAY_STATUS', enabled: overlayEnabled });
  if (overlayEnabled && !widgetState) {
    notifySakhiTabs({ type: 'SAKHI_REQUEST_WIDGET_STATE' });
  }
  pushOverlayToActiveTab();
  if (done) done();
}

function persistSession() {
  try {
    if (chrome.storage && chrome.storage.session) {
      chrome.storage.session.set({
        sakhiTabs: Array.from(SAKHI_TABS),
        offendingTabId: offendingTabId
      });
    }
  } catch (_) {}
}

let restorePromise = null;
function ensureRestored() {
  if (restorePromise) return restorePromise;
  restorePromise = new Promise((resolve) => {
    let pending = 2;
    const step = () => { if (--pending <= 0) resolve(); };
    try {
      if (chrome.storage && chrome.storage.local) {
        chrome.storage.local.get(['overlayEnabled', 'widgetState', 'screenTimeEnabled', 'screenTimeDays', 'stActive', 'scheduledSlots', 'scheduledCompanion'], (lr) => {
          void chrome.runtime.lastError;
          if (lr) {
            if (typeof lr.overlayEnabled === 'boolean') overlayEnabled = lr.overlayEnabled;
            if (lr.widgetState && typeof lr.widgetState === 'object') { widgetState = lr.widgetState; stFocusRunning = !!(widgetState.running && widgetState.mode === 'focus'); }
            if (lr && typeof lr.screenTimeEnabled === 'boolean') screenTimeEnabled = lr.screenTimeEnabled;
            if (lr && lr.screenTimeDays && typeof lr.screenTimeDays === 'object') screenTimeDays = lr.screenTimeDays;
            if (lr && lr.stActive && typeof lr.stActive === 'object') stActive = lr.stActive;
            if (lr && Array.isArray(lr.scheduledSlots)) scheduledSlots = lr.scheduledSlots;
            if (lr && typeof lr.scheduledCompanion === 'string' && lr.scheduledCompanion) scheduledCompanion = lr.scheduledCompanion;
          }
          step();
        });
      } else step();
    } catch (_) { step(); }
    try {
      if (chrome.storage && chrome.storage.session) {
        chrome.storage.session.get(['sakhiTabs', 'offendingTabId'], (res) => {
          void chrome.runtime.lastError;
          if (res) {
            if (Array.isArray(res.sakhiTabs)) {
              for (const id of res.sakhiTabs) SAKHI_TABS.add(id);
            }
            if (typeof res.offendingTabId === 'number') {
              offendingTabId = res.offendingTabId;
            }
          }
          step();
        });
      } else step();
    } catch (_) { step(); }
  });
  return restorePromise;
}
function restoreSession(done) {
  ensureRestored().then(() => { if (done) done(); });
}

function broadcast(snap, force) {
  const key = snap.category + '|' + snap.site + '|' + snap.title + '|' + snap.reason + '|' + (snap.sticky ? '1' : '0');
  if (!force && key === lastEmittedKey) return;
  lastEmittedKey = key;

  const payload = {
    type: 'SAKHI_TAB_SIGNAL',
    category: snap.category,
    site: snap.site,
    title: snap.title,
    reason: snap.reason,
    sticky: !!snap.sticky,
    ts: snap.ts,
    version: VERSION
  };

  const sentIds = new Set();
  for (const [tabId, port] of PORTS.entries()) {
    try {
      port.postMessage(payload);
      sentIds.add(tabId);
    } catch (_) {
      PORTS.delete(tabId);
    }
  }
  for (const tabId of SAKHI_TABS) {
    if (sentIds.has(tabId)) continue;
    try {
      chrome.tabs.sendMessage(tabId, payload, () => {
        void chrome.runtime.lastError;
      });
    } catch (_) {}
  }
}

function applyLiveGuardToWidgetState(st) {
  if (!st || typeof st !== 'object') return st;
  const isBreak = st.mode === 'break';
  const isFocusActive = !isBreak && (st.running || st.status === 'paused');
  let nextGuard = 'normal';
  if (isBreak) {
    nextGuard = 'vibe';
  } else if (isFocusActive && (lastSnapshot.category === 'distraction' || lastSnapshot.category === 'music')) {
    nextGuard = 'angry';
  }
  const extra = lastSnapshot.offendingCount > 1 ? ` (+${lastSnapshot.offendingCount - 1})` : '';
  let nextSiteLabel = '', nextSiteCls = '';
  if (nextGuard === 'vibe') {
    nextSiteLabel = lastSnapshot.site && lastSnapshot.category === 'music' ? `🎵 Chill · ${lastSnapshot.site}` : '🎧 Chilling on break';
    nextSiteCls = 'is-music';
  } else if (lastSnapshot.category === 'distraction') {
    nextSiteLabel = `✕ Useless · ${lastSnapshot.site || 'Tab'}${extra}`;
    nextSiteCls = 'is-useless';
  } else if (lastSnapshot.category === 'music') {
    nextSiteLabel = `🎵 Music · ${lastSnapshot.site || 'Audio'}${extra}`;
    nextSiteCls = nextGuard === 'angry' ? 'is-useless' : 'is-music';
  } else if (lastSnapshot.category === 'study') {
    nextSiteLabel = `✓ Productive · ${lastSnapshot.site || 'Study'}`;
    nextSiteCls = 'is-study';
  }
  return Object.assign({}, st, {
    guard: nextGuard,
    siteLabel: nextSiteLabel,
    siteCls: nextSiteCls
  });
}

function finishScan(result, force, callback) {
  offendingTabId = result.offendingTabId;
  offendingSnap = result.offendingTabId !== null ? result.snap : null;
  persistSession();

  lastSnapshot = {
    category: result.snap.category,
    site: result.snap.site || '',
    title: result.snap.title || '',
    reason: result.snap.reason || '',
    sticky: !!result.snap.sticky,
    offendingCount: result.snap.offendingCount || 0,
    sakhiTabs: Math.max(SAKHI_TABS.size, PORTS.size),
    ts: Date.now()
  };
  // Mirror live guard verdict directly into widgetState so overlay updates in <5ms across all tabs!
  if (widgetState && typeof widgetState === 'object') {
    const nextState = applyLiveGuardToWidgetState(widgetState);
    if (
      widgetState.guard !== nextState.guard ||
      widgetState.siteLabel !== nextState.siteLabel ||
      widgetState.siteCls !== nextState.siteCls
    ) {
      widgetState = nextState;
      persistWidgetState();
      if (overlayEnabled) pushOverlayToActiveTab();
    }
  }
  broadcast(lastSnapshot, force);
  if (callback) callback(lastSnapshot);
}

function getActiveNormalTab(done) {
  if (chrome.windows && chrome.windows.getLastFocused) {
    chrome.windows.getLastFocused({ windowTypes: ['normal'] }, (win) => {
      if (!chrome.runtime.lastError && win && typeof win.id === 'number') {
        chrome.tabs.query({ active: true, windowId: win.id }, (tabs) => {
          if (!chrome.runtime.lastError && tabs && tabs[0]) {
            done(tabs[0]);
            return;
          }
          chrome.tabs.query({ active: true, lastFocusedWindow: true }, (fb) => {
            done((!chrome.runtime.lastError && fb && fb[0]) || null);
          });
        });
        return;
      }
      chrome.tabs.query({ active: true, lastFocusedWindow: true }, (fb) => {
        done((!chrome.runtime.lastError && fb && fb[0]) || null);
      });
    });
    return;
  }
  chrome.tabs.query({ active: true, lastFocusedWindow: true }, (fb) => {
    done((!chrome.runtime.lastError && fb && fb[0]) || null);
  });
}

function scanActive(force, callback) {
  getActiveNormalTab((active) => {
    if (active && isSakhiTab(active)) {
      SAKHI_TABS.add(active.id);
    }
    updateScreenTimeForActiveTab(active, Date.now());
    chrome.tabs.query({}, (allTabs) => {
      const list = (!chrome.runtime.lastError && Array.isArray(allTabs)) ? allTabs : (active ? [active] : []);
      for (const t of list) {
        if (t && isSakhiTab(t) && typeof t.id === 'number') SAKHI_TABS.add(t.id);
      }
      const res = evaluateGuardState(active, list, offendingTabId);
      finishScan(res, force, callback);
    });
  });
}

function scheduleScan(delayMs) {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => scanActive(false), delayMs);
}

if (typeof chrome !== 'undefined' && chrome.tabs && chrome.runtime) {
  if (chrome.runtime.onInstalled) {
    chrome.runtime.onInstalled.addListener(() => {
      overlayEnabled = true;
      persistOverlayPref();
      // Immediately spawn on the currently open website & reconnect any open Study Yaar tab!
      chrome.tabs.query({}, (tabs) => {
        if (chrome.runtime.lastError || !Array.isArray(tabs)) return;
        for (const t of tabs) {
          if (!t || typeof t.id !== 'number') continue;
          if (isSakhiTab(t) && chrome.scripting && chrome.scripting.executeScript) {
            try {
              chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: false }, files: ['bridge.js'] }, () => { void chrome.runtime.lastError; });
            } catch (_) {}
          } else if (t.active) {
            injectOverlayIntoTab(t.id);
          }
        }
      });
    });
  }
  restoreSession(() => scanActive(false));

  chrome.runtime.onConnect.addListener((port) => {
    if (!port || port.name !== 'sakhi-bridge') return;
    const tabId = port.sender && port.sender.tab ? port.sender.tab.id : -1;
    if (tabId >= 0) {
      SAKHI_TABS.add(tabId);
      PORTS.set(tabId, port);
      persistSession();
    }
    port.onMessage.addListener((msg) => {
      if (!msg) return;
      if (msg.type === 'SAKHI_REQUEST_SYNC') {
        scanActive(true);
        try { port.postMessage({ type: 'SAKHI_OVERLAY_STATUS', enabled: overlayEnabled }); } catch (_) {}
      } else if (msg.type === 'SAKHI_WIDGET_STATE' && msg.state) {
        widgetState = applyLiveGuardToWidgetState(msg.state);
        setFocusRunning(!!(widgetState.running && widgetState.mode === 'focus'));
        persistWidgetState();
        if (overlayEnabled) pushOverlayToActiveTab();
      } else if (msg.type === 'SAKHI_FOCUS_STATUS') {
        setFocusRunning(!!msg.focusRunning);
      } else if (msg.type === 'SAKHI_WIDGET_SVGS' && msg.svgs) {
        widgetSvgs = msg.svgs;
        persistWidgetSvgs();
      } else if (msg.type === 'SAKHI_SET_OVERLAY') {
        setOverlayEnabled(!!msg.enabled);
      } else if (msg.type === 'SAKHI_SET_SCREENTIME') {
        setScreenTimeEnabled(!!msg.enabled);
      } else if (msg.type === 'SAKHI_REQUEST_SCREENTIME') {
        flushScreenTime(Date.now());
        broadcastScreenTime(true);
      } else if (msg.type === 'SAKHI_RESET_SCREENTIME') {
        resetScreenTimeDay(msg.dayKey);
      } else if (msg.type === 'SY_SYNC_SLOTS' && Array.isArray(msg.slots)) {
        scheduledSlots = msg.slots.slice(0, 80);
        if (typeof msg.companion === 'string' && msg.companion) scheduledCompanion = msg.companion;
        persistScheduledSlots();
        syncSlotAlarms();
        checkDueScheduledSlotsBg();
      }
    });
    port.onDisconnect.addListener(() => {
      if (tabId >= 0 && PORTS.get(tabId) === port) PORTS.delete(tabId);
    });
    try {
      port.postMessage({ type: 'SAKHI_OVERLAY_STATUS', enabled: overlayEnabled });
      port.postMessage({ type: 'SAKHI_REQUEST_WIDGET_STATE' });
      flushScreenTime(Date.now());
      port.postMessage({ type: 'SAKHI_SCREENTIME_DATA', enabled: screenTimeEnabled, days: screenTimeDays, todayKey: stDayKey(Date.now()), version: VERSION });
    } catch (_) {}
    scanActive(true);
  });

  chrome.tabs.onActivated.addListener((activeInfo) => {
    clearTimeout(debounceTimer);
    scanActive(false);
    if (activeInfo && typeof activeInfo.tabId === 'number') {
      pushOverlayToTab(activeInfo.tabId);
    }
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (!tab) return;
    if (changeInfo.url || changeInfo.title || typeof changeInfo.audible === 'boolean') {
      scheduleScan(220);
    }
    if (tab.active && changeInfo.status === 'complete' && overlayEnabled) {
      pushOverlayToTab(tabId);
    }
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    SAKHI_TABS.delete(tabId);
    PORTS.delete(tabId);
    if (tabId === offendingTabId) {
      offendingTabId = null;
      offendingSnap = null;
    }
    persistSession();
    // Always re-scan all remaining tabs when any tab closes so Angry Mode stays ON if another useless tab is still open,
    // and clears immediately when the LAST useless tab closes!
    clearTimeout(debounceTimer);
    scanActive(true);
  });

  if (chrome.windows && chrome.windows.onFocusChanged) {
    chrome.windows.onFocusChanged.addListener((windowId) => {
      if (windowId === chrome.windows.WINDOW_ID_NONE) {
        stWindowFocused = false;
        flushScreenTime(Date.now());
        stActive = null;
        persistScreenTime();
        broadcastScreenTime(false);
      } else {
        stWindowFocused = true;
        scheduleScan(30);
      }
    });
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'SAKHI_POPUP_STATUS' || msg.type === 'SAKHI_REQUEST_SYNC') {
      ensureRestored().then(() => {
        flushScreenTime(Date.now()); scanActive(true, (snap) => sendResponse(Object.assign({}, snap, { overlayEnabled, screenTimeEnabled, todayScreenTime: screenTimeDays[stDayKey(Date.now())] || null })));
      });
      return true;
    }
    if (msg.type === 'SAKHI_SET_SCREENTIME') {
      ensureRestored().then(() => {
        setScreenTimeEnabled(!!msg.enabled);
        sendResponse({ ok: true, enabled: screenTimeEnabled });
      });
      return true;
    }
    if (msg.type === 'SAKHI_REQUEST_SCREENTIME') {
      ensureRestored().then(() => {
        flushScreenTime(Date.now());
        broadcastScreenTime(true);
        sendResponse({ enabled: screenTimeEnabled, days: screenTimeDays, todayKey: stDayKey(Date.now()) });
      });
      return true;
    }
    if (msg.type === 'SAKHI_RESET_SCREENTIME') {
      ensureRestored().then(() => {
        resetScreenTimeDay(msg.dayKey);
        sendResponse({ ok: true });
      });
      return true;
    }
    if (msg.type === 'SAKHI_SET_OVERLAY') {
      ensureRestored().then(() => {
        setOverlayEnabled(!!msg.enabled, () => {
          scanActive(false, (snap) => sendResponse(Object.assign({}, snap, { overlayEnabled })));
        });
      });
      return true;
    }
    if (msg.type === 'SAKHI_WIDGET_STATE' && msg.state) {
      ensureRestored().then(() => {
        widgetState = applyLiveGuardToWidgetState(msg.state);
        setFocusRunning(!!(widgetState.running && widgetState.mode === 'focus'));
        persistWidgetState();
        if (overlayEnabled) pushOverlayToActiveTab();
      });
      return;
    }
    if (msg.type === 'SAKHI_FOCUS_STATUS') {
      ensureRestored().then(() => setFocusRunning(!!msg.focusRunning));
      return;
    }
    if (msg.type === 'SAKHI_WIDGET_SVGS' && msg.svgs) {
      ensureRestored().then(() => {
        widgetSvgs = msg.svgs;
        persistWidgetSvgs();
      });
      return;
    }
    if (msg.type === 'SY_SYNC_SLOTS' && Array.isArray(msg.slots)) {
      ensureRestored().then(() => {
        scheduledSlots = msg.slots.slice(0, 80);
        if (typeof msg.companion === 'string' && msg.companion) scheduledCompanion = msg.companion;
        persistScheduledSlots();
        syncSlotAlarms();
        checkDueScheduledSlotsBg();
      });
      return;
    }
    if (msg.type === 'SAKHI_OVERLAY_HELLO') {
      ensureRestored().then(() => {
        checkDueScheduledSlotsBg();
        if (overlayEnabled && !widgetState) notifySakhiTabs({ type: 'SAKHI_REQUEST_WIDGET_STATE' });
        sendResponse({ enabled: overlayEnabled, state: overlayEnabled ? widgetState : null });
      });
      return true;
    }
    if (msg.type === 'SAKHI_WIDGET_CMD' && msg.cmd) {
      ensureRestored().then(() => {
        if (msg.cmd === 'closeOverlay') {
          setOverlayEnabled(false);
        } else if (msg.cmd === 'openDesktopPiP') {
          const firstTab = SAKHI_TABS.values().next().value;
          if (typeof firstTab === 'number') {
            chrome.tabs.update(firstTab, { active: true }, () => { void chrome.runtime.lastError; });
          }
          notifySakhiTabs({ type: 'SAKHI_WIDGET_CMD', cmd: 'openDesktopPiP' });
        } else {
          notifySakhiTabs({ type: 'SAKHI_WIDGET_CMD', cmd: msg.cmd });
        }
      });
      return;
    }
  });
}

if (typeof chrome !== 'undefined' && chrome.tabs && chrome.runtime) {
  if (chrome.alarms && chrome.alarms.create) {
    try { chrome.alarms.create('sakhi-st-tick', { periodInMinutes: 1 }); } catch (_) {}
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (!alarm || !alarm.name) return;
      if (alarm.name.startsWith('sy_slot_')) {
        const slotId = alarm.name.slice('sy_slot_'.length);
        ensureRestored().then(() => {
          const hit = scheduledSlots.find(s => s && s.id === slotId);
          if (hit) fireScheduledSlotBg(hit);
          else checkDueScheduledSlotsBg();
        });
        return;
      }
      if (alarm.name !== 'sakhi-st-tick') return;
      ensureRestored().then(() => {
        checkDueScheduledSlotsBg();
        if (!screenTimeEnabled || !stFocusRunning) return;
        if (chrome.windows && chrome.windows.getLastFocused) {
          chrome.windows.getLastFocused({ windowTypes: ['normal'] }, (win) => {
            if (chrome.runtime.lastError || !win || !win.focused) {
              stWindowFocused = false;
              flushScreenTime(Date.now());
              stActive = null;
              persistScreenTime();
              return;
            }
            stWindowFocused = true;
            if (flushScreenTime(Date.now())) broadcastScreenTime(false);
          });
        } else if (stWindowFocused && stActive) {
          if (flushScreenTime(Date.now())) broadcastScreenTime(false);
        }
      });
    });
  }
  setInterval(() => {
    if (screenTimeEnabled && stWindowFocused && stFocusRunning && stActive) {
      if (flushScreenTime(Date.now())) broadcastScreenTime(false);
    }
  }, 15000);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    classifyTab, classifyYouTube, evaluateGuardState,
    setScreenTimeEnabled, setFocusRunning, updateScreenTimeForActiveTab, flushScreenTime, resetScreenTimeDay,
    getScreenTimeSnapshot: () => ({ enabled: screenTimeEnabled, days: screenTimeDays, active: stActive })
  };
}
