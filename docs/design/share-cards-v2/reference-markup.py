import json, os, datetime
root = '/home/claude/cd/root/project'
os.makedirs(root, exist_ok=True)

SKY = {'sunrise': '/_blob/cf47f36fa5831d0701944071d77cfa6d', 'day': '/_blob/c2f1f83ad8b93b979ad11455849cb245', 'dusk': '/_blob/ed1c9d1d10ea83e8c8e292860e93f675'}
LOGO_DARK = '/_blob/16c32f81b2f24934451c7f432bda33ca'   # white lettering, for dusk
LOGO_LIGHT = '/_blob/2f2618a2ee6f3e268e5d1bfba2311e29'  # dark lettering, for sunrise and day
NAIRA = '/_blob/f6bbade4ad187cb07660cc7ff873e1c9'

PAL = {
    'sunrise': dict(ink='#171a20', label='#8a3a12', sub='#3d4146', logo=LOGO_LIGHT),
    'day': dict(ink='#10223a', label='#0b2f5c', sub='#26364d', logo=LOGO_LIGHT),
    'dusk': dict(ink='#ffffff', label='#f6a95c', sub='rgba(255,255,255,0.80)', logo=LOGO_DARK),
}

def label(t, p, rule=None):
    r = rule or p['label']
    return (f'<div style="display: flex; flex-direction: column; gap: 22px">'
            f'<div style="width: 96px; height: 8px; border-radius: 999px; background: {r}"></div>'
            f'<p style="margin: 0; font-size: 30px; line-height: 38px; font-weight: 800; letter-spacing: 0.14em; color: {p["label"]}">{t}</p></div>')

def hero(v, unit, p, size=300):
    u = f'<span style="font-size: 84px; font-weight: 400; letter-spacing: -0.02em; margin-left: 18px">{unit}</span>' if unit else ''
    return (f'<p style="margin: 0; font-size: {size}px; line-height: 0.92; font-weight: 300; letter-spacing: -0.05em; '
            f'font-variant-numeric: lining-nums tabular-nums; color: {p["ink"]}">{v}{u}</p>')

def line(t, p):
    return f'<p style="margin: 0; font-size: 62px; line-height: 74px; font-weight: 700; letter-spacing: -0.015em; color: {p["ink"]}">{t}</p>'

def sub(t, p):
    return f'<p style="margin: 0; font-size: 38px; line-height: 50px; font-weight: 500; color: {p["sub"]}">{t}</p>'

def page(title, sky, body, top=340):
    p = PAL[sky]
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
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@300;400;500;600;700;800&amp;family=Amiri+Quran&amp;display=swap">
<style>
@font-face{{font-family:"Manrope Naira";src:url({NAIRA}) format("woff2");unicode-range:U+20A6}}
body{{margin:0}}
.sky{{background-image:url({SKY[sky]});background-size:cover;background-position:center bottom}}
</style>
</helmet>
<div class="sky" style="width: 1080px; height: 1920px; position: relative; overflow: hidden; font-family: 'Manrope Naira', Manrope, system-ui, sans-serif; color: {p['ink']}">
<img src="{p['logo']}" alt="We Move Tomorrow" style="position: absolute; left: 88px; top: 104px; width: 210px; height: auto">
<div style="position: absolute; left: 88px; right: 88px; top: {top}px; display: flex; flex-direction: column; gap: 40px">
{body}
</div>
<div style="position: absolute; left: 88px; right: 88px; bottom: 76px; display: flex; justify-content: space-between; align-items: baseline; gap: 24px; color: #ffffff">
<span style="font-size: 32px; line-height: 40px; font-weight: 700">One day. One goal. One another.</span>
<span style="font-size: 26px; line-height: 34px; font-weight: 500; opacity: 0.78">We Move Tomorrow</span>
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

def stack(*parts, gap=24):
    return f'<div style="display: flex; flex-direction: column; gap: {gap}px">' + ''.join(parts) + '</div>'

def dot(c):
    return f'<span style="display: inline-block; width: 22px; height: 22px; border-radius: 999px; background: {c}; flex: none"></span>'

cards = []
def add(fname, title, sky, body, row, top=340):
    cards.append((fname, title, sky, body, row, top))

P = PAL
# Row 1: the existing cards, redesigned
s = P['day'];  add('Main.dc.html', 'Perfect day', 'day', label('PERFECT DAY', s) + hero('100', '%', s) + stack(line('All 8 actions done. Alhamdulillah.', s), sub('Wednesday 10 March', s)), 1)
s = P['dusk']; add('Streak.dc.html', 'Streak', 'dusk', label('STREAK', s) + hero('30', 'days', s) + stack(line('On track every day, in a row.', s), sub('Keep going, one day at a time.', s)), 1)
s = P['sunrise']; add('Belt.dc.html', 'New belt', 'sunrise', label('NEW BELT', s, '#3e7d3a') +
    f'<div style="display: flex; align-items: center; gap: 36px"><div style="width: 150px; height: 40px; border-radius: 6px; background: #3e7d3a"></div>'
    f'<p style="margin: 0; font-size: 200px; line-height: 0.95; font-weight: 300; letter-spacing: -0.04em">Green</p></div>' +
    stack(line('I reached the Green belt.', s), sub('Next: Blue at 9,000 XP', s)), 1)
s = P['day']; add('Month.dc.html', 'Month', 'day', label('SEPTEMBER', s) + hero('22', 'of 30 days', s) + stack(line('On track this month.', s), sub('4 perfect days · 3 of 4 goals hit', s)), 1)
s = P['dusk']; add('Wrapped.dc.html', 'Wrapped', 'dusk', label('2027 WRAPPED', s) + hero('280', 'of 330 days', s, 220) + stack(line('On track this year.', s), sub('Longest run 41 days · 64 perfect days', s)), 1)
s = P['day']; add('Season.dc.html', 'Season', 'day', label('SEASON COMPLETE', s) + hero('210', 'points', s) + stack(line('I finished Ramadan push on track.', s), sub('3rd in WMT · 1 Jan to 31 Mar 2027', s)), 1)
s = P['sunrise']; add('Ayah.dc.html', 'Ayah', 'sunrise', label('FROM THE QUR&#8217;AN', s) +
    '<p dir="rtl" lang="ar" style="margin: 0; font-family: \'Amiri Quran\', Amiri, serif; font-size: 84px; line-height: 170px; color: #171a20; text-align: right">إِنَّ ٱللَّهَ لَا يُغَيِّرُ مَا بِقَوْمٍ حَتَّىٰ يُغَيِّرُوا۟ مَا بِأَنفُسِهِمْ</p>' +
    stack(f'<p style="margin: 0; font-size: 52px; line-height: 68px; font-weight: 600; letter-spacing: -0.01em">&#8220;Indeed, Allah will not change the condition of a people until they change what is in themselves.&#8221;</p>', sub('Qur&#8217;an 13:11 · Sahih International', s)), 1)
s = P['dusk']; add('YourWeek.dc.html', 'Your week', 'dusk', label('YOUR WEEK · 7 TO 13 DEC', s) + hero('6', 'of 7 days', s) + stack(line('On track this week.', s), sub('2 perfect days · Family at 84%', s)), 1)

# Row 2: the new cards
s = P['sunrise']
goals = [('Finish the Qur&#8217;an twice', 'Faith', '#0f6e62'), ('Walk 6,000 steps every day', 'Health', '#3e7d3a'), ('Learn data analysis', 'Learning', '#2c64a0'), ('Launch my business', 'Work', '#7a4a9b'), ('Pray all five on time', 'Faith', '#0f6e62')]
rows = ''.join(f'<div style="display: flex; align-items: center; gap: 28px; padding: 26px 0; border-top: 2px solid rgba(23,26,32,0.14)">{dot(c)}'
               f'<span style="flex: 1; font-size: 46px; line-height: 56px; font-weight: 600; letter-spacing: -0.01em">{g}</span>'
               f'<span style="font-size: 28px; line-height: 36px; font-weight: 700; letter-spacing: 0.08em; color: {c}">{pl.upper()}</span></div>' for g, pl, c in goals)
add('Goals2027.dc.html', 'My 2027 goals', 'sunrise', label('MY 2027 GOALS', s) +
    '<p style="margin: 0; font-size: 92px; line-height: 100px; font-weight: 700; letter-spacing: -0.03em">Bismillah.<br>Hold me to it.</p>' +
    f'<div style="display: flex; flex-direction: column">{rows}</div>', 2, 320)
add('Invite.dc.html', 'Invite', 'sunrise', label('JOIN ME ON WMT', s) +
    '<p style="margin: 0; font-size: 124px; line-height: 130px; font-weight: 700; letter-spacing: -0.035em">Let&#8217;s move, together.</p>' +
    sub('A faith-centred accountability community for Muslims. One day, one goal at a time.', s) +
    '<div style="display: flex; flex-direction: column; gap: 14px; margin-top: 24px; padding: 40px 44px; border-radius: 8px; background: rgba(255,255,255,0.72)">'
    '<span style="font-size: 28px; line-height: 36px; font-weight: 800; letter-spacing: 0.14em; color: #8a3a12">MY INVITE CODE</span>'
    '<span style="font-size: 96px; line-height: 100px; font-weight: 300; letter-spacing: 0.06em; font-variant-numeric: lining-nums tabular-nums">[CODE]</span></div>', 2)
add('Khatm.dc.html', 'Khatm complete', 'sunrise', label('KHATM COMPLETE', s, '#0f6e62') +
    '<p dir="rtl" lang="ar" style="margin: 0; font-family: \'Amiri Quran\', Amiri, serif; font-size: 150px; line-height: 260px; color: #171a20; text-align: left">ٱلْحَمْدُ لِلَّهِ</p>' +
    stack(line('Alhamdulillah, khatm complete.', s), sub('Finished on Thursday 17 December', s)), 2)
s = P['day']; add('GoalAchieved.dc.html', 'Goal achieved', 'day', label('GOAL ACHIEVED · DECEMBER', s, '#0f6e62') + hero('100', '%', s) +
    stack(line('Read 60 pages: done.', s), f'<div style="display: flex; align-items: center; gap: 18px">{dot("#0f6e62")}' + sub('Faith · 60 of 60 pages', s) + '</div>'), 2)
circles = ''.join(f'<div style="width: 132px; height: 132px; border-radius: 999px; border: 6px solid #0f6e62; padding: 6px; box-sizing: border-box"><div style="width: 100%; height: 100%; border-radius: 999px; background: #ffffff; display: flex; align-items: center; justify-content: center; font-size: 38px; font-weight: 700; color: #171a20">{i}</div></div>' for i in ['MU', 'AI', 'YU', 'HA', 'ZA'])
add('FamilyWeek.dc.html', 'Family week', 'day', label('FALAH FAMILY · THIS WEEK', s) + hero('86', '%', s) +
    stack(line('Our family hit our target.', s), sub('Five of us, one target: 80%. Together.', s)) +
    f'<div style="display: flex; gap: 24px; margin-top: 8px">{circles}</div>', 2)
s = P['dusk']; add('Giving.dc.html', 'WMT giving', 'dusk', label('EDUCATE AN ORPHAN · DECEMBER', s) + hero('₦245k', None, s, 240) +
    stack(line('Given by WMT members this month.', s), sub('Every naira goes to an orphan&#8217;s education.', s)), 2)
manifesto = ['We name the reason, then we move anyway.', 'We measure what we did, not what we meant to do.', 'When we miss, we own it. Not the excuse.', 'We show each other mercy and still hold the standard.', 'We choose progress over perfection.']
mrows = ''.join(f'<p style="margin: 0; padding: 18px 0; border-top: 2px solid rgba(255,255,255,0.2); font-size: 40px; line-height: 50px; font-weight: 600; letter-spacing: -0.01em">{m}</p>' for m in manifesto)
add('Manifesto.dc.html', 'Manifesto', 'dusk', label('THE WMT MANIFESTO', s) +
    '<p style="margin: 0; font-size: 88px; line-height: 96px; font-weight: 700; letter-spacing: -0.035em">We move tomorrow, but we act today.</p>' +
    f'<div style="display: flex; flex-direction: column">{mrows}</div>', 2, 300)

boards, order = {}, []
x = {1: 0, 2: 0}
for fname, title, sky, body, row, top in cards:
    with open(os.path.join(root, fname), 'w') as f:
        f.write(page(title, sky, body, top))
    y = 0 if row == 1 else 1920 + 520
    boards[fname] = {'x': x[row], 'y': y, 'w': 1080, 'h': 1920, 'title': title}
    order.append(fname)
    x[row] += 1080 + 80
# Main.dc.html is the entry: the first card doubles as it
canvas = {'v': 3, 'createdOnFiles': {'v': 1, 'at': datetime.datetime.now(datetime.UTC).strftime('%Y-%m-%dT%H:%M:%SZ')},
          'title': 'WMT share cards, redesigned', 'launch': {'view': 'canvas'}, 'pages': [],
          'boards': boards, 'order': order,
          'notes': {'row1': {'x': 0, 'y': -320, 'text': 'The 8 cards members share today, redesigned', 'kind': 'title1', 'maxW': 9200},
                    'row2': {'x': 0, 'y': 1920 + 520 - 320, 'text': 'The 7 new cards', 'kind': 'title1', 'maxW': 8000}},
          'designSystems': [{'title': 'WMT Design System', 'namespace': 'wmt', 'artifact': 'https://claude.ai/artifact/VxmKgdqxzj867zaePYCiiJ', 'version': None, 'copiedAt': datetime.datetime.now(datetime.UTC).strftime('%Y-%m-%dT%H:%M:%SZ')}]}
with open(os.path.join(root, 'canvas.json'), 'w') as f:
    json.dump(canvas, f, indent=1, ensure_ascii=False)
print(order)
