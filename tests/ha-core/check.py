"""Exercise the installed add-on via a running Home Assistant Core HTTP server."""

import asyncio
import sys

import aiohttp

CORE = "http://127.0.0.1:8123"
PREFIX = "/api/hassio_ingress/Test_Upper-lower123"
BASE = CORE + PREFIX


async def check_core(client):
    for attempt in range(90):
        try:
            async with client.ws_connect(CORE + "/api/websocket") as ws:
                hello = await ws.receive_json(timeout=10)
                assert hello["type"] == "auth_required", hello
                assert hello["ha_version"] == sys.argv[1], hello
                print("Home Assistant Core", hello["ha_version"], flush=True)
                break
        except aiohttp.ClientConnectorError:
            if attempt == 89:
                raise
            await asyncio.sleep(1)
    async with client.get(CORE + "/api/") as response:
        assert response.status == 401, response.status
    # Core opens the API during bootstrap, before custom integrations load.
    # A missing route (404) is never a successful access-control check.
    for attempt in range(60):
        async with client.get(CORE + "/api/hassio_ingress/InvalidToken/") as response:
            if response.status != 404 or attempt == 59:
                assert response.status == 403, (response.status, await response.text())
                break
        await asyncio.sleep(1)


async def main():
    async with aiohttp.ClientSession(
        timeout=aiohttp.ClientTimeout(total=15), cookie_jar=aiohttp.DummyCookieJar()
    ) as client:
        await check_core(client)
        await check_addon(client)


async def check_addon(client):
    async with client.get(BASE + "/", allow_redirects=False) as response:
        assert response.status == 302, response.status
        assert response.headers["Location"] == PREFIX + "/dashboard"
    async with client.get(BASE + "/dashboard") as response:
        assert response.status == 200, response.status
        html = await response.text()
        assert f'<base href="{PREFIX}/">' in html
        assert "__KUMA_INGRESS_PATH__" not in html
    async with client.ws_connect(
        BASE + "/socket.io/?EIO=4&transport=websocket", origin=CORE
    ) as ws:
        hello = await ws.receive_str(timeout=10)
        assert hello.startswith("0{") and '"sid"' in hello, "Missing Engine.IO handshake"
        await ws.send_str("40")
        async with asyncio.timeout(10):
            while not (await ws.receive_str()).startswith("40"):
                pass
    print("Core Ingress passed: Kuma redirect, HTML base, Engine.IO and Socket.IO")


asyncio.run(main())
