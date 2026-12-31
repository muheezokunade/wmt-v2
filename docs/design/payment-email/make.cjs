const fs=require('fs'),{chromium}=require('playwright');
const V={
 card:{sub:'You’re paid up to 31 January',amt:'₦5,000',plan:'1 month of WMT',rows:[['Paid on','Friday 1 January 2027'],['Paid with','Visa ending 4242'],['Covers','1 to 31 January 2027']],next:'Monday 1 February',nextAmt:'₦5,000',how:'There’s nothing to do. We’ll charge your Visa ending 4242 that day. You can change your card or cancel any time in Membership.',to:'31 January'},
 three:{sub:'You’re paid up to 31 March',amt:'₦13,500',plan:'3 months of WMT',rows:[['Paid on','Friday 1 January 2027'],['Paid with','Bank transfer'],['Covers','1 January to 31 March']],next:'Thursday 1 April',nextAmt:'₦13,500',how:'You pay this one yourself in Membership. You’ll have 5 days to do it, so nothing stops on the day.',to:'31 March'}};
const mail=v=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${v.sub}</title><style>@font-face{font-family:Manrope;src:url(manrope.woff2);font-weight:200 800}</style></head>
<body style="margin:0;padding:0;background:#fff8ec;color:#171a20;font-family:Manrope,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fff8ec;"><tr><td align="center" style="padding:16px 12px 28px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
<tr><td background="sky.jpg" style="background:#2b1c4d url(sky.jpg) center bottom/cover;border-radius:22px 22px 0 0;padding:24px 24px 150px;">
<img src="logo.png" height="40" alt="We Move Tomorrow" style="display:block;border:0;height:40px;">
<div style="font-size:15px;line-height:22px;color:#ffdc95;font-weight:600;padding-top:28px;">Assalamu alaykum Maryam</div>
<div style="font-size:30px;line-height:37px;font-weight:700;color:#ffffff;padding-top:4px;">Your payment is in</div><div style="font-size:18px;line-height:26px;font-weight:600;color:#ffffff;padding-top:4px;">You’re paid up to ${v.to}</div></td></tr>
<tr><td style="background:#ffffff;border-radius:0 0 22px 22px;padding:24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="font-size:16px;line-height:24px;font-weight:600;">${v.plan}</td><td align="right" style="font-size:20px;line-height:24px;font-weight:700;">${v.amt}</td></tr>
${v.rows.map(([a,b])=>`<tr><td style="font-size:15px;line-height:22px;color:#5c5e62;padding-top:12px;">${a}</td><td align="right" style="font-size:15px;line-height:22px;padding-top:12px;">${b}</td></tr>`).join('')}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;"><tr><td style="background:#fff1d3;border-radius:18px;padding:18px 20px;">
<div style="font-size:14px;line-height:20px;color:#6b5320;font-weight:600;">Your next payment</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="font-size:22px;line-height:30px;font-weight:700;">${v.next}</td><td align="right" style="font-size:18px;line-height:30px;font-weight:700;">${v.nextAmt}</td></tr></table>
<div style="font-size:15px;line-height:22px;color:#3d4146;padding-top:6px;">${v.how}</div></td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:20px;"><tr><td align="center" style="background:#171a20;border-radius:18px;"><a href="https://app.wemovetomorrow.com/you/membership" style="display:block;padding:15px;font-size:16px;line-height:22px;font-weight:700;color:#ffffff;text-decoration:none;">See my membership</a></td></tr></table>
<div style="font-size:15px;line-height:23px;color:#3d4146;padding-top:22px;">Jazaakumullahu khayran. Your fee keeps the platform and community running.</div></td></tr>
<tr><td style="font-size:13px;line-height:20px;color:#5c5e62;padding:18px 12px 0;">Something not right? Reply to this email and we’ll fix it.<br>We Move Tomorrow · One day. One goal. One another.</td></tr>
</table></td></tr></table></body></html>`;
(async()=>{const b=await chromium.launch();for(const k in V){fs.writeFileSync(k+'.html',mail(V[k]));const p=await b.newPage({viewport:{width:390,height:800},deviceScaleFactor:2});await p.goto('file://'+__dirname+'/'+k+'.html');await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:k+'.png',fullPage:true})}await b.close()})();
