import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets');

const USERNAME = 'aniketlab';
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';

const UI_FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO_FONT = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

const THEMES = {
  light: {
    canvas: '#ffffff',
    cardBg: '#ffffff',
    subCardBg: '#f6f8fa',
    pillBg: '#f3f4f6',
    border: '#d0d7de',
    subtleBorder: '#e5e7eb',
    textMain: '#1f2328',
    textSecondary: '#4b5563',
    textMuted: '#656d76',
    accent: '#059669',
    accentSoft: 'rgba(16, 185, 129, 0.10)',
    accentBorder: 'rgba(5, 150, 105, 0.25)',
    heatEmpty: '#ebedf0',
    heatL1: '#a7f3d0',
    heatL2: '#34d399',
    heatL3: '#10b981',
    heatL4: '#047857'
  },
  dark: {
    canvas: '#0d1117',
    cardBg: '#161b22',
    subCardBg: '#0d1117',
    pillBg: '#21262d',
    border: '#30363d',
    subtleBorder: '#262c36',
    textMain: '#f0f6fc',
    textSecondary: '#c9d1d9',
    textMuted: '#8b949e',
    accent: '#34d399',
    accentSoft: 'rgba(52, 211, 153, 0.12)',
    accentBorder: 'rgba(52, 211, 153, 0.28)',
    heatEmpty: '#21262d',
    heatL1: '#064e3b',
    heatL2: '#047857',
    heatL3: '#10b981',
    heatL4: '#34d399'
  }
};

function escXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatBytesLabel(bytes) {
  const b = Number(bytes) || 0;
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
}

function formatCompactNum(n) {
  const num = Number(n) || 0;
  if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(num);
}

async function fetchGitHubProfileData() {
  if (!TOKEN) {
    throw new Error('GITHUB_TOKEN (or GH_TOKEN) environment variable is required.');
  }

  const query = `
    query($login: String!) {
      user(login: $login) {
        name
        login
        location
        followers { totalCount }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
          totalCount
          nodes {
            name
            description
            stargazerCount
            forkCount
            primaryLanguage { name color }
            languages(first: 8, orderBy: { field: SIZE, direction: DESC }) {
              edges {
                size
                node { name color }
              }
            }
          }
        }
        contributionsCollection {
          totalCommitContributions
          totalPullRequestContributions
          totalIssueContributions
          restrictedContributionsCount
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
              }
            }
          }
        }
      }
    }
  `;

  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': 'aniketlab-profile-generator'
    },
    body: JSON.stringify({ query, variables: { login: USERNAME } })
  });

  if (!res.ok) {
    throw new Error(`GitHub GraphQL HTTP ${res.status}: ${await res.text()}`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`GitHub GraphQL error: ${JSON.stringify(json.errors)}`);
  }

  const user = json.data.user;
  const repos = user.repositories?.nodes || [];
  const totalStars = repos.reduce((acc, r) => acc + (r.stargazerCount || 0), 0);
  const totalForks = repos.reduce((acc, r) => acc + (r.forkCount || 0), 0);

  const repoMap = new Map(repos.map((r) => [r.name, r]));

  // Aggregate bytes per language across owned public source repositories
  const langTotals = new Map();
  for (const r of repos) {
    for (const edge of r.languages?.edges || []) {
      const name = edge?.node?.name;
      if (!name) continue;
      const cur = langTotals.get(name) || { name, color: edge.node.color || '#10b981', size: 0 };
      cur.size += edge.size || 0;
      if (!cur.color && edge.node.color) cur.color = edge.node.color;
      langTotals.set(name, cur);
    }
  }

  const sortedLangs = [...langTotals.values()].sort((a, b) => b.size - a.size);
  const grandTotalBytes = sortedLangs.reduce((acc, item) => acc + item.size, 0) || 1;
  const top5 = sortedLangs.slice(0, 5).map((item) => ({
    ...item,
    pct: (item.size / grandTotalBytes) * 100
  }));
  const restSize = sortedLangs.slice(5).reduce((acc, item) => acc + item.size, 0);
  const languages = restSize > 0
    ? [...top5, { name: 'Other', color: '#8b949e', size: restSize, pct: (restSize / grandTotalBytes) * 100 }]
    : top5;

  const weeks = user.contributionsCollection?.contributionCalendar?.weeks || [];
  const allDays = weeks.flatMap((w) => w.contributionDays || []);
  const activeDays = allDays.filter((d) => (d.contributionCount || 0) > 0).length;

  return {
    name: user.name || 'Aniket Sharma',
    login: user.login || USERNAME,
    location: user.location || 'India',
    followers: user.followers?.totalCount || 0,
    sourceRepoCount: user.repositories?.totalCount || repos.length,
    totalStars,
    totalForks,
    totalContributions: user.contributionsCollection?.contributionCalendar?.totalContributions || 0,
    totalCommits: user.contributionsCollection?.totalCommitContributions || 0,
    totalPrs: user.contributionsCollection?.totalPullRequestContributions || 0,
    activeDays,
    grandTotalBytes,
    recentWeeks: weeks.slice(-20),
    languages,
    repoMap
  };
}

function buildHeroSvg(stats, mode) {
  const t = THEMES[mode];
  const metricCards = [
    { label: 'STARS EARNED', value: formatCompactNum(stats.totalStars), accent: true },
    { label: '12M CONTRIBUTIONS', value: formatCompactNum(stats.totalContributions), accent: false },
    { label: 'ACTIVE DAYS', value: String(stats.activeDays), accent: false },
    { label: 'SOURCE REPOS', value: String(stats.sourceRepoCount), accent: false }
  ];

  const chips = [
    { text: 'Android Internals &amp; Root', x: 32, w: 170 },
    { text: 'Windows USB &amp; VirtualCam', x: 210, w: 184 },
    { text: 'Jetpack Compose UI', x: 402, w: 146 }
  ];

  const metricGrid = metricCards
    .map((m, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 594 + col * 150;
      const y = 26 + row * 86;
      return `
    <rect x="${x}" y="${y}" width="142" height="76" rx="12" fill="${t.subCardBg}" stroke="${t.subtleBorder}" stroke-width="1"/>
    <text x="${x + 14}" y="${y + 24}" font-family="${MONO_FONT}" font-size="9.5" font-weight="600" letter-spacing="0.06em" fill="${t.textMuted}">${m.label}</text>
    <text x="${x + 14}" y="${y + 56}" font-family="${UI_FONT}" font-size="24" font-weight="700" fill="${m.accent ? t.accent : t.textMain}">${escXml(m.value)}</text>`;
    })
    .join('');

  const chipsSvg = chips
    .map(
      (c) => `
    <rect x="${c.x}" y="158" width="${c.w}" height="28" rx="8" fill="${t.subCardBg}" stroke="${t.border}" stroke-width="1"/>
    <text x="${c.x + c.w / 2}" y="176" text-anchor="middle" font-family="${UI_FONT}" font-size="11.5" font-weight="500" fill="${t.textSecondary}">${c.text}</text>`
    )
    .join('');

  return `<svg width="920" height="214" viewBox="0 0 920 214" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Aniket Sharma GitHub Hero">
  <defs>
    <radialGradient id="heroGlow-${mode}" cx="15%" cy="18%" r="55%">
      <stop offset="0%" stop-color="${t.accent}" stop-opacity="${mode === 'dark' ? '0.13' : '0.09'}"/>
      <stop offset="100%" stop-color="${t.accent}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="brandGrad-${mode}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#34d399"/>
      <stop offset="100%" stop-color="#059669"/>
    </linearGradient>
    <clipPath id="heroClip-${mode}">
      <rect x="0.5" y="0.5" width="919" height="213" rx="16"/>
    </clipPath>
  </defs>

  <g clip-path="url(#heroClip-${mode})">
    <rect x="0.5" y="0.5" width="919" height="213" rx="16" fill="${t.cardBg}" stroke="${t.border}" stroke-width="1"/>
    <rect x="0.5" y="0.5" width="919" height="213" rx="16" fill="url(#heroGlow-${mode})"/>

    <!-- Live Status Pill -->
    <rect x="32" y="26" width="270" height="26" rx="13" fill="${t.accentSoft}" stroke="${t.accentBorder}" stroke-width="1"/>
    <circle cx="48" cy="39" r="4" fill="${t.accent}">
      <animate attributeName="opacity" values="1;0.35;1" dur="2.4s" repeatCount="indefinite"/>
    </circle>
    <text x="60" y="43" font-family="${MONO_FONT}" font-size="10.5" font-weight="600" letter-spacing="0.04em" fill="${t.accent}">ACTIVE · ANDROID &amp; SYSTEMS LAB</text>

    <!-- Geometric Emblem -->
    <rect x="32" y="68" width="46" height="46" rx="12" fill="url(#brandGrad-${mode})"/>
    <rect x="41" y="79" width="18" height="13" rx="2.5" stroke="#ffffff" stroke-width="1.9" fill="none"/>
    <line x1="47" y1="95" x2="53" y2="95" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round"/>
    <rect x="57" y="83" width="11" height="19" rx="2.5" fill="#059669" stroke="#ffffff" stroke-width="1.9"/>

    <!-- Name + Handle + Tagline -->
    <text x="92" y="89" font-family="${UI_FONT}" font-size="27" font-weight="700" letter-spacing="-0.02em" fill="${t.textMain}">${escXml(stats.name)}</text>
    <text x="92" y="110" font-family="${MONO_FONT}" font-size="12.5" fill="${t.textMuted}">@${escXml(stats.login)} · ${escXml(stats.location)} · Kernel, Security &amp; Native UI</text>

    <text x="32" y="140" font-family="${UI_FONT}" font-size="13.5" fill="${t.textSecondary}">Building clean Windows utilities, Android Auto experiences &amp; bootloader research.</text>

    ${chipsSvg}

    <!-- Subtle vertical divider -->
    <line x1="572" y1="24" x2="572" y2="190" stroke="${t.subtleBorder}" stroke-width="1"/>

    ${metricGrid}
  </g>
</svg>
`;
}

function renderProjectIcon(kind, accent) {
  if (kind === 'driverhub') {
    return `
      <rect x="7" y="9" width="12" height="9" rx="1.8" stroke="${accent}" stroke-width="1.6" fill="none"/>
      <rect x="17" y="11" width="7" height="12" rx="1.5" stroke="${accent}" stroke-width="1.6" fill="none"/>`;
  }
  if (kind === 'bitchord') {
    return `
      <circle cx="15" cy="15" r="7.5" stroke="${accent}" stroke-width="1.6" fill="none"/>
      <path d="M13 11.5 L18.5 15 L13 18.5 Z" fill="${accent}"/>`;
  }
  if (kind === 'poco') {
    return `
      <path d="M15 7.5 L21.5 10.5 V15.2 C21.5 19.1 18.7 21.8 15 23 C11.3 21.8 8.5 19.1 8.5 15.2 V10.5 Z" stroke="${accent}" stroke-width="1.6" fill="none"/>
      <circle cx="15" cy="15" r="2" fill="${accent}"/>`;
  }
  return `
    <polyline points="9,12 13,15.5 9,19" stroke="${accent}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    <line x1="15" y1="19" x2="21" y2="19" stroke="${accent}" stroke-width="1.8" stroke-linecap="round"/>`;
}

function buildProjectCardSvg({ repo, title, kind, line1, line2, langName, langColor, domainTag }, stats, mode) {
  const t = THEMES[mode];
  const live = stats.repoMap.get(repo);
  const starCount = live ? live.stargazerCount : 0;
  const starText = `★ ${formatCompactNum(starCount)}`;
  const starPillWidth = Math.max(54, starText.length * 8 + 20);
  const starPillX = 446 - 20 - starPillWidth;

  return `<svg width="446" height="148" viewBox="0 0 446 148" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escXml(title)} project card">
  <rect x="0.5" y="0.5" width="445" height="147" rx="14" fill="${t.cardBg}" stroke="${t.border}" stroke-width="1"/>

  <!-- Icon badge -->
  <rect x="20" y="20" width="32" height="32" rx="9" fill="${t.accentSoft}" stroke="${t.accentBorder}" stroke-width="1"/>
  <g transform="translate(21, 21)">
    ${renderProjectIcon(kind, t.accent)}
  </g>

  <!-- Title -->
  <text x="64" y="41" font-family="${UI_FONT}" font-size="16" font-weight="700" fill="${t.textMain}">${escXml(title)}</text>

  <!-- Live Star Pill -->
  <rect x="${starPillX}" y="23" width="${starPillWidth}" height="24" rx="12" fill="${t.subCardBg}" stroke="${t.subtleBorder}" stroke-width="1"/>
  <text x="${starPillX + starPillWidth / 2}" y="39" text-anchor="middle" font-family="${MONO_FONT}" font-size="11" font-weight="600" fill="${starCount > 0 ? t.accent : t.textMuted}">${escXml(starText)}</text>

  <!-- Two clean bounded description lines -->
  <text x="20" y="74" font-family="${UI_FONT}" font-size="12.5" fill="${t.textSecondary}">${escXml(line1)}</text>
  <text x="20" y="93" font-family="${UI_FONT}" font-size="12.5" fill="${t.textSecondary}">${escXml(line2)}</text>

  <!-- Bottom Divider & Meta -->
  <line x1="20" y1="112" x2="426" y2="112" stroke="${t.subtleBorder}" stroke-width="1"/>
  <circle cx="26" cy="130" r="4.5" fill="${langColor}"/>
  <text x="37" y="134" font-family="${UI_FONT}" font-size="11.5" font-weight="600" fill="${t.textSecondary}">${escXml(langName)}</text>
  <text x="426" y="134" text-anchor="end" font-family="${MONO_FONT}" font-size="10.5" fill="${t.textMuted}">${escXml(domainTag)}</text>
</svg>
`;
}

function buildTelemetrySvg(stats, mode) {
  const t = THEMES[mode];

  // Build centered 20-week contribution heatmap grid on left card (20*16 + 19*4 = 396px inside 446px)
  const cell = 16;
  const gap = 4;
  const gridStartX = 25;
  const gridStartY = 68;

  const heatRects = stats.recentWeeks
    .map((week, wIdx) => {
      const days = week.contributionDays || [];
      return days
        .map((day, dIdx) => {
          const cnt = day.contributionCount || 0;
          let fill = t.heatEmpty;
          if (cnt >= 10) fill = t.heatL4;
          else if (cnt >= 5) fill = t.heatL3;
          else if (cnt >= 2) fill = t.heatL2;
          else if (cnt >= 1) fill = t.heatL1;

          const x = gridStartX + wIdx * (cell + gap);
          const y = gridStartY + dIdx * (cell + gap);
          return `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3.5" fill="${fill}"/>`;
        })
        .join('');
    })
    .join('');

  // Build Language stacked progress bar & clean 2-column legend on right card
  const barX = 486;
  const barY = 74;
  const barW = 408;
  const barH = 12;

  let cursor = 0;
  const barSegments = stats.languages
    .map((lang, idx) => {
      const segW = idx === stats.languages.length - 1
        ? Math.max(0, barW - cursor)
        : Math.max(4, Math.round((lang.pct / 100) * barW));
      const x = barX + cursor;
      cursor += segW;
      return `<rect x="${x}" y="${barY}" width="${segW}" height="${barH}" fill="${lang.color}"/>`;
    })
    .join('');

  const langLegend = stats.languages
    .map((lang, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 486 + col * 210;
      const y = 114 + row * 32;
      const pctText = `${lang.pct.toFixed(1)}%`;
      return `
      <circle cx="${x + 5}" cy="${y}" r="4.5" fill="${lang.color}"/>
      <text x="${x + 17}" y="${y + 4}" font-family="${UI_FONT}" font-size="12" font-weight="600" fill="${t.textMain}">${escXml(lang.name)}</text>
      <text x="${x + 190}" y="${y + 4}" text-anchor="end" font-family="${MONO_FONT}" font-size="11.5" fill="${t.textMuted}">${escXml(pctText)}</text>`;
    })
    .join('');

  return `<svg width="920" height="236" viewBox="0 0 920 236" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GitHub Activity &amp; Language Telemetry">
  <defs>
    <clipPath id="langBarClip-${mode}">
      <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="6"/>
    </clipPath>
  </defs>

  <!-- Left Bento: 20-Week Contribution Rhythm -->
  <rect x="0.5" y="0.5" width="446" height="235" rx="14" fill="${t.cardBg}" stroke="${t.border}" stroke-width="1"/>
  <text x="25" y="34" font-family="${UI_FONT}" font-size="14" font-weight="700" fill="${t.textMain}">Contribution Rhythm</text>
  <text x="25" y="53" font-family="${MONO_FONT}" font-size="11" fill="${t.textMuted}">Last 20 weeks · ${escXml(String(stats.totalCommits))} commits · ${escXml(String(stats.totalPrs))} PRs</text>
  ${heatRects}
  <text x="310" y="220" font-family="${MONO_FONT}" font-size="10" fill="${t.textMuted}">Less</text>
  <rect x="339" y="211" width="9" height="9" rx="2" fill="${t.heatEmpty}"/>
  <rect x="351" y="211" width="9" height="9" rx="2" fill="${t.heatL1}"/>
  <rect x="363" y="211" width="9" height="9" rx="2" fill="${t.heatL2}"/>
  <rect x="375" y="211" width="9" height="9" rx="2" fill="${t.heatL3}"/>
  <rect x="387" y="211" width="9" height="9" rx="2" fill="${t.heatL4}"/>
  <text x="401" y="220" font-family="${MONO_FONT}" font-size="10" fill="${t.textMuted}">More</text>

  <!-- Right Bento: Codebase Distribution -->
  <rect x="462.5" y="0.5" width="457" height="235" rx="14" fill="${t.cardBg}" stroke="${t.border}" stroke-width="1"/>
  <text x="486" y="34" font-family="${UI_FONT}" font-size="14" font-weight="700" fill="${t.textMain}">Codebase Distribution</text>
  <text x="486" y="53" font-family="${MONO_FONT}" font-size="11" fill="${t.textMuted}">Computed across ${escXml(String(stats.sourceRepoCount))} original repositories</text>

  <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="6" fill="${t.subCardBg}"/>
  <g clip-path="url(#langBarClip-${mode})">
    ${barSegments}
  </g>

  ${langLegend}
  <text x="486" y="220" font-family="${MONO_FONT}" font-size="10" fill="${t.textMuted}">Source footprint indexed: ${escXml(formatBytesLabel(stats.grandTotalBytes))}</text>
  <text x="894" y="220" text-anchor="end" font-family="${MONO_FONT}" font-size="10" fill="${t.textMuted}">Auto-synced daily</text>
</svg>
`;
}

function buildStackSvg(mode) {
  const t = THEMES[mode];
  const cols = [
    {
      heading: 'ANDROID & KERNEL',
      items: ['Kotlin & Jetpack Compose', 'Media3 & Android Auto', 'KernelSU / Non-GKI Builds', 'ADB & Fastboot Internals']
    },
    {
      heading: 'WINDOWS & DRIVERS',
      items: ['C / C++ DirectShow', 'WinUSB, INF & PnPUtil', 'PowerShell & WMI / WPD', 'UsbDk & EDL 9008 / MTK']
    },
    {
      heading: 'DESKTOP & MEDIA',
      items: ['Electron & React 19', 'TypeScript & Tailwind CSS', 'WebCodecs H.264 / AAC', 'Swift & ScreenCaptureKit']
    },
    {
      heading: 'SECURITY & TOOLING',
      items: ['Qualcomm GBL / CVE Research', 'APK & Runtime Analysis', 'Play Integrity & Bootloader', 'GitHub Actions & WinGet']
    }
  ];

  const colSvg = cols
    .map((col, idx) => {
      const x = 24 + idx * 224;
      const divider = idx > 0 ? `<line x1="${x - 14}" y1="22" x2="${x - 14}" y2="128" stroke="${t.subtleBorder}" stroke-width="1"/>` : '';
      const lines = col.items
        .map(
          (line, lIdx) =>
            `<circle cx="${x + 4}" cy="${60 + lIdx * 20}" r="2.5" fill="${t.accent}"/><text x="${x + 14}" y="${64 + lIdx * 20}" font-family="${UI_FONT}" font-size="11.5" fill="${t.textSecondary}">${escXml(line)}</text>`
        )
        .join('');
      return `${divider}<text x="${x}" y="34" font-family="${MONO_FONT}" font-size="10.5" font-weight="700" letter-spacing="0.06em" fill="${t.accent}">${escXml(col.heading)}</text>${lines}`;
    })
    .join('');

  return `<svg width="920" height="148" viewBox="0 0 920 148" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Core Engineering Domains">
  <rect x="0.5" y="0.5" width="919" height="147" rx="14" fill="${t.cardBg}" stroke="${t.border}" stroke-width="1"/>
  ${colSvg}
</svg>
`;
}

const FEATURED_PROJECTS = [
  {
    repo: 'DriverHub',
    slug: 'driverhub',
    kind: 'driverhub',
    title: 'DriverHub',
    line1: 'Windows Android driver suite with 60 FPS scrcpy mirror,',
    line2: 'DirectShow Virtual Webcam, QR ADB & Conflict Resolver.',
    langName: 'JavaScript · C++',
    langColor: '#f1e05a',
    domainTag: 'Windows / Android'
  },
  {
    repo: 'BitChord-CarEdition',
    slug: 'bitchord',
    kind: 'bitchord',
    title: 'BitChord CarEdition',
    line1: 'Ad-free YouTube Music client ported & tuned natively',
    line2: 'for Android Auto, automotive head units & tablets.',
    langName: 'Kotlin · Compose',
    langColor: '#A97BFF',
    domainTag: 'Android Auto'
  },
  {
    repo: 'POCO-M7-Plus-Jailbreak',
    slug: 'poco',
    kind: 'poco',
    title: 'POCO M7 Plus Research',
    line1: 'Temporary root & vulnerability research on SM6375',
    line2: 'covering Qualcomm GBL (CVE-2026-24088) & GhostLock.',
    langName: 'Security Research',
    langColor: '#10b981',
    domainTag: 'Qualcomm SM6375'
  },
  {
    repo: 'OmniKSU',
    slug: 'omniksu',
    kind: 'omniksu',
    title: 'OmniKSU',
    line1: 'Automated Universal KernelSU-Next & BakaSU builder',
    line2: 'for Non-GKI Android devices and stock OEM kernels.',
    langName: 'Python',
    langColor: '#3572A5',
    domainTag: 'Kernel Builder'
  }
];

async function main() {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  const stats = await fetchGitHubProfileData();

  for (const mode of ['light', 'dark']) {
    fs.writeFileSync(path.join(ASSETS_DIR, `hero-${mode}.svg`), buildHeroSvg(stats, mode), 'utf8');
    fs.writeFileSync(path.join(ASSETS_DIR, `telemetry-${mode}.svg`), buildTelemetrySvg(stats, mode), 'utf8');
    fs.writeFileSync(path.join(ASSETS_DIR, `stack-${mode}.svg`), buildStackSvg(mode), 'utf8');
    for (const proj of FEATURED_PROJECTS) {
      fs.writeFileSync(
        path.join(ASSETS_DIR, `project-${proj.slug}-${mode}.svg`),
        buildProjectCardSvg(proj, stats, mode),
        'utf8'
      );
    }
  }

  console.log(
    `Generated 14 adaptive SVGs cleanly -> Stars: ${stats.totalStars}, 12M Contribs: ${stats.totalContributions}, Active Days: ${stats.activeDays}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
