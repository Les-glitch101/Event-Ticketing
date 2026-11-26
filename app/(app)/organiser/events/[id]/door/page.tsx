import { redirect } from "next/navigation";

type PageProps = {
  params: Promise<{ id: string }>;
};

// The offline door is no longer a separate page: /checkin decides online and
// offline itself. Old links, bookmarks and cached phone addresses land there.
export default async function DoorPage({ params }: PageProps) {
  const { id } = await params;
  redirect(`/organiser/events/${id}/checkin`);
}
