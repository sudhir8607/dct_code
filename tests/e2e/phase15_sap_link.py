# ENGAGE end-to-end test – phase15 sap link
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







import random, io
from datetime import date
tag=str(random.randint(10000,99999)); STO=U['store']; SCH=U['sch']; FIN=U['finance']
KEY=env['SAP_INBOUND_KEY']
def place(tok,typ): return [p for p in call('GET','/inventory/places',tok)[1] if p['type_code']==typ][0]
MS=place(A,'MAIN_STORE'); SCHP=place(SCH,'SCH_STORE'); ENP=place(EN,'ENGINEER')
def doc(dt,ot,oid): return sql(f"select concat(status,'|',coalesce(sap_document_no,'')) from sap_documents where doc_type='{dt}' and object_type='{ot}' and object_id={oid}")
connected = call('GET','/sap/documents',A)[1]['connected']
chk('SAP not connected yet',connected is False)
# 15.2 GRN at Main Store
r=call('POST','/inventory/grns',STO,{'location_id':MS['id'],'received_from':'Plant','reference_document':'PLANT-'+tag,'lines':[{'part_code':'TST-CNT-1','qty':4}]}); g=r[1]['id']
chk('GRN made',r[0]==200,r)
d=doc('GRN','stock_grns',g); chk('GRN waiting for SAP',d and d.startswith('Waiting for SAP connection'),d)
pl=json.loads(sql(f"select payload from sap_documents where doc_type='GRN' and object_id={g}"))
chk('GRN payload: lines and reference',pl['lines']==[{'part_code':'TST-CNT-1','qty':4.0}] and pl['reference_document']=='PLANT-'+tag,pl)
# 15.1 STO Main Store → SCH Store, and its receipt
r=call('POST','/inventory/transfers',STO,{'from_location_id':MS['id'],'to_location_id':SCHP['id'],'lines':[{'part_code':'TST-CNT-1','qty':2}]}); t=r[1]['id']; tno=r[1]['transfer_number']; chal=r[1]['challan_number']
chk('STO made',r[0]==200,r)
chk('STO waiting for SAP',(doc('STO','stock_transfers',t) or '').startswith('Waiting'))
chk('no receipt before it is received',doc('STO_RECEIPT','stock_transfers',t) in (None,'','None'))
call('POST',f'/inventory/transfers/{t}/receive',SCH,{})
chk('receipt queued after SCH confirms',(doc('STO_RECEIPT','stock_transfers',t) or '').startswith('Waiting'))
# 15.6 engineer stock is not sent
r=call('POST','/inventory/transfers',SCH,{'from_location_id':SCHP['id'],'to_location_id':ENP['id'],'lines':[{'part_code':'TST-CNT-1','qty':1}]}); t2=r[1]['id']
chk('SCH → engineer transfer made',r[0]==200,r)
chk('engineer transfer NOT sent to SAP',sql(f"select count(*) from sap_documents where object_type='stock_transfers' and object_id={t2}")=='0')
# 15.3 repair parts (from the Phase 10 test run)
j=sql("select max(repair_job_id) from repair_job_parts")
chk('repair parts queued for SAP',j!='None' and int(sql(f"select count(*) from sap_documents where doc_type='REPAIR_CONSUMPTION' and object_id={j}"))==1,j)
# 15.4 claims approved by Finance join the queue
lst=call('GET','/sap/documents',FIN)[1]['rows']
chk('Finance sees only money documents',lst and all(x['doc_type'] in ('CLAIM_VISIT','CLAIM_EXPENSE','VENDOR_INVOICE') for x in lst),set(x['doc_type'] for x in lst))
st=call('GET','/sap/documents',STO)[1]['rows']
chk('Store sees only stock documents',st and all(x['doc_type'] in ('STO','STO_RECEIPT','GRN','REPAIR_CONSUMPTION') for x in st))
chk('engineer cannot open SAP link',call('GET','/sap/documents',EN)[0]==403)
exp=[x for x in lst if x['doc_type']=='CLAIM_EXPENSE' and x['status'].startswith('Waiting')]
chk('approved expense waiting in queue',len(exp)>0)
e=exp[0]; eid=e['object_id']
chk('store cannot settle a claim',call('POST',f"/sap/documents/{e['id']}/settle",STO,{'sap_document_no':'1'})[0]==403)
chk('SAP number required',call('POST',f"/sap/documents/{e['id']}/settle",FIN,{})[0]==400)
chk('Finance types SAP number',call('POST',f"/sap/documents/{e['id']}/settle",FIN,{'sap_document_no':'51'+tag})[0]==200)
chk('expense now Posted in SAP with that number',sql(f"select concat(status,'|',sap_document_no) from expenses where id={eid}")=='Posted in SAP|51'+tag)
chk('settling twice refused',call('POST',f"/sap/documents/{e['id']}/settle",FIN,{'sap_document_no':'x'})[0]==400)
# posting on the claim screen closes the queued copy (no double posting)
e2=[x for x in exp[1:]][0]
chk('post on claim screen',call('POST',f"/closure/claims/expense/{e2['object_id']}/sap-posted",FIN,{'sap_document_no':'52'+tag})[0]==200)
chk('queued copy closed too',sql(f"select concat(status,'|',sap_document_no) from sap_documents where id={e2['id']}")=='Posted in SAP|52'+tag)
# skip needs a reason; store skips a GRN posted by hand
gd=sql(f"select id from sap_documents where doc_type='GRN' and object_id={g}")
chk('skip needs reason',call('POST',f'/sap/documents/{gd}/settle',STO,{'action':'skip'})[0]==400)
chk('store marks GRN not needed',call('POST',f'/sap/documents/{gd}/settle',STO,{'action':'skip','remarks':'posted in SAP by plant'})[0]==200)
chk('Finance cannot settle stock documents',call('POST',f"/sap/documents/{sql(f'select id from sap_documents where doc_type=%sSTO%s and object_id={t}' % (chr(39),chr(39)))}/settle",FIN,{'sap_document_no':'1'})[0]==403)
# 15.5 PDFs from SAP
pdf=b'%PDF-1.4 test challan'
def inbound(key,ref,kind,data):
    req=urllib.request.Request(B+'/sap/inbound/document',method='POST',data=data,headers={'content-type':'application/pdf','x-sap-key':key,'x-reference':ref,'x-kind':kind,'x-file-name':'dc.pdf'})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'null')
chk('wrong SAP key refused',inbound('nope',tno,'CHALLAN',pdf)[0]==401)
chk('not a PDF refused',inbound(KEY,tno,'CHALLAN',b'hello')[0]==400)
chk('unknown transfer 404',inbound(KEY,'NOPE-'+tag,'CHALLAN',pdf)[0]==404)
chk('bad kind refused',inbound(KEY,tno,'ORDER',pdf)[0]==400)
chk('SAP sends challan by challan number',inbound(KEY,chal,'CHALLAN',pdf)[0]==200)
chk('SAP sends invoice by STO number',inbound(KEY,tno,'INVOICE',pdf)[0]==200)
fl=call('GET',f'/sap/transfers/{t}/files',SCH)[1]
chk('transfer shows both PDFs',len(fl)==2 and fl[0]['file_name'].startswith('Delivery challan') and fl[1]['file_name'].startswith('Invoice'),[x['file_name'] for x in fl])
req=urllib.request.Request(B+f"/sap/files/{fl[0]['id']}",headers={'authorization':'Bearer '+SCH})
chk('PDF downloads',urllib.request.urlopen(req).read()==pdf)
print('PART1',ok)
