import { chromium } from 'playwright-core'
import { readFileSync } from 'fs'
const axe=readFileSync('node_modules/axe-core/axe.min.js','utf8')
// Usage: node scenario.mjs [address]. Resets the demo data of the app it runs against.
const B=(process.argv[2]??'http://localhost:8000').replace(/\/$/,'')
const b=await chromium.launch({channel:'chrome'})
let failed=false
const errs=[], bad=[]
const watch=(p,n)=>{p.on('console',m=>m.type()==='error'&&errs.push(n+' '+m.text()+' '+m.location().url));p.on('pageerror',e=>errs.push(n+' PAGEERR '+e.message));p.setDefaultTimeout(15000)}
const audit=async(p,n)=>{await p.evaluate(axe);const r=await p.evaluate(()=>axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']}));for(const v of r.violations)bad.push(`${n}: ${v.id} x${v.nodes.length} ${v.nodes[0].html.slice(0,140)} ${v.nodes[0].any?.[0]?.message??''}`)
 const t=await p.evaluate(()=>document.body.innerText+[...document.querySelectorAll('option')].map(o=>o.textContent).join('\n'));if(/\p{Script=Cyrillic}/u.test(t))bad.push(n+' CYRILLIC '+t.match(/.*\p{Script=Cyrillic}.*/u)[0])}
const c=await b.newContext({locale:'ru-RU',viewport:{width:1366,height:850},acceptDownloads:true}); const p=await c.newPage(); watch(p,'desk')
const shot=n=>p.screenshot({path:`shots/${n}.png`,fullPage:true})
const btn=n=>p.getByRole('button',{name:n,exact:true})
try{
await p.goto(B); await btn('Open the demo').waitFor(); await shot('01login'); await audit(p,'login')
await btn('Open the demo').click(); await p.getByText('Fix these first').waitFor(); await p.waitForTimeout(600); await shot('02dash'); await audit(p,'dash')
await p.getByRole('link',{name:'Go to this leak'}).click(); await p.getByText('What the sensors saw').waitFor(); await p.waitForTimeout(500); await shot('04event'); await audit(p,'event')
await btn('Start review').click(); await btn('Yes, leak confirmed').click()
await p.getByLabel('Who will do it').fill(''); await btn('Create repair task').click(); await p.getByText('Enter a name or a team.').waitFor(); await shot('04task'); await audit(p,'taskform')
await p.getByLabel('Who will do it').fill('Tank crew'); await btn('Create repair task').click()
await btn('Start repair').click(); await btn('Repair finished').click(); await p.getByRole('dialog').waitFor(); await p.screenshot({path:'shots/04dialog.png'}); await audit(p,'dialog')
await btn('Yes, finished').click(); await p.getByText('Wait for new readings').waitFor(); await btn('Show the next readings').click()
await btn('Confirm and close').click(); await p.getByText('Closed: the repair worked').waitFor(); await p.waitForTimeout(500); await shot('05verified'); await audit(p,'verified')
await p.getByRole('link',{name:'Go to reports'}).click(); await p.getByText('Report summary').waitFor(); await shot('06reports'); await audit(p,'reports')
for(const [n,k] of [['Download PDF','pdf'],['Download Excel','xlsx']]){const [d]=await Promise.all([p.waitForEvent('download'),btn(n).click()]);await d.saveAs('shots/r.'+k)}
await p.getByRole('link',{name:'Data and accuracy'}).click(); await p.getByText('Right unit, right size?').waitFor()
const [d]=await Promise.all([p.waitForEvent('download'),btn('Download sample CSV').click()]); await d.saveAs('shots/s.csv')
await p.locator('input[type=file]').setInputFiles('shots/s.csv'); await p.getByText('New alerts:').waitFor(); await shot('07data'); await audit(p,'data')
await p.getByText('End of the recording').waitFor()
for(const [n,f] of [['Analytics','08an'],['Repairs','09maint'],['Alerts','10events'],['Settings','11set'],['Map','03map']]){await p.getByRole('navigation').getByRole('link',{name:n,exact:true}).click();await p.waitForTimeout(f==='03map'?2200:800);await shot(f);await audit(p,f)}
await btn('Seen from space').click(); await p.waitForTimeout(2500); await shot('03sat'); await audit(p,'sat')
await p.getByRole('navigation').getByRole('link',{name:'Settings',exact:true}).click(); await btn('Switch to manager').click(); await p.getByLabel('Gas price').fill('abc'); await btn('Save').click(); await p.getByText('Enter a number from 0.001').waitFor()
await p.getByLabel('Gas price').fill('0,5'); await btn('Save').click(); await p.getByText('Saved. Costs').waitFor()
await btn('Start over').click(); await p.getByRole('dialog').getByRole('button',{name:'Start over'}).click(); await p.getByText('back to its starting point').waitFor()
// keyboard: skip link works
await p.goto(B); await p.getByText('Fix these first').waitFor(); await p.keyboard.press('Tab'); await p.keyboard.press('Enter'); console.log('skip link focus:',await p.evaluate(()=>document.activeElement.id))
console.log('SCENARIO OK')
}catch(e){failed=true;console.log('FAIL',e.message.slice(0,500));await shot('fail')}
const m=await b.newContext({locale:'ru-RU',viewport:{width:375,height:780},isMobile:true,hasTouch:true}); const q=await m.newPage(); watch(q,'mob')
await q.goto(B); await q.screenshot({path:'shots/m_login.png',fullPage:true}); await q.getByRole('button',{name:'Open the demo'}).click(); await q.getByText('Fix these first').waitFor()
for(const r of ['','map','map?view=satellite','events','events/19','events/2','analytics','maintenance','reports','data','settings']){await q.goto(B+'/'+r);await q.waitForTimeout(r.startsWith('map')?1500:700);const o=await q.evaluate(()=>document.documentElement.scrollWidth-innerWidth);if(o>0)bad.push('m '+r+' OVERFLOW '+o);await audit(q,'m '+r);await q.screenshot({path:`shots/m_${r.replace(/\W/g,'')||'dash'}.png`,fullPage:true})}
await q.getByRole('button',{name:'More'}).click();await q.waitForTimeout(200);await q.screenshot({path:'shots/m_more.png'});console.log('ERRORS',errs);console.log('ISSUES',[...new Set(bad)].join('\n')); await b.close()
process.exit(failed||errs.length||bad.length?1:0)
