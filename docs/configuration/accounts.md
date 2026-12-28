# Accounts and sessions

Install in a trusted, isolated network. Keep the native loopback default and connect through a host-key-verified SSH tunnel, or put a correctly configured HTTPS reverse proxy on the Pi. Ordinary LAN HTTP does not protect credentials or files. See [installation and access](../installation/linux.md).

## First administrator

Before the first account exists, only first-run information, health and static web assets are public. Use the local browser at the tunnel endpoint. Direct LAN or proxy setup requires the one-time pairing code from the server's private data directory. Read it on the Pi through your authenticated terminal. Use a unique password from a password manager. The minimum is twelve non-padding characters including any internal spaces. Leading and trailing spaces are preserved when hashing. The server removes the pairing code after account creation.

## Responsibility

| Principal | Allowed |
| --- | --- |
| Monitor | Observe status, alarms, positions and job history. Read shared workshop files, designs and preview streams. |
| Operator | Monitor access plus file, design and process editing, preflight, simulator controls, eligible local USB operation and job authorization |
| Administrator | Operator access plus other accounts, machine profile changes, optional connection settings, extensions, USB inspection, recovery and release staging |
| API token | Read or operate within the owner's role. No administrator or credential-management access. An operator token can interrupt a running USB job, but cannot open, own, start or resume it. |

OpenLaserPi is a shared workshop. Monitor access includes work products and camera views. Organize separate installations if those resources require separate access boundaries. Never give a token access it does not need.

Under **Settings**, create a user with the intended role. A role change requires the acting administrator's password. The target must sign in again and issue new API tokens. You cannot change your own role or disable your own account. Disabling an account revokes its sessions and tokens. Re-enabling it keeps the password and does not restore old credentials.

On [supervised USB](../api/http.md#multiple-clients), ownership is tied to the login that opened the connection. Plan for the full job and pauses to fit within the remaining session. The machine page shows the time left under **Controller readings** for administrators. The top bar warns the owner during the last fifteen minutes. If a password change, revocation or logout affects the owner, the Pi will try to stop active work. An independent physical stop and continuous in-person supervision are essential. Finish work and disconnect first when possible.

Under **Account**, inspect signed-in sessions and their expiry, revoke other sessions or change your password. Changing it verifies the current one and removes every existing session and API token for your account. Save open designs first. A currently running simulation remains under server ownership and never auto-resumes after a fault. Create and test an additional administrator account before losing access to the first one.

## Credential handling

- Web sessions have a fixed eight-hour lifetime. Cookies are HttpOnly and SameSite Strict. Set `OLP_SECURE=1` for HTTPS. Expiry is enforced by the server, including for open WebSockets.
- Tokens can be issued for 1 to 90 days. Copy a token once from **Settings → API tokens** into your client secret store. Use an Authorization header. Keep tokens out of URLs, shell history, screenshots, issue reports and browser storage.
- The database holds credential digests. Session and token secrets are generated from 32 random bytes. Passwords are individually salted and stored with scrypt, N=32768, r=8, p=3. Password verification is serialized to bound concurrent memory use. Review the [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) and [authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).
- Job preflight belongs to one user and one credential, expires after 120 seconds and can be consumed only once. The server checks authorization again after background processing and optional camera work. A new login cannot reuse a prior session's approval.
- Account state and password hashes are sensitive. Protect the data directory and independent recovery key. Backups exclude session and API credentials. Review [recovery behavior](../installation/recovery.md) before restoring.
