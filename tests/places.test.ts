import { describe, expect, it, vi } from "vitest";

import { addressFromPlace, searchVenueAddress } from "@/lib/places";

describe("addressFromPlace", () => {
  it("builds the street line the form wants", () => {
    expect(
      addressFromPlace({
        address: {
          house_number: "1",
          road: "Juta Street",
          suburb: "Braamfontein",
          city: "Johannesburg",
        },
      }),
    ).toBe("1 Juta Street, Braamfontein, Johannesburg");
  });

  it("does not repeat the city when the suburb is the city", () => {
    expect(
      addressFromPlace({
        address: { road: "Melville Avenue", city: "Johannesburg" },
      }),
    ).toBe("Melville Avenue, Johannesburg");
  });

  it("uses the place's own name and skips a ward number", () => {
    // A nature reserve has no road in OpenStreetMap, and "Johannesburg Ward 88"
    // is an admin area, not somewhere a person can be sent.
    expect(
      addressFromPlace({
        name: "Melville Koppies",
        address: {
          leisure: "Melville Koppies",
          suburb: "Johannesburg Ward 88",
          city: "Johannesburg",
        },
      }),
    ).toBe("Melville Koppies, Johannesburg");
  });

  it("falls back to the display name when there is no street", () => {
    expect(
      addressFromPlace({
        display_name: "The Lab, Braamfontein, Johannesburg, South Africa",
        address: { suburb: "Braamfontein" },
      }),
    ).toBe("Braamfontein");
    expect(
      addressFromPlace({ display_name: "Somewhere, Johannesburg, South Africa" }),
    ).toBe("Somewhere, Johannesburg");
  });

  it("returns nothing rather than a blank line", () => {
    expect(addressFromPlace({})).toBeNull();
    expect(addressFromPlace({ display_name: "   " })).toBeNull();
  });

  it("keeps the line inside the 200 characters the form accepts", () => {
    const address = addressFromPlace({
      address: { road: "R".repeat(400), suburb: "Braamfontein" },
    });

    expect(address).toHaveLength(200);
  });
});

// The real provider is never called: these record what would have been sent and
// answer with the shape Nominatim returns for each query it is asked.
function provider(routes: Record<string, unknown[]> = {}) {
  const calls: URL[] = [];
  const mock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    calls.push(url);
    return Response.json(routes[url.searchParams.get("q") ?? ""] ?? []);
  });
  return { fetchImpl: mock as unknown as typeof fetch, calls, mock };
}

function place(overrides: Record<string, unknown>) {
  return {
    name: "A place",
    display_name: "A place, Somewhere, Johannesburg, South Africa",
    category: "amenity",
    ...overrides,
  };
}

describe("searchVenueAddress", () => {
  it("asks for the venue with the country spelled out and returns the address", async () => {
    const p = provider({
      "Sandton Convention Centre, South Africa": [
        place({
          name: "Sandton Convention Centre",
          display_name:
            "Sandton Convention Centre, Maude Street, Sandown, Sandton, South Africa",
          address: {
            amenity: "Sandton Convention Centre",
            house_number: "161",
            road: "Maude Street",
            suburb: "Sandown",
            city: "Sandton",
          },
        }),
      ],
    });

    await expect(
      searchVenueAddress("Sandton Convention Centre", p.fetchImpl),
    ).resolves.toEqual(["161 Maude Street, Sandown, Sandton"]);

    const url = p.calls[0];
    expect(url.searchParams.get("q")).toBe("Sandton Convention Centre, South Africa");
    expect(url.searchParams.get("limit")).toBe("5");
    expect(url.searchParams.get("countrycodes")).toBe("za");
  });

  it("names the application to the provider", async () => {
    const sent: RequestInit[] = [];
    const fetchImpl = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        sent.push(init ?? {});
        return Response.json([]);
      },
    ) as unknown as typeof fetch;

    await searchVenueAddress("City Hall Bell Tower", fetchImpl);

    const headers = sent[0]?.headers as Record<string, string>;
    expect(headers["User-Agent"]).toMatch(/EventTicketing/);
  });

  it("tries the bare venue name when the country form finds nothing", async () => {
    const p = provider({
      "The Lab Braamfontein": [
        place({
          name: "The Lab",
          address: {
            amenity: "The Lab",
            road: "Juta Street",
            suburb: "Braamfontein",
            city: "Johannesburg",
          },
        }),
      ],
    });

    await expect(
      searchVenueAddress("The Lab Braamfontein", p.fetchImpl),
    ).resolves.toEqual(["Juta Street, Braamfontein, Johannesburg"]);
    expect(p.calls.map((url) => url.searchParams.get("q"))).toEqual([
      "The Lab Braamfontein, South Africa",
      "The Lab Braamfontein",
    ]);
  });

  it("drops the institution's name so a real hall is still found", async () => {
    // OpenStreetMap stores the Wits hall as "Great Hall", so the full name finds
    // nothing and the third shape has to do the work.
    const p = provider({
      "Great Hall, South Africa": [
        place({
          name: "Great Hall",
          category: "building",
          display_name: "Great Hall, Station Street, Braamfontein, Johannesburg",
          address: {
            building: "Great Hall",
            road: "Station Street",
            suburb: "Braamfontein",
            city: "Johannesburg",
          },
        }),
      ],
    });

    await expect(
      searchVenueAddress("Wits Great Hall", p.fetchImpl),
    ).resolves.toEqual(["Station Street, Braamfontein, Johannesburg"]);
    expect(p.calls.map((url) => url.searchParams.get("q"))).toEqual([
      "Wits Great Hall, South Africa",
      "Wits Great Hall",
      "Great Hall, South Africa",
    ]);
  });

  it("prefers the stadium to the railway stop that shares its name", async () => {
    const p = provider({
      "Ellis Park Johannesburg, South Africa": [
        place({
          name: "Ellis Park",
          category: "railway",
          display_name:
            "Ellis Park, Upper Railway Road, Troyeville, Johannesburg, South Africa",
          address: {
            railway: "Ellis Park",
            road: "Upper Railway Road",
            suburb: "Troyeville",
            city: "Johannesburg",
          },
        }),
        place({
          name: "Emirates Park",
          category: "leisure",
          display_name:
            "Emirates Park, South Park Lane, Troyeville, Johannesburg, South Africa",
          address: {
            leisure: "Emirates Park",
            road: "South Park Lane",
            suburb: "Troyeville",
            city: "Johannesburg",
          },
        }),
      ],
    });

    const addresses = await searchVenueAddress(
      "Ellis Park Johannesburg",
      p.fetchImpl,
    );
    expect(addresses[0]).toBe("South Park Lane, Troyeville, Johannesburg");
  });

  it("drops a result that shares no word with what was typed", async () => {
    const p = provider({
      "Campus Square, South Africa": [
        place({
          name: "Campus Square",
          category: "shop",
          display_name:
            "Campus Square, Kingsway Avenue, Aukland Park, Johannesburg",
          address: {
            shop: "Campus Square",
            road: "Kingsway Avenue",
            suburb: "Aukland Park",
            city: "Johannesburg",
          },
        }),
        place({
          name: "PEP",
          category: "shop",
          display_name: "PEP, Kingsway Avenue, Aukland Park, Johannesburg",
          address: {
            shop: "PEP",
            road: "Kingsway Avenue",
            suburb: "Aukland Park",
            city: "Johannesburg",
          },
        }),
      ],
    });

    await expect(
      searchVenueAddress("Campus Square", p.fetchImpl),
    ).resolves.toEqual(["Kingsway Avenue, Aukland Park, Johannesburg"]);
  });

  it("offers at most three distinct addresses, best first", async () => {
    const roads = ["Juta Street", "De Beer Street", "Bertha Street", "Melle Street"];
    const p = provider({
      "Braamfontein Hall, South Africa": roads.map((road, index) =>
        place({
          name: index === 0 ? "Braamfontein Hall" : `Braamfontein Room ${index}`,
          category: "building",
          display_name: `Braamfontein Hall, ${road}, Braamfontein, Johannesburg`,
          address: {
            building: "Braamfontein Hall",
            road,
            suburb: "Braamfontein",
            city: "Johannesburg",
          },
        }),
      ),
    });

    const addresses = await searchVenueAddress(
      "Braamfontein Hall",
      p.fetchImpl,
    );
    expect(addresses).toHaveLength(3);
    expect(new Set(addresses).size).toBe(3);
    expect(addresses[0]).toBe("Juta Street, Braamfontein, Johannesburg");
  });

  it("does not answer a made-up venue with somewhere that shares one word", async () => {
    // "The Lab, Braamfontein" is not in OpenStreetMap. The reduced query finds
    // labs elsewhere, and none of them mentions Braamfontein.
    const p = provider({
      "The Lab, South Africa": [
        place({
          name: "The Lab",
          display_name: "The Lab, 2 Valley Road, Cape Town, South Africa",
          address: { amenity: "The Lab", road: "2 Valley Road", city: "Cape Town" },
        }),
      ],
    });

    await expect(
      searchVenueAddress("The Lab, Braamfontein", p.fetchImpl),
    ).resolves.toEqual([]);
  });

  it("does not call the provider twice for the same venue", async () => {
    const p = provider({
      "Corner Kingsway, South Africa": [
        place({
          name: "Corner Kingsway",
          address: { road: "Kingsway", city: "Johannesburg" },
        }),
      ],
    });

    await searchVenueAddress("Corner Kingsway", p.fetchImpl);
    await searchVenueAddress("corner  kingsway", p.fetchImpl);

    expect(p.mock).toHaveBeenCalledTimes(1);
  });

  it("returns nothing rather than guessing when nothing matches", async () => {
    const p = provider();

    await expect(
      searchVenueAddress("Nowhere Hall", p.fetchImpl),
    ).resolves.toEqual([]);
  });

  it("does not spend a request on a name that is too short to search", async () => {
    const p = provider();

    await expect(searchVenueAddress("Th", p.fetchImpl)).resolves.toEqual([]);
    expect(p.mock).not.toHaveBeenCalled();
  });

  it("throws when the provider refuses, so the form can say so", async () => {
    const fetchImpl = vi.fn(
      async () => new Response("busy", { status: 503 }),
    ) as unknown as typeof fetch;

    await expect(
      searchVenueAddress("Busy Venue Hall", fetchImpl),
    ).rejects.toThrow(/Address lookup failed \(503\)/);
  });
});
