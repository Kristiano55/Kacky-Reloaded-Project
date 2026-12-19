// The site's public address, used everywhere the site links to itself (share pages, sitemap,
// canonical/og tags, Discord posts, sheet links, Lighthouse). Change host here: one line.
// SITE_URL in the environment overrides it (tests, previews). No trailing slash.
export const SITE_URL = (process.env.SITE_URL || 'https://kristiano55.github.io/Kacky-Reloaded-Project').replace(/\/$/, '');
