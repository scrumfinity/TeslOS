export type Channel = {
  id: string;
  title: string;
  avatar: string;
  handle?: string;
  subscribers?: string;
};
export type Clip = {
  yt: string;
  title: string;
  channel: string;
  channelId: string;
  thumbnail: string;
  published: string;
  externalOnly?: boolean;
};
export type Feed = { channels: Channel[]; videos: Clip[]; next?: string };
export const featured = [
  "UC5WjFrtBdufl6CZojX3D8dQ", // Tesla
  "UCLA_DiR1FfKNvjuUpBHmylQ", // NASA
  "UCSMOQeBJ2RAnuFungnQOxLg", // Blender
  "UCjOl2AUblVmg2rA_cRgZkFg", // Top Gear
  "UCHnyfMqiRRG1u-2MsSQLbXA", // Veritasium
  "UCAuUUnT6oDeKwE6v1NGQxug", // TED
];
export function channelInput(value: string) {
  if (/^@[\p{L}\p{N}._-]{3,40}$/u.test(value)) return value;
  try {
    const url = new URL(value);
    if (
      !["www.youtube.com", "m.youtube.com", "youtube.com"].includes(
        url.hostname,
      )
    )
      return;
    const [, path, id] = url.pathname.split("/");
    if (path === "channel" && /^UC[\w-]{22}$/.test(id)) return id;
    if (path.startsWith("@")) return decodeURIComponent(path);
  } catch {
    return;
  }
}
