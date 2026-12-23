import { ConvexHttpClient } from "convex/browser";
import { api } from "../../../../../convex/_generated/api";

const videoId = /^[\w-]{11}$/;

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("videoId") || "";
  if (!videoId.test(id))
    return Response.json(
      { error: "Neplatné ID videa YouTube." },
      { status: 400 },
    );
  const url =
    process.env.TESLOS_E2E === "1"
      ? "http://127.0.0.1:3550"
      : process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url)
    return Response.json(
      { error: "Convex není nakonfigurovaný." },
      { status: 500 },
    );
  try {
    const client = new ConvexHttpClient(url);
    const result = await client.action(api.ytSource.resolve, { videoId: id });
    return Response.json(result, {
      headers: { "cache-control": "private, no-store" },
    });
  } catch {
    return Response.json(
      { error: "YouTube video se nepodařilo připravit." },
      { status: 502 },
    );
  }
}
