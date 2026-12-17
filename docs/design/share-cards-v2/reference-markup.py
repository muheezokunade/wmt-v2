import json, os
root = '/home/claude/cd/root/project'
SKY = {'sunrise': '/_blob/cf47f36fa5831d0701944071d77cfa6d', 'day': '/_blob/c2f1f83ad8b93b979ad11455849cb245', 'dusk': '/_blob/ed1c9d1d10ea83e8c8e292860e93f675'}
LOGO = '/_blob/16c32f81b2f24934451c7f432bda33ca'
NAIRA = '/_blob/f6bbade4ad187cb07660cc7ff873e1c9'
TEAL = '#2fbf9f'
W = 'rgba(255,255,255,0.78)'

def tick(c='#06201b'):
    return f'<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="{c}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'

def cross():
    return '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>'

def week(done):
    out = ''
    for d, ok in zip('MTWTFSS', done):
        bg = TEAL if ok else 'rgba(255,255,255,0.16)'
        icon = tick() if ok else cross()
        out += (f'<div style="display: flex; flex-direction: column; align-items: center; gap: 12px"><div style="width: 64px; height: 64px; border-radius: 999px; background: {bg}; display: flex; align-items: center; justify-content: center">{icon}</div>'
                f'<span style="font-size: 24px; font-weight: 700; color: {W}">{d}</span></div>')
    return f'<div style="display: flex; justify-content: space-between">{out}</div>'

def stats(items):
    cells = ''.join(f'<div style="display: flex; flex-direction: column; gap: 4px"><span style="font-size: 60px; line-height: 68px; font-weight: 300; font-variant-numeric: lining-nums tabular-nums">{v}</span><span style="font-size: 26px; line-height: 32px; font-weight: 600; color: {W}">{k}</span></div>' for v, k in items)
    return f'<div style="display: grid; grid-template-columns: repeat({len(items)}, minmax(0, 1fr)); border-top: 2px solid rgba(255,255,255,0.22); padding-top: 32px">{cells}</div>'

def big(label, number, line, size=380, unit=None, lab_color=TEAL):
    u = f'<span style="font-size: 96px; font-weight: 700; letter-spacing: -0.03em; margin-left: 12px">{unit}</span>' if unit else ''
    return (f'<div style="display: flex; flex-direction: column; gap: 6px">'
            f'<span style="font-size: 32px; line-height: 40px; font-weight: 800; letter-spacing: 0.16em; color: {lab_color}">{label}</span>'
            f'<span style="font-size: {size}px; line-height: 0.86; font-weight: 800; letter-spacing: -0.06em; font-variant-numeric: lining-nums tabular-nums">{number}{u}</span>'
            f'<span style="font-size: 56px; line-height: 66px; font-weight: 700; letter-spacing: -0.01em">{line}</span></div>')

def pill(name='Muheez', meta='Falah family · Green belt', initials='MU'):
    return (f'<div style="display: flex; align-items: center; gap: 20px; padding: 12px 28px 12px 12px; border-radius: 999px; background: rgba(0,0,0,0.38)">'
            f'<div style="width: 76px; height: 76px; border-radius: 999px; border: 4px solid {TEAL}; box-sizing: border-box; padding: 4px"><div style="width: 100%; height: 100%; border-radius: 999px; background: #ffffff; color: #171a20; display: flex; align-items: center; justify-content: center; font-size: 24px; font-weight: 800">{initials}</div></div>'
            f'<div style="display: flex; flex-direction: column"><span style="font-size: 30px; line-height: 36px; font-weight: 700">{name}</span><span style="font-size: 24px; line-height: 30px; font-weight: 500; color: rgba(255,255,255,0.8)">{meta}</span></div></div>')

def page(title, sky, body, top_pill=None):
    tp = top_pill if top_pill is not None else pill()
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@300;400;500;600;700;800&amp;family=Amiri+Quran&amp;display=swap">
<style>
@font-face{{font-family:"Manrope Naira";src:url({NAIRA}) format("woff2");unicode-range:U+20A6}}
body{{margin:0}}
.photo{{background-image:url({SKY[sky]});background-size:cover;background-position:center}}
</style>
</helmet>
<div style="width: 1080px; height: 1920px; position: relative; overflow: hidden; font-family: 'Manrope Naira', Manrope, system-ui, sans-serif; color: #ffffff; background: #0d1020">
<div class="photo" data-picture-slot style="position: absolute; inset: 0">Your photo</div>
<div style="position: absolute; left: 0; right: 0; bottom: 0; height: 1560px; background: linear-gradient(180deg, rgba(8,10,20,0) 0%, rgba(8,10,20,0.5) 22%, rgba(8,10,20,0.82) 48%, rgba(8,10,20,0.95) 100%)"></div>
<div style="position: absolute; left: 64px; right: 64px; top: 84px; display: flex; justify-content: space-between; align-items: center">
{tp}
<img src="{LOGO}" alt="We Move Tomorrow" style="width: 170px; height: auto">
</div>
<div style="position: absolute; left: 64px; right: 64px; bottom: 120px; display: flex; flex-direction: column; gap: 44px">
{body}
<span style="font-size: 28px; line-height: 36px; font-weight: 700; color: rgba(255,255,255,0.9)">One day. One goal. One another.</span>
</div>
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":1080,"height":1920}}}}'>
class Component extends DCLogic {{
renderVals() {{
return {{}};
}}
}}
</script>
</body>
</html>
'''

def bar_segments(colors, upto):
    segs = ''.join(f'<div style="flex: 1; height: 22px; border-radius: 999px; background: {c if i <= upto else "rgba(255,255,255,0.16)"}; {"border: 2px solid rgba(255,255,255,0.6); box-sizing: border-box;" if c == "#ffffff" else ""}"></div>' for i, c in enumerate(colors))
    names = ''.join(f'<span style="flex: 1; font-size: 22px; font-weight: 700; color: {"#ffffff" if i == upto else W}">{n}</span>' for i, n in enumerate(['White', 'Yellow', 'Green', 'Blue', 'Brown', 'Black']))
    return f'<div style="display: flex; flex-direction: column; gap: 14px"><div style="display: flex; gap: 10px">{segs}</div><div style="display: flex; gap: 10px">{names}</div></div>'

def month_dots(on):
    d = ''.join(f'<div style="width: 100%; aspect-ratio: 1; border-radius: 999px; background: {TEAL if i in on else "rgba(255,255,255,0.16)"}"></div>' for i in range(30))
    return f'<div style="display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 14px 22px">{d}</div>'

def month_bars(vals):
    names = 'JFMAMJJASOND'
    bars = ''.join(f'<div style="flex: 1; display: flex; flex-direction: column; align-items: center; gap: 10px"><div style="width: 100%; height: 150px; display: flex; align-items: flex-end"><div style="width: 100%; height: {v}%; border-radius: 8px; background: {TEAL}"></div></div><span style="font-size: 22px; font-weight: 700; color: {W}">{n}</span></div>' for v, n in zip(vals, names))
    return f'<div style="display: flex; gap: 14px">{bars}</div>'

def progress(p):
    return f'<div style="height: 22px; border-radius: 999px; background: rgba(255,255,255,0.16)"><div style="width: {p}%; height: 100%; border-radius: 999px; background: {TEAL}"></div></div>'

cards = {}
cards['Main.dc.html'] = ('Perfect day', 'day', big('PERFECT DAY', '100', 'All 8 actions done. Alhamdulillah.', unit='%') +
    '<div style="display: flex; gap: 14px">' + ''.join(f'<div style="flex: 1; height: 64px; border-radius: 12px; background: {TEAL}; display: flex; align-items: center; justify-content: center">{tick()}</div>' for _ in range(8)) + '</div>' +
    stats([('30', 'day streak'), ('+20', 'XP today'), ('Wed', '10 March')]))
cards['Streak.dc.html'] = ('Streak', 'dusk', big('DAY STREAK', '30', 'On track every day since 18 November.') + week([1]*7) + stats([('12', 'perfect days'), ('3 of 4', 'goals on track'), ('1,840', 'XP')]))
cards['Belt.dc.html'] = ('New belt', 'sunrise', big('NEW BELT', 'Green', 'I reached the Green belt.', size=280) +
    bar_segments(['#ffffff', '#e3b929', '#3e7d3a', '#2c64a0', '#7a4a2b', '#171a20'], 2) + stats([('4,000', 'XP'), ('9,000', 'XP for Blue'), ('62', 'days with WMT')]))
cards['Month.dc.html'] = ('Month', 'day', big('SEPTEMBER', '22', 'days on track out of 30.', unit='/30') + month_dots({0,1,2,3,5,6,7,8,9,11,12,13,15,16,17,18,20,21,23,24,26,27})
    + stats([('4', 'perfect days'), ('3 of 4', 'goals hit'), ('73%', 'on track')]))
cards['Wrapped.dc.html'] = ('Wrapped', 'dusk', big('MY 2027 WRAPPED', '280', 'days on track out of 330.') + month_bars([60, 72, 95, 80, 85, 70, 88, 92, 76, 90, 84, 66]) +
    stats([('41', 'longest run'), ('64', 'perfect days'), ('Blue', 'belt')]))
cards['Season.dc.html'] = ('Season', 'day', big('RAMADAN PUSH · COMPLETE', '210', 'points. 3rd in all of WMT.', unit='pts') +
    stats([('3rd', 'place'), ('30', 'days'), ('Falah', 'family')]))
cards['Ayah.dc.html'] = ('Ayah', 'sunrise',
    f'<span style="font-size: 32px; line-height: 40px; font-weight: 800; letter-spacing: 0.16em; color: {TEAL}">FROM THE QUR&#8217;AN</span>'
    '<p dir="rtl" lang="ar" style="margin: 0; font-family: \'Amiri Quran\', Amiri, serif; font-size: 70px; line-height: 150px; text-align: right">إِنَّ ٱللَّهَ لَا يُغَيِّرُ مَا بِقَوْمٍ حَتَّىٰ يُغَيِّرُوا۟ مَا بِأَنفُسِهِمْ</p>'
    '<p style="margin: 0; font-size: 50px; line-height: 64px; font-weight: 700">&#8220;Indeed, Allah will not change the condition of a people until they change what is in themselves.&#8221;</p>'
    f'<span style="font-size: 30px; line-height: 38px; font-weight: 600; color: {W}">Qur&#8217;an 13:11 · Sahih International</span>')
cards['YourWeek.dc.html'] = ('Your week', 'dusk', big('MY WEEK · 7 TO 13 DEC', '6', 'days on track out of 7.', unit='/7') + week([1, 1, 1, 0, 1, 1, 1]) +
    stats([('2', 'perfect days'), ('84%', 'family'), ('+140', 'XP')]))
goals = [('Finish the Qur&#8217;an twice', 'FAITH', '#2fbf9f'), ('Walk 6,000 steps every day', 'HEALTH', '#7fd17a'), ('Learn data analysis', 'LEARNING', '#7fb2ee'), ('Launch my business', 'WORK', '#c49be0'), ('Pray all five on time', 'FAITH', '#2fbf9f')]
grows = ''.join(f'<div style="display: flex; align-items: center; gap: 26px; padding: 24px 0; border-top: 2px solid rgba(255,255,255,0.2)"><span style="width: 22px; height: 22px; border-radius: 999px; background: {c}; flex: none"></span><span style="flex: 1; font-size: 46px; line-height: 56px; font-weight: 700">{g}</span><span style="font-size: 24px; font-weight: 800; letter-spacing: 0.1em; color: {c}">{p}</span></div>' for g, p, c in goals)
cards['Goals2027.dc.html'] = ('My 2027 goals', 'sunrise',
    f'<div style="display: flex; flex-direction: column; gap: 6px"><span style="font-size: 32px; line-height: 40px; font-weight: 800; letter-spacing: 0.16em; color: {TEAL}">MY 2027 GOALS</span>'
    '<span style="font-size: 150px; line-height: 0.95; font-weight: 800; letter-spacing: -0.05em">Bismillah.</span><span style="font-size: 56px; line-height: 66px; font-weight: 700">Hold me to it.</span></div>'
    f'<div style="display: flex; flex-direction: column">{grows}</div>')
cards['Invite.dc.html'] = ('Invite', 'sunrise',
    f'<div style="display: flex; flex-direction: column; gap: 6px"><span style="font-size: 32px; line-height: 40px; font-weight: 800; letter-spacing: 0.16em; color: {TEAL}">JOIN ME ON WMT</span>'
    '<span style="font-size: 150px; line-height: 0.95; font-weight: 800; letter-spacing: -0.05em">Move with me.</span>'
    '<span style="font-size: 44px; line-height: 56px; font-weight: 600; color: rgba(255,255,255,0.88)">A faith-centred accountability community for Muslims.</span></div>'
    '<div style="display: flex; justify-content: space-between; align-items: center; padding: 36px 40px; border-radius: 16px; background: rgba(255,255,255,0.14); border: 2px solid rgba(255,255,255,0.3)">'
    f'<div style="display: flex; flex-direction: column; gap: 8px"><span style="font-size: 26px; font-weight: 800; letter-spacing: 0.14em; color: {TEAL}">MY INVITE CODE</span><span style="font-size: 88px; line-height: 92px; font-weight: 800; letter-spacing: 0.06em">[CODE]</span></div></div>' +
    stats([('30', 'day streak'), ('Green', 'belt'), ('Falah', 'family')]))
cards['Khatm.dc.html'] = ('Khatm complete', 'sunrise',
    f'<span style="font-size: 32px; line-height: 40px; font-weight: 800; letter-spacing: 0.16em; color: {TEAL}">KHATM COMPLETE</span>'
    '<p dir="rtl" lang="ar" style="margin: 0; font-family: \'Amiri Quran\', Amiri, serif; font-size: 150px; line-height: 250px; text-align: left">ٱلْحَمْدُ لِلَّهِ</p>'
    '<span style="font-size: 56px; line-height: 66px; font-weight: 700">Alhamdulillah, I finished the Qur&#8217;an.</span>' + progress(100) +
    stats([('604', 'pages'), ('30', 'juz'), ('47', 'days')]))
cards['GoalAchieved.dc.html'] = ('Goal achieved', 'day', big('GOAL ACHIEVED · FAITH', '60', 'pages read. Goal done for December.', unit='/60') + progress(100) +
    stats([('100%', 'of target'), ('Dec', '2026'), ('3 of 4', 'goals done')]))
circ = ''.join(f'<div style="display: flex; flex-direction: column; align-items: center; gap: 12px"><div style="width: 128px; height: 128px; border-radius: 999px; border: 6px solid {TEAL if ok else "rgba(255,255,255,0.4)"}; box-sizing: border-box; padding: 6px"><div style="width: 100%; height: 100%; border-radius: 999px; background: #ffffff; color: #171a20; display: flex; align-items: center; justify-content: center; font-size: 36px; font-weight: 800">{i}</div></div><span style="font-size: 26px; font-weight: 700; color: {W}">{n}</span></div>' for i, n, ok in [('MU', 'Muheez', 1), ('AI', 'Aisha', 1), ('YU', 'Yusuf', 1), ('HA', 'Halimah', 1), ('ZA', 'Zainab', 0)])
cards['FamilyWeek.dc.html'] = ('Family week', 'day', big('FALAH FAMILY · THIS WEEK', '86', 'Our family beat our 80% target.', unit='%') +
    f'<div style="display: flex; justify-content: space-between">{circ}</div>' + stats([('80%', 'target'), ('5', 'of us'), ('3', 'perfect days')]))
cards['Giving.dc.html'] = ('WMT giving', 'dusk', big('EDUCATE AN ORPHAN · DECEMBER', '₦245k', 'given by WMT members this month.', size=300) +
    '<span style="font-size: 40px; line-height: 52px; font-weight: 600; color: rgba(255,255,255,0.88)">Every naira goes to an orphan&#8217;s education.</span>')
man = ['We name the reason, then we move anyway.', 'We measure what we did, not what we meant to do.', 'When we miss, we own it. Not the excuse.', 'We show each other mercy and still hold the standard.', 'We choose progress over perfection.']
mrows = ''.join(f'<p style="margin: 0; padding: 20px 0; border-top: 2px solid rgba(255,255,255,0.22); font-size: 42px; line-height: 52px; font-weight: 700">{m}</p>' for m in man)
cards['Manifesto.dc.html'] = ('Manifesto', 'dusk',
    f'<div style="display: flex; flex-direction: column; gap: 6px"><span style="font-size: 32px; line-height: 40px; font-weight: 800; letter-spacing: 0.16em; color: {TEAL}">THE WMT MANIFESTO</span>'
    '<span style="font-size: 112px; line-height: 110px; font-weight: 800; letter-spacing: -0.045em">We move tomorrow, but we act today.</span></div>'
    f'<div style="display: flex; flex-direction: column">{mrows}</div>')

wmt_pill = ('<div style="display: flex; align-items: center; gap: 20px; padding: 16px 30px; border-radius: 999px; background: rgba(0,0,0,0.38)">'
            '<span style="font-size: 30px; line-height: 36px; font-weight: 700">All WMT members</span></div>')
for fname, (title, sky, body) in cards.items():
    tp = wmt_pill if fname in ('Giving.dc.html', 'Manifesto.dc.html', 'Ayah.dc.html') else None
    if fname == 'Ayah.dc.html':
        tp = pill(meta='Shared from the Qur&#8217;an reader')
    open(os.path.join(root, fname), 'w').write(page(title, sky, body, tp))
c = json.load(open(os.path.join(root, 'canvas.json')))
c['notes']['row1']['text'] = 'The 8 cards members share today, in the Strava style'
c['notes']['row2']['text'] = 'The 7 new cards, in the Strava style'
json.dump(c, open(os.path.join(root, 'canvas.json'), 'w'), indent=1, ensure_ascii=False)
print(len(cards))
