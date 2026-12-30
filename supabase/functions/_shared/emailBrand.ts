// Account emails (welcome, invites, card and ride changes, hotel reports…) in
// the look of the operator the person or hotel belongs to: its name, logo,
// colour and footer line (TransportOperator logo_url, accent_color,
// email_footer). McSween Transport, the default operator, keeps its emails
// exactly as they are. If the operator can't be found the email still goes,
// in the McSween look.

export const DEFAULT_BRAND = {
  name: 'McSween Transport',
  legal: "Mc Sween's Transport and Reside Co., Grenada.",
  logoBlock: '<a href="https://mcsweenstransport.com"><img src="https://mcsweenstransport.com/email/signature-logo.png" width="120" height="58" alt="Mc Sween\'s Transport and Reside Co." style="display:block;width:120px;height:58px;border:0"></a>',
  accent: '#eab12c',
  footer: '',
  isDefault: true,
};

const EB_HEX = /^#[0-9a-fA-F]{6}$/;
const ebPlain = (v: unknown, max: number) => String(v ?? '').replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const ebEsc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function emailBrandOf(operator: any) {
  if (!operator || operator.is_default === true) {
    const footer = ebPlain(operator?.email_footer, 200);
    return footer ? { ...DEFAULT_BRAND, footer } : DEFAULT_BRAND;
  }
  const name = ebPlain(operator.name, 80) || DEFAULT_BRAND.name;
  const logo = typeof operator.logo_url === 'string' && /^https:\/\/[^\s"'<>]+$/.test(operator.logo_url) ? operator.logo_url : '';
  return {
    name,
    legal: `${name}.`,
    logoBlock: logo
      ? `<img src="${ebEsc(logo)}" height="58" alt="${ebEsc(name)}" style="display:block;height:58px;max-width:200px;border:0">`
      : `<p style="margin:0;font-size:20px;font-weight:bold;color:#01204f">${ebEsc(name)}</p>`,
    accent: EB_HEX.test(operator.accent_color || '') ? operator.accent_color : DEFAULT_BRAND.accent,
    footer: ebPlain(operator.email_footer, 200),
    isDefault: false,
  };
}

// An email made by accountEmails.ts, in this brand.
export function brandEmail(email: { subject: string; body: string }, brand: typeof DEFAULT_BRAND) {
  if (brand.isDefault && !brand.footer) return email;
  let body = email.body;
  if (!brand.isDefault) {
    body = body.split(DEFAULT_BRAND.logoBlock).join(brand.logoBlock)
      .split(`background:${DEFAULT_BRAND.accent}`).join(`background:${brand.accent}`)
      .split(DEFAULT_BRAND.legal).join(ebEsc(brand.legal))
      .split(DEFAULT_BRAND.name).join(ebEsc(brand.name));
  }
  if (brand.footer) body = body.replace(brand.isDefault ? DEFAULT_BRAND.legal : ebEsc(brand.legal), (m) => `${m} ${ebEsc(brand.footer)}`);
  const subject = brand.isDefault ? email.subject : email.subject.split(DEFAULT_BRAND.name).join(brand.name);
  return { subject, body };
}

// The brand for an email about a company (its operator), or else for the
// person it goes to (their operator, or their company's).
export async function emailBrandFor(base44: any, { companyId = '', email = '' }: { companyId?: string; email?: string }) {
  try {
    const db = base44.asServiceRole.entities;
    let operatorId = '';
    if (companyId) operatorId = (await db.Company.get(companyId).catch(() => null))?.operator_id || '';
    if (!operatorId && email) {
      const user = (await db.User.filter({ email: String(email).trim().toLowerCase() }, '-created_date', 1).catch(() => []))[0];
      operatorId = user?.operator_id || '';
      if (!operatorId && user?.company_id) operatorId = (await db.Company.get(user.company_id).catch(() => null))?.operator_id || '';
    }
    if (!operatorId) return DEFAULT_BRAND;
    return emailBrandOf(await db.TransportOperator.get(operatorId).catch(() => null));
  } catch {
    return DEFAULT_BRAND;
  }
}
