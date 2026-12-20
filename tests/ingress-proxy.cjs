// Test-only path-stripping proxy. Does not reproduce HA authentication.
const http = require("node:http");
const prefix = "/api/hassio_ingress/Test_Upper-lower123";
// The browser harness uses the public path directly. Core sends /ingress/<token>/...
// and must supply these headers itself. Never synthesize missing headers for Core.
const supervisorPath = "/ingress/Test_Upper-lower123";
function ingressRoute(req) {
    if (req.url.startsWith(prefix + "/")) return prefix;
    if (req.url.startsWith(supervisorPath + "/")
        && req.headers["x-ingress-path"] === prefix
        && req.headers["x-forwarded-prefix"] === prefix
        && req.headers["x-hass-source"] === "core.ingress") return supervisorPath;
    return null;
}
function options(req, route) {
    return {
        hostname: "172.30.32.3", port: 8099,
        path: req.url.slice(route.length) || "/", method: req.method,
        headers: route === prefix ? { ...req.headers, "x-ingress-path": prefix } : req.headers
    };
}
const server = http.createServer((req, res) => {
    if (req.url === "/harness") {
        res.setHeader("content-type", "text/html");
        res.end('<iframe src="' + prefix + '/" style="width:100%;height:800px"></iframe>');
        return;
    }
    const route = ingressRoute(req);
    if (!route) { res.writeHead(req.url.startsWith("/ingress/") ? 403 : 404); res.end(); return; }
    const upstream = http.request(options(req, route), reply => {
        res.writeHead(reply.statusCode, reply.headers);
        reply.pipe(res);
    });
    upstream.on("error", () => { res.writeHead(502); res.end(); });
    req.pipe(upstream);
});
server.on("upgrade", (req, client, head) => {
    const route = ingressRoute(req);
    if (!route) { client.destroy(); return; }
    const upstream = http.request(options(req, route));
    upstream.on("upgrade", (res, socket, upstreamHead) => {
        let response = "HTTP/1.1 101 Switching Protocols\r\n";
        for (let i = 0; i < res.rawHeaders.length; i += 2) {
            response += res.rawHeaders[i] + ": " + res.rawHeaders[i + 1] + "\r\n";
        }
        client.write(response + "\r\n");
        if (upstreamHead.length) client.write(upstreamHead);
        if (head.length) socket.write(head);
        client.pipe(socket).pipe(client);
        socket.on("error", () => client.destroy());
        client.on("error", () => socket.destroy());
    });
    upstream.on("response", () => client.destroy());
    upstream.on("error", () => client.destroy());
    upstream.end();
});
server.listen(8080, "0.0.0.0");
