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
      { _id: "tt333", name: "Deleted movie", type: "movie", removed: true },
    ];
  throw Error("Unexpected Stremio request");
}
