// Independent Creative Commons releases. The YouTube ID only identifies the title.
function movie(
  imdb: string,
  yt: string,
  title: string,
  path: string,
  blenderId: string,
  license = "by/3.0",
) {
  const file = path.slice(path.lastIndexOf("/") + 1);
  return {
    imdb,
    yt,
    title,
    channel: "Blender Foundation",
    license,
    blenderId,
    credit: "https://commons.wikimedia.org/wiki/File:" + file,
    video:
      "https://upload.wikimedia.org/wikipedia/commons/transcoded/" +
      path +
      "/" +
      file +
      ".720p.vp9.webm",
  };
}
export const openMovies = [
  movie(
    "tt1254207",
    "YE7VzlLtp-4",
    "Big Buck Bunny",
    "c/c0/Big_Buck_Bunny_4K.webm",
    "6402b77c-b61f-4a06-96ca-c8420a2becf4",
  ),
  movie(
    "tt1727587",
    "eRsGyueVLvQ",
    "Sintel",
    "f/f1/Sintel_movie_4K.webm",
    "0eb052d0-fd51-43e6-aa33-ecdbf77a5d40",
  ),
  movie(
    "tt2285752",
    "R6MlUcmOul8",
    "Tears of Steel",
    "c/cb/Tears_of_Steel_1080p.webm",
    "8533ea43-4271-4a57-9694-e9d0b35e1aa1",
  ),
  movie(
    "tt9249278",
    "WhWc3b3KhnY",
    "Spring",
    "a/a5/Spring_-_Blender_Open_Movie.webm",
    "3d95fb3d-c866-42c8-9db1-fe82f48ccb95",
    "by/4.0",
  ),
  movie(
    "tt0807840",
    "TLkA0RELQ1g",
    "Elephants Dream",
    "a/a2/Elephants_Dream_%282006%29.webm",
    "cccc3e60-0291-4ecc-aa56-39b2e2c7d0d5",
  ),
  movie(
    "tt4957236",
    "Y-rmzh0PI3c",
    "Cosmos Laundromat",
    "3/36/Cosmos_Laundromat_-_First_Cycle_-_Official_Blender_Foundation_release.webm",
    "f507dfdc-e73e-45a4-9778-d758cbe1ce96",
    "by-sa/3.0",
  ),
];
export function releaseFor(yt: string) {
  return openMovies.find(
    (m) => m.yt === (yt === "aqz-KE-bpKQ" ? "YE7VzlLtp-4" : yt),
  );
}
