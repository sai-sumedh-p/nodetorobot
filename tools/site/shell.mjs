// Puts the content of a page into the frame of the site: head, menu, footer.
import { CONFIG } from '../../site/config.js';
import { indexHtml, parse } from './browser.mjs';
import { runtimePolicy } from './runtime-policy.mjs';

const home = CONFIG.home.replace(/\/$/, '');
export const urlOf = (path) => `${home}${path}`;

const { name, role, links = [] } = CONFIG.developer;
export const PERSON = {
  '@type': 'Person',
  '@id': `${home}/about#who`,
  name,
  jobTitle: role,
  url: links[0]?.[1],
  sameAs: links.map(([, url]) => url),
};
export const SITE = { '@type': 'WebSite', '@id': `${home}/#site`, name: 'NodeToRobot', url: `${home}/` };
const FREE = { '@type': 'Offer', price: '0', priceCurrency: 'USD', category: 'Free' };

/** Facts for search engines, by the kind of the page. */
const FACTS = {
  article: (p) => ({ '@type': 'TechArticle', headline: p.title, author: PERSON, publisher: PERSON }),
  lesson: (p) => ({
    '@type': 'LearningResource',
    name: p.title,
    learningResourceType: 'interactive exercise',
    teaches: p.teaches,
    timeRequired: `PT${p.minutes}M`,
    author: PERSON,
  }),
  tool: (p) => ({
    '@type': 'WebApplication',
    name: p.title.split(':')[0],
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Any, in the browser',
    offers: FREE,
    creator: PERSON,
  }),
  course: (p) => ({
    '@type': 'Course',
    name: p.title,
    provider: { ...PERSON, '@type': 'Person' },
    offers: FREE,
    hasCourseInstance: { '@type': 'CourseInstance', courseMode: 'online', courseWorkload: 'PT15H' },
  }),
  questions: (p) => ({ '@type': 'FAQPage', mainEntity: p.questions }),
  film: (p) => ({
    '@type': 'VideoObject',
    name: 'NodeToRobot: learn ROS 2 in the browser',
    thumbnailUrl: `${home}${p.picture}`,
    contentUrl: `${home}/pics/film/nodetorobot.mp4`,
    sameAs: 'https://www.youtube.com/watch?v=y-K6blNPgmk',
    uploadDate: '2026-12-25T18:00:00+05:30',
    duration: 'PT54S',
    author: PERSON,
  }),
  list: () => ({ '@type': 'CollectionPage' }),
};

const script = (data) => JSON.stringify(data).replace(/</g, '\\u003c');

/**
 * page: {
 *   path, title, about       what it is called, and one or two sentences
 *   body                     HTML
 *   name                     the page of the app that lives here (see routes.js), or nothing
 *   kind, ...                one of FACTS, and what it needs
 *   up: [[title, path]]      the pages above it
 *   hidden                   true: search engines should not show it
 *   bench                    true: the app replaces the text with terminals
 * }
 * assets: { css, js }        addresses of the packed files
 */
const READ = [
  ['/guides/ros2-roadmap', 'ROS 2 roadmap'],
  ['/guides/ros2-without-ubuntu', 'ROS 2 without Ubuntu'],
  ['/programs', 'Example programs'],
  ['/errors', 'Error messages'],
  ['/guides/cmd-vel-robot-does-not-move', 'The robot does not move'],
  ['/guides/humble-jazzy-or-lyrical', 'Humble, Jazzy or Lyrical?'],
  ['/guides/ros2-interview-questions', 'Interview questions'],
  ['/guides/ros2-course-plan', 'Course plan'],
];
export function shell(page, assets) {
  const d = parse(runtimePolicy(indexHtml));
  if (CONFIG.offline) {
    d.documentElement.setAttribute('data-offline', '');
    const policy = d.querySelector('meta[http-equiv="Content-Security-Policy"]');
    policy.content = policy.content.replace(/connect-src [^;]+/, "connect-src 'self'");
    d.querySelector('#menu a[href="/offline"]').textContent = 'Offline help';
  }
  const url = urlOf(page.path);
  const title = page.path === '/' ? page.title : `${page.title} · NodeToRobot`;
  const meta = (key, value) => {
    const [attribute, id] = key.startsWith('og:') ? ['property', key] : ['name', key];
    let m = d.querySelector(`meta[${attribute}="${id}"]`);
    if (!m) {
      m = d.createElement('meta');
      m.setAttribute(attribute, id);
      d.head.append(m);
    }
    m.setAttribute('content', value);
  };
  d.title = title;
  meta('description', page.about);
  meta('og:title', page.title);
  meta('og:description', page.about);
  meta('og:url', url);
  meta('og:image', urlOf(page.picture || '/og.jpg'));
  meta('og:type', page.kind === 'article' ? 'article' : 'website');
  meta('author', name);
  if (page.hidden) meta('robots', 'noindex');
  d.querySelector('link[rel="canonical"]').setAttribute('href', url);

  if (page.path !== '/') {
    d.querySelector('#home-view').remove();
    d.body.className = page.bench ? 'at-bench' : 'at-page';
    const view = d.querySelector('#view');
    view.removeAttribute('hidden');
    if (page.name) view.setAttribute('data-ready', page.name);
    else d.body.setAttribute('data-plain', '');
    if (page.bench) view.setAttribute('data-bench', '');
    view.innerHTML = `<div class="page">${page.body}</div>`;
  }

  const trail = [['NodeToRobot', '/'], ...(page.up || []), [page.title, page.path]];
  const facts = page.facts || [
    {
      ...(FACTS[page.kind] || FACTS.list)(page),
      description: page.about,
      url,
      inLanguage: 'en',
      isAccessibleForFree: true,
      isPartOf: SITE,
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: trail.map(([t, p], i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: t,
        item: urlOf(p),
      })),
    },
  ];
  const data = d.querySelector('script[type="application/ld+json"]');
  data.textContent = script({ '@context': 'https://schema.org', '@graph': facts });
  if (page.site) {
    const own = data.cloneNode();
    own.textContent = script({ '@context': 'https://schema.org', ...page.site });
    data.before(own);
  }

  // Pages that only the finished site has. Without a link from somewhere, search engines hardly value them.
  d.querySelector('.foot nav').insertAdjacentHTML(
    'afterend',
    `<p class="foot-read"><b>To read</b>${READ.map(([to, name]) => `<a href="${to}">${name}</a>`).join('')}</p>`,
  );

  for (const l of d.querySelectorAll('link[rel="stylesheet"]')) l.remove();
  d.querySelector('link[rel="apple-touch-icon"]').insertAdjacentHTML(
    'afterend',
    `\n<link rel="stylesheet" href="${assets.css}">`,
  );
  d.querySelector('script[type="module"]').setAttribute('src', assets.js);
  for (const f of assets.preload)
    d.head.insertAdjacentHTML('beforeend', `<link rel="modulepreload" href="${f}">\n`);
  // The rest comes after the first picture: 40 files at once would push the styles aside on a slow line.
  // main.js reads this list.
  const later = assets.later(page);
  if (page.path === '/' || page.bench) later.push('/vendor/xterm/xterm.css');
  if (later.length)
    d.head.insertAdjacentHTML(
      'beforeend',
      `<script type="application/json" id="later">${script(later)}</script>\n`,
    );
  // Two buttons side by side: without a space, a search engine reads "Start learningOpen the simulator".
  return `<!DOCTYPE html>\n${d.documentElement.outerHTML.replace(/<\/(a|button)><(a|button)\b/g, '</$1> <$2')}\n`;
}
