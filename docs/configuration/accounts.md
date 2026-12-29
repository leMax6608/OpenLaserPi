# Accounts and sessions

Install in a trusted, isolated network. Keep the native loopback default and connect through a host-key-verified SSH tunnel, or put a correctly configured HTTPS reverse proxy on the Pi. Ordinary LAN HTTP does not protect credentials or files. See [installation and access](../installation/linux.md).

## First administrator

Open the service and create the administrator in one form. Direct LAN or proxy setup requires the one-time setup code from the private data directory. Read it on the Pi through your authenticated terminal. It is removed after setup. Choose a long, unique password. Nonempty passwords have no composition or reuse rules. The 256-character input limit bounds resource use. Spaces are preserved when hashing.

Keep **Simulation** selected and choose **Start simulator**. **My laser** accepts a manufacturer and model or an imported profile. With no camera or MQTT setup requested, it takes you directly to **Machine** without opening a port. A rejected LAN setup code returns to the code field, keeps the selected profile and requires a fresh safety check.

## No password

**Anyone who reaches the service on your local network and knows the account name gets its entire role.** This includes administrator privileges, camera and file access, and any machine operations permitted by the independent hardware and server controls. Do not select this mode on a shared or untrusted network. Never expose this service to the Internet or forward its port.

- Choose **No password** at setup or when adding a user. At login, enter the name and leave the password blank. No recovery key is created.
- To change an existing account, open **Settings → Change password → No password**. A password account requires the current password once. An existing paired session can explicitly switch without its old key. Other sessions and API tokens are revoked. The current browser receives a new 30-day session. No account is automatically converted.
- To require a password again, set one under **Change password**. This signs out all devices. A disabled account cannot sign in.
- This mode accepts only direct loopback, RFC 1918 IPv4 and unique-local IPv6 clients, subject to the configured access list. Forwarded requests and configured public origins are excluded. A proxy that hides its presence could appear local. Never forward a name-only deployment.
- No second secret is available to confirm sensitive account or system changes. A valid browser session with the required role is still mandatory. Service maintenance guards, explicit confirmation words, independent interlocks, local enable and fresh job approval still apply. The private backup encryption key is separate.

## Trusted browsers

Choose **Settings → Change password → Use a recovery key instead**, confirm your current credential and save the generated account recovery key privately. The server shows it once. It is separate from the backup encryption key. Switching revokes prior sessions and API tokens. The browser making this change stays signed in. To return to a password, confirm with your recovery key and enter a new password. Never use a shared browser for this mode.

On another private device, choose **Pair this browser**. From your signed-in account choose **Settings → Pair another browser**. Enter the same username and the single-use 12-digit code on the second device. Only the latest code works. It expires after three minutes, five failed attempts, a server restart, or revocation of the issuing session. Closing the display only hides the code. A pairing code cannot authorize a password change or a restore.

After logout or expiry, sign in with a paired device's code or enter the recovery key in the password field. Anyone holding that key can take over the account. Paired sign-in requires proof from a trusted browser or the old recovery key. Browser sessions are specific to the address used, so use the same hostname across visits. Avoid switching credentials while controlling equipment.

## Editing accounts

Click your name in the sidebar or choose **Settings → Account**. **Edit account** changes your username while keeping your account ID, projects and presets. **Change password** also lets you switch between password and trusted browser access. Accounts with a password or key use that credential for protected changes, except for the explicit switch described above.

Under **Settings → Users**, administrators can edit other accounts. Leave the new password blank for a rename. Supplying a replacement revokes all sessions and API tokens for that account. A password reset also ends password-free access for that account.

## Responsibility

| Principal | Allowed |
| --- | --- |
| Monitor | Observe status, alarms, positions and job history. Read shared workshop files, designs and preview streams. |
| Operator | Monitor access plus file, design and process editing, preflight, simulator controls, eligible local USB operation and job authorization |
| Administrator | Operator access plus other accounts, machine profile changes, optional connection settings, extensions, USB inspection, recovery and release staging |
| API token | Read or operate within the owner's role. No administrator or credential-management access. An operator token can interrupt a running USB job, but cannot open, own, start or resume it. |

OpenLaserPi is a shared workshop. Monitor access includes work products and camera views. Organize separate installations if those resources require separate access boundaries. Never give a token access it does not need.

Under **Settings**, create a user with the intended role. A role change requires the acting administrator’s password or recovery key when configured. The target must sign in again and issue new API tokens. You cannot change your own role or disable your own account. Disabling an account revokes its sessions and tokens. Re-enabling it keeps the password and does not restore old credentials.

On [supervised USB](../api/http.md#multiple-clients), ownership is tied to the login that opened the connection. Plan for the full job and pauses to fit within the remaining session. The machine page shows the time left under **Controller readings** for administrators. The top bar warns the owner during the last fifteen minutes. If a password change, revocation or logout affects the owner, the Pi will try to stop active work. An independent physical stop and continuous in-person supervision are essential. Finish work and disconnect first when possible.

Under **Account**, inspect signed-in sessions and their expiry, revoke other sessions or change your password. Changing it verifies the current one and removes every existing session and API token for your account. Save open designs first. A currently running simulation remains under server ownership and never auto-resumes after a fault. Create and test an additional administrator account before losing access to the first one.

## Credential handling

- Password sessions last eight hours. Password-free browser sessions last 30 days. Cookies are HttpOnly and SameSite Strict. Set `OLP_SECURE=1` for HTTPS. Expiry is enforced by the server, including for open WebSockets.
- Tokens can be issued for 1 to 90 days. Copy a token once from **Settings → API tokens** into your client secret store. Use an Authorization header. Keep tokens out of URLs, shell history, screenshots, issue reports and browser storage.
- The database holds credential digests. Session and token secrets are generated from 32 random bytes. Passwords are individually salted and stored with scrypt, N=32768, r=8, p=3. Password verification is serialized to bound concurrent memory use. Review the [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) and [authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).
- Job preflight belongs to one user and one credential, expires after 120 seconds and can be consumed only once. The server checks authorization again after background processing and optional camera work. A new login cannot reuse a prior session's approval.
- Account state and password hashes are sensitive. Protect the data directory and independent recovery key. Backups exclude session and API credentials. Review [recovery behavior](../installation/recovery.md) before restoring.
