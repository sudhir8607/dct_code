# ENGAGE end-to-end test – phase11 expenses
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






import random
from datetime import date, timedelta
SCH=U['sch']; RSH=U['rsh']; HOD=U['hod']; FIN=U['finance']; CCH=U['cchead']; CCU=U['cc']
T=str(date.today()); Y=str(date.today()-timedelta(days=1)); FUT=str(date.today()+timedelta(days=3))
for u,g in [('test.engineer','M4'),('test.sch','M3'),('test.cc','M5-M6')]:
    sql(f"update users set grade_id=(select id from grades where name='{g}') where user_id='{u}'")
def upload(eid,tok):
    req=urllib.request.Request(B+f'/expenses/{eid}/attachments',method='POST',data=b'%PDF-1.4 test bill',headers={'content-type':'application/pdf','x-file-name':'bill.pdf','authorization':'Bearer '+tok})
    with urllib.request.urlopen(req) as r: return json.loads(r.read())
def pending_for(tok,eid):
    return [x for x in call('GET','/approvals/mine',tok)[1] if x['object_type']=='expenses' and x['object_id']==eid]
def act(tok,eid,action='APPROVE',remarks='ok'):
    p=pending_for(tok,eid); assert p, ('nothing pending', eid)
    return call('POST',f"/approvals/requests/{p[0]['id']}/act",tok,{'action':action,'remarks':remarks})
o=call('GET','/expenses/options',EN)[1]
chk('engineer options: grade M4 and rule EXPENSE_ENGINEER',o['me']['grade_name']=='M4' and o['rule']=='EXPENSE_ENGINEER' and len(o['gl'])>=10,o['me'] and o['rule'])
chk('vendor has no expense path',call('POST','/expenses',U['vendor'],{'purpose_code':'CASE','type_code':'TOUR'})[0]==400)
chk('type must match purpose',call('POST','/expenses',EN,{'purpose_code':'CASE','type_code':'MOBILE'})[0]==400)
chk('future document date refused',call('POST','/expenses',EN,{'purpose_code':'CASE','type_code':'TOUR','document_date':FUT})[0]==400)
r=call('POST','/expenses',EN,{'purpose_code':'CASE','type_code':'TOUR','document_date':T,'travel_start_at':Y+' 08:00','travel_end_at':T+' 20:00','purpose':'Site visits Lucknow region'})
chk('case tour expense created as Draft',r[0]==200,r); E1=r[1]['id']
chk('submit with no lines refused',call('POST',f'/expenses/{E1}/submit',EN,{})[0]==400)
chk('head not for purpose refused (mobile on case)',call('POST',f'/expenses/{E1}/lines',EN,{'head_code':'MOBILE','amount':100})[0]==400)
chk('lodging needs city class',call('POST',f'/expenses/{E1}/lines',EN,{'head_code':'LODGING','amount':1000,'nights':1})[0]==400)
r=call('POST',f'/expenses/{E1}/lines',EN,{'head_code':'LODGING','amount':1400,'nights':1,'city_class':'A','city_name':'Lucknow','expense_date':Y})
chk('lodging M4 A-class within ₹1500',r[0]==200 and not r[1]['over_limit'] and r[1]['limit']==1500,r)
r=call('POST',f'/expenses/{E1}/lines',EN,{'head_code':'BOARDING','amount':900,'days':2,'city_class':'C'})
chk('boarding 2 days C-class limit 700 → over limit',r[0]==200 and r[1]['over_limit'] and r[1]['limit']==700,r)
r=call('POST',f'/expenses/{E1}/lines',EN,{'head_code':'LOCAL_CONVEYANCE','amount':225,'travel_mode':'OWN_TWO_WHEELER','km':50})
chk('two-wheeler 50 km × 4.50 = 225 ok',r[0]==200 and not r[1]['over_limit'] and r[1]['limit']==225,r)
r=call('POST',f'/expenses/{E1}/lines',EN,{'head_code':'TOUR_FARE','amount':750,'travel_mode':'OWN_CAR','km':100,'from_place':'Lucknow','to_place':'Kanpur'})
chk('own car not allowed for M4 → flagged',r[0]==200 and r[1]['over_limit'],r)
chk('own vehicle needs km',call('POST',f'/expenses/{E1}/lines',EN,{'head_code':'LOCAL_CONVEYANCE','amount':10,'travel_mode':'OWN_TWO_WHEELER'})[0]==400)
d=call('GET',f'/expenses/{E1}',EN)[1]
chk('totals and policy flag',float(d['total_expense'])==3275 and d['policy_flag']==1 and 'Boarding' in (d['policy_notes'] or ''),(d['total_expense'],d['policy_notes']))
chk('default GL codes set (lodging 800209, conveyance 800211)',{l['head_code']:l['gl_account'] for l in d['lines']}.get('LODGING')=='800209' and {l['head_code']:l['gl_account'] for l in d['lines']}.get('LOCAL_CONVEYANCE')=='800211')
chk('case expense needs a visit',call('POST',f'/expenses/{E1}/submit',EN,{'justification':'x'})[0]==400)
chk('unknown case number refused',call('POST',f'/expenses/{E1}/visits',EN,{'case_number':'NOPE-1','purpose':'x'})[0]==400)
cn=sql("select case_number from cases order by id desc limit 1")
chk('visit with case added',call('POST',f'/expenses/{E1}/visits',EN,{'case_number':cn,'visit_date':Y,'place':'Kanpur','purpose':'Rectifier replacement'})[0]==200)
call('POST',f'/expenses/{E1}/visits',EN,{'visit_date':T,'place':'Unnao','purpose':'Site survey'})
chk('over limit needs justification',call('POST',f'/expenses/{E1}/submit',EN,{})[0]==400)
chk('other user cannot edit',call('POST',f'/expenses/{E1}/lines',SCH,{'head_code':'OTHER','amount':10})[0] in (400,403))
r=call('POST',f'/expenses/{E1}/submit',EN,{'justification':'Stayed 2 days at remote site'}); chk('submitted',r[0]==200,r)
chk('cannot edit after submit',call('POST',f'/expenses/{E1}/lines',EN,{'head_code':'OTHER','amount':10})[0]==400)
d=call('GET',f'/expenses/{E1}',SCH)[1]
chk('SCH (approver) can open it and sees the flag',d.get('policy_flag')==1 and d['status']=='Submitted',d.get('status'))
chk('unrelated user cannot open it',call('GET',f'/expenses/{E1}',U['commercial'])[0]==403)
r=act(SCH,E1,'SEND_BACK','Attach the lodging bill and fix boarding'); chk('SCH sends back',r[0]==200,r)
d=call('GET',f'/expenses/{E1}',EN)[1]; chk('back in Draft, editable',d['status']=='Draft' and d['can_edit'],d['status'])
b=[l for l in d['lines'] if l['head_code']=='BOARDING'][0]
call('POST',f'/expenses/{E1}/lines',EN,{'remove':b['id']})
call('POST',f'/expenses/{E1}/lines',EN,{'head_code':'BOARDING','amount':700,'days':2,'city_class':'C'})
upload(E1,EN)
chk('resubmitted',call('POST',f'/expenses/{E1}/submit',EN,{'justification':'Own car fare – no taxi available'})[0]==200)
chk('SCH approves',act(SCH,E1)[0]==200)
chk('Finance cannot adjust before its step',call('POST',f'/expenses/{E1}/finance',FIN,{'amount_to_disburse':3000,'remarks':'x'})[0]==400)
chk('Zonal Head approves',act(RSH,E1)[0]==200)
d=call('GET',f'/expenses/{E1}',FIN)[1]
chk('engineer cannot adjust',call('POST',f'/expenses/{E1}/finance',EN,{'amount_to_disburse':1})[0]==403)
chk('paying less needs reason',call('POST',f'/expenses/{E1}/finance',FIN,{'amount_to_disburse':2425})[0]==400)
chk('more than claimed refused',call('POST',f'/expenses/{E1}/finance',FIN,{'amount_to_disburse':99999,'remarks':'x'})[0]==400)
car=[l for l in d['lines'] if l['head_code']=='TOUR_FARE'][0]; gl13=int(sql("select id from gl_codes where gl_account='800213' limit 1"))
r=call('POST',f'/expenses/{E1}/finance',FIN,{'amount_to_disburse':2425,'remarks':'Own car not allowed for M4; taxi rate paid','lines':[{'id':car['id'],'gl_code_id':gl13}]})
chk('Finance changes GL and amount at its step',r[0]==200,r)
chk('Finance approves',act(FIN,E1)[0]==200)
d=call('GET',f'/expenses/{E1}',EN)[1]
chk('Approved by Finance, pay 2425, GL changed',d['status']=='Approved by Finance' and float(d['amount_to_disburse'])==2425 and [l for l in d['lines'] if l['id']==car['id']][0]['gl_account']=='800213',(d['status'],d['amount_to_disburse']))
chk('timeline has send back + 3 approvals',len([t for t in d['timeline'] if t.get('action') in ('Approved','Sent back')])>=4,[t.get('action') for t in d['timeline']])
r=call('GET','/closure/to-post',FIN); chk('in Finance post-in-SAP list',r[0]==200 and any(x['id']==E1 for x in r[1]['expenses']),r[0])
chk('approved history',any(x['id']==E1 for x in call('GET','/expenses?box=approved',FIN)[1]))
# official expense: attachment required, SCH chain
r=call('POST','/expenses',SCH,{'purpose_code':'OFFICIAL','type_code':'MOBILE','document_date':T,'purpose':'Mobile bill November'}); E2=r[1]['id']
call('POST',f'/expenses/{E2}/lines',SCH,{'head_code':'MOBILE','amount':599})
chk('official without bill refused',call('POST',f'/expenses/{E2}/submit',SCH,{})[0]==400)
upload(E2,SCH)
chk('SCH official expense submitted',call('POST',f'/expenses/{E2}/submit',SCH,{})[0]==200)
chk('goes to Zonal Head first (SCH chain)',bool(pending_for(RSH,E2)))
chk('Zonal Head rejects',act(RSH,E2,'REJECT','Personal number')[0]==200)
chk('rejected history',any(x['id']==E2 for x in call('GET','/expenses?box=rejected',FIN)[1]))
# call centre chain
r=call('POST','/expenses',CCU,{'purpose_code':'TRAINING','type_code':'OFFICIAL_TRAINING','document_date':T}); E3=r[1]['id']
call('POST',f'/expenses/{E3}/lines',CCU,{'head_code':'LOCAL_CONVEYANCE','amount':80,'travel_mode':'AUTO'})
upload(E3,CCU)
chk('CC training expense submitted',call('POST',f'/expenses/{E3}/submit',CCU,{})[0]==200)
chk('goes to CC Head',bool(pending_for(CCH,E3)))
chk('own list',any(x['id']==E3 for x in call('GET','/expenses?box=mine',CCU)[1]))
print('RESULT',ok)
