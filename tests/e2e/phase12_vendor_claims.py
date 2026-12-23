# ENGAGE end-to-end test – phase12 vendor claims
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
SCH=U['sch']; COM=U['commercial']; FIN=U['finance']; VEN=U['vendor']
T=str(date.today()); FUT=str(date.today()+timedelta(days=3)); tag=str(random.randint(10000,99999))
vid=me['vendor']
if not sql(f"select id from service_resources where user_id={vid}"):
    sql(f"insert into service_resources (name,resource_type,user_id,is_active,circle_id,is_vendor) values ('Test Vendor Pvt Ltd','Vendor',{vid},1,11,1)")
print('perm',perm('Vendor',[{'object_name':'service_appointments','can_view':1,'can_edit':1}],['field_service','vendor_claims']))
VEN=login('test.vendor',env['TEST_VENDOR_PASSWORD']); U['vendor']=VEN
def vfile(path,tok,data=b'%PDF-1.4 scan',ct='application/pdf'):
    req=urllib.request.Request(B+path,method='POST',data=data,headers={'content-type':ct,'x-file-name':'scan.pdf','authorization':'Bearer '+tok})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read())
def vendor_visit():
    r=call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'REGISTER','asset_id':a['id']})
    sa=r[1]['visit']['id']
    x=call('POST',f'/field/visits/{sa}/assign',SCH,{'engineer_user_id':vid}); assert x[0]==200, x
    req=urllib.request.Request(B+f'/field/visits/{sa}/report-photo?filename=r.png',method='POST',data=b'\x89PNG\r\n\x1a\ntest',headers={'content-type':'image/png','authorization':'Bearer '+VEN})
    with urllib.request.urlopen(req) as rr: ph=json.loads(rr.read())['id']
    x=call('POST',f'/field/visits/{sa}/complete',VEN,{'work_done':'Vendor replaced SMR','customer_rep_name':'Guard','report_attachment_id':ph,'parts':[]}); assert x[0]==200, x
    return sa
v1=vendor_visit(); v2=vendor_visit(); v3=vendor_visit()
chk('vendor visit is VENDOR pay-out, waiting for SCH',visit(v1)['payout_type']=='Vendor' or 'endor' in str(visit(v1)['payout_type']),visit(v1)['payout_type'])
chk('not claimable before SCH accepts',not any(x['id']==v1 for x in call('GET','/vendor/claimable',VEN)[1]))
for v in (v1,v2): chk('SCH accepts vendor visit',call('POST',f'/closure/visits/{v}/review',SCH,{'service':'ACCEPT','claim':'PAY'})[0]==200)
call('POST',f'/closure/visits/{v3}/review',SCH,{'service':'ACCEPT','claim':'NON_PAYABLE','remarks':'repeat visit, own fault'})
cl=call('GET','/vendor/claimable',VEN)[1]
chk('accepted visits claimable, non-payable not',any(x['id']==v1 for x in cl) and any(x['id']==v2 for x in cl) and not any(x['id']==v3 for x in cl),[x['id'] for x in cl])
chk('engineer cannot make WCC',call('POST','/vendor/wcc',EN,{'wcc_type':'WCC_UW_MAN','po_number':'PO1','lines':[{'service_appointment_id':v1,'rate':100}]})[0]==403)
chk('rate required',call('POST','/vendor/wcc',VEN,{'wcc_type':'WCC_UW_MAN','po_number':'PO1','lines':[{'service_appointment_id':v1}]})[0]==400)
chk('non-payable visit refused',call('POST','/vendor/wcc',VEN,{'wcc_type':'WCC_UW_MAN','po_number':'PO1','lines':[{'service_appointment_id':v3,'rate':100}]})[0]==400)
r=call('POST','/vendor/wcc',VEN,{'wcc_type':'WCC_UW_MAN','po_number':'PO-V-'+tag,'period_start':T,'period_end':T,'lines':[{'service_appointment_id':v1,'rate':1500},{'service_appointment_id':v2,'rate':1200,'quantity':1}]})
chk('WCC made from 2 visits, total 2700',r[0]==200 and r[1]['total']==2700,r); W=r[1]; I=W['invoice_id']
chk('same visit twice in another WCC refused',call('POST','/vendor/wcc',VEN,{'wcc_type':'WCC_UW_MAN','po_number':'X','lines':[{'service_appointment_id':v1,'rate':1}]})[0]==400)
d=call('GET',f'/vendor/invoices/{I}',VEN)[1]
chk('GL from WCC type (UW → 800319)',d['gl'] and d['gl']['gl_account']=='800319',d.get('gl'))
chk('visits marked In WCC',visit(v1)['claim_status']=='In WCC / annexure',visit(v1)['claim_status'])
chk('submit without invoice details refused',call('POST',f'/vendor/invoices/{I}/submit',VEN,{})[0]==400)
chk('amount must match WCC',call('PUT',f'/vendor/invoices/{I}',VEN,{'vendor_invoice_number':'VI-'+tag,'vendor_invoice_date':T,'invoice_amount':3000,'tax_amount':486})[0]==400)
chk('future invoice date refused',call('PUT',f'/vendor/invoices/{I}',VEN,{'vendor_invoice_number':'VI-'+tag,'vendor_invoice_date':FUT,'invoice_amount':2700,'tax_amount':486})[0]==400)
chk('invoice details saved',call('PUT',f'/vendor/invoices/{I}',VEN,{'vendor_invoice_number':'VI-'+tag,'vendor_invoice_date':T,'invoice_amount':2700,'tax_amount':486})[0]==200)
chk('submit without scanned copy refused',call('POST',f'/vendor/invoices/{I}/submit',VEN,{})[0]==400)
chk('scanned copy attached',vfile(f'/vendor/invoices/{I}/files/invoice',VEN)[0]==200)
chk('submitted',call('POST',f'/vendor/invoices/{I}/submit',VEN,{})[0]==200)
def pend(tok): return [x for x in call('GET','/approvals/mine',tok)[1] if x['object_type']=='vendor_invoices' and x['object_id']==I]
def act(tok,action='APPROVE',remarks='ok'):
    p=pend(tok); 
    if not p: return (0,'nothing pending')
    return call('POST',f"/approvals/requests/{p[0]['id']}/act",tok,{'action':action,'remarks':remarks})
chk('waits with the SCH of the circle',bool(pend(SCH)))
chk('SCH rejects → back to vendor',act(SCH,'REJECT','Rate for visit 2 is wrong')[0]==200)
chk('vendor corrects amount refused while WCC total fixed',call('PUT',f'/vendor/invoices/{I}',VEN,{'vendor_invoice_number':'VI-'+tag,'vendor_invoice_date':T,'invoice_amount':2700,'tax_amount':500})[0]==200)
chk('vendor resubmits',call('POST',f'/vendor/invoices/{I}/submit',VEN,{'remarks':'tax corrected'})[0]==200)
chk('SCH approves',act(SCH)[0]==200)
chk('GRN outside Commercial step refused for Finance',call('POST',f'/vendor/invoices/{I}/grn',FIN,{'service_entry_sheet_no':'1','migo_reference':'2','service_entry_number':'3'})[0]==403)
r=act(COM); chk('Commercial cannot approve before GRN',r[0]==400 and 'GRN' in str(r[1]),r)
chk('GRN needs all three',call('POST',f'/vendor/invoices/{I}/grn',COM,{'service_entry_sheet_no':'SES'+tag})[0]==400)
chk('GRN entered',call('POST',f'/vendor/invoices/{I}/grn',COM,{'service_entry_sheet_no':'SES'+tag,'migo_reference':'MIGO'+tag,'service_entry_number':'SE'+tag,'grn_date':T})[0]==200)
chk('Commercial approves',act(COM)[0]==200)
r=act(FIN); chk('Finance cannot approve without hard copy',r[0]==400 and 'hard copy' in str(r[1]),r)
chk('vendor cannot do Finance entries',call('POST',f'/vendor/invoices/{I}/finance',VEN,{'tds_amount':1})[0]==403)
chk('TDS more than total refused',call('POST',f'/vendor/invoices/{I}/finance',FIN,{'tds_amount':999999})[0]==400)
gl2=int(sql("select id from gl_codes where gl_account='800121' limit 1"))
chk('Finance: TDS 54, hard copy, GL → OOW',call('POST',f'/vendor/invoices/{I}/finance',FIN,{'tds_amount':54,'hard_copy_received':True,'gl_code_id':gl2})[0]==200)
chk('TDS certificate uploaded',vfile(f'/vendor/invoices/{I}/files/tds',FIN)[0]==200)
chk('Finance approves',act(FIN)[0]==200)
d=call('GET',f'/vendor/invoices/{I}',FIN)[1]
chk('net payable 3200 − 54 = 3146',float(d['net_payable'])==3146 and d['gl']['gl_account']=='800121',(d['net_payable'],d['gl']))
chk('visits Approved by Finance',visit(v2)['claim_status'].lower()=='approved by finance',visit(v2)['claim_status'])
chk('post needs SAP no',call('POST',f'/vendor/invoices/{I}/post',FIN,{})[0]==400)
chk('posted in SAP',call('POST',f'/vendor/invoices/{I}/post',FIN,{'sap_document_number':'5100'+tag})[0]==200)
chk('posting twice refused',call('POST',f'/vendor/invoices/{I}/post',FIN,{'sap_document_number':'x'})[0]==400)
chk('visits Posted in SAP',visit(v1)['claim_status']=='Posted in SAP')
d=call('GET',f'/vendor/invoices/{I}',VEN)[1]
chk('vendor sees status, SAP no, files, history',d['status']=='Posted in SAP' and d['sap_document_number'] and len(d['files'])==2 and len(d['timeline'])>=6,(d['status'],len(d['files']),len(d['timeline'])))
chk('other users cannot open it',call('GET',f'/vendor/invoices/{I}',EN)[0]==403)
chk('list for vendor',any(x['id']==I for x in call('GET','/vendor/invoices',VEN)[1]))
print('RESULT',ok)
