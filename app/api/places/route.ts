import { isManager } from "@/lib/events";
import { searchVenueAddress } from "@/lib/places";
import { getCurrentUser } from "@/lib/session";

// The event form calls this when the organiser presses "Find address". It is a
// route rather than a server action so a slow lookup cannot hold the form's own
// submission open, and a failure is a message next to the field.
//
// The provider allows about one request a second for the whole application, so
// the route asks the same question as the form it serves: is this an organiser?
// Without that, anyone with the URL could spend the allowance and leave the
// form waiting or refused.
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return Response.json(
      { addresses: [], error: "Sign in again to search for an address." },
      { status: 401 },
    );
  }
  if (!isManager(user)) {
    return Response.json(
      { addresses: [], error: "Only organisers search for an address." },
      { status: 403 },
    );
  }

  const query = new URL(request.url).searchParams.get("q") ?? "";

  if (query.trim().length < 3) {
    return Response.json(
      {
        addresses: [],
        error: "Type at least three characters of the venue name.",
      },
      { status: 400 },
    );
  }

  try {
    const addresses = await searchVenueAddress(query);
    return Response.json(
      { addresses },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    // The reason is carried to the form rather than swallowed: a refused
    // provider, a rate limit and a timeout are different problems, and "no
    // address found" for all three is what made this look broken.
    const detail = error instanceof Error ? error.message : "unknown error";
    console.error("Venue address lookup failed:", error);
    return Response.json(
      { addresses: [], error: `The address search failed: ${detail}` },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
