import { Dashboard } from "@/components/dashboard";
import { googleEnabled } from "@/lib/auth";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ failed?: string }>;
}) {
  return (
    <Dashboard
      google={googleEnabled}
      failed={Boolean((await searchParams).failed)}
    />
  );
}
