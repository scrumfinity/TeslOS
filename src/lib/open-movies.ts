// Independent Creative Commons releases. The YouTube ID only identifies the title.
function movie(
  imdb: string,
  yt: string,
  title: string,
  path: string,
  license = "by/3.0",
) {
  const file = path.slice(path.lastIndexOf("/") + 1);
  return {
    imdb,
    yt,
    title,
    channel: "Blender Foundation",
    license,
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
  ),
  movie("tt1727587", "eRsGyueVLvQ", "Sintel", "f/f1/Sintel_movie_4K.webm"),
  movie(
    "tt2285752",
    "R6MlUcmOul8",
    "Tears of Steel",
    "c/cb/Tears_of_Steel_1080p.webm",
  ),
  movie(
    "tt9249278",
    "WhWc3b3KhnY",
    "Spring",
    "a/a5/Spring_-_Blender_Open_Movie.webm",
    "by/4.0",
  ),
  movie(
    "tt0807840",
    "TLkA0RELQ1g",
    "Elephants Dream",
    "a/a2/Elephants_Dream_%282006%29.webm",
  ),
  movie(
    "tt4957236",
    "Y-rmzh0PI3c",
    "Cosmos Laundromat",
    "3/36/Cosmos_Laundromat_-_First_Cycle_-_Official_Blender_Foundation_release.webm",
    "by-sa/3.0",
  ),
];
export function releaseFor(yt: string) {
  return openMovies.find(
    (m) => m.yt === (yt === "aqz-KE-bpKQ" ? "YE7VzlLtp-4" : yt),
  );
}
