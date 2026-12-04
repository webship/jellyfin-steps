#!/usr/bin/env bash
# Remove the demo of a line (its container, its files):   bash .github/scripts/remove-demo.sh <line> [--image]
set -uo pipefail
LINE="${1:-12.4}"
case "${LINE}" in 12.4|10.11.11) ;; *) echo "No line ${LINE}: the demo has 12.4 and 10.11.11." ; exit 1 ;; esac
ROOT="$(cd "$(dirname "$0")/../.." && pwd)" ; TAG="${LINE//./-}" ; NAME="jellyfin-steps-${TAG}"
IMAGE="$(docker inspect -f '{{.Config.Image}}' "${NAME}" 2> /dev/null)"
docker rm -f "${NAME}" > /dev/null 2>&1
rm -rf "${ROOT}/demo-app/${TAG}"
[ "${2:-}" = --image ] && [ -n "${IMAGE}" ] && docker rmi "${IMAGE}" > /dev/null 2>&1
echo "The demo of Jellyfin ${LINE} is removed."
