#!/usr/bin/env bash
# The calling workflow creates the isolated network and starts the app and Supervisor fixture.
set -euo pipefail
ha_core_version=2026.12.3
image="ghcr.io/home-assistant/home-assistant:$ha_core_version"
fixtures="$PWD/tests/ha-core"
cleanup() {
  if [ "$?" -ne 0 ]; then docker logs --tail 120 ha-core-ci || true; fi
  docker rm -f ha-core-ci >/dev/null || true
}
trap cleanup EXIT
docker run -d --name ha-core-ci --network ingress-test --ip 172.30.32.5 \
  -v "$fixtures/configuration.yaml:/config/configuration.yaml:ro" \
  -v "$fixtures/custom_components:/config/custom_components:ro" \
  -v "$fixtures:/checks:ro" \
  --entrypoint python "$image" -m homeassistant --config /config --skip-pip
docker exec ha-core-ci python /checks/check.py "$ha_core_version"
