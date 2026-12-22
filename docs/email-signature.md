# Email signature

Every OpenInbox mailbox (company email) uses the same signature design. Paste it in **OpenInbox → Settings → Signature**: pick the inbox, paste the HTML into **Signature**, check the preview, then click **Save**.

- The template is `docs/email-signature-template.html`. Replace `{{NAME}}`, `{{TITLE}}` and `{{CONTACT}}`.
- It's the compact version: a small logo (`https://mcsweenstransport.com/email/signature-logo.png`) beside the company name, tagline and website as real text. Spam filters mark down emails that are mostly picture. The big banner scored 9.4/10 on mail-tester.com, losing points for being about three quarters picture. The banner version is kept as `docs/email-signature-template-banner.html` for special emails.
- `{{CONTACT}}` is one line, for example:
  `M: <a href="tel:+14730000000" style="color: #444444; text-decoration: none;">+1 (473) 000-0000</a> &nbsp;|&nbsp; E: <a href="mailto:name@mcsweenstransport.com" style="color: #01204f; text-decoration: none;">name@mcsweenstransport.com</a>`
- The banner is served from the website at `https://mcsweenstransport.com/email/signature-banner.png`, so it shows in other people's email apps. Don't rename or move it: emails that were already sent still point there.
- Navy and gold from the company card: navy `#01204f`, gold `#eab12c` (the darker `#9a6a0a` for gold text on white, so it stays readable).
- Plain fonts (Arial) and tables only, so it looks the same in Gmail, Outlook and phone mail apps.
