# Private HTTPS access

The simplest access method is the [SSH tunnel](linux.md#install-on-the-pi). For several trusted workshop clients, a same-host reverse proxy can terminate HTTPS. Keep OpenLaserPi bound to 127.0.0.1. Use a single private hostname, no Internet forwarding, a firewall restricted to known workshop clients and a certificate issued by a CA those clients trust. A .local name requires a trusted local CA. Do not ignore certificate warnings or copy private keys into the repository.

## Prepare the service

1. Record your existing host configuration. Wait for the simulator to be idle. Isolate real equipment before maintenance. Plan local shell access if a configuration error interrupts the browser connection.
2. Install nginx on the Pi from a trusted distribution repository. Review any default listeners and remove unwanted exposure before allowing LAN access. This example uses a dedicated port. Make sure no other site uses it.
3. Put the issued certificate chain and its private key at `/etc/openlaserpi/tls/fullchain.pem` and `/etc/openlaserpi/tls/privkey.pem`. Use a root-owned 0700 directory and root-only 0600 key. The server process does not need the key. Set up renewal and test it separately.
4. Copy the [nginx template](../../deployment/nginx/openlaserpi.conf) into a file included in the nginx `http` context, typically `/etc/nginx/conf.d/openlaserpi.conf`. The template listens on loopback. Replace **only** the listen address with your private Pi address for LAN use. Leave the upstream on loopback. Substitute your certificate hostname in both name checks. Keep port 8443 or change all references consistently.
5. Check `sudo nginx -t`. Edit `/etc/openlaserpi/server.env` with `sudoedit`, updating the following keys without duplicating them. Keep the existing data and maintenance settings. A non-default upstream port must match the proxy.

```ini
OLP_HOST=127.0.0.1
OLP_PORT=8787
OLP_SECURE=1
OLP_ORIGIN=https://openlaserpi.local:8443
```

6. Restart the idle application service with `sudo systemctl restart openlaserpi`. Reload nginx with `sudo systemctl reload nginx`. Use the exact HTTPS URL from `OLP_ORIGIN` in the browser. Confirm the trusted host and certificate. First setup behind a proxy requires the one-time pairing code even on loopback.
7. Verify sign-in, a live **Overview** and logout. Confirm the browser can establish a `wss` connection to `/api/events`. The service sends HSTS for one year when secure mode is enabled. Use a dedicated hostname with a long-term certificate plan. Keep an independent shell recovery path. After enabling HTTPS, plain HTTP tunnels do not provide an equivalent web login.

## Proxy behavior

The template preserves the public Host and Origin, forwards [WebSocket upgrades](https://nginx.org/en/docs/http/websocket.html), disables response caching and request buffering, and passes the server's CSP and sandbox directives through unchanged. It uses [TLS 1.2 and 1.3](https://nginx.org/en/docs/http/configuring_https_servers.html). Keep the [streaming settings](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_request_buffering) for large files and camera responses. Authenticated application quotas still apply. The proxy caps individual requests at 1 GiB. If your deployment needs larger encrypted restores, review the storage budget and cap explicitly. The application treats proxied client IPs as the same loopback peer for network rate limits. It ignores forwarded client identity headers.

If login fails, check the exact HTTPS origin, port, time, certificate and cookie policy. For a rollback restore the prior environment file from the local console, disable the proxy site and return to the verified SSH tunnel on a different local hostname. Do not expose the upstream as a workaround.
