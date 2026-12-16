# Background call alerts

TeamWorkspace rings in an open signed-in workspace when browser audio is permitted.
Optional Web Push alerts can also reach a supported browser while another site or
application is in use, and in some browsers after the workspace tab is closed.
The browser and operating system control notification sounds. A website cannot
force a continuous ringtone when the browser is closed, suspended, or notifications
are blocked.

## Server setup

Use HTTPS in production. Push also works on localhost for development. Generate a
VAPID key pair once using the API container's installed cryptography package.

```sh
docker compose exec -T api python - <<'PY'
import base64
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
def b64(value):
    return base64.urlsafe_b64encode(value).rstrip(b'=').decode()
key = ec.generate_private_key(ec.SECP256R1())
print("CALL_PUSH_PUBLIC_KEY=" + b64(key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)))
print("CALL_PUSH_PRIVATE_KEY=" + b64(key.private_numbers().private_value.to_bytes(32, 'big')))
PY
```

Put the generated values in the server's private `.env` file, together with
`CALL_PUSH_SUBJECT=mailto:your-admin-address@example.com`. Keep the private key
secret and stable. Do not commit it to Git. Rebuild and restart the API and frontend
with `docker compose up -d --build api frontend`. The API applies migrations on
startup. If using another deployment method, install the updated requirements,
apply Django migrations and restart the application with the same environment
variables.

## Enable in each browser

Sign in, open Settings → Background call alerts, and select Enable background
alerts. Allow notifications when prompted. Enable browser and operating-system
notification sounds. Repeat for each browser or device that should receive calls.
The browser must support Web Push and service workers. On iOS, Web Push generally
requires an installed Home Screen web app. Browser or OS power-saving settings may
delay delivery. Fully quitting a browser can prevent delivery.

To test, keep the recipient signed in, switch to another site or application,
and call them from a different account. Click the notification to return to the
workspace. Open the workspace once and interact with it to allow its in-page
ringtone. Re-enable alerts if browser site data was cleared or keys were rotated.
