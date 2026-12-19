# Email signature

Every OpenInbox mailbox (company email) uses the same signature design. Paste it in **OpenInbox → Settings → Signature**: pick the inbox, paste the HTML into **Signature**, check the preview, then click **Save**.

- The template is `docs/email-signature-template.html`. Replace `{{NAME}}`, `{{TITLE}}` and `{{CONTACT}}`.
- `{{CONTACT}}` is one line, for example:
  `M: <a href="tel:+14730000000" style="color: #444444; text-decoration: none;">+1 (473) 000-0000</a> &nbsp;|&nbsp; E: <a href="mailto:name@mcsweenstransport.com" style="color: #018299; text-decoration: none;">name@mcsweenstransport.com</a>`
- The banner is served from the website at `https://mcsweenstransport.com/email/signature-banner.png`, so it shows in other people's email apps. Don't rename or move it: emails that were already sent still point there.
- Colours come from the bus logo: teal `#018299`, ink `#111111`, sun `#f5cd3c`.
- Plain fonts (Arial) and tables only, so it looks the same in Gmail, Outlook and phone mail apps.
