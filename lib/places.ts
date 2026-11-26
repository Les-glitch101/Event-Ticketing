// Venue name to street address, through OpenStreetMap's Nominatim.
//
// The public instance allows no more than one request a second for the whole
// application, requires an identifying User-Agent, forbids autocomplete-style
// querying and asks callers to cache. So this is called from the server, once
// per button press, waits out the gap, and remembers recent answers. The
// organiser can always type the address by hand instead.
//
// A venue name is not an address. "Wits Great Hall" is stored in OpenStreetMap
// as "Great Hall", and the free-form search wants nearly every word to match
// something, so one query for the raw text misses places that do exist. The
// lookup therefore tries a short ladder of shapes, scores what comes back, and
// returns a few candidates for the organiser to choose from instead of silently
// taking the first guess.

const ENDPOINT = "https://nominatim.openstreetmap.org/search";
// Nominatim blocks stock library agents, so the application names itself.
const USER_AGENT = "EventTicketing/1.0 (venue address lookup, student project)";
const MIN_GAP_MS = 1_000;
const HIT_TTL_MS = 24 * 60 * 60 * 1000;
// A miss can be a typo that is corrected a moment later, so it is only remembered
// long enough to absorb a second click on the same wrong name.
const MISS_TTL_MS = 5 * 60 * 1000;
const MAX_ADDRESS = 200;
const MAX_CANDIDATES = 3;

// Categories that describe a place someone can walk into, and ones that carry a
// name but not a door. "Ellis Park" is both a railway stop and the stadium next
// to it; the stadium is the venue.
const GOOD_CATEGORIES = new Set([
  "amenity",
  "tourism",
  "leisure",
  "shop",
  "building",
  "office",
  "historic",
  "man_made",
  "club",
  "healthcare",
  "sport",
]);
const WEAK_CATEGORIES = new Set([
  "railway",
  "highway",
  "place",
  "boundary",
  "landuse",
  "natural",
  "waterway",
  "barrier",
]);

// Words that say where a venue is rather than what it is called, plus the
// country the search is already limited to.
const STOP_WORDS = new Set(["the", "and", "for", "with", "south", "africa"]);

type NominatimPlace = {
  name?: string;
  display_name?: string;
  category?: string;
  type?: string;
  address?: Record<string, string | undefined>;
};

type Candidate = {
  key: string;
  address: string;
  score: number;
  hasStreet: boolean;
  match: number;
  variant: number;
};

// A result for a query that had a word removed has to match most of the name it
// came from, or the reduced search would turn "The Lab" into any lab in the
// country.
const REDUCED_MATCH = 0.66;

const cache = new Map<
  string,
  { expiresAt: number; places: NominatimPlace[] }
>();
let nextSlot = 0;

// One shared queue, so two organisers pressing the button together still leave
// the second request a second after the first.
function waitForSlot() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + MIN_GAP_MS;
  if (wait === 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => setTimeout(resolve, wait));
}

function pruneCache(now: number) {
  if (cache.size <= 200) {
    return;
  }
  for (const [key, entry] of cache) {
    if (entry.expiresAt <= now) {
      cache.delete(key);
    }
  }
  // Still oversized after dropping the expired ones: forget the oldest first.
  while (cache.size > 200) {
    const oldest = cache.keys().next().value;
    if (!oldest) {
      break;
    }
    cache.delete(oldest);
  }
}

function normaliseText(value: string) {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function venueTokens(value: string) {
  return normaliseText(value)
    .split(" ")
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));
}

function categoryScore(category?: string) {
  if (!category) {
    return 0;
  }
  if (GOOD_CATEGORIES.has(category)) {
    return 2;
  }
  if (WEAK_CATEGORIES.has(category)) {
    return -3;
  }
  return 0;
}

// "Aukland Park" is a typo in OpenStreetMap itself, not one worth repeating in
// the form, but a ward number is not an address at all.
const WARD = /ward\s+\d+\s*$/i;

// The street line the venue field sits next to, not the full display name:
// country, province and postcode are already implied by the city.
export function addressFromPlace(place: NominatimPlace): string | null {
  const parts = place.address ?? {};
  const street = [parts.house_number, parts.road].filter(Boolean).join(" ");
  const locality = [
    parts.suburb,
    parts.neighbourhood,
    parts.quarter,
    parts.city_district,
    parts.borough,
  ].find((value) => Boolean(value) && !WARD.test(value as string));
  const city = [parts.city, parts.town, parts.village, parts.municipality].find(
    Boolean,
  );

  // A park or a hall can have a name and no road in OpenStreetMap. Its own name
  // plus the city is still a place someone can find, and better than nothing.
  const ownName =
    [
      parts.amenity,
      parts.tourism,
      parts.leisure,
      parts.shop,
      parts.building,
      parts.office,
      parts.historic,
      parts.sport,
      parts.nature_reserve,
      parts.university,
    ].find(Boolean) ?? place.name;

  const pieces: string[] = [];
  const first = street || ownName;
  if (first) {
    pieces.push(first);
  }
  if (locality) {
    pieces.push(locality);
  }
  if (city && city !== locality) {
    pieces.push(city);
  }

  const deduped = pieces.filter(
    (piece, index) =>
      piece.length > 0 &&
      pieces.findIndex((other) => other.toLowerCase() === piece.toLowerCase()) ===
        index,
  );

  const built = deduped.join(", ");
  const fallback = (place.display_name ?? "").replace(/, South Africa$/, "");
  const address = (built || fallback).trim();
  if (!address) {
    return null;
  }
  return address.slice(0, MAX_ADDRESS);
}

// How much of the venue name the result actually mentions. A result that shares
// no word with what was typed is a different place, so it is dropped rather than
// filled in, and a venue given as "name, suburb" has to match the suburb too:
// that is the one detail the organiser took the trouble to add.
function candidateFrom(
  place: NominatimPlace,
  tokens: string[],
  localityTokens: string[],
  variant: number,
): Candidate | null {
  const address = addressFromPlace(place);
  if (!address) {
    return null;
  }

  const name = place.name ?? place.display_name?.split(",")[0] ?? "";
  const mentioned = new Set(
    normaliseText(`${name} ${place.display_name ?? ""}`).split(" "),
  );
  if (localityTokens.some((token) => !mentioned.has(token))) {
    return null;
  }
  const hits = tokens.filter((token) => mentioned.has(token)).length;
  const match = hits / tokens.length;
  if (match === 0) {
    return null;
  }

  const parts = place.address ?? {};
  const hasStreet = Boolean(parts.road);
  const score =
    Math.round(match * 6) +
    (hasStreet ? 2 : 0) +
    (parts.house_number ? 1 : 0) +
    categoryScore(place.category);

  return {
    key: address.toLowerCase(),
    address,
    score,
    hasStreet,
    match,
    variant,
  };
}

// The full name with the country spelled out is what the free-form parser likes
// best; the bare name covers a venue that already reads as a place. The third
// shape drops the institution or suburb a venue name often leads with, so
// "Wits Great Hall" still finds "Great Hall".
function queryVariants(venue: string) {
  const variants = [`${venue}, South Africa`, venue];
  const comma = venue.indexOf(",");

  if (comma > 2) {
    const head = venue.slice(0, comma).trim();
    if (head.length >= 3) {
      variants.push(`${head}, South Africa`);
    }
  } else {
    const words = venue.split(/\s+/).filter(Boolean);
    if (words.length > 1) {
      const tail = words.slice(1).join(" ");
      if (tail.length >= 3) {
        variants.push(`${tail}, South Africa`);
      }
    }
  }

  return [...new Set(variants)];
}

async function placesFor(
  query: string,
  fetchImpl: typeof fetch,
): Promise<NominatimPlace[]> {
  const key = query.toLowerCase();
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && now < cached.expiresAt) {
    return cached.places;
  }

  await waitForSlot();

  const url = new URL(ENDPOINT);
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "5");
  url.searchParams.set("accept-language", "en");
  // Every price in this app is in rand and every event runs on Johannesburg
  // time, so the search stays in the country the product is for.
  url.searchParams.set("countrycodes", "za");

  const response = await fetchImpl(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(8_000),
  });

  if (!response.ok) {
    throw new Error(`Address lookup failed (${response.status}).`);
  }

  const results = (await response.json()) as NominatimPlace[] | null;
  const places = Array.isArray(results) ? results : [];
  cache.set(key, {
    expiresAt: now + (places.length > 0 ? HIT_TTL_MS : MISS_TTL_MS),
    places,
  });
  pruneCache(now);
  return places;
}

// The candidates, best first: a street address under the venue's own name beats
// a suburb, and a hall beats a station that happens to be called the same thing.
export async function searchVenueAddress(
  venue: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  const query = venue.trim().replace(/\s+/g, " ");
  if (query.length < 3) {
    return [];
  }

  const tokens = venueTokens(query);
  if (tokens.length === 0) {
    return [];
  }

  // "The Lab, Braamfontein": the part after the comma is where the venue is,
  // so a result that does not mention it is somewhere else.
  const comma = query.indexOf(",");
  const localityTokens =
    comma > 2 ? venueTokens(query.slice(comma + 1)) : [];

  const found = new Map<string, Candidate>();

  for (const [variant, variantQuery] of queryVariants(query).entries()) {
    const places = await placesFor(variantQuery, fetchImpl);
    for (const place of places) {
      const candidate = candidateFrom(place, tokens, localityTokens, variant);
      if (!candidate) {
        continue;
      }
      if (variant >= 2 && candidate.match < REDUCED_MATCH) {
        continue;
      }
      const existing = found.get(candidate.key);
      if (!existing || candidate.score > existing.score) {
        found.set(candidate.key, candidate);
      }
    }

    // A street address, or a result that matches the whole name, is as good as
    // the ladder will get. Another query would only spend another second of the
    // shared one-a-second allowance.
    const settled = [...found.values()].some(
      (candidate) => candidate.hasStreet || candidate.match === 1,
    );
    if (settled) {
      break;
    }
  }

  const ranked = [...found.values()].sort((a, b) => b.score - a.score);
  // An answer that needed words dropped is the best guess available, not a set
  // of options, so it stands alone instead of sitting next to other halls that
  // share the name.
  const shortlist =
    ranked.length > 0 && ranked[0].variant >= 2 ? [ranked[0]] : ranked;

  return shortlist
    .slice(0, MAX_CANDIDATES)
    .map((candidate) => candidate.address);
}
