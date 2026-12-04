#!/usr/bin/env bash
# The demo of this pack's own suite: the media server's official image of a line, by its digest, capped at 1 GB, run as
# your user, its media made first by the image's own ffmpeg (demo/make-media.sh, no network), its admin made through
# its setup wizard with the password from the environment (never from a command line; it refuses to start without
# one), remote access off, no plugin repository, both libraries with no metadata from the internet, and its web client
# without the players that load a script from another site (Google Cast's sender, YouTube's player): its config.json,
# made from the image's own, mounted over it.
#   JELLYFIN_ADMIN_PASSWORD=… bash .github/scripts/build-demo.sh <line>     (12.4 or 10.11.11)
set -uo pipefail
LINE="${1:-12.4}"
case "${LINE}" in
  12.4) IMAGE='docker.io/jellyfin/jellyfin@sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771' ; PORT=8760 ;;
  10.11.11) IMAGE='docker.io/jellyfin/jellyfin@sha256:aefb67e6a7ff1debdd154a78a7bbb780fd0c873d8639210a7f6a2016ad2b35db' ; PORT=8762 ;;
  *) echo "No line ${LINE}: the demo has 12.4 and 10.11.11." ; exit 1 ;;
esac
if [ "${#JELLYFIN_ADMIN_PASSWORD}" -lt 12 ] ; then
  echo "Set JELLYFIN_ADMIN_PASSWORD in the environment (12 characters or more): the demo never runs without the admin's password." ; exit 1
fi
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TAG="${LINE//./-}" ; NAME="jellyfin-steps-${TAG}" ; DIR="${ROOT}/demo-app/${TAG}"
docker rm -f "${NAME}" > /dev/null 2>&1
rm -rf "${DIR}" ; mkdir -p "${DIR}/config" "${DIR}/cache" "${DIR}/media" ; chmod 700 "${DIR}"
docker image inspect "${IMAGE}" > /dev/null 2>&1 || docker pull -q "${IMAGE}" > /dev/null || exit 1
docker run --rm --network none --user "$(id -u):$(id -g)" --entrypoint sh -v "${ROOT}/demo:/demo:ro" -v "${DIR}/media:/media" \
  "${IMAGE}" /demo/make-media.sh /media || { echo "The demo's media could not be made." ; exit 1 ; }
docker run --rm --network none --entrypoint cat "${IMAGE}" /jellyfin/jellyfin-web/config.json \
  | python3 "${ROOT}/demo/web-config.py" > "${DIR}/web-config.json" || { echo "The web client's config.json could not be made." ; exit 1 ; }
docker run -d --name "${NAME}" --user "$(id -u):$(id -g)" --memory 1g --memory-swap 1g -p "127.0.0.1:${PORT}:8096" \
  -v "${DIR}/config:/config" -v "${DIR}/cache:/cache" -v "${DIR}/media:/media:ro" \
  -v "${DIR}/web-config.json:/jellyfin/jellyfin-web/config.json:ro" "${IMAGE}" > /dev/null || exit 1
for i in $(seq 1 90) ; do
  if [ "$(curl -fs "http://127.0.0.1:${PORT}/health" 2> /dev/null)" = 'Healthy' ] ; then
    python3 "${ROOT}/.github/scripts/setup-demo.py" "http://127.0.0.1:${PORT}" "Webship demo ${LINE}" || exit 1
    echo "The demo of Jellyfin ${LINE} is up at http://127.0.0.1:${PORT}." ; exit 0
  fi
  sleep 1
done
echo "The demo of Jellyfin ${LINE} did not answer." ; docker logs --tail 40 "${NAME}" 2>&1 | sed -E 's/[0-9a-fA-F]{32}/…/g' ; exit 1
