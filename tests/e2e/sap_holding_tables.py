# ENGAGE end-to-end test – SAP holding tables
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








import random, io, zipfile, openpyxl, datetime
tag=str(random.randint(10000,99999))
def xlsx(rows):
    wb=openpyxl.Workbook(); ws=wb.active
    for r in rows: ws.append(r)
    b=io.BytesIO(); wb.save(b); return b.getvalue()
def up(feed,data,save=False,tok=None,name='sap.xlsx'):
    req=urllib.request.Request(B+f'/sap/data/{feed}?filename={name}'+('&mode=save' if save else ''),method='POST',data=data,headers={'content-type':'application/octet-stream','authorization':'Bearer '+(tok or A)})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'null')
def push(feed,rows,key):
    req=urllib.request.Request(B+f'/sap/inbound/feed/{feed}',method='POST',data=json.dumps({'rows':rows}).encode(),headers={'content-type':'application/json','x-sap-key':key})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'null')
ST=lambda feed,where: sql(f"select concat(coalesce(apply_status,''),'|',coalesce(apply_note,'')) from {feed} where {where}")

# who may load
chk('overview for admin lists 6 kinds',len(call('GET','/sap/data',A)[1])==6)
chk('engineer cannot open SAP data',call('GET','/sap/data',EN)[0]==403)
chk('Finance sees customers, documents, postings',sorted(f['key'] for f in call('GET','/sap/data',U['finance'])[1])==['customers','documents','postings'])
chk('Store sees materials, dispatch, stock',sorted(f['key'] for f in call('GET','/sap/data',U['store'])[1])==['dispatch','materials','stock'])
chk('Store cannot load customers',up('customers',xlsx([['customer_no','name'],['X','Y']]),tok=U['store'])[0]==403)
for k in ['customers','materials','dispatch','stock','documents','postings']:
    req=urllib.request.Request(B+f'/sap/data/{k}/template',headers={'authorization':'Bearer '+A})
    chk(f'{k} template is an xlsx',zipfile.is_zipfile(io.BytesIO(urllib.request.urlopen(req).read())))

# customers
C=['customer_no','name','category','gst_no','city','state']
bad=xlsx([C,['','No number','','','',''],[f'S{tag}1','A','Martian','','',''],[f'S{tag}1','dup','','','',''],[f'S{tag}2','Ok','','','','']])
r=up('customers',bad)[1]; chk('customer problems by row (no number, same number twice)',{e['row'] for e in r['errors']}=={2,4},r['errors'])
chk('nothing kept while problems exist',up('customers',bad,True)[1]['saved']==0 and sql(f"select count(*) from sap_customers where customer_no like 'S{tag}%'")=='0')
good=xlsx([C,[f'S{tag}1',f'SAP Cust {tag}','Power','09ABCDE1234F1Z5','Lucknow','UP'],[f'S{tag}2',f'SAP Cust2 {tag}','Martian','','','']])
r=up('customers',good,True)[1]; chk('2 kept, 1 applied, 1 not matched',(r['saved'],r['applied'],r['not_matched'])==(2,1,1),r)
chk('new customer in Accounts with GST and category',sql(f"select concat(account_name,'|',gst_no,'|',category,'|',billing_city) from accounts where sap_customer_no='S{tag}1'")==f'SAP Cust {tag}|09ABCDE1234F1Z5|Power|Lucknow')
chk('bad category kept as Not matched with reason',ST('sap_customers',f"customer_no='S{tag}2'").startswith('Not matched|Category "Martian"'))
r=up('customers',xlsx([C,[f'S{tag}1',f'SAP Cust {tag} Ltd','Power','','Kanpur','UP']]),True)[1]
chk('known customer updated, not duplicated',sql(f"select concat(count(*),'|',max(account_name),'|',max(billing_city)) from accounts where sap_customer_no='S{tag}1'")==f'1|SAP Cust {tag} Ltd|Kanpur',r)
chk('SAP row kept as sent (latest)',sql(f"select name from sap_customers where customer_no='S{tag}1'")==f'SAP Cust {tag} Ltd')

# dispatch before materials -> not matched, then apply again
D=['serial_no','part_code','dispatch_date','customer_no','plant','sap_invoice_no','warranty_months']
r=up('dispatch',xlsx([D,[f'SN{tag}A',f'TSAP{tag}','01.06.2026',f'S{tag}1','P100','INV9',18],[f'SN{tag}B','TST-CNT-1','2099-01-01','','','','']]))[1]
chk('future dispatch date refused',r['errors'] and r['errors'][0]['row']==3,r)
r=up('dispatch',xlsx([D,[f'SN{tag}A',f'TSAP{tag}','01.06.2026',f'S{tag}1','P100','INV9',18]]),True)[1]
chk('dispatch of unknown part kept as not matched',r['not_matched']==1 and 'load Materials first' in ST('sap_dispatch',f"serial_no='SN{tag}A'"),r)
# materials
M=['part_code','description','price','unit_of_measure','serialized']
r=up('materials',xlsx([M,[f'TSAP{tag}','SAP test rectifier','12,500.50','EA',1],[f'TSAQ{tag}','x','abc','','']]))[1]
chk('bad price reported',r['errors'] and 'not a valid number' in r['errors'][0]['message'],r)
r=up('materials',xlsx([M,[f'TSAP{tag}','SAP test rectifier','12,500.50','EA',1]]),True)[1]
chk('new product added with price',r['applied']==1 and sql(f"select concat(price,'|',unit_of_measure,'|',is_serialized) from products where part_code='TSAP{tag}'")=='12500.50|EA|1',r)
r=call('POST','/sap/data/dispatch/reapply',U['store'])[1]
chk('apply again: dispatch now applied',r['applied']>=1 and ST('sap_dispatch',f"serial_no='SN{tag}A'").startswith('Applied|New asset added'),r)
a=sql(f"select concat(a.purchase_date,'|',a.warranty_expiry_date,'|',a.plant,'|',a.sap_invoice_no,'|',c.sap_customer_no) from assets a join accounts c on c.id=a.account_id where a.serial_no='SN{tag}A'")
chk('asset: dispatch date, warranty +18 months, plant, invoice, customer',a==f'2026-06-01|2027-12-01|P100|INV9|S{tag}1',a)
# warranty shows in call centre lookup
r=call('GET',f'/call-centre/lookup?q=SN{tag}A',CC)
chk('call centre finds the SAP asset as under warranty','Under Warranty' in json.dumps(r[1]),r[1] if r[0]!=200 else '')
# same serial pushed again with another part -> refused
up('materials',xlsx([M,[f'TSAR{tag}','other','1','EA',0]]),True)
r=up('dispatch',xlsx([D,[f'SN{tag}A',f'TSAR{tag}','2026-06-01','','','','']]),True)[1]
chk('serial with another part code not changed',r['not_matched']==1 and sql(f"select p.part_code from assets a join products p on p.id=a.part_code_id where a.serial_no='SN{tag}A'")==f'TSAP{tag}',r)

# stock compare
MS=[p for p in call('GET','/inventory/places/all',A)[1] if p['location_type']=='Main Store'][0]
ms_full={k:MS.get(k) for k in ['id','name','circle_id','owner_user_id','supplier_location_id','address','is_active']}
chk('set SAP plant on Main Store',call('POST','/inventory/places',A,{**ms_full,'type_code':'MAIN_STORE','sap_plant':'P100','sap_storage_location':'MS01'})[0]==200)
back=[p for p in call('GET','/inventory/places/all',A)[1] if p['id']==MS['id']][0]
chk('place keeps its address and shows SAP codes',back['sap_plant']=='P100' and back['sap_storage_location']=='MS01' and back.get('address')==MS.get('address'),back)
have=float(sql(f"select coalesce(sum(qty),0) from stock_lots l join products p on p.id=l.product_id where p.part_code='TST-CNT-1' and l.location_id={MS['id']} and l.stock_status='OK'"))
S_=['plant','storage_location','part_code','qty','stock_date']
r=up('stock',xlsx([S_,['P100','MS01','TST-CNT-1',have,''],['P100','MS01',f'TSAP{tag}',5,''],['P999','X','TST-CNT-1',1,'']]),True)[1]
chk('stock: 1 matches, 1 differs, 1 store not found',(r['matches'],r['differs'],r['not_matched'])==(1,1,1),r)
chk('differs note says by how much','SAP has 5 more' in ST('sap_stock',f"plant='P100' and part_code='TSAP{tag}'"))
chk('ENGAGE stock not changed by SAP stock',float(sql(f"select coalesce(sum(qty),0) from stock_lots l join products p on p.id=l.product_id where p.part_code='TST-CNT-1' and l.location_id={MS['id']} and l.stock_status='OK'"))==have)

# documents
tr=sql("select transfer_number from stock_transfers where challan_number is null or challan_number like 'DC-%' order by id desc limit 1")
Dc=['doc_kind','sap_doc_no','doc_date','reference','amount']
r=up('documents',xlsx([Dc,['Delivery challan',f'80{tag}','2026-12-01',tr,''],['Invoice',f'90{tag}','2026-12-01','CS-NOPE','100'],['Memo','1','2026-12-01','x','']]))[1]
chk('unknown kind refused',r['errors'] and 'Challan or Invoice' in r['errors'][0]['message'],r)
r=up('documents',xlsx([Dc,['Delivery challan',f'80{tag}','2026-12-01',tr,''],['Invoice',f'90{tag}','2026-12-01','CS-NOPE','100']]),True,U['finance'])[1]
chk('challan applied, unknown case not matched',(r['applied'],r['not_matched'])==(1,1),r)
chk('challan number on the transfer',sql(f"select challan_number from stock_transfers where transfer_number='{tr}'")==f'80{tag}')
r=up('documents',xlsx([Dc,['Challan',f'81{tag}','2026-12-01',tr,'']]),True,U['finance'])[1]
chk('second SAP challan for same transfer refused',r['not_matched']==1 and 'already has challan' in ST('sap_documents_in',f"sap_doc_no='81{tag}'"),r)
case=sql("select case_number from cases where stage='Document Received' and invoice_number is null order by id desc limit 1")
if case:
    r=up('documents',xlsx([Dc,['INV',f'91{tag}','2026-12-02',case,'']]),True,U['finance'])[1]
    chk('invoice from SAP: case invoiced',r['applied']==1 and sql(f"select concat(invoice_number,'|',invoice_date,'|',stage) from cases where case_number='{case}'")==f'91{tag}|2026-12-02|Invoiced',r)
else: print('  (no case waiting for invoice – skipped)')

# postings
ref=sql("select reference from sap_documents where doc_type in ('CLAIM_EXPENSE','CLAIM_VISIT') and status='Waiting for SAP connection' order by id desc limit 1")
P=['reference','sap_doc_no','posting_date','amount']
r=up('postings',xlsx([P,[ref,f'51{tag}','2026-12-05',''],['EXP-NOPE','1','2026-12-05','']]),True,U['finance'])[1]
chk('posting applied, unknown reference not matched',(r['applied'],r['not_matched'])==(1,1),r)
chk('queued SAP document now Posted with the number',sql(f"select concat(status,'|',sap_document_no) from sap_documents where reference='{ref}'")==f'Posted in SAP|51{tag}')
chk('claim itself shows Posted in SAP',sql(f"select coalesce((select status from expenses where expense_number='{ref}'),(select claim_status from service_appointments where appointment_number='{ref}'))")=='Posted in SAP')
r=up('postings',xlsx([P,[ref,f'52{tag}','2026-12-05','']]),True,U['finance'])[1]
chk('second SAP number for same claim refused',r['not_matched']==1 and 'already posted' in ST('sap_postings',f"reference='{ref}'"),r)

# SAP sends data itself
key=env.get('SAP_INBOUND_KEY','')
chk('push with wrong key refused',push('customers',[{'customer_no':'Z','name':'Z'}],'wrong')[0]==401)
r=push('customers',[{'Customer_No':f'S{tag}9','Name':f'Pushed {tag}','City':'Agra'}],key)
chk('SAP push applied',r[0]==200 and r[1]['applied']==1 and sql(f"select account_name from accounts where sap_customer_no='S{tag}9'")==f'Pushed {tag}',r)
chk('load history shows upload and push',sql(f"select count(distinct source) from sap_feed_runs where id>=(select min(run_id) from sap_customers where customer_no like 'S{tag}%')")=='2')
chk('rows screen filters Not matched',all(x['apply_status']=='Not matched' for x in call('GET','/sap/data/customers/rows?status=NOT_MATCHED',A)[1]))
# template label row left in is skipped
r=up('customers',xlsx([['customer_no','name'],['SAP customer no. *','Name *'],[f'S{tag}8','With label row']]))[1]
chk('template label row skipped',r['valid']==1 and not r['errors'],r)
print('RESULT',ok)
