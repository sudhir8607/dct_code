# ENGAGE end-to-end test – phase14 reports
# Runs against the local server (http://localhost:4000) and the database in backend/.env. It CREATES TEST DATA.
import os
BACKEND = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'backend')
import json, urllib.request, os, re
env = dict(l.strip().split('=',1) for l in open(os.path.join(BACKEND, '.env')) if '=' in l and not l.startswith('#'))
B='http://localhost:4000/api'
def call(m, path, tok=None, body=None):
    req=urllib.request.Request(B+path, method=m, data=json.dumps(body).encode() if body is not None else None, headers={'content-type':'application/json', **({'authorization':'Bearer '+tok} if tok else {})})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'null')
def login(u,p): return call('POST','/auth/login',body={'userId':u,'password':p})[1].get('token')
A=login('admin',env['ADMIN_LOGIN_PASSWORD'])

o=call('GET','/call-centre/options',A)[1]
print('0 master call types:',[c['label'] for c in o['callTypes']][:3],'| SMR:',o['checklistChoices']['CHK_SMR_TYPE'])
CC=login('test.cc',env['TEST_CC_PASSWORD']); print('cc login', bool(CC))
# forced password change is a screen rule; API still works
look=call('GET','/call-centre/lookup?q=hp-01',CC)[1]; a=look['assets'][0]; print('1 lookup:',a['serial_no'],a['warranty_status'],'circle',a['circle_name'])
hno=call('GET','/call-centre/lookup?q=hno23',CC)[1]['assets'][0]; print('  hno23:',hno['warranty_status'])
ck={'product_serial_no':'hp-01','contact_name':'Ravi','contact_mobile':'9800000000','smr_type':'50A','system_type':'Outdoor','fault_observed':'Rectifier alarm, no output'}
base=dict(caller_name='Ravi',caller_mobile='9800000000',checklist=ck)
U={k:login('test.'+k,env['TEST_'+k.upper()+'_PASSWORD']) for k in ['hod','finance','commercial','store','cchead','vendor','rsh','sch','cc','nrc']}
EN=login('test.engineer',env['TEST_ENGINEER_PASSWORD'])
U['engineer']=EN
me={k:call('GET','/auth/me',t)[1]['id'] for k,t in U.items()}

profiles={r['name']:r['id'] for r in call('GET','/user_profiles?limit=100',A)[1]['data']}
def perm(name,objs,nav=()):
    cur=call('GET',f"/access/profiles/{profiles[name]}/permissions",A)[1]
    o={x['object_name']:x for x in cur.get('objects',[])}
    for x in objs: o[x['object_name']]=x
    n=set(x['module_name'] for x in cur.get('navigation',[]) if x.get('is_accessible'))|set(nav)
    return call('PUT',f"/access/profiles/{profiles[name]}/permissions",A,{'objects':list(o.values()),'navigation':[{'module_name':m,'is_accessible':1} for m in n]})[0]

print('perms',perm('Commercial',[{'object_name':'pm_contracts','can_view':1,'can_create':1,'can_edit':1,'can_view_all':1},{'object_name':'pm_billing','can_view':1,'can_edit':1}],['pm']),
 perm('Call Centre',[{'object_name':'pm_schedule','can_view':1,'can_edit':1},{'object_name':'pm_contracts','can_view':1,'can_view_all':1}],['pm']),
 perm('Service Centre Head (SCH)',[{'object_name':'pm_contracts','can_view':1}],['pm']))
for k in list(U): U[k]=login('test.'+k,env['TEST_'+k.upper()+'_PASSWORD'])
EN=U['engineer']; CC=U['cc']
ok=[0,0]
def chk(name,cond,extra=''):
    ok[0 if cond else 1]+=1; print(('PASS ' if cond else 'FAIL ')+name, extra if not cond else '')
import urllib.request, subprocess
def sql(q):
    return subprocess.run(['bash','-c',f'cd "{BACKEND}" && set -a && . ./.env && set +a && MYSQL_PWD="$MYSQL_PASSWORD" mysql --skip-ssl-verify-server-cert -h "$MYSQL_HOST" -u "$MYSQL_USER" "$MYSQL_DATABASE" -N -e "{q}" 2>/dev/null'],capture_output=True,text=True).stdout.strip()
def photo(v):
    req=urllib.request.Request(B+f'/field/visits/{v}/report-photo?filename=r.png',method='POST',data=b'\x89PNG\r\n\x1a\ntest',headers={'content-type':'image/png','authorization':'Bearer '+EN})
    with urllib.request.urlopen(req) as r: return json.loads(r.read())['id']
part='58758'
def new_visit(call_type='FAULT'):
    r=call('POST','/call-centre/calls',U['cc'],{**base,'call_type':call_type,'outcome':'REGISTER','asset_id':a['id']})
    cid=r[1]['case']['id']
    j=[x for x in call('GET','/field/my-jobs',EN)[1] if x['case_id']==cid]
    return cid, j[0]['id']
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'stock_eng.py')).read()); stock_engineer(A, EN, part)
def complete(v, parts=True):
    return call('POST',f'/field/visits/{v}/complete',EN,{'work_done':'replaced module','customer_rep_name':'Site guard','report_attachment_id':photo(v),'parts':[{'part_code':part,'quantity':1,'fitted_serial_no':'FIT1','faulty_serial_no':'FLT1'}] if parts else []})
def visit(v,tok=None): return call('GET',f'/field/visits/{v}',tok or A)[1]
def case(c): return call('GET',f'/cases/{c}',A)[1]







import io, zipfile
from datetime import date
def dash(tok): return call('GET','/reports/dashboard',tok)[1]
def tile(d,label): return next((t['value'] for t in d['tiles'] if t['label']==label),None)
def groups(d): return sorted(set(t['group'] for t in d['tiles']))
d=dash(A); chk('admin sees every group',set(groups(d))>={'For me','Call Centre','My work','All circles','Store and repair','Money'},groups(d))
chk('every tile has a number',all(t['value'] is not None for t in d['tiles']))
chk('CC: own groups only',groups(dash(U['cc']))==['Call Centre','For me'],groups(dash(U['cc'])))
chk('engineer: own work only',groups(dash(EN))==['For me','My work'],groups(dash(EN)))
s=dash(U['sch']); chk('SCH: circle view',groups(s)==['For me','My circle(s)'] and s['scope']!='All',(groups(s),s['scope']))
chk('store: store and repair',groups(dash(U['store']))==['For me','Store and repair'])
chk('finance: money',groups(dash(U['finance']))==['For me','Money'])
# numbers match the database
chk('admin open cases = database',tile(d,'Open cases')==int(sql("select count(*) from cases where status not in ('Closed','Rejected')")),(tile(d,'Open cases')))
chk('my approvals = database',tile(s,'Approvals waiting for me')==int(sql(f"select count(*) from workflow_instances where current_assignee_user_id={me['sch']} and status='Pending'")))
schc=sql(f"select group_concat(id) from circles where id=(select circle_id from users where id={me['sch']}) or battery_manager_id={me['sch']} or power_manager_id={me['sch']} or ev_manager_id={me['sch']}")
chk('SCH open cases = own circles only',tile(s,'Open cases')==int(sql(f"select count(*) from cases where status not in ('Closed','Rejected') and circle_id in ({schc})")),(tile(s,'Open cases'),schc))
chk('SCH visits to review = database',tile(s,'Visits to review')==int(sql(f"select count(*) from service_appointments where service_review_status='Pending SCH Review' and circle_id in ({schc})")))
chk('engineer open jobs = database',tile(dash(EN),'My open jobs')==int(sql(f"select count(*) from service_appointments where engineer_user_id={me['engineer']} and status not in ('Completed','Cannot Complete','Subsequently Completed','Rejected')")))
chk('store faulty = database',tile(dash(U['store']),'Faulty items in stock')==float(sql("select (select count(*) from stock_serials where stock_status='Faulty')+(select coalesce(sum(qty),0) from stock_lots where stock_status='Faulty')")))
chk('repair jobs open = database',tile(dash(U['nrc']),'Repair jobs open')==int(sql("select count(*) from repair_jobs where status in ('Pending','Assigned','Sent Back')")))
# a new case moves the CC and SCH tiles
before=tile(dash(U['cc']),'Cases opened today'); sb=tile(dash(U['sch']),'Open cases')
call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'REGISTER','asset_id':a['id']})
chk('new case → CC "opened today" +1',tile(dash(U['cc']),'Cases opened today')==before+1)
chk('new case → SCH open cases +1',tile(dash(U['sch']),'Open cases')==sb+1)
# reports
cat=call('GET','/reports',A)[1]; keys=[r['key'] for r in cat['reports']]
chk('admin sees 10 reports',len(keys)==10,keys)
chk('engineer gets no reports',call('GET','/reports',EN)[1]['reports']==[])
chk('engineer cannot run a report',call('GET','/reports/case_list',EN)[0]==403)
chk('store sees stock and repair reports only',sorted(r['key'] for r in call('GET','/reports',U['store'])[1]['reports'])==['repair_output','stock'])
chk('SCH circle list limited',len(call('GET','/reports',U['sch'])[1]['circles'])<len(cat['circles']))
for k in keys:
    r=call('GET',f'/reports/{k}',A); chk(f'report {k} runs',r[0]==200 and isinstance(r[1].get('rows'),list) and r[1]['columns'],r[1] if r[0]!=200 else len(r[1]['rows']))
T=str(date.today())
r=call('GET',f'/reports/case_list?from={T}&to={T}',A)[1]
chk('date filter: only today',r['count']>0 and all(str(x['Opened']).startswith(T) for x in r['rows']),r['count'])
cid=int(sql(f"select circle_id from users where id={me['sch']}"))
r=call('GET',f'/reports/case_list?circle_id={cid}',A)[1]; cn=sql(f"select circle_name from circles where id={cid}")
chk('circle filter',r['count']>0 and all(x['Circle']==cn for x in r['rows']))
z=int(sql(f"select zone_id from circles where id={cid}")); zn=sql(f"select zone_name from zones where id={z}")
r=call('GET',f'/reports/cases_by_circle?zone_id={z}',A)[1]; chk('zone filter',r['count']>0 and all(x['Zone']==zn for x in r['rows']))
r=call('GET','/reports/case_list',U['sch'])[1]; names=set(x['Circle'] for x in r['rows'])
chk('SCH report shows only own circles',names and names<=set(sql(f"select group_concat(circle_name separator '|') from circles where id in ({schc})").split('|')),names)
other=int(sql(f"select id from circles where id not in ({schc}) limit 1"))
chk('SCH asking for another circle gets nothing',call('GET',f'/reports/case_list?circle_id={other}',U['sch'])[1]['count']==0)
chk('bad date refused',call('GET','/reports/case_list?from=22-12-2026',A)[0]==400)
chk('from after to refused',call('GET','/reports/case_list?from=2026-12-22&to=2026-12-01',A)[0]==400)
chk('unknown report 404',call('GET','/reports/nope',A)[0]==404)
age=call('GET','/reports/case_ageing',A)[1]['rows']
chk('ageing buckets add up',all(int(x['Open cases'])==sum(int(x[b]) for b in ['0-2 days','3-7 days','8-15 days','16-30 days','Over 30 days']) for x in age))
pr=call('GET','/reports/paid_repair_conversion',A)[1]['rows']
chk('conversion: received ≤ sent ≤ cases',all(int(x['Work order received'])<=int(x['Quote sent'])<=int(x['Paid repair cases']) for x in pr))
# excel
req=urllib.request.Request(B+'/reports/cases_by_circle/excel?from=2026-01-01',headers={'authorization':'Bearer '+A})
res=urllib.request.urlopen(req); data=res.read()
chk('excel download is an xlsx file','spreadsheetml' in res.headers['content-type'] and zipfile.is_zipfile(io.BytesIO(data)),res.headers['content-type'])
xml=zipfile.ZipFile(io.BytesIO(data)).read('xl/sharedStrings.xml').decode()
chk('excel has title, filters and headings','Cases by circle and type' in xml and '2026-01-01' in xml and 'Avg days to close' in xml)
try:
    urllib.request.urlopen(urllib.request.Request(B+'/reports/stock/excel',headers={'authorization':'Bearer '+EN})); chk('engineer excel refused',False)
except urllib.error.HTTPError as e: chk('engineer excel refused',e.code==403)
print('RESULT',ok)
