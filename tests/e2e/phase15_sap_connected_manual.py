# ENGAGE end-to-end test – phase15 sap connected manual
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







import sys
phase=sys.argv[2]; S=sys.argv[1]
FIN=U['finance']
if phase=='prepare':
    t=sql("select max(object_id) from sap_documents where doc_type='STO'")
    e=sql("select min(id) from sap_documents where doc_type='CLAIM_EXPENSE' and status='Waiting for SAP connection'")
    f=sql("select max(id) from sap_documents where doc_type in ('GRN','REPAIR_CONSUMPTION') and status='Waiting for SAP connection'")
    keep=f"(doc_type in ('STO','STO_RECEIPT') and object_id={t}) or id in ({e},{f})"
    sql(f"update sap_documents set status='Paused for test' where status in ('Waiting for SAP connection','Queued','Failed – will retry') and not ({keep})")
    sql(f"update sap_documents set reference=concat('FAIL-',reference) where id={f}")
    open(S+'/t19b.json','w').write(json.dumps({'t':t,'e':e,'f':f}))
    print('kept', sql("select count(*) from sap_documents where status='Waiting for SAP connection'"))
else:
    st=json.load(open(S+'/t19b.json')); t,e,f=st['t'],st['e'],st['f']
    chk('SAP connected',call('GET','/sap/documents',A)[1]['connected'] is True)
    chk('only admin can press send',call('POST','/sap/send',FIN)[0]==403)
    r=call('POST','/sap/send',A)[1]; chk('send: 3 posted (STO, receipt, claim)',r['connected'] and r['sent']==3,r)
    sto=sql(f"select concat(status,'|',sap_document_no) from sap_documents where doc_type='STO' and object_id={t}")
    chk('STO posted with SAP number',sto.startswith('Posted in SAP|49'),sto)
    eo=sql(f"select object_id from sap_documents where id={e}")
    ex=sql(f"select concat(status,'|',sap_document_no) from expenses where id={eo}")
    chk('expense written back: Posted in SAP + SAP number',ex.startswith('Posted in SAP|49'),ex)
    fl=sql(f"select concat(status,'|',attempts,'|',last_error) from sap_documents where id={f}")
    chk('SAP refusal kept as Failed with the reason',fl.startswith('Failed – will retry|1|SAP answered 500') and 'posting period closed' in fl,fl)
    log=open(S+'/fakesap.py.log').read()
    chk('SAP received the STO with its lines','/sto ' in log and '"part_code": "TST-CNT-1"' in log)
    sql(f"update sap_documents set reference=replace(reference,'FAIL-','') where id={f}")
    r=call('POST',f'/sap/documents/{f}/retry',U['store']); chk('store retries the failed repair-parts document',r[0]==200 and r[1]['sent']==1,r)
    chk('repair parts now posted',sql(f"select status from sap_documents where id={f}")=='Posted in SAP')
    chk('retry of posted refused',call('POST',f'/sap/documents/{f}/retry',U['store'])[0]==400)
    sql("update sap_documents set status='Waiting for SAP connection' where status='Paused for test'")
    chk('paused documents put back',sql("select count(*) from sap_documents where status='Paused for test'")=='0')
    print('PART2',ok)
