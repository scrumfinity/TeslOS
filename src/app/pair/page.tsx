import { Mobile } from "@/components/login";
import { googleEnabled } from "@/lib/auth";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; failed?: string }>;
}) {
  const params = await searchParams;
  return (
    <Mobile
      google={googleEnabled}
      code={typeof params.code === "string" ? params.code : ""}
      failed={Boolean(params.failed)}
    />
  );
}
