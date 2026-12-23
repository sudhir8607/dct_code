# ENGAGE end-to-end test – phase05 second visit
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
U={k:login('test.'+k,env['TEST_'+k.upper()+'_PASSWORD']) for k in ['hod','finance','commercial','store','cchead','vendor','rsh','sch','cc']}
EN=login('test.engineer',env['TEST_ENGINEER_PASSWORD'])
U['engineer']=EN
me={k:call('GET','/auth/me',t)[1]['id'] for k,t in U.items()}
ok=[0,0]
def chk(name,cond,extra=''):
    ok[0 if cond else 1]+=1; print(('PASS ' if cond else 'FAIL ')+name, extra if not cond else '')
def start(tok,code,oid,rem='test'):
    return call('POST','/approvals/start',tok,{'workflow_code':code,'object_id':oid,'remarks':rem})
def act(tok,iid,a,rem=''):
    return call('POST',f'/approvals/requests/{iid}/act',tok,{'action':a,'remarks':rem})
def waiting(k,iid): return any(r['id']==iid for r in call('GET','/approvals/mine',U[k])[1])
def chain(code,oid,raiser,steps,table,field):
    r=start(U[raiser],code,oid); chk(f'{code} start by {raiser}',r[0]==200,r)
    if r[0]!=200: return None
    iid=r[1]['id']
    for i,k in enumerate(steps):
        chk(f'{code} step {i+1} waits with {k}',waiting(k,iid))
        other=[x for x in ['hod','finance','commercial','store'] if x!=k][0]
        if i==0: chk(f'{code} wrong user cannot approve',act(U[other],iid,'APPROVE')[0]==403)
        r=act(U[k],iid,'APPROVE'); chk(f'{code} {k} approves',r[0]==200,r)
    d=call('GET',f'/approvals/requests/{iid}',A)[1]
    st=call('GET',f'/{table}/{oid}',A)[1]
    chk(f'{code} final Approved, record {field}={st.get(field)}',d['status']=='Approved',d['status'])
    return iid

# 2nd visit via field service (engine)
case=call('POST','/call-centre/calls',U['cc'],{**base,'call_type':'PM','outcome':'REGISTER','asset_id':a['id']})
jobs=[r for r in call('GET','/field/my-jobs',EN)[1] if r.get('case_id')==case[1].get('case',{}).get('id')]
chk('visit created for new case',len(jobs)==1,case)
if jobs:
    v=jobs[0]['id']
    r=call('POST',f'/field/visits/{v}/not-done',EN,{'kind':'IN_COMPLETE','reason':'spare missing','request_revisit':True,'issue_owner':'CUSTOMER'}); chk('revisit requested',r[0]==200,r)
    chk('in SCH revisit queue',any(x['id']==v for x in call('GET','/field/revisits',U['sch'])[1]))
    chk('RSH early refused',call('POST',f'/field/visits/{v}/revisit-decision',U['rsh'],{'decision':'APPROVE'})[0]==403)
    r=call('POST',f'/field/visits/{v}/revisit-decision',U['sch'],{'decision':'APPROVE'}); chk('SCH approves revisit',r[0]==200 and r[1]['revisit_status']=='Pending Zonal Head Approval',r)
    chk('RSH can open visit',call('GET',f'/field/visits/{v}',U['rsh'])[0]==200)
    r=call('POST',f'/field/visits/{v}/revisit-decision',U['rsh'],{'decision':'APPROVE'}); chk('RSH approves -> 2nd visit',r[0]==200 and r[1].get('next'),r)
    chk('revisit status Approved',r[1].get('revisit_status')=='Approved',r)
print('RESULT',ok)
