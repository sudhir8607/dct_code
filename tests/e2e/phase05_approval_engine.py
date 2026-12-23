# ENGAGE end-to-end test – phase05 approval engine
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

import subprocess
def sql(q):
    return subprocess.run(['bash','-c',f'cd "{BACKEND}" && set -a && . ./.env && set +a && MYSQL_PWD="$MYSQL_PASSWORD" mysql --skip-ssl-verify-server-cert -h "$MYSQL_HOST" -u "$MYSQL_USER" "$MYSQL_DATABASE" -N -e "{q}" 2>/dev/null'],capture_output=True,text=True).stdout.strip()
# records
ex=lambda tok,n: call('POST','/expense_management',tok,{'employee_name':'Test '+n,'employee_code':'T'+n,'expense_type':'Travel','total_expense':500})[1]['id']
# since Phase 11 people raise expenses on the Expenses screen; here the admin makes sample rows and each chain is still raised by its own role
e1=ex(A,'eng'); e2=ex(A,'sch'); e3=ex(A,'core'); e4=ex(A,'cc')
chain('EXPENSE_ENGINEER',e1,'engineer',['sch','rsh','finance'],'expense_management','status')
chain('EXPENSE_SCH',e2,'sch',['rsh','hod','finance'],'expense_management','status')
chain('EXPENSE_CORE',e3,'rsh',['hod','finance'],'expense_management','status')
chain('EXPENSE_CC',e4,'cc',['cchead','finance'],'expense_management','status')
inv=call('POST','/invoice',U['vendor'],{'vendor_name':'Test Vendor','vendor_code':'TV1','po_number':'PO-T1'}); chk('vendor creates invoice',inv[0] in (200,201),inv)
sql(f"update vendor_invoices set service_entry_sheet_no='SES-T', migo_reference='MIGO-T{inv[1]['id']}', service_entry_number='SE-T', hard_copy_received=1 where id={inv[1]['id']}")  # Phase 12: GRN and hard copy are needed before Commercial / Finance approve
chain('VENDOR_WCC_INVOICE',inv[1]['id'],'vendor',['sch','commercial','finance'],'invoice','status')
q=call('POST','/quotes',U['cc'],{'quote_number':'Q-T'+secrets_hex if False else 'Q-TEST-'+str(e1),'amount':1000}); chk('CC creates quote',q[0] in (200,201),q)
chain('PAID_REPAIR_QUOTE',q[1]['id'],'cc',['store','commercial'],'quotes','status')
# SA pay-outs on an engineer visit
sa=[r for r in call('GET','/field/my-jobs',EN)[1] if r.get('engineer_user_id')==me['engineer']]
said=sa[0]['id']
chain('SA_PAYOUT_ENGINEER',said,'engineer',['sch','finance'],'service_appointments','claim_status')
chain('SA_PAYOUT_SCH',sa[1]['id'],'sch',['rsh','finance'],'service_appointments','claim_status')

# reject / send back / resubmit
e5=ex(U['engineer'],'rej')
iid=start(U['engineer'],'EXPENSE_ENGINEER',e5)[1]['id']
chk('duplicate start refused',start(U['engineer'],'EXPENSE_ENGINEER',e5)[0]==400)
chk('reject without reason refused',act(U['sch'],iid,'REJECT')[0]==400)
act(U['sch'],iid,'APPROVE')
r=act(U['rsh'],iid,'SEND_BACK','attach bill'); chk('RSH sends back to SCH',r[0]==200 and waiting('sch',iid),r)
r=act(U['sch'],iid,'SEND_BACK','need bill'); chk('SCH sends back to engineer',r[1].get('status')=='Sent back',r)
chk('only raiser can resubmit',call('POST',f'/approvals/requests/{iid}/resubmit',U['sch'],{})[0]==403)
r=call('POST',f'/approvals/requests/{iid}/resubmit',U['engineer'],{'remarks':'bill added'}); chk('resubmit round 2, back to SCH',r[0]==200 and r[1]['round']==2 and waiting('sch',iid),r)
r=act(U['sch'],iid,'REJECT','not allowed'); chk('SCH rejects',r[1].get('status')=='Rejected',r)
chk('record status Rejected by Circle Manager',call('GET',f'/expense_management/{e5}',A)[1]['status']=='Rejected by Circle Manager')
chk('act on finished refused',act(U['sch'],iid,'APPROVE')[0]==400)
r=call('POST',f'/approvals/requests/{iid}/resubmit',U['engineer'],{'remarks':'again'}); chk('resubmit after reject',r[0]==200 and r[1]['round']==3,r)
tl=call('GET',f'/approvals/timeline/expenses/{e5}',U['engineer'])[1]
chk('timeline has all actions',[h['action'] for h in tl]==['Submitted','Approved','Sent back','Sent back','Resubmitted','Rejected','Resubmitted'],[h['action'] for h in tl])
nt=call('GET','/notifications?limit=50',A)
# permission: vendor cannot raise expense on someone else's record
chk('stranger cannot raise on other record',start(U['vendor'],'EXPENSE_ENGINEER',e1)[0]==403)
chk('non-admin cannot list all',call('GET','/approvals/requests',U['hod'])[0]==403)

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
# reminders: make one overdue
iid2=start(U['engineer'],'EXPENSE_ENGINEER',ex(U['engineer'],'rem'))[1]['id']
import subprocess
subprocess.run(['bash','-c',f'cd "{BACKEND}" && set -a && . ./.env && set +a && MYSQL_PWD="$MYSQL_PASSWORD" mysql --skip-ssl-verify-server-cert -h "$MYSQL_HOST" -u "$MYSQL_USER" "$MYSQL_DATABASE" -e "update workflow_instances set due_at=now()-interval 1 hour where id={iid2}" 2>/dev/null'])
r=call('POST','/approvals/reminders/run',A,{}); chk('reminder sent',r[1]['sent']>=1,r)
r=call('POST','/approvals/reminders/run',A,{}); chk('no repeat reminder',r[1]['sent']==0,r)
chk('overdue shown',any(int(x['overdue']) for x in call('GET','/approvals/mine',U['sch'])[1] if x['id']==iid2))
print('RESULT',ok)
