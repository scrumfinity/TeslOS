import { Dashboard } from "@/components/dashboard";
import { googleEnabled } from "@/lib/auth";
import { publicMedia } from "@/lib/media";
function mediaCatalog() {
  const json = process.env.TESLOS_PUBLIC_MEDIA;
  if (!json) return {};
  try {
    return publicMedia.parse(JSON.parse(json));
  } catch {
    console.warn("Invalid TESLOS_PUBLIC_MEDIA. Ignoring public media catalog.");
    return {};
  }
}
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
