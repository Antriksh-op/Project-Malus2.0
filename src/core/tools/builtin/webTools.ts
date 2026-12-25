import type { MalusTool } from '../types';

const USER_AGENT = 'MalusAgent/1.0 (Local Desktop Assistant)';

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, code) =>
      String.fromCharCode(Number.parseInt(code, 10))
    );
}

function stripHtml(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

interface DdgResponse {
  Heading?: string;
  AbstractText?: string;
  AbstractURL?: string;
  Answer?: string;
  RelatedTopics?: Array<{
    Text?: string;
    FirstURL?: string;
  }>;
}

interface WikiSearchResponse {
  query?: {
    search?: Array<{
      title: string;
      snippet: string;
    }>;
  };
}

export const webTools: MalusTool[] = [
  {
    name: 'web_search',
    description:
      'Search the web for facts, topics, definitions, and documentation. Returns summaries, related links, and Wikipedia search results.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query',
        },
      },
      required: ['query'],
    },
    async execute(args) {
      const query = String(args.query ?? '').trim();
      if (!query) {
        return { ok: false, output: 'Missing search query.' };
      }

      const [ddgRes, wikiRes] = await Promise.allSettled([
        fetch(
          `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
          {
            headers: { 'User-Agent': USER_AGENT },
            signal: AbortSignal.timeout(8000),
          }
        ).then((r) => (r.ok ? (r.json() as Promise<DdgResponse>) : null)),
        fetch(
          `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&utf8=&format=json&srlimit=5`,
          {
            headers: { 'User-Agent': USER_AGENT },
            signal: AbortSignal.timeout(8000),
          }
        ).then((r) => (r.ok ? (r.json() as Promise<WikiSearchResponse>) : null)),
      ]);

      const sections: string[] = [];

      if (ddgRes.status === 'fulfilled' && ddgRes.value) {
        const ddg = ddgRes.value;
        if (ddg.Answer) {
          sections.push(`Direct Answer: ${ddg.Answer}`);
        }
        if (ddg.AbstractText) {
          sections.push(
            `Summary (${ddg.Heading || query}): ${ddg.AbstractText}${ddg.AbstractURL ? `\nSource: ${ddg.AbstractURL}` : ''}`
          );
        }
        const topics = (ddg.RelatedTopics ?? [])
          .filter((t) => t.Text && t.FirstURL)
          .slice(0, 4);
        if (topics.length > 0) {
          sections.push(
            `Related:\n${topics
              .map((t) => `- ${t.Text} (${t.FirstURL})`)
              .join('\n')}`
          );
        }
      }

      if (wikiRes.status === 'fulfilled' && wikiRes.value?.query?.search) {
        const items = wikiRes.value.query.search;
        if (items.length > 0) {
          sections.push(
            `Articles:\n${items
              .map((item) => {
                const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(
                  item.title.replace(/ /g, '_')
                )}`;
                return `- ${item.title}: ${stripHtml(item.snippet)} (${url})`;
              })
              .join('\n')}`
          );
        }
      }

      if (sections.length === 0) {
        return { ok: true, output: `No web results found for "${query}".` };
      }

      return { ok: true, output: sections.join('\n\n') };
    },
  },
  {
    name: 'get_weather',
    description:
      'Get current live temperature and weather conditions for a city or location.',
    parameters: {
      type: 'object',
      properties: {
        location: {
          type: 'string',
          description: 'City or place name (e.g., Delhi, Dubai, Muscat)',
        },
      },
      required: ['location'],
    },
    async execute(args) {
      const location = String(args.location ?? '').trim();
      if (!location) {
        return { ok: false, output: 'Missing location.' };
      }

      const geoRes = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1&language=en&format=json`,
        {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!geoRes.ok) {
        return {
          ok: false,
          output: `Geocoding failed (${geoRes.status}) for "${location}".`,
        };
      }
      const geo = (await geoRes.json()) as {
        results?: Array<{
          name: string;
          country?: string;
          latitude: number;
          longitude: number;
        }>;
      };
      const place = geo.results?.[0];
      if (!place) {
        return { ok: false, output: `Location not found: "${location}".` };
      }

      const weatherRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code&timezone=auto`,
        {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!weatherRes.ok) {
        return {
          ok: false,
          output: `Weather lookup failed (${weatherRes.status}) for "${location}".`,
        };
      }
      const weather = (await weatherRes.json()) as {
        current?: {
          temperature_2m?: number;
          apparent_temperature?: number;
          relative_humidity_2m?: number;
          wind_speed_10m?: number;
        };
        current_units?: {
          temperature_2m?: string;
          wind_speed_10m?: string;
        };
      };
      const cur = weather.current;
      if (!cur) {
        return { ok: false, output: `No weather data for "${location}".` };
      }
      const unit = weather.current_units?.temperature_2m ?? '°C';
      const windUnit = weather.current_units?.wind_speed_10m ?? 'km/h';
      const label = place.country ? `${place.name}, ${place.country}` : place.name;
      return {
        ok: true,
        output: `${label}: ${cur.temperature_2m}${unit} (feels like ${cur.apparent_temperature}${unit}), Humidity ${cur.relative_humidity_2m}%, Wind ${cur.wind_speed_10m} ${windUnit}`,
      };
    },
  },
  {
    name: 'fetch_webpage',
    description:
      'Fetch and read the main text content of a webpage URL (http:// or https://).',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Full URL starting with http:// or https://',
        },
      },
      required: ['url'],
    },
    async execute(args) {
      const targetUrl = String(args.url ?? '').trim();
      if (!/^https?:\/\//i.test(targetUrl)) {
        return {
          ok: false,
          output: 'Invalid URL. Must start with http:// or https://',
        };
      }

      const res = await fetch(targetUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(12000),
      });

      if (!res.ok) {
        return {
          ok: false,
          output: `Failed to fetch URL (${res.status} ${res.statusText}).`,
        };
      }

      const contentType = res.headers.get('content-type') ?? '';
      const raw = await res.text();

      const text = contentType.includes('text/plain')
        ? raw.trim()
        : stripHtml(
            raw
              .replace(/<script[\s\S]*?<\/script>/gi, ' ')
              .replace(/<style[\s\S]*?<\/style>/gi, ' ')
              .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
              .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
          );

      const capped =
        text.length > 8000
          ? `${text.slice(0, 8000)}\n\n... (truncated at 8,000 chars)`
          : text;

      return {
        ok: true,
        output: capped || '(Page returned no readable text)',
      };
    },
  },
];
