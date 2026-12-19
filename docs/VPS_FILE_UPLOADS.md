# VPS shared file uploads

The application accepts PNG, JPEG, WebP, PDF and TXT files up to 5 MiB. The reverse proxy must allow the multipart body, including metadata and form overhead. A proxy-generated HTTP 413 never reaches Django.

For Nginx, add `client_max_body_size 6m;` inside the active TeamWorkspace server block (or the relevant API location). Preserve the existing proxy, TLS, and WebSocket settings. Validate with `sudo nginx -t`, then reload with `sudo systemctl reload nginx`. Do not change the application file limit or replace the full virtual host.

If uploads fail with HTTP 500 or 503, inspect `docker compose logs --tail=100 api` and check free disk space, the private upload volume's write access, and migration status. Do not delete volumes or retry uncertain uploads before checking the Shared Files list.
