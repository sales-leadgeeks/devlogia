# Sign-in problems

| What you see | Why, and what to do |
| --- | --- |
| "Wrong email or password", but both are right | After five wrong attempts an account pauses, from one minute up to half an hour, and says nothing about it. Its owner got an email. Wait, or reset the password, which ends the pause |
| Signing in works and leads back to the sign-in page | `NEXTAUTH_URL` does not match the address in the browser, including `https://`. A cookie that is only for HTTPS is not sent over HTTP |
| Everybody has to sign in again after a deployment | `NEXTAUTH_SECRET` changed, or is different between processes. `AUTH_SECRET` comes first if both are set: use one of them |
| `JWT_SESSION_ERROR` with "decryption operation failed" in the log | The same: an old cookie and a new secret. It ends when people sign in again |
| "A session could not be checked" in the log, and the console says that the database does not answer | The database is down or too slow. Nobody is signed out by it. See [When something breaks](OPERATIONS.md#when-something-breaks) |
| "Too many attempts" for people who did nothing | `TRUSTED_PROXY_HOPS` is wrong, so everybody seems to come from the address of the proxy |
| The code of the authenticator app is refused | The clock of the phone or of the server is wrong. A code also works only once. Recovery codes always work |
| Phone and recovery codes are gone | The owner opens **Users** and resets the two-factor sign-in |
| GitHub or Google says there is no account | Signing in like this works only for people who were invited with the same, confirmed address. Accounts with two-factor sign-in use their password |
| No email with the link arrives | Without `RESEND_API_KEY` and `EMAIL_FROM` a production site sends none. Otherwise see what waits under **System**. The owner can also copy a link for a new password under **Users** |
| The only owner cannot get in | See below |

## The last way in

Run the command that created [the first account](DEPLOYMENT.md#the-first-account) again, with the same address and a new password. It ends the pause, all sessions and the two-factor sign-in of that account, and makes it an owner. The audit log has an entry about it.
