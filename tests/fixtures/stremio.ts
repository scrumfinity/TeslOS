export async function stremioApi(
  path: string,
  payload: object,
): Promise<unknown> {
  if (!("authKey" in payload) || payload.authKey !== "test-key-only-in-memory")
    throw Error("Unexpected Stremio token");
  if (path === "getUser")
    return { _id: "tester", email: "example@example.org" };
  if (path === "addonCollectionGet" && "update" in payload && payload.update)
    return {
      addons: [
        {
          transportUrl: "stremio://addon.example/manifest.json/",
          manifest: { name: "Example", resources: [{ name: "stream" }] },
        },
        {
          transportUrl: "https://addon.example/manifest.json",
          manifest: { name: "Duplicate", resources: ["stream"] },
        },
        {
          transportUrl: "https://other.example/manifest.json",
          manifest: { name: "Other", resources: ["catalog"] },
        },
        {
          transportUrl: "https://subs.example/manifest.json",
          manifest: { name: "Subtitles", resources: ["subtitles"] },
        },
        {
          transportUrl: "http://malformed.invalid/manifest.json",
          manifest: { name: "Unsafe", resources: ["stream"] },
        },
      ],
    };
  if (path === "datastoreGet")
    return [
      { _id: "tt111", name: "Linked movie", type: "movie", removed: false },
      {
        _id: "tt222",
        name: "In progress series",
        type: "series",
        temp: true,
        removed: true,
        state: {
          timeOffset: 4000,
          duration: 16000,
          video_id: "tt222:1:1",
          lastWatched: "2026-01-02T01:00:00Z",
        },
      },
      {
        _id: "tt444",
        name: "Temporary film",
        type: "movie",
        temp: true,
        removed: true,
        state: {
          timeOffset: 1000,
          duration: 16000,
          lastWatched: "2026-01-01T01:00:00Z",
        },
      },
      {
        _id: "tt555",
        name: "Finished film",
        type: "movie",
        temp: true,
        removed: true,
        state: { timeOffset: 16000, duration: 16000 },
      },
      {
        _id: "tt333",
        name: "Deleted movie",
        type: "movie",
        removed: true,
        state: { timeOffset: 4000, duration: 16000 },
      },
    ];
  throw Error("Unexpected Stremio request");
}
