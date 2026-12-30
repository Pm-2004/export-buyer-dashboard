const axios = require('axios');
const cheerio = require('cheerio');

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const IGNORED_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.css', '.js'];
const IGNORED_DOMAINS = ['example.com', 'sentry.io', 'wixpress.com', 'domain.com', 'email.com'];

function cleanEmails(rawMatches) {
  const unique = new Set();
  for (const match of rawMatches || []) {
    const email = match.toLowerCase().trim();
    const isJunkExt = IGNORED_EXTENSIONS.some((ext) => email.endsWith(ext));
    const isJunkDomain = IGNORED_DOMAINS.some((dom) => email.endsWith(`@${dom}`));
    if (!isJunkExt && !isJunkDomain && email.length < 80) {
      unique.add(email);
    }
  }
  return Array.from(unique);
}

async function fetchPageHtml(url) {
  try {
    const res = await axios.get(url, {
      timeout: 7000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      maxRedirects: 4
    });
    return typeof res.data === 'string' ? res.data : '';
  } catch {
    return '';
  }
}

async function scrapeWebsiteForEmail(websiteUrl) {
  if (!websiteUrl) return '';
  const baseUrl = websiteUrl.startsWith('http') ? websiteUrl : `https://${websiteUrl}`;
  const html = await fetchPageHtml(baseUrl);
  if (!html) return '';

  // 1. Check homepage
  let emails = cleanEmails(html.match(EMAIL_REGEX));
  if (emails.length > 0) return emails[0];

  // 2. Follow first "contact" link if present
  const $ = cheerio.load(html);
  let contactHref = null;
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') || '';
    const text = ($(el).text() || '').toLowerCase();
    if (!contactHref && (href.toLowerCase().includes('contact') || text.includes('contact'))) {
      contactHref = href;
    }
  });

  if (contactHref) {
    try {
      const contactUrl = new URL(contactHref, baseUrl).href;
      const contactHtml = await fetchPageHtml(contactUrl);
      emails = cleanEmails(contactHtml.match(EMAIL_REGEX));
      if (emails.length > 0) return emails[0];
    } catch {
      return '';
    }
  }

  return '';
}

async function discoverBuyers({ product, country, state, city, limit = 10 }) {
  const apiKey = process.env.SERPAPI_KEY;
  if (!apiKey) {
    throw new Error('SERPAPI_KEY is missing in .env. Add it or use CSV Upload / Sample Data.');
  }

  const locationParts = [city, state, country].filter(Boolean).join(', ');
  const query = `${product} showroom wholesaler store in ${locationParts}`;

  const response = await axios.get('https://serpapi.com/search.json', {
    params: {
      engine: 'google_maps',
      q: query,
      api_key: apiKey
    },
    timeout: 15000
  });

  const localResults = (response.data.local_results || []).slice(0, limit);
  const discovered = [];

  for (const place of localResults) {
    const website = place.website || '';
    const email = await scrapeWebsiteForEmail(website);

    discovered.push({
      company_name: place.title || 'Unknown Business',
      contact_name: '',
      email,
      phone: place.phone || '',
      website,
      location: place.address || locationParts,
      product_category: product,
      source: 'SerpApi Google Maps'
    });
  }

  return discovered;
}

module.exports = { discoverBuyers, scrapeWebsiteForEmail };