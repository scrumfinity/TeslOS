import { Dashboard } from "@/components/dashboard";
import { googleEnabled } from "@/lib/auth";
import { mediaCatalog } from "@/lib/server-media";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ failed?: string }>;
}) {
  return (
    <Dashboard
      media={mediaCatalog()}
      google={googleEnabled}
      failed={Boolean((await searchParams).failed)}
    />
  );
}
