# Security

Please report a problem through **Security → Report a vulnerability** on GitHub, not in a public issue.

## What is in place

- **Passwords:** scrypt with a random salt. Eight wrong tries from one address lock that address for 15 minutes.
- **Sessions:** random 256-bit tokens in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie. Only the SHA-256 is stored. Changing a password signs out every device.
- **Access:** each request checks membership and role on the server. Tests cover outsiders, viewers and editors.
- **Writes from other sites** are refused by checking the `Origin` header.
- **Input:** validated with a schema and size limits. All SQL uses bound values.
- **Browser:** a strict content security policy with no inline scripts or styles, and no third-party requests.
- **AI:** the model has no tools and cannot change data. Its output is validated and shown as plain text.
- **Limits:** request limits per address, and daily AI limits per person and for the whole site.
- **Recordings** are sent to the speech model in pieces and never stored.
- **Logs** contain a request ID, route and status, not transcripts, passwords or tokens.

## What is not in place

- Email addresses are not verified, and there is no two-factor sign-in.
- Transcripts are encrypted at rest by Cloudflare, not end to end.
- Request limits are counted per Cloudflare location, so they are approximate.
- A planted line in a transcript can still mislead the model. The source link next to each item is there so people can check.

This is a portfolio project. Do not put confidential meetings in the public demo.
