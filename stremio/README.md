# Hosted Stremio Service

The Tesla/browser player uses a shared Stremio streaming engine instead of a local
instance (`http://127.0.0.1:11470`) so it works over HTTPS and without Local
Network Access permissions. User accounts, addons, libraries and history remain
per-user in the existing Convex/Stremio integration; this engine only handles
torrents, cache and HLS transcoding.

## Deploy

```sh
# On the media VPS
apt-get install -y ffmpeg
mkdir -p /opt/stremio /var/lib/stremio/app
curl -fsSL https://dl.strem.io/server/v4.21.1/desktop/server.js -o /opt/stremio/server.js
node patch-server.mjs /opt/stremio/server.js
cp server-settings.json /var/lib/stremio/app/server-settings.json
# copy stremio.service to /etc/systemd/system/stremio.service
systemctl daemon-reload
systemctl enable --now stremio
```

Caddy proxies `/stremio/*` on `https://media.teslos.app` to `127.0.0.1:11470`.
The default `NEXT_PUBLIC_STREMIO_SERVICE_URL` is
`https://media.teslos.app/stremio`.

`patch-server.mjs` keeps audio and video fragment timestamps on the playlist
timeline after an HLS v2 seek, fixing stalled resume playback and missing audio
with hls.js.
